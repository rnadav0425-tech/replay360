import type { CadenceMetrics, TimestampPrecision, TrimWindow } from '../types/analysis';

export interface ExtractedFrameCallbackPayload {
  canvas: HTMLCanvasElement;
  actualTimestampSec: number;
  sampleIndex: number;
  estimatedTotalSamples: number;
}

export interface FrameExtractionSummary {
  requestedSampleCount: number;
  uniqueDecodedFrameCount: number;
  duplicateFramesSkipped: number;
  /** Observed time span between first and last decoded unique frame */
  coveredSpanSec: number;
  /** Largest gap between any two consecutive decoded unique frames (ms) */
  largestInteriorGapMs: number;
  extractionMethod: CadenceMetrics['extractionMethod'];
  timestampPrecision: TimestampPrecision;
  decodingIncomplete: boolean;
}

export interface ExtractionCoverageAssessment {
  acceptable: boolean;
  hasLargeInteriorGap: boolean;
  spanRatio: number;
  effectiveFps: number;
  reason: string | null;
}

export interface FrameExtractionOptions {
  objectUrl: string;
  trimWindow: TrimWindow;
  maxAnalysisWidth?: number;
  maxFrames?: number;
  signal?: AbortSignal;
  /** Called before switching to fallback extraction so pose tracker & observations reset cleanly */
  onReset?: () => void | Promise<void>;
  /**
   * Optional hook invoked only when fallback decoding fails or yields worse coverage than the
   * first attempt. Must return `true` only if the caller actually restored the first attempt's
   * exact tracking observations; otherwise the fallback attempt's counts/error are kept so frame
   * counts and tracking data NEVER come from different attempts.
   */
  onRestorePreviousAttempt?: () => boolean | Promise<boolean>;
  onFrame: (payload: ExtractedFrameCallbackPayload) => void | Promise<void>;
}

const DEFAULT_MAX_WIDTH = 720;
const DEFAULT_MAX_FRAMES = 360;
const SEEK_TIMEOUT_MS = 3500;
const RVFC_STALL_TIMEOUT_MS = 4000;
const POST_SEEK_RVFC_WAIT_MS = 24;
/** Largest consecutive frame gap allowed before classifying coverage as poor and retrying */
export const MAX_ACCEPTABLE_INTERIOR_GAP_MS = 160;
const MIN_ACCEPTABLE_DENSITY_FPS = 10;

interface VideoFrameCallbackMetadata {
  mediaTime: number;
  presentedFrames?: number;
}

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: DOMHighResTimeStamp, metadata: VideoFrameCallbackMetadata) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Analysis cancelled by user.', 'AbortError');
  }
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

/**
 * Evaluates whether a decoding attempt achieved reliable temporal coverage across the serve.
 * Reaching the end of the clip is NOT sufficient: large interior gaps (e.g. 360–480 ms) or
 * sparse frame density fail coverage and trigger an automatic fallback retry.
 */
export function evaluateExtractionCoverage(
  summary: Pick<
    FrameExtractionSummary,
    'uniqueDecodedFrameCount' | 'coveredSpanSec' | 'largestInteriorGapMs' | 'decodingIncomplete'
  >,
  clipDurationSec: number,
): ExtractionCoverageAssessment {
  const safeDur = Math.max(0.05, clipDurationSec);
  const spanRatio = Math.min(1, Math.max(0, summary.coveredSpanSec / safeDur));
  const effectiveFps = summary.uniqueDecodedFrameCount / safeDur;
  const hasLargeInteriorGap = summary.largestInteriorGapMs > MAX_ACCEPTABLE_INTERIOR_GAP_MS;

  if (summary.decodingIncomplete) {
    return {
      acceptable: false,
      hasLargeInteriorGap,
      spanRatio,
      effectiveFps,
      reason: 'Decoding ended before covering the full clip.',
    };
  }

  if (safeDur >= 0.4 && summary.uniqueDecodedFrameCount < 6) {
    return {
      acceptable: false,
      hasLargeInteriorGap,
      spanRatio,
      effectiveFps,
      reason: `Only ${summary.uniqueDecodedFrameCount} unique frames were decoded.`,
    };
  }

  if (safeDur >= 0.4 && spanRatio < 0.72) {
    return {
      acceptable: false,
      hasLargeInteriorGap,
      spanRatio,
      effectiveFps,
      reason: `Decoded frames only covered ${Math.round(spanRatio * 100)}% of the selected clip.`,
    };
  }

  if (hasLargeInteriorGap) {
    return {
      acceptable: false,
      hasLargeInteriorGap: true,
      spanRatio,
      effectiveFps,
      reason: `Detected a ${Math.round(summary.largestInteriorGapMs)} ms interior decoding gap.`,
    };
  }

  if (safeDur >= 0.5 && effectiveFps < MIN_ACCEPTABLE_DENSITY_FPS) {
    return {
      acceptable: false,
      hasLargeInteriorGap,
      spanRatio,
      effectiveFps,
      reason: `Only ${effectiveFps.toFixed(1)} unique frames/sec were decoded.`,
    };
  }

  return {
    acceptable: true,
    hasLargeInteriorGap: false,
    spanRatio,
    effectiveFps,
    reason: null,
  };
}

/**
 * Scores two extraction attempts so the orchestrator prefers higher coverage with smaller gaps.
 */
function isAttemptBetter(
  candidate: FrameExtractionSummary,
  baseline: FrameExtractionSummary,
  clipDurationSec: number,
): boolean {
  const candCov = evaluateExtractionCoverage(candidate, clipDurationSec);
  const baseCov = evaluateExtractionCoverage(baseline, clipDurationSec);

  if (candCov.acceptable && !baseCov.acceptable) return true;
  if (!candCov.acceptable && baseCov.acceptable) return false;

  // Prefer strictly smaller worst-case gap if gap difference is meaningful (> 40 ms)
  if (
    candidate.uniqueDecodedFrameCount >= 6 &&
    baseline.largestInteriorGapMs - candidate.largestInteriorGapMs > 40
  ) {
    return true;
  }

  return candidate.uniqueDecodedFrameCount > baseline.uniqueDecodedFrameCount;
}

/**
 * Computes a fast 16x16 luma fingerprint of the current canvas frame so non-PTS seek
 * decoding can skip repeated pictures without distorting temporal precision.
 */
export function computeFrameLumaSignature(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): Uint8Array {
  const grid = 16;
  const sig = new Uint8Array(grid * grid);
  if (width <= 0 || height <= 0) return sig;

  const data = ctx.getImageData(0, 0, width, height).data;
  for (let gy = 0; gy < grid; gy++) {
    const py = Math.min(height - 1, Math.floor(((gy + 0.5) * height) / grid));
    for (let gx = 0; gx < grid; gx++) {
      const px = Math.min(width - 1, Math.floor(((gx + 0.5) * width) / grid));
      const idx = (py * width + px) * 4;
      sig[gy * grid + gx] = (77 * data[idx] + 150 * data[idx + 1] + 29 * data[idx + 2]) >> 8;
    }
  }
  return sig;
}

/**
 * Returns mean absolute luma difference [0..255] between two 16x16 frame signatures.
 */
export function compareFrameSignatures(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 255;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

function waitForLoadedData(video: HTMLVideoElement, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    const cleanup = () => {
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      window.clearTimeout(timeoutId);
    };
    const onReady = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const mediaErr = video.error;
      const detail = mediaErr
        ? ` (MediaError code ${mediaErr.code}${mediaErr.message ? `: ${mediaErr.message}` : ''})`
        : '';
      reject(new Error(`Could not decode video frames from this file${detail}.`));
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Analysis cancelled by user.', 'AbortError'));
    };
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Timed out waiting for video decoder to initialize.'));
    }, 10_000);

    video.addEventListener('loadeddata', onReady, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Seeks a PAUSED video element to `targetTimeSec` and captures the browser's genuine
 * presentation timestamp (`metadata.mediaTime`) via `requestVideoFrameCallback` when available.
 * Rejects on timeout or MediaError (never silently treats a failed/stalled seek as a frame).
 */
function seekPausedWithExactPTS(
  video: VideoWithRVFC,
  targetTimeSec: number,
  signal?: AbortSignal,
): Promise<{ timestampSec: number; hasExactPTS: boolean }> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);

    let settled = false;
    let seekedFired = false;
    let rvfcMediaTime: number | null = null;
    let rvfcId: number | null = null;
    let postSeekTimer: number | null = null;

    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      window.clearTimeout(hardTimeoutId);
      if (postSeekTimer !== null) {
        window.clearTimeout(postSeekTimer);
      }
      if (rvfcId !== null && video.cancelVideoFrameCallback) {
        video.cancelVideoFrameCallback(rvfcId);
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        timestampSec: rvfcMediaTime !== null ? rvfcMediaTime : video.currentTime,
        hasExactPTS: rvfcMediaTime !== null,
      });
    };

    const onSeeked = () => {
      seekedFired = true;
      if (rvfcMediaTime !== null || typeof video.requestVideoFrameCallback !== 'function') {
        finish();
      } else {
        // Give the compositor one short tick to deliver exact metadata.mediaTime for the decoded frame
        postSeekTimer = window.setTimeout(finish, POST_SEEK_RVFC_WAIT_MS);
      }
    };

    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const mediaErr = video.error;
      const detail = mediaErr
        ? ` (MediaError code ${mediaErr.code}${mediaErr.message ? `: ${mediaErr.message}` : ''})`
        : '';
      reject(new Error(`Video frame decoding failed during seeking${detail}.`));
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Analysis cancelled by user.', 'AbortError'));
    };

    const hardTimeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Video seek timed out at ${targetTimeSec.toFixed(2)}s.`));
    }, SEEK_TIMEOUT_MS);

    if (typeof video.requestVideoFrameCallback === 'function') {
      rvfcId = video.requestVideoFrameCallback((_now, metadata) => {
        rvfcMediaTime = metadata.mediaTime;
        if (seekedFired) {
          finish();
        }
      });
    }

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });

    if (Math.abs(video.currentTime - targetTimeSec) < 0.0004 && video.readyState >= 2) {
      seekedFired = true;
      if (rvfcMediaTime !== null || typeof video.requestVideoFrameCallback !== 'function') {
        finish();
      } else {
        postSeekTimer = window.setTimeout(finish, POST_SEEK_RVFC_WAIT_MS);
      }
      return;
    }

    video.currentTime = targetTimeSec;
  });
}

function summarizeTimestamps(timestamps: ReadonlyArray<number>): {
  coveredSpanSec: number;
  largestInteriorGapMs: number;
} {
  if (timestamps.length < 2) {
    return { coveredSpanSec: 0, largestInteriorGapMs: 0 };
  }
  let maxGapSec = 0;
  for (let i = 1; i < timestamps.length; i++) {
    const dt = timestamps[i] - timestamps[i - 1];
    if (dt > maxGapSec) {
      maxGapSec = dt;
    }
  }
  return {
    coveredSpanSec: Math.max(0, timestamps[timestamps.length - 1] - timestamps[0]),
    largestInteriorGapMs: Math.round(maxGapSec * 1000),
  };
}

/**
 * Primary Speed-Independent Extractor (Paused Seek + Exact `metadata.mediaTime` PTS):
 *
 * Keeps the `<video>` element 100% PAUSED during MediaPipe inference so CPU throttling or
 * slow on-device pose estimation can NEVER cause playback to jump ahead and skip frames.
 *
 * - Attaches a tiny hidden offscreen `<video>` element to the DOM during extraction so
 *   Chromium/WebKit compositors report exact source-frame `metadata.mediaTime` on each seek.
 * - Steps deterministically at `<= 1/62s` (~16.1 ms) across normal serve clips so 24/25/30/60 fps
 *   and variable-frame-rate footage are sampled without missing frames.
 * - Deduplicates strictly by exact `mediaTime` when available, or by 16x16 luma signature on
 *   browsers that do not report `mediaTime` on paused seeks (`approximate_seek`).
 */
async function extractFramesViaPausedSeek(
  options: FrameExtractionOptions,
): Promise<FrameExtractionSummary> {
  const {
    objectUrl,
    trimWindow,
    maxAnalysisWidth = DEFAULT_MAX_WIDTH,
    maxFrames = DEFAULT_MAX_FRAMES,
    signal,
    onFrame,
  } = options;

  throwIfAborted(signal);

  const video = document.createElement('video') as VideoWithRVFC;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:4px;height:4px;opacity:0.01;pointer-events:none;';
  document.body.appendChild(video);
  video.src = objectUrl;

  const canvas = document.createElement('canvas');

  let requestedSampleCount = 0;
  let uniqueDecodedFrameCount = 0;
  let duplicateFramesSkipped = 0;
  let exactPtsHits = 0;
  let decodingIncomplete = false;
  const acceptedTimestamps: number[] = [];

  try {
    await waitForLoadedData(video, signal);
    throwIfAborted(signal);
    video.pause();

    const maxSafeEnd = Math.max(0.05, video.duration - 0.004);
    const safeStart = Math.max(0, Math.min(trimWindow.startSec, maxSafeEnd - 0.04));
    const safeEnd = Math.max(safeStart + 0.04, Math.min(trimWindow.endSec, maxSafeEnd));
    const clipDuration = safeEnd - safeStart;

    // Step finely (~62 Hz) for normal serves (<= 5.8s) so 24/25/30/60 fps & VFR frames are all visited.
    // Cap total seek steps on very long untrimmed clips so analysis stays responsive.
    const maxSeekSteps = Math.max(maxFrames * 2, 420);
    const stepSec = Math.max(1 / 62, clipDuration / maxSeekSteps);

    const targets: number[] = [];
    for (let t = safeStart; t <= safeEnd - 0.001; t += stepSec) {
      targets.push(Math.min(safeEnd, Number(t.toFixed(5))));
    }
    if (targets.length === 0 || safeEnd - targets[targets.length - 1] > 0.004) {
      targets.push(Number(safeEnd.toFixed(5)));
    }

    const scale = video.videoWidth > maxAnalysisWidth ? maxAnalysisWidth / video.videoWidth : 1;
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for frame extraction.');
    }

    let lastTimestamp = -1;
    let lastSignature: Uint8Array | null = null;
    let consecutiveIdentical = 0;

    for (let i = 0; i < targets.length && uniqueDecodedFrameCount < maxFrames; i++) {
      throwIfAborted(signal);
      requestedSampleCount += 1;

      let seekRes: { timestampSec: number; hasExactPTS: boolean };
      try {
        seekRes = await seekPausedWithExactPTS(video, targets[i], signal);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        decodingIncomplete = true;
        if (uniqueDecodedFrameCount === 0) {
          throw err;
        }
        break;
      }

      throwIfAborted(signal);
      const { timestampSec, hasExactPTS } = seekRes;

      if (hasExactPTS) {
        exactPtsHits += 1;
        // Exact source-frame PTS deduplication: same decoded picture has identical mediaTime
        if (lastTimestamp >= 0 && timestampSec <= lastTimestamp + 0.001) {
          duplicateFramesSkipped += 1;
          continue;
        }
        if (timestampSec < safeStart - 0.01 || timestampSec > safeEnd + 0.02) {
          continue;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } else {
        if (lastTimestamp >= 0 && timestampSec <= lastTimestamp + 0.0015) {
          duplicateFramesSkipped += 1;
          continue;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const signature = computeFrameLumaSignature(ctx, canvas.width, canvas.height);
        if (lastSignature !== null) {
          const diff = compareFrameSignatures(lastSignature, signature);
          const dt = timestampSec - lastTimestamp;
          if (diff < 0.35 && dt < 0.044) {
            consecutiveIdentical += 1;
            duplicateFramesSkipped += 1;
            continue;
          }
          if (diff < 0.35 && consecutiveIdentical < 1) {
            consecutiveIdentical += 1;
            duplicateFramesSkipped += 1;
            continue;
          }
          consecutiveIdentical = 0;
        }
        lastSignature = signature;
      }

      // Estimate remaining unique frames cleanly for progress UI
      const progressFraction = (i + 1) / Math.max(1, targets.length);
      const estimatedTotal = Math.max(
        uniqueDecodedFrameCount + 1,
        Math.round((uniqueDecodedFrameCount + 1) / Math.max(0.08, progressFraction)),
      );

      await onFrame({
        canvas,
        actualTimestampSec: timestampSec,
        sampleIndex: uniqueDecodedFrameCount,
        estimatedTotalSamples: Math.min(maxFrames, estimatedTotal),
      });

      lastTimestamp = timestampSec;
      acceptedTimestamps.push(timestampSec);
      uniqueDecodedFrameCount += 1;

      await yieldToMainThread();
    }

    const { coveredSpanSec, largestInteriorGapMs } = summarizeTimestamps(acceptedTimestamps);
    const mostlyExactPts =
      uniqueDecodedFrameCount > 0 && exactPtsHits >= Math.max(1, Math.floor(uniqueDecodedFrameCount * 0.7));

    if (clipDuration > 0.4 && coveredSpanSec < clipDuration * 0.72) {
      decodingIncomplete = true;
    }

    return {
      requestedSampleCount,
      uniqueDecodedFrameCount,
      duplicateFramesSkipped,
      coveredSpanSec,
      largestInteriorGapMs,
      extractionMethod: mostlyExactPts ? 'paused_seek_pts' : 'seek_dedup',
      timestampPrecision: mostlyExactPts ? 'exact_media_time' : 'approximate_seek',
      decodingIncomplete,
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Fallback Two-Phase Decoupled `requestVideoFrameCallback` Extractor:
 * Used automatically if paused seeking fails (e.g. non-seekable single-keyframe stream) or
 * yields poor coverage.
 *
 * Phase 1 plays at `0.5x` speed and ONLY captures lightweight frame canvases + `metadata.mediaTime`
 * (no pose inference during playback so slow pose estimation cannot cause skipped frames).
 * Phase 2 pauses playback and runs `onFrame` (MediaPipe inference) deterministically on the
 * captured frame buffer.
 */
async function extractFramesViaDecoupledRVFC(
  options: FrameExtractionOptions,
): Promise<FrameExtractionSummary> {
  const {
    objectUrl,
    trimWindow,
    maxAnalysisWidth = DEFAULT_MAX_WIDTH,
    maxFrames = DEFAULT_MAX_FRAMES,
    signal,
    onFrame,
  } = options;

  throwIfAborted(signal);

  const video = document.createElement('video') as VideoWithRVFC;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:4px;height:4px;opacity:0.01;pointer-events:none;';
  document.body.appendChild(video);
  video.src = objectUrl;

  const capturedFrames: Array<{ timestampSec: number; canvas: HTMLCanvasElement }> = [];
  let requestedSampleCount = 0;
  let duplicateFramesSkipped = 0;
  let decodingIncomplete = false;

  try {
    await waitForLoadedData(video, signal);
    throwIfAborted(signal);

    const maxSafeEnd = Math.max(0.05, video.duration - 0.01);
    const safeStart = Math.max(0, Math.min(trimWindow.startSec, maxSafeEnd - 0.05));
    const safeEnd = Math.max(safeStart + 0.05, Math.min(trimWindow.endSec, maxSafeEnd));
    const clipDuration = safeEnd - safeStart;

    const scale = video.videoWidth > maxAnalysisWidth ? maxAnalysisWidth / video.videoWidth : 1;
    const frameW = Math.max(2, Math.round(video.videoWidth * scale));
    const frameH = Math.max(2, Math.round(video.videoHeight * scale));

    if (safeStart > 0.06) {
      try {
        await seekPausedWithExactPTS(video, safeStart, signal);
      } catch {
        video.src = objectUrl;
        await waitForLoadedData(video, signal);
      }
    }

    // Phase 1: Capture frames at 0.5x playback speed WITHOUT running MediaPipe inside the callback
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let rvfcId: number | null = null;
      let lastMediaTime = -1;
      let lastPresentedFrames = -1;
      let stallTimer: number | null = null;

      const cleanup = () => {
        video.removeEventListener('ended', onEnded);
        video.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
        if (stallTimer !== null) window.clearTimeout(stallTimer);
        if (rvfcId !== null && video.cancelVideoFrameCallback) {
          video.cancelVideoFrameCallback(rvfcId);
        }
        video.pause();
      };

      const finish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      const resetStallTimer = () => {
        if (stallTimer !== null) window.clearTimeout(stallTimer);
        stallTimer = window.setTimeout(() => {
          decodingIncomplete = true;
          finish();
        }, RVFC_STALL_TIMEOUT_MS);
      };

      const onEnded = () => finish();
      const onError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Video playback decoding failed during fallback capture.'));
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Analysis cancelled by user.', 'AbortError'));
      };

      const onVideoFrame = (_now: DOMHighResTimeStamp, metadata: VideoFrameCallbackMetadata) => {
        if (settled) return;
        resetStallTimer();

        if (metadata.mediaTime > safeEnd + 0.015 || capturedFrames.length >= maxFrames) {
          finish();
          return;
        }

        if (metadata.mediaTime >= safeStart - 0.005) {
          requestedSampleCount += 1;
          const sameMediaTime = lastMediaTime >= 0 && metadata.mediaTime <= lastMediaTime + 0.001;
          const samePresented =
            metadata.presentedFrames !== undefined &&
            lastPresentedFrames >= 0 &&
            metadata.presentedFrames === lastPresentedFrames;

          if (sameMediaTime || samePresented) {
            duplicateFramesSkipped += 1;
          } else {
            const frameCanvas = document.createElement('canvas');
            frameCanvas.width = frameW;
            frameCanvas.height = frameH;
            const fCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
            if (fCtx) {
              fCtx.drawImage(video, 0, 0, frameW, frameH);
              capturedFrames.push({
                timestampSec: metadata.mediaTime,
                canvas: frameCanvas,
              });
              lastMediaTime = metadata.mediaTime;
              if (metadata.presentedFrames !== undefined) {
                lastPresentedFrames = metadata.presentedFrames;
              }
            }
          }
        }

        if (metadata.mediaTime >= safeEnd - 0.004 || video.ended) {
          finish();
          return;
        }

        rvfcId = video.requestVideoFrameCallback!(onVideoFrame);
      };

      video.addEventListener('ended', onEnded, { once: true });
      video.addEventListener('error', onError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
      video.playbackRate = 0.5;
      resetStallTimer();
      rvfcId = video.requestVideoFrameCallback!(onVideoFrame);

      void video.play().catch(() => {
        decodingIncomplete = true;
        finish();
      });
    });

    // Phase 2: Run MediaPipe pose inference deterministically on captured frames while video is paused
    const total = capturedFrames.length;
    for (let i = 0; i < total; i++) {
      throwIfAborted(signal);
      await onFrame({
        canvas: capturedFrames[i].canvas,
        actualTimestampSec: capturedFrames[i].timestampSec,
        sampleIndex: i,
        estimatedTotalSamples: total,
      });
      // Release per-frame canvas memory immediately after pose inference
      capturedFrames[i].canvas.width = 0;
      capturedFrames[i].canvas.height = 0;
      await yieldToMainThread();
    }

    const timestamps = capturedFrames.map((f) => f.timestampSec);
    const { coveredSpanSec, largestInteriorGapMs } = summarizeTimestamps(timestamps);

    if (clipDuration > 0.4 && coveredSpanSec < clipDuration * 0.72) {
      decodingIncomplete = true;
    }

    return {
      requestedSampleCount,
      uniqueDecodedFrameCount: total,
      duplicateFramesSkipped,
      coveredSpanSec,
      largestInteriorGapMs,
      extractionMethod: 'decoupled_rvfc',
      timestampPrecision: 'exact_media_time',
      decodingIncomplete,
    };
  } finally {
    for (const f of capturedFrames) {
      f.canvas.width = 0;
      f.canvas.height = 0;
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
}

export interface FrameExtractionRunners {
  supportsRVFC: boolean;
  runPrimary: (options: FrameExtractionOptions) => Promise<FrameExtractionSummary>;
  runFallback: (options: FrameExtractionOptions) => Promise<FrameExtractionSummary>;
}

/**
 * Orchestrates deterministic primary extraction + coverage-verified fallback retry while strictly
 * guaranteeing that the returned FrameExtractionSummary ALWAYS matches the exact decoding attempt
 * whose observations remain in the caller's tracking buffer.
 *
 * Reaching the end of the clip with large interior gaps (e.g. 360–480 ms) or sparse coverage
 * automatically fails the coverage check and triggers the fallback retry.
 */
export async function orchestrateFrameExtraction(
  options: FrameExtractionOptions,
  runners: FrameExtractionRunners,
): Promise<FrameExtractionSummary> {
  const clipDurationSec = Math.max(0.05, options.trimWindow.endSec - options.trimWindow.startSec);

  let primarySummary: FrameExtractionSummary;
  try {
    primarySummary = await runners.runPrimary(options);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (!runners.supportsRVFC) {
      throw err;
    }
    await options.onReset?.();
    return runners.runFallback(options);
  }

  const primaryCoverage = evaluateExtractionCoverage(primarySummary, clipDurationSec);
  if (primaryCoverage.acceptable || options.signal?.aborted || !runners.supportsRVFC) {
    return primarySummary;
  }

  // Primary attempt had poor coverage (large interior gap, low density, or incomplete span):
  // atomically reset active buffer & pose tracker and retry with fallback extractor.
  await options.onReset?.();

  try {
    const fallbackSummary = await runners.runFallback(options);
    if (isAttemptBetter(fallbackSummary, primarySummary, clipDurationSec)) {
      return fallbackSummary;
    }

    // Fallback did not improve coverage: only return Attempt 1's summary if the caller
    // atomically restored Attempt 1's exact observations.
    const restored = Boolean(await options.onRestorePreviousAttempt?.());
    return restored ? primarySummary : fallbackSummary;
  } catch (fallbackErr) {
    if (fallbackErr instanceof DOMException && fallbackErr.name === 'AbortError') {
      throw fallbackErr;
    }

    if (primarySummary.uniqueDecodedFrameCount > 0) {
      const restored = Boolean(await options.onRestorePreviousAttempt?.());
      if (restored) {
        return primarySummary;
      }
    }
    throw fallbackErr;
  }
}

/**
 * Decodes genuine video frames across `[trimWindow.startSec, trimWindow.endSec]` independently
 * of how fast the device executes MediaPipe pose estimation.
 *
 * Strategy:
 * 1. Primary: Deterministic paused-seek extraction with exact `metadata.mediaTime` PTS capture
 *    (completely immune to CPU throttling or slow pose inference).
 * 2. Coverage audit: Checks span, frame density, AND largest interior gap (`<= 160 ms`).
 * 3. Automatic retry: If primary fails or shows poor coverage, resets pose tracker & buffer and
 *    retries with two-phase decoupled `requestVideoFrameCallback` capture (playback capture first,
 *    pose inference second), keeping summary and observations strictly paired.
 */
export async function extractVideoFrames(
  options: FrameExtractionOptions,
): Promise<FrameExtractionSummary> {
  const probe = document.createElement('video') as VideoWithRVFC;
  const supportsRVFC = typeof probe.requestVideoFrameCallback === 'function';

  return orchestrateFrameExtraction(options, {
    supportsRVFC,
    runPrimary: extractFramesViaPausedSeek,
    runFallback: extractFramesViaDecoupledRVFC,
  });
}

/**
 * Extracts a crisp local JPEG thumbnail data URL from a local video URL at `timestampSec`.
 * Runs 100% locally in browser memory; returns null if decoding fails.
 */
export async function captureLocalFrameThumbnail(
  objectUrl: string,
  timestampSec: number,
  maxWidth: number = 280,
): Promise<string | null> {
  const video = document.createElement('video') as VideoWithRVFC;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  const canvas = document.createElement('canvas');

  try {
    await waitForLoadedData(video);
    const safeT = Math.max(0, Math.min(timestampSec, Math.max(0, video.duration - 0.02)));
    await seekPausedWithExactPTS(video, safeT);

    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Captures multiple local JPEG thumbnails sequentially using ONE shared <video> decoder
 * instead of spawning parallel decoders for each checkpoint frame.
 */
export async function captureLocalFrameThumbnailsBatch(
  objectUrl: string,
  timestamps: Array<number | null>,
  maxWidth: number = 360,
): Promise<Array<string | null>> {
  const results: Array<string | null> = timestamps.map(() => null);
  const validIndices = timestamps
    .map((t, i) => (t !== null && Number.isFinite(t) ? i : -1))
    .filter((i) => i >= 0);

  if (validIndices.length === 0) return results;

  const video = document.createElement('video') as VideoWithRVFC;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;
  const canvas = document.createElement('canvas');

  try {
    await waitForLoadedData(video);
    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return results;

    for (const idx of validIndices) {
      const ts = timestamps[idx]!;
      const safeT = Math.max(0, Math.min(ts, Math.max(0, video.duration - 0.02)));
      try {
        await seekPausedWithExactPTS(video, safeT);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        results[idx] = canvas.toDataURL('image/jpeg', 0.82);
      } catch {
        results[idx] = null;
      }
    }
    return results;
  } catch {
    return results;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export interface FilmstripThumb {
  timestampSec: number;
  dataUrl: string;
}

/**
 * Samples a compact strip of navigation thumbnails across `[0, durationSec]` using a single
 * hidden video element. Strictly capped (`maxCount <= 12`) so long phone recordings stay fast
 * and low-memory without decoding the full clip.
 */
export async function sampleVideoFilmstrip(options: {
  objectUrl: string;
  durationSec: number;
  count?: number;
  maxWidth?: number;
  signal?: AbortSignal;
  onProgress?: (sampled: number, total: number, latest: FilmstripThumb) => void;
}): Promise<FilmstripThumb[]> {
  const { objectUrl, durationSec, count = 10, maxWidth = 144, signal, onProgress } = options;
  const safeCount = Math.max(4, Math.min(12, Math.round(count)));
  const safeDuration = Math.max(0.2, durationSec);
  const thumbs: FilmstripThumb[] = [];

  if (signal?.aborted) return thumbs;

  const video = document.createElement('video') as VideoWithRVFC;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  const canvas = document.createElement('canvas');

  try {
    await waitForLoadedData(video, signal);
    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return thumbs;

    for (let i = 0; i < safeCount; i += 1) {
      if (signal?.aborted) break;
      const frac = safeCount === 1 ? 0.5 : i / (safeCount - 1);
      const targetSec = Math.max(
        0,
        Math.min(Math.max(0, safeDuration - 0.04), frac * Math.max(0.05, safeDuration - 0.06)),
      );
      try {
        await seekPausedWithExactPTS(video, targetSec, signal);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const item: FilmstripThumb = {
          timestampSec: Number(targetSec.toFixed(2)),
          dataUrl: canvas.toDataURL('image/jpeg', 0.68),
        };
        thumbs.push(item);
        onProgress?.(thumbs.length, safeCount, item);
      } catch {
        // Skip single unreadable sample without aborting the strip
      }
      await yieldToMainThread();
    }
    return thumbs;
  } catch {
    return thumbs;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }
}


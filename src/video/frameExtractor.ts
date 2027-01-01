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
  extractionMethod: CadenceMetrics['extractionMethod'];
  timestampPrecision: TimestampPrecision;
  decodingIncomplete: boolean;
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
   * Optional hook invoked only when fallback decoding fails or yields fewer unique frames than the
   * first attempt. Must return `true` only if the caller actually restored the first attempt's
   * exact tracking observations; otherwise the fallback attempt's counts/error are kept so frame
   * counts and tracking data NEVER come from different attempts.
   */
  onRestorePreviousAttempt?: () => boolean | Promise<boolean>;
  onFrame: (payload: ExtractedFrameCallbackPayload) => void | Promise<void>;
}

const DEFAULT_MAX_WIDTH = 720;
const DEFAULT_MAX_FRAMES = 320;
const SEEK_TIMEOUT_MS = 3500;
const RVFC_STALL_TIMEOUT_MS = 4000;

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
 * Computes a fast 16x16 luma fingerprint of the current canvas frame so seek-based
 * extraction can detect duplicate decoded pictures without distorting temporal precision.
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
      // Fast integer Rec.601 luma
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
 * Seeks the video element and REJECTS on timeout or MediaError (never silently treats a
 * failed/stalled seek as a decoded frame).
 */
function seekVideoTo(
  video: HTMLVideoElement,
  targetTimeSec: number,
  signal?: AbortSignal,
): Promise<number> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);

    let settled = false;

    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      window.clearTimeout(timeoutId);
    };

    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(video.currentTime);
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

    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Video seek timed out at ${targetTimeSec.toFixed(2)}s.`));
    }, SEEK_TIMEOUT_MS);

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });

    if (Math.abs(video.currentTime - targetTimeSec) < 0.0005 && video.readyState >= 2) {
      settled = true;
      cleanup();
      resolve(video.currentTime);
      return;
    }

    video.currentTime = targetTimeSec;
  });
}

/**
 * Primary extractor on browsers supporting `requestVideoFrameCallback`:
 * Steps sequentially through decoded source frames, capturing the browser's genuine
 * presentation timestamp (`metadata.mediaTime`) and deduplicating repeated presentations
 * without inventing synthetic intermediate timestamps.
 */
async function extractFramesViaRVFC(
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
  video.src = objectUrl;

  const canvas = document.createElement('canvas');

  let requestedSampleCount = 0;
  let uniqueDecodedFrameCount = 0;
  let duplicateFramesSkipped = 0;
  let decodingIncomplete = false;

  try {
    await waitForLoadedData(video, signal);
    throwIfAborted(signal);

    const maxSafeEnd = Math.max(0.05, video.duration - 0.015);
    const safeStart = Math.max(0, Math.min(trimWindow.startSec, maxSafeEnd - 0.05));
    const safeEnd = Math.max(safeStart + 0.05, Math.min(trimWindow.endSec, maxSafeEnd));
    const clipDuration = safeEnd - safeStart;
    const estimatedTotalSamples = Math.min(maxFrames, Math.max(15, Math.round(clipDuration * 30)));

    const scale = video.videoWidth > maxAnalysisWidth ? maxAnalysisWidth / video.videoWidth : 1;
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for frame extraction.');
    }

    if (safeStart > 0.06) {
      try {
        await seekVideoTo(video, safeStart, signal);
      } catch {
        // Demuxer rejected initial seek; restart from 0 and skip forward cleanly to safeStart
        video.src = objectUrl;
        await waitForLoadedData(video, signal);
      }
    }

    let lastMediaTime = -1;
    let lastPresentedFrames = -1;

    const waitNextRVFC = (): Promise<{
      ended: boolean;
      stalled: boolean;
      mediaTime: number;
      presentedFrames?: number;
    }> =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Analysis cancelled by user.', 'AbortError'));
          return;
        }
        if (video.ended || video.currentTime >= safeEnd - 0.004) {
          resolve({ ended: true, stalled: false, mediaTime: video.currentTime });
          return;
        }

        let settled = false;
        let rvfcId: number | null = null;

        const cleanup = () => {
          video.removeEventListener('ended', onEnded);
          video.removeEventListener('error', onError);
          signal?.removeEventListener('abort', onAbort);
          window.clearTimeout(stallTimer);
          if (rvfcId !== null && video.cancelVideoFrameCallback) {
            video.cancelVideoFrameCallback(rvfcId);
          }
        };

        const onEnded = () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ ended: true, stalled: false, mediaTime: video.currentTime });
        };

        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          const mediaErr = video.error;
          const detail = mediaErr
            ? ` (MediaError code ${mediaErr.code}${mediaErr.message ? `: ${mediaErr.message}` : ''})`
            : '';
          reject(new Error(`Video playback decoding failed${detail}.`));
        };

        const onAbort = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new DOMException('Analysis cancelled by user.', 'AbortError'));
        };

        const stallTimer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ ended: false, stalled: true, mediaTime: video.currentTime });
        }, RVFC_STALL_TIMEOUT_MS);

        video.addEventListener('ended', onEnded, { once: true });
        video.addEventListener('error', onError, { once: true });
        signal?.addEventListener('abort', onAbort, { once: true });

        rvfcId = video.requestVideoFrameCallback!((_now, metadata) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({
            ended: false,
            stalled: false,
            mediaTime: metadata.mediaTime,
            presentedFrames: metadata.presentedFrames,
          });
        });
      });

    video.playbackRate = 1;

    while (uniqueDecodedFrameCount < maxFrames) {
      throwIfAborted(signal);
      try {
        await video.play();
      } catch {
        decodingIncomplete = true;
        break;
      }

      const next = await waitNextRVFC();
      video.pause();
      throwIfAborted(signal);

      if (next.stalled) {
        decodingIncomplete = true;
        break;
      }

      if (next.ended && next.mediaTime <= lastMediaTime + 0.001) {
        break;
      }

      if (next.mediaTime > safeEnd + 0.015) {
        break;
      }

      if (next.mediaTime < safeStart - 0.005) {
        if (next.ended) break;
        continue;
      }

      requestedSampleCount += 1;

      const sameMediaTime = lastMediaTime >= 0 && next.mediaTime <= lastMediaTime + 0.001;
      const samePresented =
        next.presentedFrames !== undefined &&
        lastPresentedFrames >= 0 &&
        next.presentedFrames === lastPresentedFrames;

      if (sameMediaTime || samePresented) {
        duplicateFramesSkipped += 1;
        if (next.ended) break;
        continue;
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      await onFrame({
        canvas,
        actualTimestampSec: next.mediaTime,
        sampleIndex: uniqueDecodedFrameCount,
        estimatedTotalSamples,
      });

      lastMediaTime = next.mediaTime;
      if (next.presentedFrames !== undefined) {
        lastPresentedFrames = next.presentedFrames;
      }
      uniqueDecodedFrameCount += 1;

      await yieldToMainThread();

      if (next.ended || next.mediaTime >= safeEnd - 0.004) {
        break;
      }
    }

    if (clipDuration > 0.4 && lastMediaTime >= 0 && lastMediaTime - safeStart < clipDuration * 0.72) {
      decodingIncomplete = true;
    }

    return {
      requestedSampleCount,
      uniqueDecodedFrameCount,
      duplicateFramesSkipped,
      extractionMethod: 'rvfc_sequential',
      timestampPrecision: 'exact_media_time',
      decodingIncomplete,
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Seek-based fallback extractor with pixel-fingerprint deduplication.
 * Marks timestamps explicitly as `approximate_seek` because browsers may report requested
 * seek positions rather than exact source-frame presentation timestamps.
 */
async function extractFramesViaSeekDedup(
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

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  const canvas = document.createElement('canvas');

  let requestedSampleCount = 0;
  let uniqueDecodedFrameCount = 0;
  let duplicateFramesSkipped = 0;
  let decodingIncomplete = false;

  try {
    await waitForLoadedData(video, signal);
    throwIfAborted(signal);

    const maxSafeEnd = Math.max(0.05, video.duration - 0.03);
    const safeStart = Math.max(0, Math.min(trimWindow.startSec, maxSafeEnd - 0.05));
    const safeEnd = Math.max(safeStart + 0.05, Math.min(trimWindow.endSec, maxSafeEnd));
    const clipDuration = safeEnd - safeStart;

    // Sample at up to ~30 Hz (capped at maxFrames); pixel deduplication skips repeated pictures
    const desiredCount = Math.min(maxFrames, Math.max(16, Math.round(clipDuration * 30)));
    const stepSec = Math.max(1 / 60, clipDuration / desiredCount);

    const targets: number[] = [];
    for (let t = safeStart; t <= safeEnd - 0.002; t += stepSec) {
      targets.push(Math.min(safeEnd, Number(t.toFixed(5))));
    }
    if (targets.length === 0 || safeEnd - targets[targets.length - 1] > stepSec * 0.4) {
      targets.push(safeEnd);
    }

    const scale = video.videoWidth > maxAnalysisWidth ? maxAnalysisWidth / video.videoWidth : 1;
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for frame extraction.');
    }

    let lastActualTime = -1;
    let lastSignature: Uint8Array | null = null;
    let consecutiveIdentical = 0;

    for (let i = 0; i < targets.length; i++) {
      throwIfAborted(signal);
      requestedSampleCount += 1;

      let actualTime: number;
      try {
        actualTime = await seekVideoTo(video, targets[i], signal);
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

      if (lastActualTime >= 0 && actualTime <= lastActualTime + 0.0015) {
        duplicateFramesSkipped += 1;
        continue;
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const signature = computeFrameLumaSignature(ctx, canvas.width, canvas.height);

      // Deduplicate repeated pictures caused by seeking faster than native FPS.
      // If a scene is genuinely completely static (e.g. empty court), allow periodic samples (>= 45ms)
      // rather than dropping the entire clip, while never claiming higher than ~22Hz precision on static frames.
      if (lastSignature !== null) {
        const diff = compareFrameSignatures(lastSignature, signature);
        const dt = actualTime - lastActualTime;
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

      await onFrame({
        canvas,
        actualTimestampSec: actualTime,
        sampleIndex: uniqueDecodedFrameCount,
        estimatedTotalSamples: targets.length,
      });

      lastActualTime = actualTime;
      lastSignature = signature;
      uniqueDecodedFrameCount += 1;

      await yieldToMainThread();
    }

    return {
      requestedSampleCount,
      uniqueDecodedFrameCount,
      duplicateFramesSkipped,
      extractionMethod: 'seek_dedup',
      timestampPrecision: 'approximate_seek',
      decodingIncomplete,
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export interface FrameExtractionRunners {
  supportsRVFC: boolean;
  runRVFC: (options: FrameExtractionOptions) => Promise<FrameExtractionSummary>;
  runSeekFallback: (options: FrameExtractionOptions) => Promise<FrameExtractionSummary>;
}

/**
 * Orchestrates primary RVFC decoding with optional seek-dedup fallback while strictly guaranteeing
 * that the returned FrameExtractionSummary ALWAYS matches the exact decoding attempt whose
 * observations remain in the caller's tracking buffer.
 *
 * Never pairs Attempt 1's frame counts with Attempt 2's tracking data (or an emptied buffer).
 */
export async function orchestrateFrameExtraction(
  options: FrameExtractionOptions,
  runners: FrameExtractionRunners,
): Promise<FrameExtractionSummary> {
  if (!runners.supportsRVFC) {
    return runners.runSeekFallback(options);
  }

  let rvfcSummary: FrameExtractionSummary;
  try {
    rvfcSummary = await runners.runRVFC(options);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    await options.onReset?.();
    return runners.runSeekFallback(options);
  }

  if (rvfcSummary.uniqueDecodedFrameCount >= 4 && !rvfcSummary.decodingIncomplete) {
    return rvfcSummary;
  }

  if (options.signal?.aborted) {
    return rvfcSummary;
  }

  // Attempt 2: reset active buffer & tracker before retrying with seek-dedup fallback
  await options.onReset?.();

  try {
    const seekSummary = await runners.runSeekFallback(options);
    if (seekSummary.uniqueDecodedFrameCount > rvfcSummary.uniqueDecodedFrameCount) {
      return seekSummary;
    }

    // Fallback produced fewer or equal frames: only return Attempt 1's summary if the caller
    // atomically restored Attempt 1's tracking observations. Otherwise return Attempt 2's summary
    // so counts and observations stay strictly paired.
    const restored = Boolean(await options.onRestorePreviousAttempt?.());
    return restored ? rvfcSummary : seekSummary;
  } catch (fallbackErr) {
    if (fallbackErr instanceof DOMException && fallbackErr.name === 'AbortError') {
      throw fallbackErr;
    }

    // Fallback threw (0 usable frames decoded in Attempt 2). Only return Attempt 1's incomplete
    // summary if Attempt 1 had frames AND the caller atomically restored Attempt 1's observations.
    if (rvfcSummary.uniqueDecodedFrameCount > 0) {
      const restored = Boolean(await options.onRestorePreviousAttempt?.());
      if (restored) {
        return rvfcSummary;
      }
    }
    throw fallbackErr;
  }
}

/**
 * Decodes genuine video frames across `[trimWindow.startSec, trimWindow.endSec]`.
 *
 * Strategy:
 * 1. Prefer `requestVideoFrameCallback` sequential decoding for genuine source-frame
 *    presentation timestamps (`metadata.mediaTime`) without oversampling duplicate seeks.
 * 2. If `requestVideoFrameCallback` is unsupported, fails, or yields incomplete coverage,
 *    call `onReset()` (to reset the pose tracker and observations cleanly) and fall back
 *    to pixel-deduplicated seeking (`approximate_seek`), ensuring frame counts and tracking
 *    observations always come from the exact same attempt.
 */
export async function extractVideoFrames(
  options: FrameExtractionOptions,
): Promise<FrameExtractionSummary> {
  const probe = document.createElement('video') as VideoWithRVFC;
  const supportsRVFC = typeof probe.requestVideoFrameCallback === 'function';

  return orchestrateFrameExtraction(options, {
    supportsRVFC,
    runRVFC: extractFramesViaRVFC,
    runSeekFallback: extractFramesViaSeekDedup,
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
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  const canvas = document.createElement('canvas');

  try {
    await waitForLoadedData(video);
    const safeT = Math.max(0, Math.min(timestampSec, Math.max(0, video.duration - 0.02)));
    await seekVideoTo(video, safeT);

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

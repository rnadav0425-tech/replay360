import type { TrimWindow } from '../types/analysis';

export interface ExtractedFrameCallbackPayload {
  canvas: HTMLCanvasElement;
  actualTimestampSec: number;
  sampleIndex: number;
  estimatedTotalSamples: number;
}

export interface FrameExtractionOptions {
  objectUrl: string;
  trimWindow: TrimWindow;
  maxAnalysisWidth?: number;
  maxFrames?: number;
  signal?: AbortSignal;
  onReset?: () => void;
  onFrame: (payload: ExtractedFrameCallbackPayload) => void | Promise<void>;
}

const DEFAULT_MAX_WIDTH = 720;
const DEFAULT_MAX_FRAMES = 220;

interface VideoFrameCallbackMetadata {
  mediaTime: number;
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
      resolve(video.currentTime);
    }, 3500);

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
 * Sequential forward playback extractor using `requestVideoFrameCallback` (with rAF fallback).
 * Avoids random demuxer seeks so videos with sparse keyframes or tricky MP4 seek tables still
 * decode cleanly with genuine presentation timestamps (`metadata.mediaTime`).
 */
async function extractFramesSequentially(
  options: FrameExtractionOptions,
): Promise<void> {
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

  try {
    await waitForLoadedData(video, signal);
    throwIfAborted(signal);

    const maxSafeEnd = Math.max(0.05, video.duration - 0.02);
    const safeStart = Math.max(0, Math.min(trimWindow.startSec, maxSafeEnd - 0.05));
    const safeEnd = Math.max(safeStart + 0.05, Math.min(trimWindow.endSec, maxSafeEnd));
    const clipDuration = safeEnd - safeStart;

    const desiredCount = Math.min(maxFrames, Math.max(20, Math.round(clipDuration * 35)));
    const minEmitIntervalSec = Math.max(1 / 60, clipDuration / desiredCount);

    const scale = video.videoWidth > maxAnalysisWidth ? maxAnalysisWidth / video.videoWidth : 1;
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for frame extraction.');
    }

    // Only seek once if the user trimmed past the start of the video
    if (safeStart > 0.08) {
      try {
        await seekVideoTo(video, safeStart, signal);
      } catch {
        // If even initial seek is unsupported by the demuxer, play cleanly from 0 and skip until safeStart
        video.src = objectUrl;
        await waitForLoadedData(video, signal);
      }
    }

    let lastEmittedTime = -1;
    let emittedCount = 0;

    // Emit initial frame if we are already inside [safeStart, safeEnd]
    if (video.currentTime >= safeStart - 0.01 && video.currentTime <= safeEnd + 0.01 && video.readyState >= 2) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      await onFrame({
        canvas,
        actualTimestampSec: video.currentTime,
        sampleIndex: emittedCount,
        estimatedTotalSamples: desiredCount,
      });
      lastEmittedTime = video.currentTime;
      emittedCount += 1;
      await yieldToMainThread();
    }

    const waitNextFrame = (): Promise<{ ended: boolean; mediaTime: number }> =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Analysis cancelled by user.', 'AbortError'));
          return;
        }
        if (video.ended || video.currentTime >= safeEnd - 0.005) {
          resolve({ ended: true, mediaTime: video.currentTime });
          return;
        }

        let settled = false;
        let rvfcId: number | null = null;
        let rafId: number | null = null;

        const cleanup = () => {
          video.removeEventListener('ended', onEnded);
          video.removeEventListener('error', onError);
          signal?.removeEventListener('abort', onAbort);
          window.clearTimeout(stallTimer);
          if (rvfcId !== null && video.cancelVideoFrameCallback) {
            video.cancelVideoFrameCallback(rvfcId);
          }
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
          }
        };

        const onEnded = () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ ended: true, mediaTime: video.currentTime });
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
          resolve({ ended: true, mediaTime: video.currentTime });
        }, 4000);

        video.addEventListener('ended', onEnded, { once: true });
        video.addEventListener('error', onError, { once: true });
        signal?.addEventListener('abort', onAbort, { once: true });

        if (typeof video.requestVideoFrameCallback === 'function') {
          rvfcId = video.requestVideoFrameCallback((_now, metadata) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({ ended: false, mediaTime: metadata.mediaTime });
          });
        } else {
          const checkAdvance = () => {
            if (settled) return;
            if (video.ended || video.currentTime > lastEmittedTime + 0.005) {
              settled = true;
              cleanup();
              resolve({ ended: video.ended, mediaTime: video.currentTime });
              return;
            }
            rafId = window.requestAnimationFrame(checkAdvance);
          };
          rafId = window.requestAnimationFrame(checkAdvance);
        }
      });

    video.playbackRate = 1;

    while (emittedCount < maxFrames) {
      throwIfAborted(signal);
      try {
        await video.play();
      } catch {
        break;
      }

      const next = await waitNextFrame();
      video.pause();
      throwIfAborted(signal);

      if (next.ended && next.mediaTime <= lastEmittedTime + 0.0015) {
        break;
      }

      if (next.mediaTime > safeEnd + 0.02) {
        break;
      }

      if (
        next.mediaTime >= safeStart - 0.005 &&
        (lastEmittedTime < 0 || next.mediaTime - lastEmittedTime >= minEmitIntervalSec * 0.75)
      ) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        await onFrame({
          canvas,
          actualTimestampSec: next.mediaTime,
          sampleIndex: emittedCount,
          estimatedTotalSamples: desiredCount,
        });
        lastEmittedTime = next.mediaTime;
        emittedCount += 1;
        await yieldToMainThread();
      }

      if (next.ended || next.mediaTime >= safeEnd - 0.005) {
        break;
      }
    }
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Decodes real frames across `[trimWindow.startSec, trimWindow.endSec]` inside a hidden
 * video element, capturing actual browser presentation timestamps (never assuming constant FPS).
 * Uses fast seeking first and seamlessly falls back to sequential `requestVideoFrameCallback`
 * playback if the video container/demuxer rejects random seeking.
 */
export async function extractVideoFrames(options: FrameExtractionOptions): Promise<void> {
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
  let emittedCount = 0;
  let shouldFallbackToSequential = false;

  try {
    await waitForLoadedData(video, signal);
    throwIfAborted(signal);

    const maxSafeEnd = Math.max(0.05, video.duration - 0.03);
    const safeStart = Math.max(0, Math.min(trimWindow.startSec, maxSafeEnd - 0.05));
    const safeEnd = Math.max(safeStart + 0.05, Math.min(trimWindow.endSec, maxSafeEnd));
    const clipDuration = safeEnd - safeStart;

    const desiredCount = Math.min(maxFrames, Math.max(20, Math.round(clipDuration * 40)));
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

    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for frame extraction.');
    }

    let lastActualTime = -1;

    for (let i = 0; i < targets.length; i++) {
      throwIfAborted(signal);

      let actualTime: number;
      try {
        actualTime = await seekVideoTo(video, targets[i], signal);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        // If demuxer seeking failed before collecting enough frames, retry sequentially via playback
        if (emittedCount < 5) {
          shouldFallbackToSequential = true;
          break;
        }
        // If we already decoded most of the clip and hit an EOF edge error, stop cleanly
        break;
      }

      throwIfAborted(signal);

      if (lastActualTime >= 0 && actualTime <= lastActualTime + 0.0015) {
        continue;
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      await onFrame({
        canvas,
        actualTimestampSec: actualTime,
        sampleIndex: emittedCount,
        estimatedTotalSamples: targets.length,
      });

      lastActualTime = actualTime;
      emittedCount += 1;

      await yieldToMainThread();
    }
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvas.width = 0;
    canvas.height = 0;
  }

  if (shouldFallbackToSequential) {
    options.onReset?.();
    await extractFramesSequentially(options);
  }
}

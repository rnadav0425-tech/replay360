import type { DominantHand, PoseLandmark } from '../types/analysis';
import type {
  ForehandAdjacentFrame,
  ForehandPoseSnapshot,
  ForehandWristSample,
} from '../types/forehand';

function computeCanvasPixelSignature(ctx: CanvasRenderingContext2D, cw: number, ch: number): string {
  const sample = ctx.getImageData(0, 0, cw, ch).data;
  let sig = '';
  const strideX = Math.max(1, Math.floor(cw / 6));
  const strideY = Math.max(1, Math.floor(ch / 4));
  for (let y = 0; y < ch; y += strideY) {
    for (let x = 0; x < cw; x += strideX) {
      const idx = (y * cw + x) * 4;
      sig += `${sample[idx] >> 3},${sample[idx + 1] >> 3},${sample[idx + 2] >> 3};`;
    }
  }
  return sig;
}

export function buildDecodedFrameId(
  sourceKey: string,
  presentationTimeSec: number,
  pixelSig: string,
  approximate = false,
): string {
  // Compact hash of pixel signature so identical decoded frames share one stable frameId
  let h = 2166136261;
  for (let i = 0; i < pixelSig.length; i += 1) {
    h ^= pixelSig.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hashHex = (h >>> 0).toString(16);
  const prefix = approximate ? 'approx' : 'frame';
  return `${prefix}::${sourceKey}::t${presentationTimeSec.toFixed(6)}::${hashHex}`;
}

function seekVideoToExactTarget(video: HTMLVideoElement, targetSec: number): Promise<number> {
  return new Promise<number>((resolve) => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : targetSec;
    const safeTarget = Math.max(0, Math.min(dur, targetSec));
    if (Math.abs(video.currentTime - safeTarget) < 0.0004 && video.readyState >= 2) {
      resolve(Number(video.currentTime.toFixed(6)));
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      const t = Number.isFinite(video.currentTime) ? video.currentTime : safeTarget;
      resolve(Number(t.toFixed(6)));
    };
    const onSeeked = () => {
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => finish());
      } else {
        finish();
      }
    };
    const timer = window.setTimeout(finish, 1200);
    video.addEventListener('seeked', onSeeked, { once: true });
    try {
      video.currentTime = safeTarget;
    } catch {
      finish();
    }
  });
}

export interface NearbyDecodedSequenceResult {
  frames: ForehandAdjacentFrame[];
  /** Median frame step discovered from real presentation timestamps (handles 24/30/60/120/240fps & VFR) */
  estimatedFrameStepSec: number;
  precision: 'exact_decoded' | 'approximate_seek';
}

/**
 * Collects a small bounded sequence of ACTUAL distinct decoded frames in presentation order
 * around `centerTimeSec` without assuming 30 fps!
 * - First attempts a short bounded muted playback pass using `requestVideoFrameCallback` to read
 *   true presentation timestamps (`mediaTime`) across 24, 30, 60, 120, 240 fps, and VFR clips.
 * - Falls back cleanly to adaptive seek probing when rVFC/playback capture is unavailable.
 * - Never pretends a repeated browser frame is a distinct frame; assigns a stable `frameId` to each image.
 */
export async function extractForehandAdjacentFrames(params: {
  videoUrl: string;
  sourceKey?: string;
  centerTimeSec: number;
  startSec: number;
  endSec: number;
  knownStepSec?: number | null;
  countEachSide?: number;
  maxWidth?: number;
  signal?: AbortSignal;
}): Promise<NearbyDecodedSequenceResult> {
  const {
    videoUrl,
    sourceKey = 'local',
    centerTimeSec,
    startSec,
    endSec,
    knownStepSec = null,
    countEachSide = 3,
    maxWidth = 180,
    signal,
  } = params;

  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('error', onErr);
      };
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Could not decode adjacent frames from this video.'));
      };
      if (video.readyState >= 2) {
        resolve();
        return;
      }
      video.addEventListener('loadeddata', onReady, { once: true });
      video.addEventListener('error', onErr, { once: true });
      video.load();
    });

    const vw = Math.max(1, video.videoWidth || 320);
    const vh = Math.max(1, video.videoHeight || 180);
    const scale = Math.min(1, maxWidth / vw);
    const cw = Math.max(24, Math.round(vw * scale));
    const ch = Math.max(24, Math.round(vh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { frames: [], estimatedFrameStepSec: knownStepSec ?? 1 / 30, precision: 'approximate_seek' };
    }

    // Strategy A: Bounded rVFC capture of real decoded frames in presentation order!
    // Works cleanly at 24, 30, 60, 120, 240 fps and VFR because each callback delivers exact `meta.mediaTime`.
    const rvfcCaptured: ForehandAdjacentFrame[] = [];
    if (typeof video.requestVideoFrameCallback === 'function') {
      const halfSpan = knownStepSec && knownStepSec < 0.012 ? 0.08 : 0.14;
      const winStart = Math.max(startSec, centerTimeSec - halfSpan);
      const winEnd = Math.min(endSec, centerTimeSec + halfSpan);
      if (winEnd - winStart >= 0.015) {
        await seekVideoToExactTarget(video, winStart);
        await new Promise<void>((resolve) => {
          let done = false;
          let prevSig: string | null = null;
          let prevTime: number | null = null;
          const maxFrames = 18;
          const finish = () => {
            if (done) return;
            done = true;
            window.clearTimeout(timer);
            try {
              video.pause();
            } catch {
              // ignore
            }
            resolve();
          };
          const timer = window.setTimeout(finish, 950);

          const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
            if (done || signal?.aborted) {
              finish();
              return;
            }
            const t = Number(meta.mediaTime.toFixed(6));
            ctx.drawImage(video, 0, 0, cw, ch);
            const sig = computeCanvasPixelSignature(ctx, cw, ch);
            const sameTime = prevTime !== null && Math.abs(t - prevTime) < 0.0004;
            const samePixels = prevSig !== null && sig === prevSig;
            const isUnique = !(sameTime && samePixels);

            if (isUnique && t >= winStart - 0.002 && t <= winEnd + 0.015) {
              rvfcCaptured.push({
                frameId: buildDecodedFrameId(sourceKey, t, sig, false),
                timestampSec: t,
                isUniqueDecodedFrame: !samePixels,
                dataUrl: canvas.toDataURL('image/jpeg', 0.72),
              });
              prevTime = t;
              prevSig = sig;
            }

            if (t >= winEnd || rvfcCaptured.length >= maxFrames || video.ended) {
              finish();
              return;
            }
            video.requestVideoFrameCallback(onFrame);
          };

          video.playbackRate = 0.5;
          video.requestVideoFrameCallback(onFrame);
          const p = video.play();
          if (p && typeof p.catch === 'function') {
            void p.catch(() => finish());
          }
        });
      }
    }

    // If rVFC captured >= 3 distinct presentation timestamps, select the tightest window centered on `centerTimeSec`
    if (rvfcCaptured.length >= 3) {
      rvfcCaptured.sort((a, b) => a.timestampSec - b.timestampSec);
      const deltas: number[] = [];
      for (let i = 1; i < rvfcCaptured.length; i += 1) {
        const dt = rvfcCaptured[i].timestampSec - rvfcCaptured[i - 1].timestampSec;
        if (dt > 0.001 && dt < 0.2) deltas.push(dt);
      }
      deltas.sort((a, b) => a - b);
      const medianStep =
        deltas.length > 0 ? deltas[Math.floor(deltas.length / 2)] : knownStepSec ?? 1 / 30;

      // Find frame closest to centerTimeSec and return countEachSide neighbors on each side
      let closestIdx = 0;
      let bestDist = Math.abs(rvfcCaptured[0].timestampSec - centerTimeSec);
      for (let i = 1; i < rvfcCaptured.length; i += 1) {
        const d = Math.abs(rvfcCaptured[i].timestampSec - centerTimeSec);
        if (d < bestDist) {
          closestIdx = i;
          bestDist = d;
        }
      }
      const sliceStart = Math.max(0, closestIdx - countEachSide);
      const sliceEnd = Math.min(rvfcCaptured.length, closestIdx + countEachSide + 1);
      return {
        frames: rvfcCaptured.slice(sliceStart, sliceEnd),
        estimatedFrameStepSec: Number(medianStep.toFixed(6)),
        precision: 'exact_decoded',
      };
    }

    // Strategy B: Adaptive seek fallback (uses knownStepSec if discovered, else 1/60s probe deduplicated by pixel+time)
    const probeStep = knownStepSec && knownStepSec > 0.002 ? knownStepSec : 1 / 60;
    const frames: ForehandAdjacentFrame[] = [];
    let prevSig: string | null = null;
    let prevTime: number | null = null;

    for (let offset = -countEachSide; offset <= countEachSide; offset += 1) {
      if (signal?.aborted) break;
      const target = Math.max(startSec, Math.min(endSec, centerTimeSec + offset * probeStep));
      const actualTime = await seekVideoToExactTarget(video, target);
      ctx.drawImage(video, 0, 0, cw, ch);
      const sig = computeCanvasPixelSignature(ctx, cw, ch);
      const sameTime = prevTime !== null && Math.abs(actualTime - prevTime) < 0.0005;
      const samePixels = prevSig !== null && sig === prevSig;
      const isUnique = !(sameTime || samePixels);
      frames.push({
        frameId: buildDecodedFrameId(sourceKey, actualTime, sig, true),
        timestampSec: actualTime,
        isUniqueDecodedFrame: isUnique,
        dataUrl: canvas.toDataURL('image/jpeg', 0.72),
      });
      prevSig = sig;
      prevTime = actualTime;
    }

    return {
      frames,
      estimatedFrameStepSec: Number(probeStep.toFixed(6)),
      precision: 'approximate_seek',
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

function extractWrist(
  lms: PoseLandmark[],
  dominantHand: DominantHand,
  timestampSec: number,
): ForehandWristSample | null {
  const idx = dominantHand === 'right' ? 16 : 15;
  const pt = lms[idx];
  if (!pt || (pt.visibility ?? 0) < 0.45) return null;
  return {
    normX: pt.x,
    normY: pt.y,
    timestampSec,
    visibility: pt.visibility ?? 0,
  };
}

/**
 * Runs lightweight on-device pose estimation on up to 3 frames around the player's marked
 * contact moment (before, at mark, after) using the pooled PoseLandmarker.
 * Captures exact frame identity, hip/shoulder spans (for rear-view guard), and analyzedHand.
 */
export async function detectForehandPoseAtMark(params: {
  videoUrl: string;
  sourceKey?: string;
  markTimeSec: number;
  markFrameId?: string | null;
  startSec: number;
  endSec: number;
  dominantHand: DominantHand;
  signal?: AbortSignal;
}): Promise<ForehandPoseSnapshot> {
  const {
    videoUrl,
    sourceKey = 'local',
    markTimeSec,
    markFrameId = null,
    startSec,
    endSec,
    dominantHand,
    signal,
  } = params;

  const { createPoseEngine, isModelErrorSimulationRequested } = await import('../pose/poseEngine');

  if (isModelErrorSimulationRequested()) {
    return {
      available: false,
      status: 'pose_failed',
      poseTimestampSec: null,
      timeDeltaFromMarkMs: null,
      boundFrameId: null,
      isExactFrameMatch: false,
      analyzedHand: dominantHand,
      hipMidpointNormX: null,
      hipMidpointNormY: null,
      hipSpanNormX: null,
      shoulderSpanNormX: null,
      torsoHeightNorm: null,
      hipVisibility: 0,
      hittingWristBefore: null,
      hittingWristAtMark: null,
      hittingWristAfter: null,
      reasonIfUnavailable: 'Pose model failed to initialize—manual frame review remains available.',
    };
  }

  let engine: Awaited<ReturnType<typeof createPoseEngine>>;
  try {
    engine = await createPoseEngine();
  } catch (err) {
    return {
      available: false,
      status: 'pose_failed',
      poseTimestampSec: null,
      timeDeltaFromMarkMs: null,
      boundFrameId: null,
      isExactFrameMatch: false,
      analyzedHand: dominantHand,
      hipMidpointNormX: null,
      hipMidpointNormY: null,
      hipSpanNormX: null,
      shoulderSpanNormX: null,
      torsoHeightNorm: null,
      hipVisibility: 0,
      hittingWristBefore: null,
      hittingWristAtMark: null,
      hittingWristAfter: null,
      reasonIfUnavailable:
        err instanceof Error
          ? `Pose model unavailable (${err.message})—manual review remains active.`
          : 'Pose model unavailable—manual review remains active.',
    };
  }

  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      const onReady = () => resolve();
      const onErr = () => reject(new Error('Could not decode video for pose check.'));
      if (video.readyState >= 2) {
        resolve();
        return;
      }
      video.addEventListener('loadeddata', onReady, { once: true });
      video.addEventListener('error', onErr, { once: true });
      video.load();
    });

    const vw = Math.max(1, video.videoWidth || 640);
    const vh = Math.max(1, video.videoHeight || 360);
    const scale = Math.min(1, 640 / vw);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(64, Math.round(vw * scale));
    canvas.height = Math.max(64, Math.round(vh * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    const beforeT = Math.max(startSec, markTimeSec - 0.12);
    const afterT = Math.min(endSec, markTimeSec + 0.12);
    const sampleTimes = [beforeT, markTimeSec, afterT];
    const results: Array<{ timeSec: number; lms: PoseLandmark[] | null; frameId: string }> = [];
    let monoMs = Math.max(1, Math.round(performance.now()));

    for (const t of sampleTimes) {
      if (signal?.aborted) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      const actualTime = await seekVideoToExactTarget(video, t);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const sig = computeCanvasPixelSignature(ctx, canvas.width, canvas.height);
      const frameId = buildDecodedFrameId(sourceKey, actualTime, sig, false);
      monoMs += 33;
      const detected = engine.detectFrame(canvas, monoMs);
      const lms = detected.length > 0 ? detected : null;
      results.push({ timeSec: actualTime, lms, frameId });
    }

    const [beforeRes, markRes, afterRes] = results;
    const lms = markRes?.lms ?? null;
    if (!lms || lms.length < 25) {
      return {
        available: false,
        status: 'hip_obscured',
        poseTimestampSec: markRes?.timeSec ?? null,
        timeDeltaFromMarkMs: markRes ? Math.round((markRes.timeSec - markTimeSec) * 1000) : null,
        boundFrameId: markRes?.frameId ?? null,
        isExactFrameMatch: false,
        analyzedHand: dominantHand,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        hipSpanNormX: null,
        shoulderSpanNormX: null,
        torsoHeightNorm: null,
        hipVisibility: 0,
        hittingWristBefore: beforeRes?.lms
          ? extractWrist(beforeRes.lms, dominantHand, beforeRes.timeSec)
          : null,
        hittingWristAtMark: null,
        hittingWristAfter: afterRes?.lms
          ? extractWrist(afterRes.lms, dominantHand, afterRes.timeSec)
          : null,
        reasonIfUnavailable: 'No clear player body was detected on the marked frame.',
      };
    }

    const lHip = lms[23];
    const rHip = lms[24];
    const lSh = lms[11];
    const rSh = lms[12];
    const lVis = lHip?.visibility ?? 0;
    const rVis = rHip?.visibility ?? 0;
    const bestHipVis = Math.max(lVis, rVis);
    const timeDeltaMs = Math.round((markRes.timeSec - markTimeSec) * 1000);
    const isExactMatch =
      Math.abs(timeDeltaMs) <= 10 || (markFrameId !== null && markFrameId === markRes.frameId);

    if (Math.abs(timeDeltaMs) > 45) {
      return {
        available: false,
        status: 'too_far_from_mark',
        poseTimestampSec: markRes.timeSec,
        timeDeltaFromMarkMs: timeDeltaMs,
        boundFrameId: markRes.frameId,
        isExactFrameMatch: false,
        analyzedHand: dominantHand,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        hipSpanNormX: null,
        shoulderSpanNormX: null,
        torsoHeightNorm: null,
        hipVisibility: bestHipVis,
        hittingWristBefore: null,
        hittingWristAtMark: null,
        hittingWristAfter: null,
        reasonIfUnavailable:
          'Decoded pose frame landed too far from your marked frame to place a reliable hip guide.',
      };
    }

    if (bestHipVis < 0.5) {
      return {
        available: false,
        status: 'hip_obscured',
        poseTimestampSec: markRes.timeSec,
        timeDeltaFromMarkMs: timeDeltaMs,
        boundFrameId: markRes.frameId,
        isExactFrameMatch: isExactMatch,
        analyzedHand: dominantHand,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        hipSpanNormX: null,
        shoulderSpanNormX: null,
        torsoHeightNorm: null,
        hipVisibility: bestHipVis,
        hittingWristBefore: beforeRes?.lms
          ? extractWrist(beforeRes.lms, dominantHand, beforeRes.timeSec)
          : null,
        hittingWristAtMark: extractWrist(lms, dominantHand, markRes.timeSec),
        hittingWristAfter: afterRes?.lms
          ? extractWrist(afterRes.lms, dominantHand, afterRes.timeSec)
          : null,
        reasonIfUnavailable: 'Hips were partly hidden on the marked frame, so no hip guide was drawn.',
      };
    }

    const useBothHips = lVis >= 0.45 && rVis >= 0.45;
    const hipX = useBothHips ? (lHip.x + rHip.x) / 2 : lVis >= rVis ? lHip.x : rHip.x;
    const hipY = useBothHips ? (lHip.y + rHip.y) / 2 : lVis >= rVis ? lHip.y : rHip.y;
    const hipSpanNormX = useBothHips ? Math.abs(lHip.x - rHip.x) : null;

    let torsoHeightNorm: number | null = null;
    let shoulderSpanNormX: number | null = null;
    if (lSh && rSh && Math.max(lSh.visibility ?? 0, rSh.visibility ?? 0) >= 0.45) {
      const bothSh = (lSh.visibility ?? 0) >= 0.45 && (rSh.visibility ?? 0) >= 0.45;
      const shY = bothSh
        ? (lSh.y + rSh.y) / 2
        : (lSh.visibility ?? 0) >= (rSh.visibility ?? 0)
          ? lSh.y
          : rSh.y;
      torsoHeightNorm = Math.max(0.08, Math.abs(hipY - shY));
      if (bothSh) {
        shoulderSpanNormX = Math.abs(lSh.x - rSh.x);
      }
    }

    return {
      available: true,
      status: isExactMatch ? 'verified' : 'nearby_estimate',
      poseTimestampSec: markRes.timeSec,
      timeDeltaFromMarkMs: timeDeltaMs,
      boundFrameId: markFrameId ?? markRes.frameId,
      isExactFrameMatch: isExactMatch,
      analyzedHand: dominantHand,
      hipMidpointNormX: hipX,
      hipMidpointNormY: hipY,
      hipSpanNormX,
      shoulderSpanNormX,
      torsoHeightNorm,
      hipVisibility: bestHipVis,
      hittingWristBefore: beforeRes?.lms
        ? extractWrist(beforeRes.lms, dominantHand, beforeRes.timeSec)
        : null,
      hittingWristAtMark: extractWrist(lms, dominantHand, markRes.timeSec),
      hittingWristAfter: afterRes?.lms
        ? extractWrist(afterRes.lms, dominantHand, afterRes.timeSec)
        : null,
      reasonIfUnavailable: null,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      available: false,
      status: 'pose_failed',
      poseTimestampSec: null,
      timeDeltaFromMarkMs: null,
      boundFrameId: null,
      isExactFrameMatch: false,
      analyzedHand: dominantHand,
      hipMidpointNormX: null,
      hipMidpointNormY: null,
      hipSpanNormX: null,
      shoulderSpanNormX: null,
      torsoHeightNorm: null,
      hipVisibility: 0,
      hittingWristBefore: null,
      hittingWristAtMark: null,
      hittingWristAfter: null,
      reasonIfUnavailable: 'Pose check could not read this frame—manual review and comparison still work.',
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

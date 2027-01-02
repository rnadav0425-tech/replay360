import type { DominantHand, PoseLandmark } from '../types/analysis';
import type { ForehandAdjacentFrame, ForehandPoseSnapshot, ForehandWristSample } from '../types/forehand';

/**
 * Extracts a compact strip of adjacent decoded frames around `centerTimeSec`
 * using a single off-screen video decoder, preserving actual presentation times
 * and explicitly flagging when a browser seek returned the same frame twice.
 */
export async function extractForehandAdjacentFrames(params: {
  videoUrl: string;
  centerTimeSec: number;
  startSec: number;
  endSec: number;
  stepSec?: number;
  countEachSide?: number;
  maxWidth?: number;
  signal?: AbortSignal;
}): Promise<ForehandAdjacentFrame[]> {
  const {
    videoUrl,
    centerTimeSec,
    startSec,
    endSec,
    stepSec = 1 / 30,
    countEachSide = 2,
    maxWidth = 180,
    signal,
  } = params;

  const targets: number[] = [];
  for (let offset = -countEachSide; offset <= countEachSide; offset += 1) {
    const t = Math.max(startSec, Math.min(endSec, centerTimeSec + offset * stepSec));
    targets.push(Number(t.toFixed(4)));
  }

  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  const frames: ForehandAdjacentFrame[] = [];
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
    const ctx = canvas.getContext('2d');
    if (!ctx) return frames;

    let prevSig: string | null = null;
    let prevMediaTime: number | null = null;

    for (const target of targets) {
      if (signal?.aborted) break;
      const actualTime = await seekVideoForFrame(video, target);
      ctx.drawImage(video, 0, 0, cw, ch);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      // Lightweight pixel signature across a 6x4 grid to catch duplicate decoded frames
      const sample = ctx.getImageData(0, 0, cw, ch).data;
      let sig = '';
      const strideX = Math.max(1, Math.floor(cw / 6));
      const strideY = Math.max(1, Math.floor(ch / 4));
      for (let y = 0; y < ch; y += strideY) {
        for (let x = 0; x < cw; x += strideX) {
          const idx = (y * cw + x) * 4;
          sig += `${sample[idx] >> 3},${sample[idx + 1] >> 3},`;
        }
      }
      const sameTime = prevMediaTime !== null && Math.abs(actualTime - prevMediaTime) < 0.002;
      const samePixels = prevSig !== null && sig === prevSig;
      const isUniqueDecodedFrame = !(sameTime || samePixels);
      frames.push({
        timestampSec: actualTime,
        isUniqueDecodedFrame,
        dataUrl,
      });
      prevSig = sig;
      prevMediaTime = actualTime;
    }
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  return frames;
}

function seekVideoForFrame(video: HTMLVideoElement, targetSec: number): Promise<number> {
  return new Promise<number>((resolve) => {
    const safeTarget = Math.max(0, Math.min(video.duration || targetSec, targetSec));
    if (Math.abs(video.currentTime - safeTarget) < 0.002 && video.readyState >= 2) {
      resolve(Number(video.currentTime.toFixed(4)));
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      const t = Number.isFinite(video.currentTime) ? video.currentTime : safeTarget;
      resolve(Number(t.toFixed(4)));
    };
    const onSeeked = () => {
      // Allow one paint tick so canvas.drawImage reads the newly decoded frame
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

function extractWrist(
  lms: PoseLandmark[],
  dominantHand: DominantHand,
  timestampSec: number,
): ForehandWristSample | null {
  // MediaPipe Pose: 16 = right wrist, 15 = left wrist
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
 * Never throws: if pose initialization fails or hips are obscured, returns a clean unavailable
 * snapshot so manual frame review & comparison still work seamlessly.
 */
export async function detectForehandPoseAtMark(params: {
  videoUrl: string;
  markTimeSec: number;
  startSec: number;
  endSec: number;
  dominantHand: DominantHand;
  signal?: AbortSignal;
}): Promise<ForehandPoseSnapshot> {
  const { videoUrl, markTimeSec, startSec, endSec, dominantHand, signal } = params;

  const { createPoseEngine, isModelErrorSimulationRequested } = await import('../pose/poseEngine');

  if (isModelErrorSimulationRequested()) {
    return {
      available: false,
      status: 'pose_failed',
      poseTimestampSec: null,
      timeDeltaFromMarkMs: null,
      hipMidpointNormX: null,
      hipMidpointNormY: null,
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
      hipMidpointNormX: null,
      hipMidpointNormY: null,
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
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    const beforeT = Math.max(startSec, markTimeSec - 0.12);
    const afterT = Math.min(endSec, markTimeSec + 0.12);
    const sampleTimes = [beforeT, markTimeSec, afterT];
    const results: Array<{ timeSec: number; lms: PoseLandmark[] | null }> = [];
    let monoMs = Math.max(1, Math.round(performance.now()));

    for (const t of sampleTimes) {
      if (signal?.aborted) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      const actualTime = await seekVideoForFrame(video, t);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      monoMs += 33;
      const detected = engine.detectFrame(canvas, monoMs);
      const lms = detected.length > 0 ? detected : null;
      results.push({ timeSec: actualTime, lms });
    }

    const [beforeRes, markRes, afterRes] = results;
    const lms = markRes?.lms ?? null;
    if (!lms || lms.length < 25) {
      return {
        available: false,
        status: 'hip_obscured',
        poseTimestampSec: markRes?.timeSec ?? null,
        timeDeltaFromMarkMs:
          markRes ? Math.round((markRes.timeSec - markTimeSec) * 1000) : null,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        torsoHeightNorm: null,
        hipVisibility: 0,
        hittingWristBefore: beforeRes?.lms ? extractWrist(beforeRes.lms, dominantHand, beforeRes.timeSec) : null,
        hittingWristAtMark: null,
        hittingWristAfter: afterRes?.lms ? extractWrist(afterRes.lms, dominantHand, afterRes.timeSec) : null,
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

    if (Math.abs(timeDeltaMs) > 85) {
      return {
        available: false,
        status: 'too_far_from_mark',
        poseTimestampSec: markRes.timeSec,
        timeDeltaFromMarkMs: timeDeltaMs,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        torsoHeightNorm: null,
        hipVisibility: bestHipVis,
        hittingWristBefore: null,
        hittingWristAtMark: null,
        hittingWristAfter: null,
        reasonIfUnavailable: 'Decoded pose frame landed too far from your marked frame to place a reliable hip guide.',
      };
    }

    if (bestHipVis < 0.5) {
      return {
        available: false,
        status: 'hip_obscured',
        poseTimestampSec: markRes.timeSec,
        timeDeltaFromMarkMs: timeDeltaMs,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        torsoHeightNorm: null,
        hipVisibility: bestHipVis,
        hittingWristBefore: beforeRes?.lms ? extractWrist(beforeRes.lms, dominantHand, beforeRes.timeSec) : null,
        hittingWristAtMark: extractWrist(lms, dominantHand, markRes.timeSec),
        hittingWristAfter: afterRes?.lms ? extractWrist(afterRes.lms, dominantHand, afterRes.timeSec) : null,
        reasonIfUnavailable: 'Hips were partly hidden on the marked frame, so no hip guide was drawn.',
      };
    }

    // Weight midpoint by visible hip(s) so side-view single-visible-hip frames stay steady
    const useBothHips = lVis >= 0.45 && rVis >= 0.45;
    const hipX = useBothHips ? (lHip.x + rHip.x) / 2 : lVis >= rVis ? lHip.x : rHip.x;
    const hipY = useBothHips ? (lHip.y + rHip.y) / 2 : lVis >= rVis ? lHip.y : rHip.y;

    let torsoHeightNorm: number | null = null;
    if (lSh && rSh && Math.max(lSh.visibility ?? 0, rSh.visibility ?? 0) >= 0.45) {
      const shY =
        (lSh.visibility ?? 0) >= 0.45 && (rSh.visibility ?? 0) >= 0.45
          ? (lSh.y + rSh.y) / 2
          : (lSh.visibility ?? 0) >= (rSh.visibility ?? 0)
            ? lSh.y
            : rSh.y;
      torsoHeightNorm = Math.max(0.08, Math.abs(hipY - shY));
    }

    return {
      available: true,
      status: 'verified',
      poseTimestampSec: markRes.timeSec,
      timeDeltaFromMarkMs: timeDeltaMs,
      hipMidpointNormX: hipX,
      hipMidpointNormY: hipY,
      torsoHeightNorm,
      hipVisibility: bestHipVis,
      hittingWristBefore: beforeRes?.lms ? extractWrist(beforeRes.lms, dominantHand, beforeRes.timeSec) : null,
      hittingWristAtMark: extractWrist(lms, dominantHand, markRes.timeSec),
      hittingWristAfter: afterRes?.lms ? extractWrist(afterRes.lms, dominantHand, afterRes.timeSec) : null,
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
      hipMidpointNormX: null,
      hipMidpointNormY: null,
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

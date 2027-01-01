import { findNearestFrameIndex } from '../analysis/serveTimingDetector';
import {
  computeContainedVideoRect,
  projectNormalizedPoint,
  type Point2D,
} from '../measurements/geometry';
import {
  FULL_POSE_CONNECTIONS,
  getLandmark,
  getTossingArmIndices,
  isLandmarkReliable,
  LANDMARK,
} from '../pose/landmarks';
import type {
  ObservationFocus,
  OverlayVisibility,
  PoseFrameSample,
  ServeTimingAnalysis,
  VideoViewportRect,
} from '../types/analysis';

/**
 * Returns the nearest analyzed pose sample ONLY if its timestamp is tightly synchronized with
 * the video frame currently displayed on screen. Hides body highlights across decoding gaps
 * so a stale skeleton from another part of the serve is never drawn over the current frame.
 */
export function selectSynchronizedFrame(
  frames: ReadonlyArray<PoseFrameSample>,
  currentTimeSec: number,
  medianIntervalMs: number | null,
): { frameIndex: number | null; synchronizedFrame: PoseFrameSample | null } {
  const idx = findNearestFrameIndex(frames, currentTimeSec);
  if (idx === null) {
    return { frameIndex: null, synchronizedFrame: null };
  }
  const candidate = frames[idx] ?? null;
  if (!candidate) {
    return { frameIndex: idx, synchronizedFrame: null };
  }
  const maxStalenessSec = Math.min(0.09, Math.max(0.055, ((medianIntervalMs ?? 40) / 1000) * 1.5));
  const deltaSec = Math.abs(candidate.timestampSec - currentTimeSec);
  return {
    frameIndex: idx,
    synchronizedFrame: deltaSec <= maxStalenessSec ? candidate : null,
  };
}

export interface RenderOverlayParams {
  canvas: HTMLCanvasElement;
  containerWidth: number;
  containerHeight: number;
  videoWidth: number;
  videoHeight: number;
  analysis: ServeTimingAnalysis;
  currentFrame: PoseFrameSample | null;
  focus: ObservationFocus;
  visibility: OverlayVisibility;
}

const COLOR_LIME = '#D4FF2A';
const COLOR_LIME_SOFT = 'rgba(212, 255, 42, 0.20)';
const COLOR_CYAN = '#4CC9F0';
const COLOR_CYAN_SOFT = 'rgba(76, 201, 240, 0.20)';
const COLOR_WHITE = '#F2F5F8';
const COLOR_MUTED = 'rgba(242, 245, 248, 0.36)';

interface OccupiedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: OccupiedRect, b: OccupiedRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function drawSegment(
  ctx: CanvasRenderingContext2D,
  a: Point2D,
  b: Point2D,
  color: string,
  lineWidth: number,
  dashed: boolean = false,
): void {
  ctx.save();
  ctx.beginPath();
  if (dashed) ctx.setLineDash([5, 5]);
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawJointDot(
  ctx: CanvasRenderingContext2D,
  pt: Point2D,
  radius: number,
  fill: string,
  stroke: string = '#090B0D',
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a crisp label pill clamped strictly inside the rendered video rectangle
 * and steered clear of the athlete's face / head region and previously placed labels.
 */
function drawClampedLabelPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  preferredX: number,
  preferredY: number,
  accentColor: string,
  videoRect: VideoViewportRect,
  avoidRects: OccupiedRect[],
): void {
  ctx.save();
  ctx.font = '600 11px "JetBrains Mono", monospace';
  const metrics = ctx.measureText(text);
  const padX = 7;
  const height = 22;
  const width = Math.ceil(metrics.width + padX * 2);
  const margin = 8;

  const minX = videoRect.offsetX + margin;
  const maxX = Math.max(minX, videoRect.offsetX + videoRect.width - width - margin);
  const minY = videoRect.offsetY + margin;
  const maxY = Math.max(minY, videoRect.offsetY + videoRect.height - height - margin);

  const clampPos = (x: number, y: number): OccupiedRect => ({
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y - height / 2)),
    w: width,
    h: height,
  });

  // Try preferred spot, then flip left/right or nudge up/down to avoid face & overlaps
  const candidates: OccupiedRect[] = [
    clampPos(preferredX, preferredY),
    clampPos(preferredX - width - 24, preferredY),
    clampPos(preferredX, preferredY - 28),
    clampPos(preferredX, preferredY + 28),
    clampPos(preferredX - width - 24, preferredY + 28),
  ];

  let chosen = candidates[0];
  for (const cand of candidates) {
    if (!avoidRects.some((r) => rectsOverlap(cand, r))) {
      chosen = cand;
      break;
    }
  }
  avoidRects.push(chosen);

  ctx.fillStyle = 'rgba(9, 11, 13, 0.88)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(chosen.x, chosen.y, chosen.w, chosen.h, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accentColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, chosen.x + padX, chosen.y + chosen.h / 2 + 0.5);
  ctx.restore();
}

function drawKneeAngleArc(
  ctx: CanvasRenderingContext2D,
  hip: Point2D,
  knee: Point2D,
  ankle: Point2D,
  angleDeg: number,
  color: string,
  fillSoft: string,
  videoRect: VideoViewportRect,
  avoidRects: OccupiedRect[],
): void {
  const a1 = Math.atan2(hip.y - knee.y, hip.x - knee.x);
  const a2 = Math.atan2(ankle.y - knee.y, ankle.x - knee.x);
  let diff = a2 - a1;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const radius = 22;
  const anticlockwise = diff < 0;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(knee.x, knee.y);
  ctx.arc(knee.x, knee.y, radius, a1, a2, anticlockwise);
  ctx.closePath();
  ctx.fillStyle = fillSoft;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(knee.x, knee.y, radius, a1, a2, anticlockwise);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.75;
  ctx.stroke();
  ctx.restore();

  const midAngle = a1 + diff * 0.5;
  const labelX = knee.x + Math.cos(midAngle) * (radius + 14);
  const labelY = knee.y + Math.sin(midAngle) * (radius + 14);
  drawClampedLabelPill(
    ctx,
    `KNEE ${Math.round(angleDeg)}°`,
    labelX,
    labelY,
    color,
    videoRect,
    avoidRects,
  );
}

/**
 * Renders crisp, minimal, context-aware biomechanical annotations strictly aligned
 * to the video's contained pixel rectangle. Keeps labels clear of the player's face
 * and clamped inside the video frame on portrait, landscape, resized, or zoomed views.
 */
export function renderAnalysisOverlay(params: RenderOverlayParams): void {
  const {
    canvas,
    containerWidth,
    containerHeight,
    videoWidth,
    videoHeight,
    analysis,
    currentFrame,
    focus,
    visibility,
  } = params;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.max(1, Math.round(containerWidth * dpr));
  const targetH = Math.max(1, Math.round(containerHeight * dpr));

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, containerWidth, containerHeight);

  if (!visibility.masterVisible || !currentFrame || !currentFrame.hasPose) {
    ctx.restore();
    return;
  }

  const videoRect = computeContainedVideoRect(
    containerWidth,
    containerHeight,
    videoWidth,
    videoHeight,
  );
  if (videoRect.width <= 0 || videoRect.height <= 0) {
    ctx.restore();
    return;
  }

  const project = (pt: Point2D) => projectNormalizedPoint(pt, videoRect);
  const tossArm = getTossingArmIndices(analysis.dominantHand);

  // Build face-protection zone around NOSE so labels never cover the athlete's head/face
  const avoidRects: OccupiedRect[] = [];
  const nose = getLandmark(currentFrame.landmarks, LANDMARK.NOSE);
  if (isLandmarkReliable(nose, 0.35)) {
    const pNose = project(nose);
    const faceR = Math.max(26, Math.min(48, videoRect.height * 0.085));
    avoidRects.push({
      x: pNose.x - faceR,
      y: pNose.y - faceR,
      w: faceR * 2,
      h: faceR * 2,
    });
  }

  const showTossLayer = focus === 'toss_peak' || focus === 'timing';
  const showLegLayer = focus === 'leg_extension' || focus === 'timing';

  // 1. Optional subtle full-pose skeleton (OFF by default; user opt-in in Details)
  if (visibility.showFullPoseDebug) {
    for (const [aIdx, bIdx] of FULL_POSE_CONNECTIONS) {
      const a = getLandmark(currentFrame.landmarks, aIdx);
      const b = getLandmark(currentFrame.landmarks, bIdx);
      if (isLandmarkReliable(a) && isLandmarkReliable(b)) {
        drawSegment(ctx, project(a), project(b), 'rgba(242, 245, 248, 0.25)', 1.4);
      }
    }
  }

  // 2. Reference lines (strictly clamped inside videoRect)
  if (visibility.showReferenceLines) {
    if (
      showTossLayer &&
      analysis.tossWristPeak.detected &&
      analysis.tossWristPeak.frameIndex !== null
    ) {
      const peakFrame = analysis.frames[analysis.tossWristPeak.frameIndex];
      const peakWrist = peakFrame ? getLandmark(peakFrame.landmarks, tossArm.wrist) : null;
      if (isLandmarkReliable(peakWrist)) {
        const peakPt = project(peakWrist);
        drawSegment(
          ctx,
          { x: videoRect.offsetX + 10, y: peakPt.y },
          { x: videoRect.offsetX + videoRect.width - 10, y: peakPt.y },
          'rgba(212, 255, 42, 0.34)',
          1,
          true,
        );
        drawClampedLabelPill(
          ctx,
          `TOSS WRIST · ${analysis.tossWristPeak.timestampSec?.toFixed(2)}s`,
          videoRect.offsetX + 12,
          peakPt.y - 16,
          COLOR_LIME,
          videoRect,
          avoidRects,
        );
      }
    }

    if (
      showLegLayer &&
      analysis.legExtensionOnset.detected &&
      analysis.legExtensionOnset.frameIndex !== null
    ) {
      const onsetFrame = analysis.frames[analysis.legExtensionOnset.frameIndex];
      if (onsetFrame && onsetFrame.hipMidY !== null) {
        const hipY = videoRect.offsetY + onsetFrame.hipMidY * videoRect.height;
        drawSegment(
          ctx,
          { x: videoRect.offsetX + 10, y: hipY },
          { x: videoRect.offsetX + videoRect.width - 10, y: hipY },
          'rgba(76, 201, 240, 0.30)',
          1,
          true,
        );
        drawClampedLabelPill(
          ctx,
          `KNEES STRAIGHTEN · ${analysis.legExtensionOnset.timestampSec?.toFixed(2)}s`,
          videoRect.offsetX + 12,
          hipY + 16,
          COLOR_CYAN,
          videoRect,
          avoidRects,
        );
      }
    }
  }

  // 3. Wrist trajectory trail (breaks cleanly across occlusion gaps!)
  if (showTossLayer && visibility.showWristTrajectory) {
    let activeTrail: Point2D[] = [];
    let prevTime = -1;

    const flushTrail = () => {
      if (activeTrail.length >= 2) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(activeTrail[0].x, activeTrail[0].y);
        for (let k = 1; k < activeTrail.length; k++) {
          ctx.lineTo(activeTrail[k].x, activeTrail[k].y);
        }
        ctx.strokeStyle = 'rgba(212, 255, 42, 0.50)';
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }
      activeTrail = [];
    };

    for (let i = 0; i <= currentFrame.frameIndex; i++) {
      const f = analysis.frames[i];
      if (!f?.hasPose) {
        flushTrail();
        continue;
      }
      const w = getLandmark(f.landmarks, tossArm.wrist);
      if (!isLandmarkReliable(w) || (prevTime >= 0 && f.timestampSec - prevTime > 0.16)) {
        flushTrail();
      }
      if (isLandmarkReliable(w)) {
        activeTrail.push(project(w));
        prevTime = f.timestampSec;
      }
    }
    flushTrail();

    if (analysis.tossWristPeak.detected && analysis.tossWristPeak.frameIndex !== null) {
      const peakFrame = analysis.frames[analysis.tossWristPeak.frameIndex];
      const peakWrist = peakFrame ? getLandmark(peakFrame.landmarks, tossArm.wrist) : null;
      if (isLandmarkReliable(peakWrist)) {
        const pt = project(peakWrist);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
        ctx.fillStyle = COLOR_LIME_SOFT;
        ctx.fill();
        ctx.strokeStyle = COLOR_LIME;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 4. Tossing arm chain (shoulder -> elbow -> wrist)
  if (showTossLayer && visibility.showTossingArm) {
    const shoulder = getLandmark(currentFrame.landmarks, tossArm.shoulder);
    const elbow = getLandmark(currentFrame.landmarks, tossArm.elbow);
    const wrist = getLandmark(currentFrame.landmarks, tossArm.wrist);

    if (isLandmarkReliable(shoulder) && isLandmarkReliable(elbow)) {
      drawSegment(ctx, project(shoulder), project(elbow), COLOR_LIME, 2.75);
    }
    if (isLandmarkReliable(elbow) && isLandmarkReliable(wrist)) {
      drawSegment(ctx, project(elbow), project(wrist), COLOR_LIME, 2.75);
    }
    if (isLandmarkReliable(shoulder)) drawJointDot(ctx, project(shoulder), 4.5, COLOR_WHITE);
    if (isLandmarkReliable(elbow)) drawJointDot(ctx, project(elbow), 4.5, COLOR_LIME);
    if (isLandmarkReliable(wrist)) {
      const wp = project(wrist);
      drawJointDot(ctx, wp, 6, COLOR_LIME);
      drawClampedLabelPill(
        ctx,
        'TOSSING WRIST',
        wp.x + 12,
        wp.y,
        COLOR_LIME,
        videoRect,
        avoidRects,
      );
    }
  }

  // 5. Lower-body leg chains + live 2D knee flexion angle arcs
  if (showLegLayer && visibility.showLegAngles) {
    const legs = [
      {
        side: 'left' as const,
        hipIdx: LANDMARK.LEFT_HIP,
        kneeIdx: LANDMARK.LEFT_KNEE,
        ankleIdx: LANDMARK.LEFT_ANKLE,
        angle: currentFrame.leftKneeAngleDeg,
      },
      {
        side: 'right' as const,
        hipIdx: LANDMARK.RIGHT_HIP,
        kneeIdx: LANDMARK.RIGHT_KNEE,
        ankleIdx: LANDMARK.RIGHT_ANKLE,
        angle: currentFrame.rightKneeAngleDeg,
      },
    ];

    const visibleLegs = legs
      .map((leg) => {
        const hip = getLandmark(currentFrame.landmarks, leg.hipIdx);
        const knee = getLandmark(currentFrame.landmarks, leg.kneeIdx);
        const ankle = getLandmark(currentFrame.landmarks, leg.ankleIdx);
        const ok =
          isLandmarkReliable(hip) && isLandmarkReliable(knee) && isLandmarkReliable(ankle);
        const vis = ok ? Math.min(hip.visibility, knee.visibility, ankle.visibility) : 0;
        const matchesSource = analysis.legEvidenceSource === leg.side;
        return { ...leg, hip, knee, ankle, ok, vis, matchesSource };
      })
      .filter((l) => l.ok)
      .sort((a, b) => {
        if (a.matchesSource !== b.matchesSource) return a.matchesSource ? -1 : 1;
        return b.vis - a.vis;
      });

    visibleLegs.forEach((leg, rank) => {
      const pHip = project(leg.hip!);
      const pKnee = project(leg.knee!);
      const pAnkle = project(leg.ankle!);
      const isPrimary = rank === 0;
      const stroke = isPrimary ? COLOR_CYAN : COLOR_MUTED;
      const width = isPrimary ? 2.75 : 1.65;

      drawSegment(ctx, pHip, pKnee, stroke, width);
      drawSegment(ctx, pKnee, pAnkle, stroke, width);
      drawJointDot(ctx, pHip, isPrimary ? 4.5 : 3.5, isPrimary ? COLOR_WHITE : COLOR_MUTED);
      drawJointDot(ctx, pKnee, isPrimary ? 5.5 : 4, stroke);
      drawJointDot(ctx, pAnkle, isPrimary ? 4.5 : 3.5, stroke);

      if (isPrimary && leg.angle !== null) {
        drawKneeAngleArc(
          ctx,
          pHip,
          pKnee,
          pAnkle,
          leg.angle,
          COLOR_CYAN,
          COLOR_CYAN_SOFT,
          videoRect,
          avoidRects,
        );
      }
    });
  }

  ctx.restore();
}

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
} from '../types/analysis';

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
const COLOR_LIME_SOFT = 'rgba(212, 255, 42, 0.22)';
const COLOR_CYAN = '#4CC9F0';
const COLOR_CYAN_SOFT = 'rgba(76, 201, 240, 0.22)';
const COLOR_WHITE = '#F2F5F8';
const COLOR_MUTED = 'rgba(242, 245, 248, 0.45)';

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

function drawLabelPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  accentColor: string,
): void {
  ctx.save();
  ctx.font = '600 11px "JetBrains Mono", monospace';
  const metrics = ctx.measureText(text);
  const padX = 7;
  const height = 20;
  const width = metrics.width + padX * 2;

  const boxX = x;
  const boxY = y - height / 2;

  ctx.fillStyle = 'rgba(9, 11, 13, 0.86)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, width, height, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accentColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, boxX + padX, y + 0.5);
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
): void {
  const a1 = Math.atan2(hip.y - knee.y, hip.x - knee.x);
  const a2 = Math.atan2(ankle.y - knee.y, ankle.x - knee.x);
  let diff = a2 - a1;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const radius = 24;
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
  const labelX = knee.x + Math.cos(midAngle) * (radius + 12);
  const labelY = knee.y + Math.sin(midAngle) * (radius + 12);
  drawLabelPill(ctx, `${Math.round(angleDeg)}°`, labelX, labelY, color);
}

/**
 * Renders crisp, minimal, context-aware biomechanical annotations strictly aligned
 * to the video's contained pixel rectangle. Only renders what is relevant to the
 * selected observation and active user toggles.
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

  const showTossLayer = focus === 'toss_peak' || focus === 'timing';
  const showLegLayer = focus === 'leg_extension' || focus === 'timing';

  // 1. Optional subtle full-pose skeleton (OFF by default; user opt-in for verification)
  if (visibility.showFullPoseDebug) {
    for (const [aIdx, bIdx] of FULL_POSE_CONNECTIONS) {
      const a = getLandmark(currentFrame.landmarks, aIdx);
      const b = getLandmark(currentFrame.landmarks, bIdx);
      if (isLandmarkReliable(a) && isLandmarkReliable(b)) {
        drawSegment(ctx, project(a), project(b), 'rgba(242, 245, 248, 0.28)', 1.5);
      }
    }
  }

  // 2. Reference lines (peak wrist elevation & flexion trough hip height)
  if (visibility.showReferenceLines) {
    if (showTossLayer && analysis.tossWristPeak.detected && analysis.tossWristPeak.frameIndex !== null) {
      const peakFrame = analysis.frames[analysis.tossWristPeak.frameIndex];
      const peakWrist = peakFrame ? getLandmark(peakFrame.landmarks, tossArm.wrist) : null;
      if (isLandmarkReliable(peakWrist)) {
        const peakPt = project(peakWrist);
        drawSegment(
          ctx,
          { x: videoRect.offsetX + 12, y: peakPt.y },
          { x: videoRect.offsetX + videoRect.width - 12, y: peakPt.y },
          'rgba(212, 255, 42, 0.35)',
          1,
          true,
        );
        drawLabelPill(
          ctx,
          `TOSS WRIST PEAK · ${analysis.tossWristPeak.timestampSec?.toFixed(2)}s`,
          videoRect.offsetX + 14,
          Math.max(videoRect.offsetY + 18, peakPt.y - 14),
          COLOR_LIME,
        );
      }
    }

    if (showLegLayer && analysis.legExtensionOnset.detected && analysis.legExtensionOnset.frameIndex !== null) {
      const onsetFrame = analysis.frames[analysis.legExtensionOnset.frameIndex];
      if (onsetFrame && onsetFrame.hipMidY !== null) {
        const hipY = videoRect.offsetY + onsetFrame.hipMidY * videoRect.height;
        drawSegment(
          ctx,
          { x: videoRect.offsetX + 12, y: hipY },
          { x: videoRect.offsetX + videoRect.width - 12, y: hipY },
          'rgba(76, 201, 240, 0.32)',
          1,
          true,
        );
        drawLabelPill(
          ctx,
          `LEG EXTENSION ONSET · ${analysis.legExtensionOnset.timestampSec?.toFixed(2)}s`,
          videoRect.offsetX + 14,
          Math.min(videoRect.offsetY + videoRect.height - 18, hipY + 14),
          COLOR_CYAN,
        );
      }
    }
  }

  // 3. Wrist trajectory trail up to current frame
  if (showTossLayer && visibility.showWristTrajectory) {
    const trailPts: Point2D[] = [];
    for (let i = 0; i <= currentFrame.frameIndex; i++) {
      const f = analysis.frames[i];
      if (!f?.hasPose) continue;
      const w = getLandmark(f.landmarks, tossArm.wrist);
      if (isLandmarkReliable(w)) {
        trailPts.push(project(w));
      }
    }

    if (trailPts.length >= 2) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(trailPts[0].x, trailPts[0].y);
      for (let i = 1; i < trailPts.length; i++) {
        ctx.lineTo(trailPts[i].x, trailPts[i].y);
      }
      ctx.strokeStyle = 'rgba(212, 255, 42, 0.52)';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Highlight exact peak coordinate on the trail if detected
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
      if (currentFrame.tossingWristElevation !== null) {
        drawLabelPill(
          ctx,
          `WRIST ${(currentFrame.tossingWristElevation * 100).toFixed(0)}%`,
          Math.min(videoRect.offsetX + videoRect.width - 96, wp.x + 12),
          wp.y,
          COLOR_LIME,
        );
      }
    }
  }

  // 5. Lower-body leg chains + live 2D knee flexion angle arcs
  if (showLegLayer && visibility.showLegAngles) {
    const legs = [
      {
        hipIdx: LANDMARK.LEFT_HIP,
        kneeIdx: LANDMARK.LEFT_KNEE,
        ankleIdx: LANDMARK.LEFT_ANKLE,
        angle: currentFrame.leftKneeAngleDeg,
      },
      {
        hipIdx: LANDMARK.RIGHT_HIP,
        kneeIdx: LANDMARK.RIGHT_KNEE,
        ankleIdx: LANDMARK.RIGHT_ANKLE,
        angle: currentFrame.rightKneeAngleDeg,
      },
    ];

    // Pick primary visible leg to label cleanly; draw second leg subtly to avoid overlap
    const visibleLegs = legs
      .map((leg) => {
        const hip = getLandmark(currentFrame.landmarks, leg.hipIdx);
        const knee = getLandmark(currentFrame.landmarks, leg.kneeIdx);
        const ankle = getLandmark(currentFrame.landmarks, leg.ankleIdx);
        const ok =
          isLandmarkReliable(hip) && isLandmarkReliable(knee) && isLandmarkReliable(ankle);
        const vis = ok ? Math.min(hip.visibility, knee.visibility, ankle.visibility) : 0;
        return { ...leg, hip, knee, ankle, ok, vis };
      })
      .filter((l) => l.ok)
      .sort((a, b) => b.vis - a.vis);

    visibleLegs.forEach((leg, rank) => {
      const pHip = project(leg.hip!);
      const pKnee = project(leg.knee!);
      const pAnkle = project(leg.ankle!);
      const isPrimary = rank === 0;
      const stroke = isPrimary ? COLOR_CYAN : COLOR_MUTED;
      const width = isPrimary ? 2.75 : 1.75;

      drawSegment(ctx, pHip, pKnee, stroke, width);
      drawSegment(ctx, pKnee, pAnkle, stroke, width);
      drawJointDot(ctx, pHip, isPrimary ? 4.5 : 3.5, isPrimary ? COLOR_WHITE : COLOR_MUTED);
      drawJointDot(ctx, pKnee, isPrimary ? 5.5 : 4, stroke);
      drawJointDot(ctx, pAnkle, isPrimary ? 4.5 : 3.5, stroke);

      if (isPrimary && leg.angle !== null) {
        drawKneeAngleArc(ctx, pHip, pKnee, pAnkle, leg.angle, COLOR_CYAN, COLOR_CYAN_SOFT);
      }
    });
  }

  ctx.restore();
}

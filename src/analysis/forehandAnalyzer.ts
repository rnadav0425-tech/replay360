import type {
  DominantHand,
  VideoMetadata,
} from '../types/analysis';
import type {
  ForehandBallPoint,
  ForehandContactMark,
  ForehandContactMarkKind,
  ForehandPoseSnapshot,
  ForehandSwingAttempt,
  HittingDirection,
} from '../types/forehand';
import { isRealTimeTimingAllowed } from './recordingSpeedPolicy';

export type ForehandBallPositionClass =
  | 'ahead_of_hip'
  | 'close_to_hip'
  | 'behind_hip'
  | 'unavailable';

export interface ForehandSingleAssessment {
  positionClass: ForehandBallPositionClass;
  /** Scale-free signed horizontal offset in normalized frame width (+ = ahead, - = behind) */
  signedImageOffsetNorm: number | null;
  /**
   * Upright-image-consistent spacing: (horizontal pixel offset) / (visible torso pixel height).
   * Equal across portrait & landscape encodings of the same physical framing!
   * ALWAYS null if torsoHeightNorm is unavailable (never assumes a default torso height).
   */
  torsoRelativeOffset: number | null;
  /** True when the displayed hip guide came from a nearby frame rather than the exact marked frame */
  hipGuideIsNearbyEstimate: boolean;
  /** True when hip/shoulder span indicates the camera is mostly behind/in front rather than side-view */
  isLikelyRearOrFrontView: boolean;
  headline: string;
  observation: string;
  handPathObservation: string | null;
  nextPracticeQuestion: string;
  whyDetails: string[];
  /** Explicit provenance breakdown separating player inputs from pose-model outputs */
  provenanceItems: Array<{ label: string; source: 'Marked by you' | 'Pose model' | 'Unavailable' }>;
  canShowHipGuide: boolean;
  canShowBallDot: boolean;
}

export interface ForehandSyncCheckpointTarget {
  phase: 'before' | 'at_mark' | 'after';
  label: string;
  timeASec: number | null;
  timeBSec: number | null;
  availableA: boolean;
  availableB: boolean;
  sharedRealTimeAllowed: boolean;
  offsetNote: string;
}

export interface ForehandComparisonAssessment {
  isSameDeliveryWarning: boolean;
  sameDeliveryMessage: string | null;
  needsCameraViewConfirmation: boolean;
  comparableSpacing: boolean;
  /** Direction of clear difference when comparableSpacing is true */
  spacingRelation: 'ref_farther_forward' | 'attempt_farther_forward' | 'similar' | 'unavailable';
  headline: string;
  observation: string;
  nextPracticeQuestion: string;
  outcomeNote: string | null;
  whyDetails: string[];
  checkpoints: ForehandSyncCheckpointTarget[];
  sharedRealTimeAllowed: boolean;
}

/**
 * Returns the upright display aspect ratio (width / height) of the source video.
 * Always derived from the video's decoded upright dimensions so portrait (720x1280)
 * and landscape (1280x720) frames convert horizontal & vertical fractions into consistent units.
 */
export function getUprightVideoAspect(video: Pick<VideoMetadata, 'width' | 'height' | 'aspectRatio'>): number {
  if (
    Number.isFinite(video.width) &&
    Number.isFinite(video.height) &&
    video.width > 0 &&
    video.height > 0
  ) {
    return video.width / video.height;
  }
  if (Number.isFinite(video.aspectRatio) && video.aspectRatio > 0) {
    return video.aspectRatio;
  }
  return 16 / 9;
}

/**
 * Maps a pointer/touch coordinate in a displayed container (using object-fit: contain)
 * back into normalized [0..1] coordinates relative to the original video frame,
 * accounting for letterboxing, zoom, pan, and horizontal mirroring.
 */
export function mapClientPointToVideoNorm(params: {
  clientX: number;
  clientY: number;
  containerRect: { left: number; top: number; width: number; height: number };
  videoAspect: number;
  isMirrored?: boolean;
  zoom?: number;
  panX?: number;
  panY?: number;
}): { normX: number; normY: number; insideVideo: boolean } {
  const {
    clientX,
    clientY,
    containerRect,
    videoAspect,
    isMirrored = false,
    zoom = 1,
    panX = 0,
    panY = 0,
  } = params;

  const safeW = Math.max(1, containerRect.width);
  const safeH = Math.max(1, containerRect.height);
  const safeAspect = Number.isFinite(videoAspect) && videoAspect > 0 ? videoAspect : 16 / 9;

  // Invert zoom/pan around container center
  const localX = clientX - containerRect.left;
  const localY = clientY - containerRect.top;
  const cx = safeW / 2;
  const cy = safeH / 2;
  const unzoomedX = (localX - cx - panX) / Math.max(0.25, zoom) + cx;
  const unzoomedY = (localY - cy - panY) / Math.max(0.25, zoom) + cy;

  const containerAspect = safeW / safeH;
  let drawW = safeW;
  let drawH = safeH;
  let offsetX = 0;
  let offsetY = 0;
  if (safeAspect > containerAspect) {
    drawH = safeW / safeAspect;
    offsetY = (safeH - drawH) / 2;
  } else {
    drawW = safeH * safeAspect;
    offsetX = (safeW - drawW) / 2;
  }

  const rawNormX = (unzoomedX - offsetX) / Math.max(1, drawW);
  const rawNormY = (unzoomedY - offsetY) / Math.max(1, drawH);
  const insideVideo = rawNormX >= 0 && rawNormX <= 1 && rawNormY >= 0 && rawNormY <= 1;

  const clampedX = Math.max(0, Math.min(1, rawNormX));
  const clampedY = Math.max(0, Math.min(1, rawNormY));
  return {
    normX: isMirrored ? 1 - clampedX : clampedX,
    normY: clampedY,
    insideVideo,
  };
}

/**
 * Maps an original-frame normalized [0..1] point into container percentages [0..100]
 * respecting object-fit: contain letterboxing, optional horizontal mirroring, zoom, and pan.
 */
export function mapVideoNormToContainerPct(params: {
  normX: number;
  normY: number;
  videoAspect: number;
  containerAspect: number;
  isMirrored?: boolean;
}): { leftPct: number; topPct: number } {
  const { normX, normY, videoAspect, containerAspect, isMirrored = false } = params;
  const safeVideo = Number.isFinite(videoAspect) && videoAspect > 0 ? videoAspect : 16 / 9;
  const safeContainer =
    Number.isFinite(containerAspect) && containerAspect > 0 ? containerAspect : 16 / 9;

  const displayX = isMirrored ? 1 - normX : normX;
  let drawFracW = 1;
  let drawFracH = 1;
  let padX = 0;
  let padY = 0;
  if (safeVideo > safeContainer) {
    drawFracH = safeContainer / safeVideo;
    padY = (1 - drawFracH) / 2;
  } else {
    drawFracW = safeVideo / safeContainer;
    padX = (1 - drawFracW) / 2;
  }

  return {
    leftPct: Math.max(0, Math.min(100, (padX + displayX * drawFracW) * 100)),
    topPct: Math.max(0, Math.min(100, (padY + normY * drawFracH) * 100)),
  };
}

/**
 * Computes edge-safe magnifier loupe crop & exact crosshair position so tapping near ANY
 * of the 4 video edges still places the crosshair on the exact selected pixel (never offset
 * after source-rect clamping!).
 */
export function computeEdgeSafeLoupeGeometry(params: {
  normX: number;
  normY: number;
  videoWidth: number;
  videoHeight: number;
  loupeSizePx: number;
  zoomFactor?: number;
}): {
  srcX: number;
  srcY: number;
  srcSize: number;
  crosshairX: number;
  crosshairY: number;
} {
  const { normX, normY, videoWidth, videoHeight, loupeSizePx, zoomFactor = 3.2 } = params;
  const vw = Math.max(1, videoWidth);
  const vh = Math.max(1, videoHeight);
  const minDim = Math.min(vw, vh);
  const srcSize = Math.max(36, Math.min(minDim, minDim / Math.max(1.5, zoomFactor)));

  const targetPxX = Math.max(0, Math.min(vw, normX * vw));
  const targetPxY = Math.max(0, Math.min(vh, normY * vh));

  const srcX = Math.max(0, Math.min(vw - srcSize, targetPxX - srcSize / 2));
  const srcY = Math.max(0, Math.min(vh - srcSize, targetPxY - srcSize / 2));

  // Crosshair lands on the EXACT pixel inside the clamped source window!
  const crosshairX = ((targetPxX - srcX) / srcSize) * loupeSizePx;
  const crosshairY = ((targetPxY - srcY) / srcSize) * loupeSizePx;

  return { srcX, srcY, srcSize, crosshairX, crosshairY };
}

/**
 * Returns true ONLY when a ball point is bound to the exact current contact frame.
 * Prevents high-fps (120/240fps) adjacent frames from inheriting a stale manual ball dot!
 */
export function isBallPointBoundToMark(
  ballPoint: ForehandBallPoint | null,
  mark: ForehandContactMark,
): boolean {
  if (!ballPoint || mark.kind === 'cannot_see') return false;
  if (ballPoint.boundFrameId && mark.frameId) {
    return ballPoint.boundFrameId === mark.frameId;
  }
  // Sub-millisecond fallback tolerance (0.5ms) so 1/240s (4.17ms) NEVER silently matches
  return Math.abs(ballPoint.frameTimestampSec - mark.timestampSec) <= 0.0005;
}

/**
 * Updates the contact mark cleanly and binds ball-point invalidation strictly to decoded-frame identity:
 * - Two distinct decoded frames (even 1/240s = 4.17ms apart) NEVER inherit an old ball dot.
 * - Two seek requests that land on the EXACT SAME decoded frame (same frameId) preserve the ball dot.
 */
export function updateForehandContactMark(
  prev: ForehandContactMark,
  update: {
    kind?: ForehandContactMarkKind;
    timestampSec?: number;
    frameId?: string | null;
    intervalEndSec?: number | null;
    intervalEndFrameId?: string | null;
    intervalEndThumbnailDataUrl?: string | null;
    isApproximate?: boolean;
    thumbnailDataUrl?: string | null;
  },
): { mark: ForehandContactMark; ballPointInvalidated: boolean; frameChanged: boolean } {
  const nextKind = update.kind ?? prev.kind;
  const nextTime = update.timestampSec ?? prev.timestampSec;
  const nextFrameId = update.frameId !== undefined ? update.frameId : prev.frameId ?? null;
  const nextEnd =
    nextKind === 'between_frames'
      ? (update.intervalEndSec !== undefined ? update.intervalEndSec : prev.intervalEndSec)
      : null;
  const nextEndFrameId =
    nextKind === 'between_frames'
      ? (update.intervalEndFrameId !== undefined ? update.intervalEndFrameId : prev.intervalEndFrameId ?? null)
      : null;
  const nextEndThumb =
    nextKind === 'between_frames'
      ? (update.intervalEndThumbnailDataUrl !== undefined
          ? update.intervalEndThumbnailDataUrl
          : prev.intervalEndThumbnailDataUrl ?? null)
      : null;

  let sameDecodedImage = false;
  if (prev.frameId && nextFrameId) {
    sameDecodedImage = prev.frameId === nextFrameId;
  } else {
    // Without frameId, require sub-millisecond match (0.5ms) so 1/240s = 4.17ms counts as moved!
    sameDecodedImage = Math.abs(nextTime - prev.timestampSec) <= 0.0005;
  }

  const frameChanged = !sameDecodedImage || nextKind !== prev.kind || nextKind === 'cannot_see';
  const ballPointInvalidated = Boolean(prev.ballPoint && frameChanged);

  return {
    mark: {
      kind: nextKind,
      timestampSec: nextTime,
      frameId: nextFrameId,
      intervalEndSec: nextEnd,
      intervalEndFrameId: nextEndFrameId,
      intervalEndThumbnailDataUrl: nextEndThumb,
      isApproximate:
        update.isApproximate ?? (nextKind === 'between_frames' ? true : prev.isApproximate),
      provenance: 'user_marked',
      ballPoint: frameChanged ? null : prev.ballPoint,
      thumbnailDataUrl:
        update.thumbnailDataUrl !== undefined ? update.thumbnailDataUrl : prev.thumbnailDataUrl,
    },
    ballPointInvalidated,
    frameChanged,
  };
}

/**
 * Sets or clears a player-marked ball point bound strictly to the current contact frame identity.
 */
export function setForehandBallPoint(
  mark: ForehandContactMark,
  point: { normX: number; normY: number } | null,
): ForehandContactMark {
  if (!point || mark.kind === 'cannot_see') {
    return { ...mark, ballPoint: null };
  }
  const ballPoint: ForehandBallPoint = {
    normX: Math.max(0, Math.min(1, point.normX)),
    normY: Math.max(0, Math.min(1, point.normY)),
    frameTimestampSec: mark.timestampSec,
    boundFrameId: mark.frameId ?? null,
  };
  return { ...mark, ballPoint };
}

/**
 * Instant direction or mirror correction — preserves all stored frame coordinates and pose data
 * without re-running any video decoding or pose tracking.
 */
export function updateForehandOrientation(
  swing: ForehandSwingAttempt,
  patch: { hittingDirection?: HittingDirection; isMirrored?: boolean; directionConfirmed?: boolean },
): ForehandSwingAttempt {
  return {
    ...swing,
    hittingDirection: patch.hittingDirection ?? swing.hittingDirection,
    isMirrored: patch.isMirrored ?? swing.isMirrored,
    directionConfirmed: patch.directionConfirmed ?? true,
  };
}

/**
 * Updates dominant hand cleanly and invalidates stale hitting-wrist trajectory samples if the
 * stored pose run belonged to the opposite hand (preventing right-wrist data under a left-handed label!).
 */
export function updateForehandDominantHand(
  swing: ForehandSwingAttempt,
  nextHand: DominantHand,
): { swing: ForehandSwingAttempt; wristCleared: boolean } {
  if (swing.dominantHand === nextHand) {
    return { swing, wristCleared: false };
  }
  const hadWrist = Boolean(
    swing.poseSnapshot.hittingWristBefore ||
      swing.poseSnapshot.hittingWristAtMark ||
      swing.poseSnapshot.hittingWristAfter,
  );
  const nextPose: ForehandPoseSnapshot = {
    ...swing.poseSnapshot,
    analyzedHand: nextHand,
    hittingWristBefore: null,
    hittingWristAtMark: null,
    hittingWristAfter: null,
  };
  return {
    swing: {
      ...swing,
      dominantHand: nextHand,
      poseSnapshot: nextPose,
    },
    wristCleared: hadWrist,
  };
}

function getEffectiveDirectionSign(direction: HittingDirection, isMirrored: boolean): 1 | -1 {
  const screenSign = direction === 'left_to_right' ? 1 : -1;
  return (isMirrored ? -screenSign : screenSign) as 1 | -1;
}

function evaluateHittingHandPath(swing: ForehandSwingAttempt): string | null {
  const { hittingWristBefore, hittingWristAtMark, hittingWristAfter, analyzedHand } =
    swing.poseSnapshot;
  // Never report a wrist path extracted for the opposite dominant hand!
  if (analyzedHand && analyzedHand !== swing.dominantHand) return null;
  if (!hittingWristBefore || !hittingWristAtMark || !hittingWristAfter) return null;
  if (
    hittingWristBefore.visibility < 0.55 ||
    hittingWristAtMark.visibility < 0.55 ||
    hittingWristAfter.visibility < 0.55
  ) {
    return null;
  }
  if (!swing.poseSnapshot.torsoHeightNorm || swing.poseSnapshot.torsoHeightNorm < 0.08) {
    return null;
  }

  const riseBefore = hittingWristBefore.normY - hittingWristAtMark.normY;
  const riseAfter = hittingWristAtMark.normY - hittingWristAfter.normY;
  const totalRise = hittingWristBefore.normY - hittingWristAfter.normY;
  const torso = swing.poseSnapshot.torsoHeightNorm;

  if (totalRise > torso * 0.22 && riseBefore > -0.02 && riseAfter > 0.02) {
    return 'Around your mark, your hitting hand moved upward through the swing in this view (tracks your wrist, not the racket head).';
  }
  if (Math.abs(totalRise) <= torso * 0.12) {
    return 'Around your mark, your hitting hand stayed relatively level in this view (tracks your wrist, not the racket head).';
  }
  return null;
}

function detectLikelyRearOrFrontView(swing: ForehandSwingAttempt, uprightAspect: number): boolean {
  const { hipSpanNormX, shoulderSpanNormX, torsoHeightNorm } = swing.poseSnapshot;
  if (!torsoHeightNorm || torsoHeightNorm < 0.08) return false;
  if (hipSpanNormX == null || shoulderSpanNormX == null) return false;

  const hipWidthOverTorso = (Math.abs(hipSpanNormX) * uprightAspect) / torsoHeightNorm;
  const shoulderWidthOverTorso = (Math.abs(shoulderSpanNormX) * uprightAspect) / torsoHeightNorm;
  // Side-profile hips overlap horizontally; front/rear views show wide hips + wide shoulders
  return hipWidthOverTorso >= 0.48 && shoulderWidthOverTorso >= 0.65;
}

/**
 * Evaluates a single forehand swing in consistent upright image units with strict evidence gates:
 * - Never invents centimeters or assumes a default torso height when landmarks are missing.
 * - Rejects rear/front-facing views before making horizontal ahead/behind claims.
 * - Clearly distinguishes exact-frame hip guides from nearby estimates.
 */
export function evaluateForehandPosition(swing: ForehandSwingAttempt): ForehandSingleAssessment {
  const { contactMark, poseSnapshot } = swing;
  const uprightAspect = getUprightVideoAspect(swing.video);
  const whyDetails: string[] = [];
  const provenanceItems: ForehandSingleAssessment['provenanceItems'] = [];

  const markLabel =
    contactMark.kind === 'cannot_see'
      ? 'Contact frame not visible'
      : contactMark.kind === 'between_frames' && contactMark.intervalEndSec !== null
        ? `Contact range ${contactMark.timestampSec.toFixed(2)}s–${contactMark.intervalEndSec.toFixed(2)}s (Approximate)`
        : `Contact frame ${contactMark.timestampSec.toFixed(2)}s${contactMark.isApproximate ? ' (Approximate)' : ''}`;
  provenanceItems.push({ label: markLabel, source: 'Marked by you' });

  const ballPointValid = isBallPointBoundToMark(contactMark.ballPoint, contactMark);
  if (ballPointValid) {
    provenanceItems.push({ label: 'Ball point bound to marked frame', source: 'Marked by you' });
  } else if (contactMark.kind !== 'cannot_see') {
    provenanceItems.push({ label: 'Ball point not marked on this frame', source: 'Unavailable' });
  }

  const poseBoundExact =
    Boolean(poseSnapshot.boundFrameId && contactMark.frameId)
      ? poseSnapshot.boundFrameId === contactMark.frameId
      : poseSnapshot.isExactFrameMatch ??
        (poseSnapshot.timeDeltaFromMarkMs !== null && Math.abs(poseSnapshot.timeDeltaFromMarkMs) <= 12);

  const poseCloseEnoughForGuide =
    poseSnapshot.available &&
    (poseSnapshot.status === 'verified' || poseSnapshot.status === 'nearby_estimate') &&
    poseSnapshot.hipMidpointNormX !== null &&
    poseSnapshot.hipVisibility >= 0.5 &&
    (poseBoundExact ||
      (poseSnapshot.timeDeltaFromMarkMs !== null && Math.abs(poseSnapshot.timeDeltaFromMarkMs) <= 45));

  const hipGuideIsNearbyEstimate = poseCloseEnoughForGuide && !poseBoundExact;

  if (poseCloseEnoughForGuide) {
    provenanceItems.push({
      label: hipGuideIsNearbyEstimate
        ? `Nearby estimated vertical hip guide (${Math.abs(poseSnapshot.timeDeltaFromMarkMs ?? 0)} ms from mark)`
        : 'Vertical hip-midpoint guide on marked frame',
      source: 'Pose model',
    });
  } else {
    provenanceItems.push({
      label: poseSnapshot.reasonIfUnavailable ?? 'Hip guide unavailable on this frame',
      source: 'Unavailable',
    });
  }

  const handPathObservation = evaluateHittingHandPath(swing);
  const isLikelyRearOrFrontView =
    poseCloseEnoughForGuide && detectLikelyRearOrFrontView(swing, uprightAspect);

  // Case 1: Contact not visible
  if (contactMark.kind === 'cannot_see') {
    whyDetails.push('You marked that contact was not visible in this clip, so no ball dot or spacing estimate is shown.');
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      hipGuideIsNearbyEstimate,
      isLikelyRearOrFrontView,
      headline: 'Slow-motion forehand replay ready (contact not visible).',
      observation:
        'Because contact wasn’t visible in this clip, Replay 360 kept ordinary slow-motion playback without drawing a ball mark.',
      handPathObservation,
      nextPracticeQuestion:
        'Record from a steady side view with room in front of your body so the ball and full swing stay visible.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: poseCloseEnoughForGuide,
      canShowBallDot: false,
    };
  }

  if (contactMark.kind === 'between_frames') {
    whyDetails.push(
      'Impact fell between two recorded frames, so Replay 360 keeps that range as approximate rather than claiming an exact contact frame.',
    );
  }

  // Case 2: Camera appears angled from behind/front rather than side-view
  if (isLikelyRearOrFrontView) {
    whyDetails.push(
      'Both hips and shoulders appear wide across the frame, suggesting a behind-the-baseline or front angle where horizontal image position does not show ahead vs behind your body.',
    );
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      hipGuideIsNearbyEstimate,
      isLikelyRearOrFrontView: true,
      headline: 'Camera looks angled from behind or in front—side view needed for spacing.',
      observation:
        'Ahead-vs-behind spacing requires a side view. Your marked frame is still ready for slow-motion replay and visual comparison.',
      handPathObservation,
      nextPracticeQuestion: 'Move your phone to the side of the baseline on your next recording so contact depth is clearly visible.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: false,
      canShowBallDot: ballPointValid,
    };
  }

  // Case 3: Direction not yet confirmed
  if (!swing.directionConfirmed) {
    whyDetails.push('Confirm which direction you hit on screen before judging ahead vs behind your hip line.');
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      hipGuideIsNearbyEstimate,
      isLikelyRearOrFrontView: false,
      headline: 'Confirm hitting direction to check spacing at your mark.',
      observation:
        'Pick Left → Right or Right → Left next to the video so Replay 360 knows which side is forward.',
      handPathObservation,
      nextPracticeQuestion: 'Confirm hitting direction, then compare another forehand from this same side angle.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: poseCloseEnoughForGuide,
      canShowBallDot: ballPointValid,
    };
  }

  // Case 4: Ball point not tapped on this exact frame
  if (!ballPointValid) {
    whyDetails.push('No ball point was tapped on this exact frame—Replay 360 does not auto-detect the tennis ball.');
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      hipGuideIsNearbyEstimate,
      isLikelyRearOrFrontView: false,
      headline:
        contactMark.kind === 'between_frames'
          ? 'Approximate contact range marked—compare visually or tap the ball.'
          : 'Near-contact frame marked—tap the ball if visible, or compare with another swing.',
      observation: poseCloseEnoughForGuide
        ? 'Your marked frame and vertical hip guide are ready. Tap the ball on this frame if you want a visual spacing check, or jump straight to comparison.'
        : 'Your marked frame is ready for replay and visual comparison. Hip landmarks weren’t clear enough on this frame to draw a body guide.',
      handPathObservation,
      nextPracticeQuestion:
        'From this same side view, compare a second forehand at your mark to see whether your body and racket line up similarly.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: poseCloseEnoughForGuide,
      canShowBallDot: false,
    };
  }

  // Case 5: Hip guide unavailable OR too far from exact marked frame for precise spacing
  if (!poseCloseEnoughForGuide) {
    whyDetails.push(
      poseSnapshot.reasonIfUnavailable ??
        'Hip landmarks were not reliable on your marked frame, so Replay 360 withheld the hip-line spacing check.',
    );
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      hipGuideIsNearbyEstimate: false,
      isLikelyRearOrFrontView: false,
      headline: 'Frame and ball marked—hip guide unavailable on this clip.',
      observation:
        'Your marked frame and ball dot are saved for replay and visual comparison, without a hip-line estimate.',
      handPathObservation: null,
      nextPracticeQuestion:
        'Keep your full side profile in frame on your next clip, or compare two forehands visually at your marks.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: false,
      canShowBallDot: true,
    };
  }

  // Case 6: Verify upright scale reference (NEVER assume a default torso height!)
  const hasVerifiedTorsoScale =
    poseSnapshot.torsoHeightNorm !== null && poseSnapshot.torsoHeightNorm >= 0.08;
  const dirSign = getEffectiveDirectionSign(swing.hittingDirection, swing.isMirrored);
  const signedOffset = (contactMark.ballPoint!.normX - poseSnapshot.hipMidpointNormX!) * dirSign;

  if (!hasVerifiedTorsoScale) {
    whyDetails.push(
      'Shoulder-to-hip torso height could not be verified on this frame, so relative scale measurement is withheld.',
    );
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: signedOffset,
      torsoRelativeOffset: null,
      hipGuideIsNearbyEstimate,
      isLikelyRearOrFrontView: false,
      headline: 'Frame, ball, and hip line marked—body scale not verified for spacing.',
      observation:
        'You can inspect the hip line and ball dot visually, while Replay 360 withholds relative spacing because torso height wasn’t confirmed.',
      handPathObservation: null,
      nextPracticeQuestion: 'Keep your shoulders and hips clearly visible from the side on your next recording.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: true,
      canShowBallDot: true,
    };
  }

  // Upright pixel-consistent spacing: (dx_px) / (torso_px) = (signedOffset * uprightAspect) / torsoHeightNorm
  const torsoRelativeOffset = (signedOffset * uprightAspect) / poseSnapshot.torsoHeightNorm!;
  // If hip guide came from a nearby frame (> 12ms away), warn and withhold a confident directional claim when small
  const minDistinguishableTorsoUnits = hipGuideIsNearbyEstimate ? 0.34 : 0.22;

  whyDetails.push(
    'Converted horizontal ball-to-hip offset and vertical torso height into consistent upright image units along your confirmed hitting direction.',
  );
  whyDetails.push(
    'This is an image-plane visual check in this view only—not real-world centimeters, 3D depth, racket face angle, grip, or spin.',
  );
  if (hipGuideIsNearbyEstimate) {
    whyDetails.push(
      'Note: hip guide came from a nearby pose observation rather than the exact marked frame, so small offsets are treated as uncertain.',
    );
  }

  const approxPrefix =
    contactMark.kind === 'between_frames' ? 'Near the range you marked' : 'At the frame you marked';

  if (torsoRelativeOffset > minDistinguishableTorsoUnits) {
    return {
      positionClass: 'ahead_of_hip',
      signedImageOffsetNorm: signedOffset,
      torsoRelativeOffset,
      hipGuideIsNearbyEstimate,
      isLikelyRearOrFrontView: false,
      headline: `${approxPrefix}, the ball appears ahead of your hip line in this view.`,
      observation: `${approxPrefix}, your marked ball point sits ahead of the vertical hip guide from this view.`,
      handPathObservation,
      nextPracticeQuestion:
        'From this same side view, does your next forehand meet the ball in a similar place to your reference?',
      whyDetails,
      provenanceItems,
      canShowHipGuide: true,
      canShowBallDot: true,
    };
  }

  if (torsoRelativeOffset < -minDistinguishableTorsoUnits) {
    return {
      positionClass: 'behind_hip',
      signedImageOffsetNorm: signedOffset,
      torsoRelativeOffset,
      hipGuideIsNearbyEstimate,
      isLikelyRearOrFrontView: false,
      headline: `${approxPrefix}, the ball appears behind your hip line in this view.`,
      observation: `${approxPrefix}, your marked ball point sits behind the vertical hip guide from this view.`,
      handPathObservation,
      nextPracticeQuestion:
        'Compare a second forehand from this same side angle—especially one that felt clean—to see whether your contact spot shifts.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: true,
      canShowBallDot: true,
    };
  }

  return {
    positionClass: 'close_to_hip',
    signedImageOffsetNorm: signedOffset,
    torsoRelativeOffset,
    hipGuideIsNearbyEstimate,
    isLikelyRearOrFrontView: false,
    headline: `${approxPrefix}, the ball appears close to your hip line in this view.`,
    observation: `${approxPrefix}, the ball point is too close to the hip guide to classify confidently as ahead or behind from this view.`,
    handPathObservation,
    nextPracticeQuestion:
      'Compare another forehand from this same side camera angle to see whether the spacing shifts across swings.',
    whyDetails,
    provenanceItems,
    canShowHipGuide: true,
    canShowBallDot: true,
  };
}

function buildOutcomeNote(
  swingA: ForehandSwingAttempt,
  swingB: ForehandSwingAttempt,
  nameA: string,
  nameB: string,
): string | null {
  const tagA = swingA.resultTag && swingA.resultTag !== 'not_sure' ? swingA.resultTag : null;
  const tagB = swingB.resultTag && swingB.resultTag !== 'not_sure' ? swingB.resultTag : null;
  if (!tagA || !tagB || tagA === tagB) return null;
  const fmt = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  return `You marked ${nameA} as ${fmt(tagA)} and ${nameB} as ${fmt(tagB)}. A missed shot is not proof that contact spacing caused the result.`;
}

function buildSyncCheckpoints(
  swingA: ForehandSwingAttempt,
  swingB: ForehandSwingAttempt,
): { sharedRealTimeAllowed: boolean; checkpoints: ForehandSyncCheckpointTarget[] } {
  const sharedRealTimeAllowed =
    isRealTimeTimingAllowed(swingA.recordingSpeed) &&
    isRealTimeTimingAllowed(swingB.recordingSpeed);

  // Align available lead-in honestly when one clip is trimmed close to its mark
  const availLeadA = Math.max(0, swingA.contactMark.timestampSec - swingA.trimWindow.startSec);
  const availLeadB = Math.max(0, swingB.contactMark.timestampSec - swingB.trimWindow.startSec);
  const availTrailA = Math.max(0, swingA.trimWindow.endSec - swingA.contactMark.timestampSec);
  const availTrailB = Math.max(0, swingB.trimWindow.endSec - swingB.contactMark.timestampSec);
  const beforeOffset = Math.min(0.16, Math.max(0.05, Math.min(availLeadA, availLeadB)));
  const afterOffset = Math.min(0.16, Math.max(0.05, Math.min(availTrailA, availTrailB)));

  const markA = swingA.contactMark.timestampSec;
  const markB = swingB.contactMark.timestampSec;
  const bothHidden =
    swingA.contactMark.kind === 'cannot_see' || swingB.contactMark.kind === 'cannot_see';
  const anyApprox =
    swingA.contactMark.kind === 'between_frames' || swingB.contactMark.kind === 'between_frames';

  const makeTarget = (
    phase: 'before' | 'at_mark' | 'after',
    label: string,
    delta: number,
  ): ForehandSyncCheckpointTarget => {
    if (phase === 'at_mark') {
      return {
        phase,
        label,
        timeASec: markA,
        timeBSec: markB,
        availableA: true,
        availableB: true,
        sharedRealTimeAllowed: sharedRealTimeAllowed && !bothHidden,
        offsetNote: bothHidden
          ? 'Visual replay only (contact not visible in at least one clip)'
          : anyApprox
            ? 'Aligned near your approximate marked contact ranges'
            : 'Aligned on each swing’s marked frame',
      };
    }

    const tA = markA + delta;
    const tB = markB + delta;
    const availA = tA >= swingA.trimWindow.startSec - 0.01 && tA <= swingA.trimWindow.endSec + 0.01;
    const availB = tB >= swingB.trimWindow.startSec - 0.01 && tB <= swingB.trimWindow.endSec + 0.01;
    const clampedA = availA
      ? Math.max(swingA.trimWindow.startSec, Math.min(swingA.trimWindow.endSec, tA))
      : null;
    const clampedB = availB
      ? Math.max(swingB.trimWindow.startSec, Math.min(swingB.trimWindow.endSec, tB))
      : null;

    const absStr = Math.abs(delta).toFixed(2);
    return {
      phase,
      label,
      timeASec: clampedA,
      timeBSec: clampedB,
      availableA: availA,
      availableB: availB,
      sharedRealTimeAllowed: sharedRealTimeAllowed && !bothHidden,
      offsetNote:
        sharedRealTimeAllowed && !bothHidden
          ? `${delta < 0 ? `${absStr}s before` : `${absStr}s after`} each mark (confirmed normal speed)`
          : 'Visual alignment step only (original speed not confirmed on both clips)',
    };
  };

  return {
    sharedRealTimeAllowed: sharedRealTimeAllowed && !bothHidden,
    checkpoints: [
      makeTarget('before', 'Before', -beforeOffset),
      makeTarget('at_mark', 'At my mark', 0),
      makeTarget('after', 'After', afterOffset),
    ],
  };
}

/**
 * Compares two forehand swings in consistent upright image units:
 * - Never fabricates differences across portrait vs landscape or re-encoded containers.
 * - Requires explicit camera-view confirmation across independent files.
 * - Applies a perturbation uncertainty fallback so slight tap/frame jitter never creates a fake finding.
 * - Reflects whichever swing is designated as "My reference" dynamically.
 */
export function compareForehandSwings(
  swingA: ForehandSwingAttempt,
  swingB: ForehandSwingAttempt,
): ForehandComparisonAssessment {
  const nameA = swingA.isMyReference ? `My reference (${swingA.label})` : swingA.label;
  const nameB = swingB.isMyReference ? `My reference (${swingB.label})` : swingB.label;

  const { sharedRealTimeAllowed, checkpoints } = buildSyncCheckpoints(swingA, swingB);
  const outcomeNote = buildOutcomeNote(swingA, swingB, nameA, nameB);
  const whyDetails: string[] = [];

  // Duplicate / same-delivery guard (same file + overlapping selected moments <= 0.35s)
  const sameSource =
    Boolean(swingA.video.sourceFingerprint && swingB.video.sourceFingerprint) &&
    swingA.video.sourceFingerprint === swingB.video.sourceFingerprint;
  const markOverlap =
    sameSource && Math.abs(swingA.contactMark.timestampSec - swingB.contactMark.timestampSec) <= 0.35;
  if (markOverlap) {
    return {
      isSameDeliveryWarning: true,
      sameDeliveryMessage:
        `${nameA} and ${nameB} point to almost the same moment in the same recording. Move or pick a different swing to compare two distinct forehands.`,
      needsCameraViewConfirmation: false,
      comparableSpacing: false,
      spacingRelation: 'unavailable',
      headline: `${nameA} and ${nameB} look like the same swing.`,
      observation: 'Choose a separate forehand from this recording or load another video.',
      nextPracticeQuestion: 'Move one selection to a different swing so you compare two distinct forehands.',
      outcomeNote: null,
      whyDetails: ['Both selected moments fall within 0.35s in the same source file.'],
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  // Camera view confirmation for independent files (NEVER silently assume identical camera!)
  const viewRel = swingB.sameCameraViewAsReference ?? (sameSource ? 'same_source' : 'yes');
  if (!sameSource && viewRel === 'different') {
    whyDetails.push('You indicated that these two files were filmed from different camera views.');
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      needsCameraViewConfirmation: false,
      comparableSpacing: false,
      spacingRelation: 'unavailable',
      headline: 'Different camera views. Compare visually.',
      observation: 'Side-by-side and instant switch playback stay active without ranking contact spacing across different angles.',
      nextPracticeQuestion: 'Record two forehands from one steady side position when you want to compare contact spacing.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  if (!sameSource && viewRel === 'not_sure') {
    whyDetails.push('Camera angle between separate files has not been confirmed as the same side view.');
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      needsCameraViewConfirmation: true,
      comparableSpacing: false,
      spacingRelation: 'unavailable',
      headline: 'Compare both swings visually—confirm camera view to compare spacing.',
      observation: 'Because these are separate files, Replay 360 does not assume the camera stayed in the same spot.',
      nextPracticeQuestion: 'Confirm whether both clips share the same side view, or compare both frames visually.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  const evalA = evaluateForehandPosition(swingA);
  const evalB = evaluateForehandPosition(swingB);

  if (evalA.isLikelyRearOrFrontView || evalB.isLikelyRearOrFrontView) {
    whyDetails.push('At least one clip appears filmed from behind the baseline or in front rather than the side.');
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      needsCameraViewConfirmation: false,
      comparableSpacing: false,
      spacingRelation: 'unavailable',
      headline: 'You can compare these swings visually, but this angle doesn’t show how far in front you met the ball.',
      observation: 'Flip between both marked frames or step Before and After—side-view footage is needed to measure ahead-of-hip contact depth.',
      nextPracticeQuestion: 'Try three forehands from a steady side view when you want to compare where you meet the ball.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  const bothHaveSpacing =
    evalA.torsoRelativeOffset !== null &&
    evalB.torsoRelativeOffset !== null &&
    swingA.contactMark.kind !== 'cannot_see' &&
    swingB.contactMark.kind !== 'cannot_see';

  if (!bothHaveSpacing) {
    whyDetails.push(
      'Visual frame comparison works even when ball dots, hip guides, or verified torso scale are unavailable.',
    );
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      needsCameraViewConfirmation: false,
      comparableSpacing: false,
      spacingRelation: 'unavailable',
      headline: `Compare ${nameA} and ${nameB} visually at your marks.`,
      observation:
        'Step between Before, At my mark, and After—or hold to flip instantly. Tap the ball on both marked frames (with hips visible) if you also want a relative spacing check.',
      nextPracticeQuestion:
        'Record two forehands from one steady side position with your full body and the ball visible near contact.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  // Check matching hitting direction
  if (swingA.hittingDirection !== swingB.hittingDirection) {
    whyDetails.push('The two swings were confirmed with opposite on-screen hitting directions.');
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      needsCameraViewConfirmation: false,
      comparableSpacing: false,
      spacingRelation: 'unavailable',
      headline: 'Different camera views. Compare visually.',
      observation: 'Hitting directions differ across these two clips, so Replay 360 compares the frames visually without ranking spacing.',
      nextPracticeQuestion: 'Film from the same side view when comparing ball-to-hip spacing.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  // Camera zoom / distance guard: if visible torso height differs by > 1.45x between clips, withhold spacing ranking
  const torsoA = swingA.poseSnapshot.torsoHeightNorm!;
  const torsoB = swingB.poseSnapshot.torsoHeightNorm!;
  const scaleRatio = Math.max(torsoA, torsoB) / Math.max(0.01, Math.min(torsoA, torsoB));
  if (scaleRatio > 1.45) {
    whyDetails.push(
      `Camera zoom/distance looks noticeably different between clips (visible torso scale ratio ${scaleRatio.toFixed(2)}×).`,
    );
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      needsCameraViewConfirmation: false,
      comparableSpacing: false,
      spacingRelation: 'unavailable',
      headline: 'Camera view differs—compare frames visually.',
      observation:
        'Your body appears much closer or farther in one clip, so Replay 360 avoids ranking contact spacing across different camera framing.',
      nextPracticeQuestion:
        'Keep the camera at roughly the same distance and angle when comparing contact depth.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  // Perturbation-aware uncertainty fallback:
  // Account for slight tap uncertainty (~1.8% of upright frame width converted to torso units),
  // approximate between-frames marks, and nearby (non-exact) hip estimates!
  const aspectA = getUprightVideoAspect(swingA.video);
  const aspectB = getUprightVideoAspect(swingB.video);
  const tapNoiseA = (0.018 * aspectA) / swingA.poseSnapshot.torsoHeightNorm!;
  const tapNoiseB = (0.018 * aspectB) / swingB.poseSnapshot.torsoHeightNorm!;
  let uncertaintyMargin = Math.max(0.22, tapNoiseA + tapNoiseB);
  if (
    evalA.hipGuideIsNearbyEstimate ||
    evalB.hipGuideIsNearbyEstimate ||
    swingA.contactMark.kind === 'between_frames' ||
    swingB.contactMark.kind === 'between_frames'
  ) {
    uncertaintyMargin += 0.14;
  }
  if (swingA.poseSnapshot.hipVisibility < 0.65 || swingB.poseSnapshot.hipVisibility < 0.65) {
    uncertaintyMargin += 0.1;
  }

  const diff = evalA.torsoRelativeOffset! - evalB.torsoRelativeOffset!;
  const refLabel = swingA.isMyReference
    ? nameA
    : swingB.isMyReference
      ? nameB
      : 'your reference swing';

  if (Math.abs(diff) >= uncertaintyMargin) {
    const forwardName = diff > 0 ? nameA : nameB;
    const otherName = diff > 0 ? nameB : nameA;
    const spacingRelation =
      diff > 0
        ? swingB.isMyReference
          ? 'attempt_farther_forward'
          : 'ref_farther_forward'
        : swingB.isMyReference
          ? 'ref_farther_forward'
          : 'attempt_farther_forward';

    whyDetails.push(
      'Compared player-marked ball points against vertical hip guides in upright torso-height units—converting horizontal and vertical coordinates into consistent image proportions.',
    );
    whyDetails.push(
      'Difference exceeded the tap and landmark uncertainty margin for this camera view (not a real-world centimeter measurement).',
    );

    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      needsCameraViewConfirmation: false,
      comparableSpacing: true,
      spacingRelation,
      headline: `The ball you marked appears farther forward in ${forwardName} than in ${otherName} from this view.`,
      observation: `At your marks, ${forwardName} shows the ball farther ahead of the hip line than ${otherName} in upright image proportions.`,
      nextPracticeQuestion: `From this same side view, record your next forehand and check whether it meets the ball in a similar place to ${refLabel}.`,
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  whyDetails.push(
    'In consistent upright image units, both marked ball points sit within the visual uncertainty range of each other relative to your hip line.',
  );
  return {
    isSameDeliveryWarning: false,
    sameDeliveryMessage: null,
    needsCameraViewConfirmation: false,
    comparableSpacing: true,
    spacingRelation: 'similar',
    headline: `At your marks, ${nameA} and ${nameB} look close in this view.`,
    observation: outcomeNote
      ? 'Both marked frames look similar near contact—these frames alone do not explain the different outcomes.'
      : 'Both marked ball points sit in a similar spot relative to your hip line from this view.',
    nextPracticeQuestion:
      'Step to Before and After to check whether your swing path differed, or record another swing from this same side angle.',
    outcomeNote,
    whyDetails,
    checkpoints,
    sharedRealTimeAllowed,
  };
}

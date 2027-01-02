import type {
  ForehandBallPoint,
  ForehandContactMark,
  ForehandContactMarkKind,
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
  /** Scale-free signed image-plane offset (+ = ahead along hitting direction, - = behind); NEVER real-world cm */
  signedImageOffsetNorm: number | null;
  /** Scale-normalized ratio (offset / torsoHeightNorm) used only for same-view comparison */
  torsoRelativeOffset: number | null;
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
  comparableSpacing: boolean;
  headline: string;
  observation: string;
  nextPracticeQuestion: string;
  outcomeNote: string | null;
  whyDetails: string[];
  checkpoints: ForehandSyncCheckpointTarget[];
  sharedRealTimeAllowed: boolean;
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
 * respecting object-fit: contain letterboxing and optional horizontal mirroring.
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
 * Updates the contact mark cleanly and AUTOMATICALLY invalidates any stale ball point
 * whenever the timestamp or mark kind changes (or contact is hidden).
 * Never transfers an old ball dot onto a different frame as if tracked!
 */
export function updateForehandContactMark(
  prev: ForehandContactMark,
  update: {
    kind?: ForehandContactMarkKind;
    timestampSec?: number;
    intervalEndSec?: number | null;
    isApproximate?: boolean;
    thumbnailDataUrl?: string | null;
  },
): { mark: ForehandContactMark; ballPointInvalidated: boolean } {
  const nextKind = update.kind ?? prev.kind;
  const nextTime = update.timestampSec ?? prev.timestampSec;
  const nextEnd =
    nextKind === 'between_frames'
      ? (update.intervalEndSec !== undefined ? update.intervalEndSec : prev.intervalEndSec)
      : null;
  const frameMoved =
    Math.abs(nextTime - prev.timestampSec) > 0.005 ||
    nextKind !== prev.kind ||
    nextKind === 'cannot_see';
  const ballPointInvalidated = Boolean(prev.ballPoint && frameMoved);

  return {
    mark: {
      kind: nextKind,
      timestampSec: nextTime,
      intervalEndSec: nextEnd,
      isApproximate:
        update.isApproximate ?? (nextKind === 'between_frames' ? true : prev.isApproximate),
      provenance: 'user_marked',
      ballPoint: frameMoved ? null : prev.ballPoint,
      thumbnailDataUrl:
        update.thumbnailDataUrl !== undefined ? update.thumbnailDataUrl : prev.thumbnailDataUrl,
    },
    ballPointInvalidated,
  };
}

/**
 * Sets or clears a player-marked ball point bound strictly to the current contact frame.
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

function getEffectiveDirectionSign(direction: HittingDirection, isMirrored: boolean): 1 | -1 {
  // User selects the direction they hit ON SCREEN.
  // Original frame X increases left-to-right; when mirrored visually, screen-right is frame-left (-X).
  const screenSign = direction === 'left_to_right' ? 1 : -1;
  return (isMirrored ? -screenSign : screenSign) as 1 | -1;
}

function evaluateHittingHandPath(swing: ForehandSwingAttempt): string | null {
  const { hittingWristBefore, hittingWristAtMark, hittingWristAfter } = swing.poseSnapshot;
  if (!hittingWristBefore || !hittingWristAtMark || !hittingWristAfter) return null;
  if (
    hittingWristBefore.visibility < 0.55 ||
    hittingWristAtMark.visibility < 0.55 ||
    hittingWristAfter.visibility < 0.55
  ) {
    return null;
  }

  // Note: image Y decreases upward (smaller Y = higher in frame)
  const riseBefore = hittingWristBefore.normY - hittingWristAtMark.normY;
  const riseAfter = hittingWristAtMark.normY - hittingWristAfter.normY;
  const totalRise = hittingWristBefore.normY - hittingWristAfter.normY;
  const torso = Math.max(0.14, swing.poseSnapshot.torsoHeightNorm ?? 0.25);

  if (totalRise > torso * 0.22 && riseBefore > -0.02 && riseAfter > 0.02) {
    return 'Around your mark, your hitting hand moved upward through the swing in this view (tracks your wrist, not the racket head).';
  }
  if (Math.abs(totalRise) <= torso * 0.12) {
    return 'Around your mark, your hitting hand stayed relatively level in this view (tracks your wrist, not the racket head).';
  }
  return null;
}

/**
 * Evaluates a single forehand swing with strict evidence gates:
 * - Never invents centimeters or claims automatic ball/racket/spin detection.
 * - Separates player-marked inputs from pose-model hip guide.
 * - Withholds positional claims whenever hips, direction, ball mark, or frame proximity are weak.
 */
export function evaluateForehandPosition(swing: ForehandSwingAttempt): ForehandSingleAssessment {
  const { contactMark, poseSnapshot } = swing;
  const whyDetails: string[] = [];
  const provenanceItems: ForehandSingleAssessment['provenanceItems'] = [];

  const markLabel =
    contactMark.kind === 'cannot_see'
      ? 'Contact frame not visible'
      : contactMark.kind === 'between_frames' && contactMark.intervalEndSec !== null
        ? `Contact range ${contactMark.timestampSec.toFixed(2)}s–${contactMark.intervalEndSec.toFixed(2)}s (Approximate)`
        : `Contact frame ${contactMark.timestampSec.toFixed(2)}s${contactMark.isApproximate ? ' (Approximate)' : ''}`;
  provenanceItems.push({ label: markLabel, source: 'Marked by you' });

  const ballPointValid =
    contactMark.kind !== 'cannot_see' &&
    contactMark.ballPoint !== null &&
    Math.abs(contactMark.ballPoint.frameTimestampSec - contactMark.timestampSec) <= 0.02;

  if (ballPointValid) {
    provenanceItems.push({ label: 'Ball point on marked frame', source: 'Marked by you' });
  } else if (contactMark.kind !== 'cannot_see') {
    provenanceItems.push({ label: 'Ball point not marked', source: 'Unavailable' });
  }

  const hipVerified =
    poseSnapshot.available &&
    poseSnapshot.status === 'verified' &&
    poseSnapshot.hipMidpointNormX !== null &&
    poseSnapshot.hipVisibility >= 0.5 &&
    (poseSnapshot.timeDeltaFromMarkMs === null || Math.abs(poseSnapshot.timeDeltaFromMarkMs) <= 85);

  if (hipVerified) {
    provenanceItems.push({ label: 'Vertical hip-midpoint guide', source: 'Pose model' });
  } else {
    provenanceItems.push({
      label: poseSnapshot.reasonIfUnavailable ?? 'Hip guide unavailable',
      source: 'Unavailable',
    });
  }

  const handPathObservation = evaluateHittingHandPath(swing);

  // Case 1: Contact not visible
  if (contactMark.kind === 'cannot_see') {
    whyDetails.push('You marked that contact was not visible in this clip, so no ball dot or spacing estimate is shown.');
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      headline: 'Slow-motion forehand replay ready (contact not visible).',
      observation:
        'Because contact wasn’t clearly visible in this clip, Replay 360 kept ordinary slow-motion playback without drawing a ball mark.',
      handPathObservation,
      nextPracticeQuestion:
        'Record from a steady side view with more room in front of your body so the ball and full swing stay visible.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: hipVerified,
      canShowBallDot: false,
    };
  }

  // Case 2: Contact marked between frames (blurred / low fps)
  if (contactMark.kind === 'between_frames') {
    whyDetails.push(
      'Because impact fell between two recorded frames, Replay 360 keeps that interval as approximate rather than claiming an exact contact point.',
    );
  }

  // Case 3: Missing direction confirmation, missing ball point, or missing hip guide
  if (!swing.directionConfirmed) {
    whyDetails.push('Confirm which way you are hitting on screen before judging ahead vs behind your hip line.');
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      headline: 'Confirm your hitting direction to check spacing at your mark.',
      observation:
        'Your marked frame is ready to replay or compare. Pick Left → Right or Right → Left so Replay 360 knows which side is ahead of your body.',
      handPathObservation,
      nextPracticeQuestion: 'Confirm hitting direction, then add a second forehand to compare both frames side by side.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: hipVerified,
      canShowBallDot: ballPointValid,
    };
  }

  if (!ballPointValid) {
    whyDetails.push('No ball point was tapped on this frame—Replay 360 does not auto-detect the tennis ball.');
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      headline:
        contactMark.kind === 'between_frames'
          ? 'Approximate contact window marked—tap the ball if visible, or compare another swing.'
          : 'Near-contact frame marked—tap the ball to check spacing, or compare another swing.',
      observation: hipVerified
        ? 'Your marked frame and vertical hip guide are ready. Tap the ball on the frame if you can see it clearly, or open Compare another forehand directly.'
        : 'Your marked frame is ready for slow-motion replay and side-by-side comparison. The pose model could not confirm your hip guide on this frame.',
      handPathObservation,
      nextPracticeQuestion:
        'Compare a second forehand from this same side angle to see whether your body and racket line up the same way.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: hipVerified,
      canShowBallDot: false,
    };
  }

  if (!hipVerified) {
    whyDetails.push(
      poseSnapshot.reasonIfUnavailable ??
        'Hip landmarks were not reliable near your marked frame, so Replay 360 withheld the hip-line comparison.',
    );
    return {
      positionClass: 'unavailable',
      signedImageOffsetNorm: null,
      torsoRelativeOffset: null,
      headline: 'Frame and ball marked—hip guide unavailable on this clip.',
      observation:
        'Your marked frame and ball point are saved for replay and visual comparison, but hip landmarks weren’t clear enough to place a body guide.',
      handPathObservation: null,
      nextPracticeQuestion:
        'Keep your hips and full side profile in frame on your next clip, or compare two forehands visually at your marks.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: false,
      canShowBallDot: true,
    };
  }

  // All 6 evidence gates satisfied!
  const dirSign = getEffectiveDirectionSign(swing.hittingDirection, swing.isMirrored);
  const signedOffset = (contactMark.ballPoint!.normX - poseSnapshot.hipMidpointNormX!) * dirSign;
  const torso = Math.max(0.14, poseSnapshot.torsoHeightNorm ?? 0.25);
  const torsoRelativeOffset = signedOffset / torso;
  const minDistinguishable = Math.max(0.035, torso * 0.14);

  whyDetails.push(
    'This compares your manually tapped ball point against the pose model’s vertical hip-midpoint guide in the 2D image along your confirmed hitting direction.',
  );
  whyDetails.push(
    'It is a visual image-plane check only—Replay 360 does not measure real-world centimeters, racket face angle, grip, or spin.',
  );

  const approxPrefix = contactMark.kind === 'between_frames' ? 'Near the range you marked' : 'At the frame you marked';

  if (signedOffset > minDistinguishable) {
    return {
      positionClass: 'ahead_of_hip',
      signedImageOffsetNorm: signedOffset,
      torsoRelativeOffset,
      headline: `${approxPrefix}, the ball appears ahead of your hip line in this view.`,
      observation: `${approxPrefix}, your marked ball point sits ahead of the pose model’s vertical hip guide in this side view.`,
      handPathObservation,
      nextPracticeQuestion:
        'Compare another forehand from this same camera position to see whether you meet the ball in a similar spot.',
      whyDetails,
      provenanceItems,
      canShowHipGuide: true,
      canShowBallDot: true,
    };
  }

  if (signedOffset < -minDistinguishable) {
    return {
      positionClass: 'behind_hip',
      signedImageOffsetNorm: signedOffset,
      torsoRelativeOffset,
      headline: `${approxPrefix}, the ball appears behind your hip line in this view.`,
      observation: `${approxPrefix}, your marked ball point sits behind the pose model’s vertical hip guide in this side view.`,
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
    headline: `${approxPrefix}, the ball appears close to your hip line in this view.`,
    observation: `${approxPrefix}, your marked ball point is too close to the vertical hip guide to classify confidently as ahead or behind in this 2D view.`,
    handPathObservation,
    nextPracticeQuestion:
      'Compare another forehand from the exact same side camera angle to see whether the spacing changes across swings.',
    whyDetails,
    provenanceItems,
    canShowHipGuide: true,
    canShowBallDot: true,
  };
}

function buildOutcomeNote(swingA: ForehandSwingAttempt, swingB: ForehandSwingAttempt): string | null {
  const tagA = swingA.resultTag && swingA.resultTag !== 'not_sure' ? swingA.resultTag : null;
  const tagB = swingB.resultTag && swingB.resultTag !== 'not_sure' ? swingB.resultTag : null;
  if (!tagA || !tagB || tagA === tagB) return null;
  const fmt = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  return `You tagged A as ${fmt(tagA)} and B as ${fmt(tagB)}. A missed shot is not proof that contact spacing caused the miss—inspect both swings visually.`;
}

function buildSyncCheckpoints(
  swingA: ForehandSwingAttempt,
  swingB: ForehandSwingAttempt,
): { sharedRealTimeAllowed: boolean; checkpoints: ForehandSyncCheckpointTarget[] } {
  const sharedRealTimeAllowed =
    isRealTimeTimingAllowed(swingA.recordingSpeed) &&
    isRealTimeTimingAllowed(swingB.recordingSpeed);

  const offsetSec = 0.16;
  const markA = swingA.contactMark.timestampSec;
  const markB = swingB.contactMark.timestampSec;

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
        sharedRealTimeAllowed,
        offsetNote: 'Aligned on each swing’s player-marked frame',
      };
    }

    if (!sharedRealTimeAllowed) {
      // Without confirmed normal speed on both clips, step a small visual preview offset independently
      // and NEVER claim a shared real-time clock!
      const tA = markA + delta;
      const tB = markB + delta;
      const availA = tA >= swingA.trimWindow.startSec - 0.01 && tA <= swingA.trimWindow.endSec + 0.01;
      const availB = tB >= swingB.trimWindow.startSec - 0.01 && tB <= swingB.trimWindow.endSec + 0.01;
      return {
        phase,
        label,
        timeASec: availA ? Math.max(swingA.trimWindow.startSec, Math.min(swingA.trimWindow.endSec, tA)) : null,
        timeBSec: availB ? Math.max(swingB.trimWindow.startSec, Math.min(swingB.trimWindow.endSec, tB)) : null,
        availableA: availA,
        availableB: availB,
        sharedRealTimeAllowed: false,
        offsetNote: 'Visual preview step only (original speed not confirmed on both clips—no shared real-time clock)',
      };
    }

    const tA = markA + delta;
    const tB = markB + delta;
    const availA = tA >= swingA.trimWindow.startSec - 0.01 && tA <= swingA.trimWindow.endSec + 0.01;
    const availB = tB >= swingB.trimWindow.startSec - 0.01 && tB <= swingB.trimWindow.endSec + 0.01;
    return {
      phase,
      label,
      timeASec: availA ? Math.max(swingA.trimWindow.startSec, Math.min(swingA.trimWindow.endSec, tA)) : null,
      timeBSec: availB ? Math.max(swingB.trimWindow.startSec, Math.min(swingB.trimWindow.endSec, tB)) : null,
      availableA: availA,
      availableB: availB,
      sharedRealTimeAllowed: true,
      offsetNote: `${delta < 0 ? '0.16s before' : '0.16s after'} each marked frame (confirmed normal speed)`,
    };
  };

  return {
    sharedRealTimeAllowed,
    checkpoints: [
      makeTarget('before', 'Before', -offsetSec),
      makeTarget('at_mark', 'At my mark', 0),
      makeTarget('after', 'After', offsetSec),
    ],
  };
}

/**
 * Compares two forehand swings honestly without stretching bodies, ranking technique,
 * or fabricating differences across mismatched camera angles.
 */
export function compareForehandSwings(
  swingA: ForehandSwingAttempt,
  swingB: ForehandSwingAttempt,
): ForehandComparisonAssessment {
  const { sharedRealTimeAllowed, checkpoints } = buildSyncCheckpoints(swingA, swingB);
  const outcomeNote = buildOutcomeNote(swingA, swingB);
  const whyDetails: string[] = [];

  // Duplicate / same-delivery guard
  const sameSource =
    Boolean(swingA.video.sourceFingerprint && swingB.video.sourceFingerprint) &&
    swingA.video.sourceFingerprint === swingB.video.sourceFingerprint;
  const markOverlap =
    sameSource && Math.abs(swingA.contactMark.timestampSec - swingB.contactMark.timestampSec) <= 0.35;
  if (markOverlap) {
    return {
      isSameDeliveryWarning: true,
      sameDeliveryMessage:
        'A and B point to almost the same moment in the same video. Pick a different swing to compare two distinct forehands.',
      comparableSpacing: false,
      headline: 'A and B look like the same swing.',
      observation:
        'Choose a later swing from this recording or load a second clip so you are comparing two distinct forehands.',
      nextPracticeQuestion: 'Replace Swing B with a separate forehand attempt.',
      outcomeNote: null,
      whyDetails: ['Both contact marks fall within 0.35s in the same source video.'],
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  const evalA = evaluateForehandPosition(swingA);
  const evalB = evaluateForehandPosition(swingB);

  const bothHaveSpacing =
    evalA.torsoRelativeOffset !== null &&
    evalB.torsoRelativeOffset !== null &&
    swingA.contactMark.kind !== 'cannot_see' &&
    swingB.contactMark.kind !== 'cannot_see';

  if (!bothHaveSpacing) {
    whyDetails.push(
      'Side-by-side frame review stays active even when ball points or hip guides are unavailable.',
    );
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      comparableSpacing: false,
      headline: 'Compare your two forehand frames side by side.',
      observation:
        'Step between Before, At my mark, and After to inspect both swings directly. Mark the ball on both frames (with hips visible) if you also want a relative spacing check.',
      nextPracticeQuestion:
        'Record two forehands from one steady side position with your full body and the ball visible near contact.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  // Check camera comparability (direction & approximate body scale)
  const sameDirection = swingA.hittingDirection === swingB.hittingDirection;
  const torsoA = swingA.poseSnapshot.torsoHeightNorm ?? 0.25;
  const torsoB = swingB.poseSnapshot.torsoHeightNorm ?? 0.25;
  const scaleRatio = Math.max(torsoA, torsoB) / Math.max(0.05, Math.min(torsoA, torsoB));
  const comparableScale = scaleRatio <= 1.45;

  if (!sameDirection || !comparableScale) {
    whyDetails.push(
      !sameDirection
        ? 'A and B were confirmed with opposite on-screen hitting directions.'
        : `Apparent body scale differs across the two clips (${scaleRatio.toFixed(2)}×), so spacing numbers are withheld.`,
    );
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      comparableSpacing: false,
      headline: 'Camera view differs between A and B—compare the frames visually.',
      observation:
        'Because the camera angle or distance changed between these two clips, Replay 360 shows both marked frames side by side without ranking spacing.',
      nextPracticeQuestion:
        'Match your camera position across two forehands before comparing ball-to-hip spacing.',
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  const diffTorsoUnits = evalA.torsoRelativeOffset! - evalB.torsoRelativeOffset!;
  const clearDiffThreshold = 0.22; // ~22% of visible torso height — clearly visible by eye!
  const refLabel = swingA.isMyReference
    ? 'your reference swing (A)'
    : swingB.isMyReference
      ? 'your reference swing (B)'
      : 'the swing you want to repeat';

  if (Math.abs(diffTorsoUnits) >= clearDiffThreshold) {
    const aheadLetter = diffTorsoUnits > 0 ? 'A' : 'B';
    const otherLetter = aheadLetter === 'A' ? 'B' : 'A';
    whyDetails.push(
      `Compared ball-to-hip image spacing normalized by visible torso height across two comparable side views (both ball points marked by you; hip guides from pose model).`,
    );
    return {
      isSameDeliveryWarning: false,
      sameDeliveryMessage: null,
      comparableSpacing: true,
      headline: `At your marks, the ball appears farther ahead of your hips in ${aheadLetter} than in ${otherLetter}.`,
      observation: `In these two side-view frames, your marked ball point sits farther ahead of the hip guide in ${aheadLetter} than in ${otherLetter}.`,
      nextPracticeQuestion: `Record two more forehands from this same camera position and check whether the spacing in ${refLabel} repeats.`,
      outcomeNote,
      whyDetails,
      checkpoints,
      sharedRealTimeAllowed,
    };
  }

  whyDetails.push(
    'Both marked ball points sit at a similar image-plane spacing relative to your hip guide in this view.',
  );
  return {
    isSameDeliveryWarning: false,
    sameDeliveryMessage: null,
    comparableSpacing: true,
    headline: 'At your marks, both forehands show similar ball-to-hip spacing.',
    observation: outcomeNote
      ? 'Your marked frames look alike at contact—these frames alone do not explain why the two outcomes differed.'
      : 'Your marked ball points sit at a similar spot relative to your hip guide in both frames.',
    nextPracticeQuestion:
      'Step to Before and After to check whether your swing path changed, or film two more swings from this same angle.',
    outcomeNote,
    whyDetails,
    checkpoints,
    sharedRealTimeAllowed,
  };
}

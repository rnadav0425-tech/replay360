import type {
  ComparisonSyncAnchor,
  DetectedEvent,
  ServeTimingAnalysis,
} from '../types/analysis';

export interface ComparisonSyncPlan {
  anchor: ComparisonSyncAnchor;
  canSync: boolean;
  missingUserAnchor: boolean;
  missingRefAnchor: boolean;
  userAnchorSec: number | null;
  refAnchorSec: number | null;
  /** Constant time shift (userAnchorSec - refAnchorSec). Never stretches playback rate. */
  timeOffsetSec: number | null;
  /** Shared relative playback window [sharedMinRelSec, sharedMaxRelSec] where 0 = sync anchor */
  sharedMinRelSec: number;
  sharedMaxRelSec: number;
  sharedDurationSec: number;
  /** Position of each player's non-anchor event relative to r = 0, when detected */
  userSecondaryRelSec: number | null;
  refSecondaryRelSec: number | null;
  /** Focused slow-motion replay window around both serves' toss->knee sequence */
  evidenceWindowRel: { startRelSec: number; endRelSec: number } | null;
  /** Whether the user's anchor or secondary moment came from a manual user correction */
  userAnchorIsManual: boolean;
  userSecondaryIsManual: boolean;
}

export interface ComparisonInsight {
  status: 'measurable_difference' | 'too_close_to_tell' | 'missing_user_event' | 'missing_ref_event';
  sentence: string;
  clickable: boolean;
  evidenceWindowRel: { startRelSec: number; endRelSec: number } | null;
  nextStep: string;
  neutralReminder: string;
  /** Signed difference in ms: userDeltaMs - refDeltaMs (negative = user knees open sooner after toss) */
  diffMs: number | null;
  userDeltaMs: number | null;
  refDeltaMs: number | null;
  distinguishableThresholdMs: number;
  usesUserCorrection: boolean;
  missingUserMoments: Array<'toss_peak' | 'leg_extension'>;
}

function getEventForAnchor(
  analysis: ServeTimingAnalysis,
  anchor: ComparisonSyncAnchor,
): DetectedEvent {
  return anchor === 'toss_peak' ? analysis.tossWristPeak : analysis.legExtensionOnset;
}

function getSecondaryAnchor(anchor: ComparisonSyncAnchor): ComparisonSyncAnchor {
  return anchor === 'toss_peak' ? 'leg_extension' : 'toss_peak';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatPossessive(name: string): string {
  return name.endsWith('s') ? `${name}’` : `${name}’s`;
}

/**
 * Computes a pure time-shift synchronization plan between an athlete's serve and a reference serve.
 * Preserves each player's real rhythm (1:1 time mapping, zero time-stretching) and restricts
 * playback strictly to the time window shared by both trimmed clips.
 */
export function computeComparisonSyncPlan(
  userAnalysis: ServeTimingAnalysis,
  referenceAnalysis: ServeTimingAnalysis,
  anchor: ComparisonSyncAnchor,
): ComparisonSyncPlan {
  const userAnchorEvent = getEventForAnchor(userAnalysis, anchor);
  const refAnchorEvent = getEventForAnchor(referenceAnalysis, anchor);
  const secondaryKey = getSecondaryAnchor(anchor);
  const userSecondaryEvent = getEventForAnchor(userAnalysis, secondaryKey);
  const refSecondaryEvent = getEventForAnchor(referenceAnalysis, secondaryKey);

  const userAnchorSec = userAnchorEvent.detected ? userAnchorEvent.timestampSec : null;
  const refAnchorSec = refAnchorEvent.detected ? refAnchorEvent.timestampSec : null;

  const missingUserAnchor = userAnchorSec === null;
  const missingRefAnchor = refAnchorSec === null;

  if (userAnchorSec === null || refAnchorSec === null) {
    return {
      anchor,
      canSync: false,
      missingUserAnchor,
      missingRefAnchor,
      userAnchorSec,
      refAnchorSec,
      timeOffsetSec: null,
      sharedMinRelSec: 0,
      sharedMaxRelSec: 0,
      sharedDurationSec: 0,
      userSecondaryRelSec: null,
      refSecondaryRelSec: null,
      evidenceWindowRel: null,
      userAnchorIsManual: userAnchorEvent.origin === 'user_adjusted',
      userSecondaryIsManual: userSecondaryEvent.origin === 'user_adjusted',
    };
  }

  const userRelStart = userAnalysis.trimWindow.startSec - userAnchorSec;
  const userRelEnd = userAnalysis.trimWindow.endSec - userAnchorSec;
  const refRelStart = referenceAnalysis.trimWindow.startSec - refAnchorSec;
  const refRelEnd = referenceAnalysis.trimWindow.endSec - refAnchorSec;

  const sharedMinRelSec = Math.max(userRelStart, refRelStart);
  const sharedMaxRelSec = Math.min(userRelEnd, refRelEnd);
  const sharedDurationSec = Math.max(0, sharedMaxRelSec - sharedMinRelSec);

  const userSecondaryRelSec =
    userSecondaryEvent.detected && userSecondaryEvent.timestampSec !== null
      ? userSecondaryEvent.timestampSec - userAnchorSec
      : null;
  const refSecondaryRelSec =
    refSecondaryEvent.detected && refSecondaryEvent.timestampSec !== null
      ? refSecondaryEvent.timestampSec - refAnchorSec
      : null;

  let evidenceWindowRel: { startRelSec: number; endRelSec: number } | null = null;
  if (sharedDurationSec > 0.05) {
    const relevantPoints = [0];
    if (userSecondaryRelSec !== null) relevantPoints.push(userSecondaryRelSec);
    if (refSecondaryRelSec !== null) relevantPoints.push(refSecondaryRelSec);
    const earliest = Math.min(...relevantPoints);
    const latest = Math.max(...relevantPoints);
    const startRelSec = clamp(earliest - 0.18, sharedMinRelSec, sharedMaxRelSec);
    const endRelSec = clamp(latest + 0.24, startRelSec, sharedMaxRelSec);
    if (endRelSec - startRelSec >= 0.05) {
      evidenceWindowRel = { startRelSec, endRelSec };
    } else {
      evidenceWindowRel = { startRelSec: sharedMinRelSec, endRelSec: sharedMaxRelSec };
    }
  }

  return {
    anchor,
    canSync: sharedDurationSec > 0.05,
    missingUserAnchor: false,
    missingRefAnchor: false,
    userAnchorSec,
    refAnchorSec,
    timeOffsetSec: userAnchorSec - refAnchorSec,
    sharedMinRelSec,
    sharedMaxRelSec,
    sharedDurationSec,
    userSecondaryRelSec,
    refSecondaryRelSec,
    evidenceWindowRel,
    userAnchorIsManual: userAnchorEvent.origin === 'user_adjusted',
    userSecondaryIsManual: userSecondaryEvent.origin === 'user_adjusted',
  };
}

/**
 * Maps a shared relative timeline position `relSec` (where 0 = chosen sync anchor)
 * to exact timestamps in both videos using a constant time shift (zero stretching).
 */
export function mapRelativeToClipTimes(
  plan: ComparisonSyncPlan,
  relSec: number,
  userTrim: { startSec: number; endSec: number },
  refTrim: { startSec: number; endSec: number },
): { relSec: number; userTimeSec: number; refTimeSec: number } {
  if (!plan.canSync || plan.userAnchorSec === null || plan.refAnchorSec === null) {
    return {
      relSec: 0,
      userTimeSec: userTrim.startSec,
      refTimeSec: refTrim.startSec,
    };
  }
  const clampedRel = clamp(relSec, plan.sharedMinRelSec, plan.sharedMaxRelSec);
  const userTimeSec = clamp(plan.userAnchorSec + clampedRel, userTrim.startSec, userTrim.endSec);
  const refTimeSec = clamp(plan.refAnchorSec + clampedRel, refTrim.startSec, refTrim.endSec);
  return {
    relSec: clampedRel,
    userTimeSec,
    refTimeSec,
  };
}

/**
 * Computes the combined temporal resolution floor across both videos (accounting for
 * differing frame rates, e.g., 24 fps vs 60 fps) so differences smaller than what the
 * source frame spacing can reliably separate are honestly labeled "too close to tell."
 */
export function computeComparisonResolutionThresholdMs(
  userAnalysis: ServeTimingAnalysis,
  referenceAnalysis: ServeTimingAnalysis,
): number {
  const userFrameMs =
    userAnalysis.timing.localResolutionMs ?? userAnalysis.cadence.medianIntervalMs ?? 45;
  const refFrameMs =
    referenceAnalysis.timing.localResolutionMs ?? referenceAnalysis.cadence.medianIntervalMs ?? 45;
  return Math.max(50, Math.round((userFrameMs + refFrameMs) * 0.85));
}

/**
 * Produces one plain-English measurable difference sentence + one grounded next step
 * strictly supported by the actual timestamps in both clips. Never invents a comparison
 * when either event is missing, never calls a difference from one pro a mistake, and
 * never generates a technique score.
 */
export function buildComparisonInsight(
  userAnalysis: ServeTimingAnalysis,
  referenceAnalysis: ServeTimingAnalysis,
  syncPlan: ComparisonSyncPlan,
  referenceName: string = 'Zarina Diyas',
): ComparisonInsight {
  const neutralReminder =
    'A difference from one tour player on one serve is not a mistake—every server has their own rhythm.';
  const distinguishableThresholdMs = computeComparisonResolutionThresholdMs(
    userAnalysis,
    referenceAnalysis,
  );

  const missingUserMoments: Array<'toss_peak' | 'leg_extension'> = [];
  if (!userAnalysis.tossWristPeak.detected || userAnalysis.tossWristPeak.timestampSec === null) {
    missingUserMoments.push('toss_peak');
  }
  if (
    !userAnalysis.legExtensionOnset.detected ||
    userAnalysis.legExtensionOnset.timestampSec === null
  ) {
    missingUserMoments.push('leg_extension');
  }

  const usesUserCorrection =
    userAnalysis.tossWristPeak.origin === 'user_adjusted' ||
    userAnalysis.legExtensionOnset.origin === 'user_adjusted';

  if (missingUserMoments.length > 0) {
    const missingText =
      missingUserMoments.length === 2
        ? 'neither your tossing-hand peak nor your knee straightening could be verified automatically'
        : missingUserMoments[0] === 'toss_peak'
          ? 'your tossing-hand peak couldn’t be verified automatically'
          : 'your knee straightening couldn’t be verified automatically';
    return {
      status: 'missing_user_event',
      sentence: `No timing difference was calculated because ${missingText}. Mark the moment manually on your video to compare.`,
      clickable: false,
      evidenceWindowRel: null,
      nextStep:
        'Use “Mark manually” on your video to set the missing moment yourself, or film from a clear side view showing your full body from shoes to tossing hand.',
      neutralReminder,
      diffMs: null,
      userDeltaMs: null,
      refDeltaMs:
        referenceAnalysis.tossWristPeak.timestampSec !== null &&
        referenceAnalysis.legExtensionOnset.timestampSec !== null
          ? Math.round(
              (referenceAnalysis.legExtensionOnset.timestampSec -
                referenceAnalysis.tossWristPeak.timestampSec) *
                1000,
            )
          : null,
      distinguishableThresholdMs,
      usesUserCorrection,
      missingUserMoments,
    };
  }

  if (
    !referenceAnalysis.tossWristPeak.detected ||
    referenceAnalysis.tossWristPeak.timestampSec === null ||
    !referenceAnalysis.legExtensionOnset.detected ||
    referenceAnalysis.legExtensionOnset.timestampSec === null
  ) {
    return {
      status: 'missing_ref_event',
      sentence: `Timing comparison is unavailable because a reference moment couldn’t be verified in ${formatPossessive(referenceName)} clip.`,
      clickable: false,
      evidenceWindowRel: null,
      nextStep: 'Return to your single-serve review to inspect your own serve directly.',
      neutralReminder,
      diffMs: null,
      userDeltaMs: Math.round(
        (userAnalysis.legExtensionOnset.timestampSec! - userAnalysis.tossWristPeak.timestampSec!) *
          1000,
      ),
      refDeltaMs: null,
      distinguishableThresholdMs,
      usesUserCorrection,
      missingUserMoments: [],
    };
  }

  const userDeltaMs = Math.round(
    (userAnalysis.legExtensionOnset.timestampSec! - userAnalysis.tossWristPeak.timestampSec!) *
      1000,
  );
  const refDeltaMs = Math.round(
    (referenceAnalysis.legExtensionOnset.timestampSec -
      referenceAnalysis.tossWristPeak.timestampSec) *
      1000,
  );
  const diffMs = userDeltaMs - refDeltaMs;
  const manualTag = usesUserCorrection ? ' (using your manual marker)' : '';

  if (Math.abs(diffMs) <= distinguishableThresholdMs) {
    return {
      status: 'too_close_to_tell',
      sentence: `The timing between your tossing hand and knee straightening is too close to distinguish from ${formatPossessive(referenceName)} serve at these frame rates${manualTag}.`,
      clickable: syncPlan.canSync && syncPlan.evidenceWindowRel !== null,
      evidenceWindowRel: syncPlan.evidenceWindowRel,
      nextStep: usesUserCorrection
        ? 'Record three more serves from a clear side view at 60 fps to check whether this rhythm repeats automatically.'
        : 'Record three more serves from this same angle (60 fps if available) and check whether the same timing repeats.',
      neutralReminder,
      diffMs,
      userDeltaMs,
      refDeltaMs,
      distinguishableThresholdMs,
      usesUserCorrection,
      missingUserMoments: [],
    };
  }

  const absSecText = (Math.abs(diffMs) / 1000).toFixed(2);
  let sentence: string;
  if (userDeltaMs >= 0 && refDeltaMs >= 0) {
    const direction = diffMs < 0 ? 'sooner' : 'later';
    sentence = `After your tossing hand reached its highest point, your knees started straightening about ${absSecText} seconds ${direction} than in this example${manualTag}.`;
  } else if (userDeltaMs < 0 && refDeltaMs >= 0) {
    sentence = `Your knees started straightening before your tossing hand peaked—about ${absSecText} seconds earlier relative to the toss than in this example${manualTag}.`;
  } else {
    const direction = diffMs < 0 ? 'sooner' : 'later';
    sentence = `Relative to the tossing-hand peak, your knees started straightening about ${absSecText} seconds ${direction} than in this example${manualTag}.`;
  }

  const nextStep = usesUserCorrection
    ? 'This comparison uses your manual marker—record three more serves from this same side angle and check whether the same timing repeats.'
    : 'Record three more serves from this same angle and check whether the same timing repeats.';

  return {
    status: 'measurable_difference',
    sentence,
    clickable: syncPlan.canSync && syncPlan.evidenceWindowRel !== null,
    evidenceWindowRel: syncPlan.evidenceWindowRel,
    nextStep,
    neutralReminder,
    diffMs,
    userDeltaMs,
    refDeltaMs,
    distinguishableThresholdMs,
    usesUserCorrection,
    missingUserMoments: [],
  };
}

import type {
  ComparisonSyncAnchor,
  DetectedEvent,
  ServeTimingAnalysis,
} from '../types/analysis';

export interface ExcludedComparisonMoment {
  player: 'subject' | 'reference';
  moment: 'toss_peak' | 'leg_extension';
  timestampSec: number;
}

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
  /** Any detected moment that falls outside [sharedMinRelSec, sharedMaxRelSec] due to clip trims */
  excludedMoments: ExcludedComparisonMoment[];
  /** True only when sync works AND every detected toss/knee moment appears inside the shared window */
  evidenceCompleteInSharedWindow: boolean;
  /** Focused quarter-speed replay window around both serves' tossing-hand -> knee sequence */
  evidenceWindowRel: { startRelSec: number; endRelSec: number } | null;
  /** Whether the subject's anchor or secondary moment came from a manual user correction */
  userAnchorIsManual: boolean;
  userSecondaryIsManual: boolean;
}

export interface ComparisonInsight {
  status:
    | 'measurable_difference'
    | 'too_close_to_tell'
    | 'trimmed_out_of_shared_window'
    | 'missing_user_event'
    | 'missing_ref_event';
  sentence: string;
  whatToLookFor: string;
  clickable: boolean;
  evidenceWindowRel: { startRelSec: number; endRelSec: number } | null;
  excludedMoments: ExcludedComparisonMoment[];
  nextStep: string;
  neutralReminder: string;
  /** Signed difference in ms: userDeltaMs - refDeltaMs (negative = subject knees open sooner) */
  diffMs: number | null;
  userDeltaMs: number | null;
  refDeltaMs: number | null;
  distinguishableThresholdMs: number;
  usesUserCorrection: boolean;
  missingUserMoments: Array<'toss_peak' | 'leg_extension'>;
}

export interface ComparisonInsightOptions {
  referenceName?: string;
  /** True ONLY when pairing the bundled Sample player clip with the pro reference clip. */
  isDemoComparison?: boolean;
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

function describeMomentLabel(moment: 'toss_peak' | 'leg_extension'): string {
  return moment === 'toss_peak'
    ? 'highest point of the tossing hand'
    : 'knees beginning to straighten';
}

/**
 * Computes a pure time-shift synchronization plan between a subject serve and a reference serve.
 * Preserves each player's real rhythm (1:1 time mapping, zero time-stretching), restricts
 * playback strictly to the shared trim overlap, and flags any moment cut outside that overlap.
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
      excludedMoments: [],
      evidenceCompleteInSharedWindow: false,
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
  const canSync = sharedDurationSec > 0.05;

  const userSecondaryRelSec =
    userSecondaryEvent.detected && userSecondaryEvent.timestampSec !== null
      ? userSecondaryEvent.timestampSec - userAnchorSec
      : null;
  const refSecondaryRelSec =
    refSecondaryEvent.detected && refSecondaryEvent.timestampSec !== null
      ? refSecondaryEvent.timestampSec - refAnchorSec
      : null;

  // Verify whether EVERY detected event actually falls inside the shared playback window
  const TOL = 0.015;
  const excludedMoments: ExcludedComparisonMoment[] = [];
  const isInsideShared = (rel: number) =>
    canSync && rel >= sharedMinRelSec - TOL && rel <= sharedMaxRelSec + TOL;

  if (!isInsideShared(0)) {
    if (userRelStart > TOL || userRelEnd < -TOL) {
      excludedMoments.push({ player: 'subject', moment: anchor, timestampSec: userAnchorSec });
    }
    if (refRelStart > TOL || refRelEnd < -TOL) {
      excludedMoments.push({ player: 'reference', moment: anchor, timestampSec: refAnchorSec });
    }
  }
  if (userSecondaryRelSec !== null && userSecondaryEvent.timestampSec !== null) {
    if (!isInsideShared(userSecondaryRelSec)) {
      excludedMoments.push({
        player: 'subject',
        moment: secondaryKey,
        timestampSec: userSecondaryEvent.timestampSec,
      });
    }
  }
  if (refSecondaryRelSec !== null && refSecondaryEvent.timestampSec !== null) {
    if (!isInsideShared(refSecondaryRelSec)) {
      excludedMoments.push({
        player: 'reference',
        moment: secondaryKey,
        timestampSec: refSecondaryEvent.timestampSec,
      });
    }
  }

  const evidenceCompleteInSharedWindow =
    canSync &&
    excludedMoments.length === 0 &&
    userSecondaryRelSec !== null &&
    refSecondaryRelSec !== null;

  let evidenceWindowRel: { startRelSec: number; endRelSec: number } | null = null;
  if (evidenceCompleteInSharedWindow && userSecondaryRelSec !== null && refSecondaryRelSec !== null) {
    const earliest = Math.min(0, userSecondaryRelSec, refSecondaryRelSec);
    const latest = Math.max(0, userSecondaryRelSec, refSecondaryRelSec);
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
    canSync,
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
    excludedMoments,
    evidenceCompleteInSharedWindow,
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
 * Produces one plain-English observation, a visual "What to look for" cue, and one practical
 * 3-serve repeatability check strictly grounded in the measured timing from both clips.
 * Never promises a replay if a trim excludes an event, never invents a comparison when a moment
 * is missing, never calls a sample "Your serve", and never frames a difference from one pro as a fault.
 */
export function buildComparisonInsight(
  userAnalysis: ServeTimingAnalysis,
  referenceAnalysis: ServeTimingAnalysis,
  syncPlan: ComparisonSyncPlan,
  referenceNameOrOptions: string | ComparisonInsightOptions = 'Zarina Diyas',
): ComparisonInsight {
  const opts: ComparisonInsightOptions =
    typeof referenceNameOrOptions === 'string'
      ? { referenceName: referenceNameOrOptions, isDemoComparison: false }
      : referenceNameOrOptions;
  const referenceName = opts.referenceName ?? 'Zarina Diyas';
  const isDemo = Boolean(opts.isDemoComparison);

  const subjectPossessive = isDemo ? 'Sample player’s' : 'your';
  const subjectPossessiveCap = isDemo ? 'Sample player’s' : 'Your';
  const refPossessive = formatPossessive(referenceName);

  const neutralReminder =
    'A difference from one tour player on one serve is not a technique fault or an ideal timing target—every server has their own rhythm.';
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
        ? `neither the highest point of ${subjectPossessive} tossing hand nor knee straightening could be verified automatically`
        : missingUserMoments[0] === 'toss_peak'
          ? `the highest point of ${subjectPossessive} tossing hand couldn’t be verified automatically`
          : `${subjectPossessive} knees beginning to straighten couldn’t be verified automatically`;
    return {
      status: 'missing_user_event',
      sentence: `No timing difference was calculated because ${missingText}. Mark the moment manually to compare.`,
      whatToLookFor:
        'Scrub the clip frame by frame to find the exact frame where the missing movement happens, then mark it manually.',
      clickable: false,
      evidenceWindowRel: null,
      excludedMoments: [],
      nextStep:
        'Use the manual marker below to set the missing moment yourself, or record three serves from a clear side view showing shoes to tossing hand.',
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
      sentence: `Timing comparison is unavailable because a reference moment couldn’t be verified in ${refPossessive} clip.`,
      whatToLookFor: 'Inspect each clip individually to review the visible moments.',
      clickable: false,
      evidenceWindowRel: null,
      excludedMoments: [],
      nextStep: 'Inspect the clips separately or upload another serve to compare.',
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

  // Guard: If either clip's trim cuts a detected moment out of the shared overlap window,
  // explain WHICH moment is missing and refuse to promise a replay that cannot show the evidence.
  if (!syncPlan.evidenceCompleteInSharedWindow && syncPlan.excludedMoments.length > 0) {
    const excludedList = syncPlan.excludedMoments
      .map((m) => {
        const who = m.player === 'subject' ? subjectPossessive : refPossessive;
        return `${who} ${describeMomentLabel(m.moment)} (${m.timestampSec.toFixed(2)}s)`;
      })
      .join(' and ');

    return {
      status: 'trimmed_out_of_shared_window',
      sentence: `The shared playback window cuts off ${excludedList}, so a synced replay can’t show both moments together.`,
      whatToLookFor:
        'Widen the trim around the serve so both clips include footage before the tossing hand peaks and after the knees straighten, or inspect the clips separately.',
      clickable: false,
      evidenceWindowRel: null,
      excludedMoments: syncPlan.excludedMoments,
      nextStep: isDemo
        ? 'Switch sync points or inspect each serve separately to view the cut-off moment.'
        : 'Widen your clip trim by ~0.5 seconds on both sides, or inspect your serve separately.',
      neutralReminder,
      diffMs,
      userDeltaMs,
      refDeltaMs,
      distinguishableThresholdMs,
      usesUserCorrection,
      missingUserMoments: [],
    };
  }

  const manualTag = usesUserCorrection ? ' (using your manual marker)' : '';

  if (Math.abs(diffMs) <= distinguishableThresholdMs) {
    return {
      status: 'too_close_to_tell',
      sentence: `The timing between the highest point of the tossing hand and knee straightening is too close to distinguish from ${refPossessive} serve at these frame rates${manualTag}.`,
      whatToLookFor:
        'Watch both players’ tossing wrists reach their highest point together, then see how closely their knees begin straightening.',
      clickable: syncPlan.evidenceCompleteInSharedWindow && syncPlan.evidenceWindowRel !== null,
      evidenceWindowRel: syncPlan.evidenceWindowRel,
      excludedMoments: [],
      nextStep: isDemo
        ? 'Upload three of your own serves from a steady side view (60 fps if available) to see how consistent your own timing is.'
        : 'Record three more serves from this same side angle (60 fps if available) and check whether the same timing repeats.',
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
    sentence = `After ${subjectPossessive} tossing hand reached its highest point, ${subjectPossessive} knees started straightening about ${absSecText} seconds ${direction} than in ${refPossessive} serve${manualTag}.`;
  } else if (userDeltaMs < 0 && refDeltaMs >= 0) {
    sentence = `${subjectPossessiveCap} knees started straightening before the highest point of the tossing hand—about ${absSecText} seconds earlier relative to the toss than in ${refPossessive} serve${manualTag}.`;
  } else {
    const direction = diffMs < 0 ? 'sooner' : 'later';
    sentence = `Relative to the highest point of the tossing hand, ${subjectPossessive} knees started straightening about ${absSecText} seconds ${direction} than in ${refPossessive} serve${manualTag}.`;
  }

  const whatToLookFor =
    diffMs < 0
      ? `Watch both tossing wrists peak together at 0.00s, then look at ${subjectPossessive} knees—they begin opening while ${referenceName} is still loading in her knee bend.`
      : `Watch both tossing wrists peak together at 0.00s, then look at ${refPossessive} knees—they begin opening while ${subjectPossessive} legs are still bent.`;

  const nextStep = isDemo
    ? 'Ready to check your own serve? Film three consecutive serves from a clear side view and check whether the same timing repeats across all three.'
    : usesUserCorrection
      ? 'This comparison uses your manual marker—record three more serves from this same side angle with your full body clear to check whether the same timing repeats.'
      : 'Record three more serves from this same side angle and check whether the same timing between your highest tossing hand and knee straightening repeats across all three.';

  return {
    status: 'measurable_difference',
    sentence,
    whatToLookFor,
    clickable: syncPlan.evidenceCompleteInSharedWindow && syncPlan.evidenceWindowRel !== null,
    evidenceWindowRel: syncPlan.evidenceWindowRel,
    excludedMoments: [],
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

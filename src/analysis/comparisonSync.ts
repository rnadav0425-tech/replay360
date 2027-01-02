import type {
  ComparisonSyncAnchor,
  DetectedEvent,
  ServeTimingAnalysis,
} from '../types/analysis';
import {
  evaluatePairRealTimePolicy,
  isRealTimeTimingAllowed,
} from './recordingSpeedPolicy';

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
  /** Focused quarter-speed replay window centered around the selected sync anchor and secondary events */
  evidenceWindowRel: { startRelSec: number; endRelSec: number } | null;
  /** Whether the subject's anchor or secondary moment came from a manual user correction */
  userAnchorIsManual: boolean;
  userSecondaryIsManual: boolean;
}

export interface ComparisonInsight {
  status:
    | 'measurable_difference'
    | 'too_close_to_tell'
    | 'non_normal_speed'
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
  /** Signed difference in ms: userDeltaMs - refDeltaMs (ALWAYS null when either clip is non-normal speed) */
  diffMs: number | null;
  userDeltaMs: number | null;
  refDeltaMs: number | null;
  distinguishableThresholdMs: number;
  usesUserCorrection: boolean;
  missingUserMoments: Array<'toss_peak' | 'leg_extension'>;
  /** True when either clip is slow_motion or unknown, withholding real-time millisecond claims */
  realTimeWithheld?: boolean;
  playbackSpeedNote?: string;
}

export interface ComparisonInsightOptions {
  /** Label for the left/subject clip (defaults to "Your serve") */
  subjectLabel?: string;
  /** Label for the right/comparison clip (defaults to "Second serve") */
  referenceName?: string;
  /** True only when comparing against a verified professional reference clip */
  isReferencePro?: boolean;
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

function formatSignedSec(relSec: number | null): string {
  if (relSec === null) return '—';
  if (Math.abs(relSec) < 0.005) return '0.00s';
  return `${relSec > 0 ? '+' : ''}${relSec.toFixed(2)}s`;
}

function describeMomentLabel(moment: 'toss_peak' | 'leg_extension'): string {
  return moment === 'toss_peak'
    ? 'highest point of the tossing hand'
    : 'knees beginning to straighten';
}

/**
 * Computes a pure time-shift synchronization plan between a subject serve and a comparison serve.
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
 * Produces one plain-English observation, a sync-aware visual "What to look for" cue, and one
 * practical repeatability check strictly grounded in the measured timing from both clips.
 * Switching syncPlan.anchor updates whatToLookFor and evidenceWindowRel without changing the
 * underlying measured interval (userDeltaMs, refDeltaMs, diffMs).
 */
export function buildComparisonInsight(
  userAnalysis: ServeTimingAnalysis,
  referenceAnalysis: ServeTimingAnalysis,
  syncPlan: ComparisonSyncPlan,
  referenceNameOrOptions: string | ComparisonInsightOptions = 'Serve B',
): ComparisonInsight {
  const opts: ComparisonInsightOptions =
    typeof referenceNameOrOptions === 'string'
      ? { referenceName: referenceNameOrOptions }
      : referenceNameOrOptions;

  const subjectLabel = opts.subjectLabel?.trim() || 'Your serve';
  const referenceName = opts.referenceName?.trim() || 'Serve B';
  const isReferencePro = Boolean(opts.isReferencePro);

  const isYourServe = subjectLabel.toLowerCase() === 'your serve';
  const subjectPossessive = isYourServe ? 'your' : formatPossessive(subjectLabel);
  const subjectPossessiveCap = isYourServe ? 'Your' : formatPossessive(subjectLabel);

  const isServeB = referenceName.toLowerCase() === 'serve b';
  const refPossessive = isServeB ? 'Serve B’s' : formatPossessive(referenceName);
  const refInPhrase = isServeB ? 'Serve B' : `${formatPossessive(referenceName)} serve`;

  const neutralReminder = isReferencePro
    ? 'A difference from one tour player on one serve is not a technique fault or an ideal timing target—every server has their own rhythm.'
    : 'A difference between two serves is an observation, not automatically a fault—compare multiple serves from the same angle before changing your rhythm.';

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
      sentence: `Timing comparison is unavailable because a moment couldn’t be verified in ${refInPhrase}.`,
      whatToLookFor: 'Inspect each clip individually or choose another comparison serve with full body visibility.',
      clickable: false,
      evidenceWindowRel: null,
      excludedMoments: [],
      nextStep: 'Inspect the clips separately or pick another clear side-view serve to compare.',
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

  const userDeltaRawMs = Math.round(
    (userAnalysis.legExtensionOnset.timestampSec! - userAnalysis.tossWristPeak.timestampSec!) *
      1000,
  );
  const refDeltaRawMs = Math.round(
    (referenceAnalysis.legExtensionOnset.timestampSec -
      referenceAnalysis.tossWristPeak.timestampSec) *
      1000,
  );

  const pairSpeedPolicy = evaluatePairRealTimePolicy(
    userAnalysis,
    referenceAnalysis,
    subjectLabel,
    referenceName,
  );

  // Guard 1: Shared real-time recording speed policy.
  // If EITHER recording is 'slow_motion' or 'unknown', allow visual playback & event alignment
  // but NEVER compute or claim a raw millisecond difference or "sooner/later" comparison!
  if (!pairSpeedPolicy.allowed) {
    const userDeltaMs = isRealTimeTimingAllowed(userAnalysis) ? userDeltaRawMs : null;
    const refDeltaMs = isRealTimeTimingAllowed(referenceAnalysis) ? refDeltaRawMs : null;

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
        nextStep:
          'Widen your clip trim by ~0.5 seconds on both sides, switch sync points, or inspect each serve separately.',
        neutralReminder,
        diffMs: null,
        userDeltaMs,
        refDeltaMs,
        distinguishableThresholdMs,
        usesUserCorrection,
        missingUserMoments: [],
        realTimeWithheld: true,
        playbackSpeedNote: pairSpeedPolicy.playbackSpeedNote,
      };
    }

    const whatToLookFor =
      syncPlan.anchor === 'toss_peak'
        ? `Both serves are aligned at the highest point of the tossing hand for visual comparison only. Watch each player’s knee bend and posture without comparing raw clock times—${pairSpeedPolicy.playbackSpeedNote}`
        : `Both serves are aligned where the knees begin to straighten for visual comparison only. Watch each player’s tossing arm and body shape without comparing raw clock times—${pairSpeedPolicy.playbackSpeedNote}`;

    return {
      status: 'non_normal_speed',
      sentence: pairSpeedPolicy.reason!,
      whatToLookFor,
      clickable: syncPlan.evidenceCompleteInSharedWindow && syncPlan.evidenceWindowRel !== null,
      evidenceWindowRel: syncPlan.evidenceWindowRel,
      excludedMoments: [],
      nextStep:
        'To measure real-time millisecond differences between serves, record both clips at normal speed (for example 30 fps or 60 fps regular video) and compare them again.',
      neutralReminder,
      diffMs: null,
      userDeltaMs,
      refDeltaMs,
      distinguishableThresholdMs,
      usesUserCorrection,
      missingUserMoments: [],
      realTimeWithheld: true,
      playbackSpeedNote: pairSpeedPolicy.playbackSpeedNote,
    };
  }

  const userDeltaMs = userDeltaRawMs;
  const refDeltaMs = refDeltaRawMs;
  const diffMs = userDeltaMs - refDeltaMs;

  // Guard 2: If either clip's trim cuts a detected moment out of the shared overlap window,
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
      nextStep:
        'Widen your clip trim by ~0.5 seconds on both sides, switch sync points, or inspect each serve separately.',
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
  const userSecRelText = formatSignedSec(syncPlan.userSecondaryRelSec);
  const refSecRelText = formatSignedSec(syncPlan.refSecondaryRelSec);

  if (Math.abs(diffMs) <= distinguishableThresholdMs) {
    const whatToLookFor =
      syncPlan.anchor === 'toss_peak'
        ? `Both serves align at 0.00s when the tossing hand reaches its highest point. Watch how closely both players’ knees begin straightening afterward (${userSecRelText} vs. ${refSecRelText}).`
        : `Both serves align at 0.00s when the knees begin to straighten. Look relative to 0.00s to see how closely both players’ tossing hands peaked (${userSecRelText} vs. ${refSecRelText}).`;

    return {
      status: 'too_close_to_tell',
      sentence: `We can’t separate these timings at this frame rate—the difference from ${refInPhrase} is too close to distinguish${manualTag}.`,
      whatToLookFor,
      clickable: syncPlan.evidenceCompleteInSharedWindow && syncPlan.evidenceWindowRel !== null,
      evidenceWindowRel: syncPlan.evidenceWindowRel,
      excludedMoments: [],
      nextStep:
        'Record three more serves from this same side angle (60 fps if available) and check whether the same timing repeats.',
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
    sentence = `After ${subjectPossessive} tossing hand reached its highest point, ${subjectPossessive} knees started straightening about ${absSecText} seconds ${direction} than in ${refInPhrase}${manualTag}.`;
  } else if (userDeltaMs < 0 && refDeltaMs >= 0) {
    sentence = `${subjectPossessiveCap} knees started straightening before the highest point of the tossing hand—about ${absSecText} seconds earlier relative to the toss than in ${refInPhrase}${manualTag}.`;
  } else {
    const direction = diffMs < 0 ? 'sooner' : 'later';
    sentence = `Relative to the highest point of the tossing hand, ${subjectPossessive} knees started straightening about ${absSecText} seconds ${direction} than in ${refInPhrase}${manualTag}.`;
  }

  let whatToLookFor: string;
  if (syncPlan.anchor === 'toss_peak') {
    whatToLookFor =
      diffMs < 0
        ? `Both serves align at 0.00s at the highest point of the tossing hand. Watch the knees next: ${subjectPossessive} knees begin straightening around ${userSecRelText}, while ${refPossessive} knees begin straightening around ${refSecRelText}.`
        : `Both serves align at 0.00s at the highest point of the tossing hand. Watch the knees next: ${refPossessive} knees begin straightening around ${refSecRelText}, while ${subjectPossessive} knees begin straightening around ${userSecRelText}.`;
  } else {
    // Aligned at knees beginning to straighten (0.00s): compare when each player's tossing hand peaked relative to knee drive
    whatToLookFor =
      diffMs < 0
        ? `Both serves align at 0.00s when the knees begin to straighten. Look for the tossing hand relative to knee drive: ${subjectPossessive} tossing hand peaked closer to knee straightening (${userSecRelText}), while ${refPossessive} tossing hand peaked earlier (${refSecRelText}).`
        : `Both serves align at 0.00s when the knees begin to straighten. Look for the tossing hand relative to knee drive: ${subjectPossessive} tossing hand peaked earlier before knee straightening (${userSecRelText}), while ${refPossessive} tossing hand peaked closer to knee straightening (${refSecRelText}).`;
  }

  const nextStep = usesUserCorrection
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

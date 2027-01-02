import type {
  BlindValidationMarkers,
  DetectedEvent,
  ServeResultTag,
  ServeTimingAnalysis,
  TimestampPrecision,
  VideoMetadata,
} from '../types/analysis';
import {
  detectKneesStillBendingAtTossPeak,
  formatServeResultTag,
} from '../analysis/consistencyAnalyzer';
import {
  describeSingleNonNormalReason,
  getRecordingSpeed,
  isRealTimeTimingAllowed,
} from '../analysis/recordingSpeedPolicy';

export interface MomentCardViewModel {
  id: 'toss_peak' | 'leg_extension';
  title: string;
  detected: boolean;
  timestampText: string;
  provenanceLabel: 'Estimated' | 'Manually marked' | "Couldn't verify";
  detailLine: string;
  thumbnailDataUrl: string | null;
  targetTimestampSec: number | null;
  canNarrowClip: boolean;
}

export interface PlainEnglishSummary {
  headline: string;
  sentence: string;
}

export interface ServeCoachingGuidance {
  kind: 'supported' | 'needs_better_footage' | 'device_retry';
  kicker: string;
  /** Strictly separates camera-only observation from user-adjusted / mixed observation */
  evidenceLayerTitle: 'What the camera saw' | 'What the camera saw + what you marked' | 'What you marked';
  /** Separated camera measurement grounded in frames */
  observation: string;
  /** Explicit summary of manual adjustments when the athlete corrected one or both moments */
  manualCorrectionNote?: string | null;
  /** Compact speed caveat placed beside withheld real-time numbers */
  speedCaveat?: string | null;
  /** Separated athlete-reported note (only when athlete tagged an optional result) */
  athleteReportedNote?: string | null;
  showMeTarget:
    | { mode: 'replay_both'; label: string }
    | { mode: 'moment'; target: 'toss_peak' | 'leg_extension'; timestampSec: number; label: string }
    | null;
  experimentLabel: string;
  exerciseTitle: string;
  exerciseSteps: string;
  nextRecordingCheck: string;
}

export function formatMomentTimestamp(
  timestampSec: number | null,
  precision: TimestampPrecision,
): string {
  if (timestampSec === null) return "Couldn't verify";
  const formatted = `${timestampSec.toFixed(2)}s`;
  return precision === 'approximate_seek' ? `~${formatted} (approx.)` : formatted;
}

export function getProvenanceLabel(
  event: DetectedEvent,
): 'Estimated' | 'Manually marked' | "Couldn't verify" {
  if (!event.detected) return "Couldn't verify";
  return event.origin === 'user_adjusted' ? 'Manually marked' : 'Estimated';
}

function normalizeReasonFragment(reason: string | undefined, fallback: string): string {
  const raw = (reason ?? fallback).trim().replace(/\.+$/, '');
  if (!raw) return fallback;
  return raw.charAt(0).toLowerCase() + raw.slice(1);
}

function buildManualSeparation(analysis: ServeTimingAnalysis): {
  evidenceLayerTitle: ServeCoachingGuidance['evidenceLayerTitle'];
  manualCorrectionNote: string | null;
} {
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const tossManual = toss.detected && toss.origin === 'user_adjusted';
  const legManual = leg.detected && leg.origin === 'user_adjusted';
  const tossAuto = toss.detected && toss.origin !== 'user_adjusted';
  const legAuto = leg.detected && leg.origin !== 'user_adjusted';
  const precision = analysis.cadence.timestampPrecision;

  if (tossManual && legManual) {
    return {
      evidenceLayerTitle: 'What you marked',
      manualCorrectionNote: `You marked both moments (tossing hand ${formatMomentTimestamp(toss.timestampSec, precision)}, knees ${formatMomentTimestamp(leg.timestampSec, precision)}).`,
    };
  }
  if (tossManual && legAuto) {
    return {
      evidenceLayerTitle: 'What the camera saw + what you marked',
      manualCorrectionNote: `You marked the tossing hand (${formatMomentTimestamp(toss.timestampSec, precision)}); the camera estimated knee straightening (${formatMomentTimestamp(leg.timestampSec, precision)}).`,
    };
  }
  if (tossManual && !leg.detected) {
    return {
      evidenceLayerTitle: 'What you marked',
      manualCorrectionNote: `You marked the tossing hand (${formatMomentTimestamp(toss.timestampSec, precision)}). We couldn’t verify the knees.`,
    };
  }
  if (legManual && tossAuto) {
    return {
      evidenceLayerTitle: 'What the camera saw + what you marked',
      manualCorrectionNote: `You marked the knees (${formatMomentTimestamp(leg.timestampSec, precision)}); the camera estimated the tossing hand (${formatMomentTimestamp(toss.timestampSec, precision)}).`,
    };
  }
  if (legManual && !toss.detected) {
    return {
      evidenceLayerTitle: 'What you marked',
      manualCorrectionNote: `You marked the knees (${formatMomentTimestamp(leg.timestampSec, precision)}). We couldn’t verify the tossing hand.`,
    };
  }
  return {
    evidenceLayerTitle: 'What the camera saw',
    manualCorrectionNote: null,
  };
}

function buildSecondarySpeedCaveat(recSpeed: ReturnType<typeof getRecordingSpeed>): string | null {
  if (isRealTimeTimingAllowed(recSpeed)) return null;
  return recSpeed === 'slow_motion'
    ? 'Real-world milliseconds are withheld because this clip is already slowed down.'
    : 'Real-world milliseconds are withheld because original recording speed was left as Not sure (tap Adjust clip to confirm Normal speed).';
}

export const UNIFIED_FRAMING_INSTRUCTION =
  'Move back until your shoes and fully raised tossing hand fit with space above.';

export const TOO_CLOSE_TO_TELL_HEADLINE =
  'I can see both moments, but I can’t tell which came first at this frame rate.';

/**
 * Single unified description of what was verified in a serve clip.
 * Strict decision hierarchy:
 *   1) Unreadable / missing player / skipped frames
 *   2) Missing or unreliable body checkpoints (NEVER hidden by slow-motion or unknown speed)
 *   3) Resolvable visible order at available frame resolution
 *   4) Recording-speed restrictions on real-world millisecond interval claims
 */
export interface UnifiedServeEvidence {
  stage:
    | 'no_person'
    | 'device_skipped'
    | 'missing_knees'
    | 'missing_toss'
    | 'missing_both'
    | 'both_too_close'
    | 'both_ordered';
  tossDetected: boolean;
  legDetected: boolean;
  tossManual: boolean;
  legManual: boolean;
  realTimeAllowed: boolean;
  recordingSpeed: ReturnType<typeof getRecordingSpeed>;
  speedCaveat: string | null;
  evidenceLayerTitle: ServeCoachingGuidance['evidenceLayerTitle'];
  manualCorrectionNote: string | null;
}

export function describeServeEvidence(analysis: ServeTimingAnalysis): UnifiedServeEvidence {
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const recordingSpeed = getRecordingSpeed(analysis);
  const realTimeAllowed = isRealTimeTimingAllowed(recordingSpeed);
  const speedCaveat = buildSecondarySpeedCaveat(recordingSpeed);
  const { evidenceLayerTitle, manualCorrectionNote } = buildManualSeparation(analysis);
  const tossManual = toss.detected && toss.origin === 'user_adjusted';
  const legManual = leg.detected && leg.origin === 'user_adjusted';

  let stage: UnifiedServeEvidence['stage'];
  if (isNoPersonAnalysis(analysis) && !toss.detected && !leg.detected) {
    stage = 'no_person';
  } else if (isDeviceSkippedAnalysis(analysis)) {
    stage = 'device_skipped';
  } else if (toss.detected && toss.timestampSec !== null && !leg.detected) {
    stage = 'missing_knees';
  } else if (!toss.detected && leg.detected && leg.timestampSec !== null) {
    stage = 'missing_toss';
  } else if (!toss.detected && !leg.detected) {
    stage = 'missing_both';
  } else if (analysis.timing.category === 'too_close_to_tell') {
    stage = 'both_too_close';
  } else {
    stage = 'both_ordered';
  }

  return {
    stage,
    tossDetected: toss.detected,
    legDetected: leg.detected,
    tossManual,
    legManual,
    realTimeAllowed,
    recordingSpeed,
    speedCaveat,
    evidenceLayerTitle,
    manualCorrectionNote,
  };
}

/**
 * Builds one plain-English headline + sentence describing strictly what was observed in this clip.
 * Uses the unified evidence hierarchy so speed flags NEVER hide missing body checkpoints or framing bugs.
 */
export function buildPlainEnglishSummary(
  analysis: ServeTimingAnalysis,
  playerDisplayName?: string,
): PlainEnglishSummary {
  const ev = describeServeEvidence(analysis);
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const precision = analysis.cadence.timestampPrecision;

  // 1. Analysis / decoding failures
  if (ev.stage === 'device_skipped') {
    const gapText =
      analysis.cadence.maxIntervalMs !== null
        ? ` (gaps up to ${Math.round(analysis.cadence.maxIntervalMs)} ms across ${analysis.cadence.uniqueDecodedFrameCount} decoded frames)`
        : '';
    return {
      headline: 'This device skipped part of the video',
      sentence: `Frame decoding skipped stretches of the clip${gapText}, so Replay 360 couldn’t verify either moment. Your video may be completely fine—try analyzing again or closing heavy browser tabs instead of refilming.`,
    };
  }

  if (ev.stage === 'no_person') {
    return {
      headline: 'We couldn’t see a player clearly enough',
      sentence: `No clear player body appeared in this clip, so Replay 360 didn’t estimate either moment. ${UNIFIED_FRAMING_INSTRUCTION}`,
    };
  }

  // 2. Missing or unreliable body checkpoints (ALWAYS ahead of recording-speed notes!)
  if (ev.stage === 'missing_knees') {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const tossActor = ev.tossManual
      ? `You marked your tossing hand at ${tossTime}`
      : `In this clip, your tossing hand peaked around ${tossTime}`;
    const reason = normalizeReasonFragment(
      leg.reasonIfUnavailable,
      'your knees were not visible enough to track opening',
    );
    const speedTail = !ev.realTimeAllowed
      ? ` Recording speed is also ${describeSingleNonNormalReason(ev.recordingSpeed)}, so real-world milliseconds stay withheld.`
      : '';
    return {
      headline: 'I found your tossing hand, but your knees aren’t visible enough to compare.',
      sentence: `${tossActor}, but knee straightening couldn’t be verified because ${reason}. No timing difference was estimated.${speedTail}`,
    };
  }

  if (ev.stage === 'missing_toss') {
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
    const legActor = ev.legManual
      ? `You marked your knees starting to straighten at ${legTime}`
      : `In this clip, your knees began to straighten around ${legTime}`;
    const reason = normalizeReasonFragment(
      toss.reasonIfUnavailable,
      'your tossing wrist was not clearly visible through a full rise and peak',
    );
    const speedTail = !ev.realTimeAllowed
      ? ` Recording speed is also ${describeSingleNonNormalReason(ev.recordingSpeed)}, so real-world milliseconds stay withheld.`
      : '';
    return {
      headline: 'I found your knees, but your tossing hand isn’t visible enough to compare.',
      sentence: `${legActor}, but the tossing-hand peak couldn’t be verified because ${reason}. No timing difference was estimated.${speedTail}`,
    };
  }

  if (ev.stage === 'missing_both') {
    const tossReason = normalizeReasonFragment(
      toss.reasonIfUnavailable,
      'the tossing wrist peak was unclear',
    );
    const legReason = normalizeReasonFragment(
      leg.reasonIfUnavailable,
      'knee straightening was unclear',
    );
    return {
      headline: 'Neither moment could be verified cleanly',
      sentence: `Replay 360 couldn’t verify either event in this clip (${tossReason}; ${legReason}), so no timing difference was estimated.`,
    };
  }

  // 3. Both checkpoints visible, but separated by less than available frame resolution
  if (ev.stage === 'both_too_close') {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
    if (!ev.realTimeAllowed) {
      const speedPhrase = describeSingleNonNormalReason(ev.recordingSpeed);
      return {
        headline: TOO_CLOSE_TO_TELL_HEADLINE,
        sentence: `Both checkpoints are visible in the frames below, but they fall within the clip’s frame spacing so the order can’t be separated. Real-world milliseconds are also withheld because this clip is ${speedPhrase}.`,
      };
    }
    return {
      headline: TOO_CLOSE_TO_TELL_HEADLINE,
      sentence: `Both checkpoints are visible (tossing wrist ${tossTime}, knees ${legTime}), but they fall within the clip’s local frame spacing, so Replay 360 can’t confirm which came first.`,
    };
  }

  // 4. Both checkpoints visible and order is distinguishable — apply recording-speed rule to real-world intervals
  if (!ev.realTimeAllowed) {
    const speedPhrase = describeSingleNonNormalReason(ev.recordingSpeed);
    const orderHeadline =
      analysis.timing.category === 'leg_after_toss_peak'
        ? 'Tossing hand peaked before knees started to straighten'
        : 'Knees started straightening before tossing hand peaked';
    return {
      headline: orderHeadline,
      sentence: `Both checkpoints are visible in the frames below—tap either image to inspect it. Real-world milliseconds are withheld because this clip is ${speedPhrase}.`,
    };
  }

  if (
    playerDisplayName &&
    toss.timestampSec !== null &&
    leg.timestampSec !== null
  ) {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
    const possessive = playerDisplayName.endsWith('s')
      ? `${playerDisplayName}’`
      : `${playerDisplayName}’s`;
    const absSec =
      analysis.timing.deltaMs !== null ? (Math.abs(analysis.timing.deltaMs) / 1000).toFixed(2) : null;

    let headline = analysis.timing.headline;
    if (analysis.timing.category === 'leg_after_toss_peak' && absSec !== null) {
      headline = `${possessive} knees began to straighten ${absSec}s after the tossing hand peaked.`;
    } else if (analysis.timing.category === 'leg_before_toss_peak' && absSec !== null) {
      headline = `${possessive} knees began to straighten ${absSec}s before the tossing hand peaked.`;
    }

    return {
      headline,
      sentence: `In this clip, the tossing wrist peaked around ${tossTime} and visible knee opening began around ${legTime}. Every server has their own rhythm—one serve isn’t an ideal target for everyone.`,
    };
  }

  return {
    headline: analysis.timing.headline,
    sentence: analysis.timing.neutralExplanation,
  };
}

export function buildServeCoachingGuidance(
  analysis: ServeTimingAnalysis,
  resultTag?: ServeResultTag | null,
): ServeCoachingGuidance {
  const ev = describeServeEvidence(analysis);
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const precision = analysis.cadence.timestampPrecision;

  const athleteReportedNote = resultTag
    ? `You marked this serve: ${formatServeResultTag(resultTag)}. Replay 360 does not detect ball flight or assume your timing caused that outcome.`
    : null;

  // 1. Device skipped frames / analysis failures
  if (ev.stage === 'device_skipped') {
    const gapText =
      analysis.cadence.maxIntervalMs !== null
        ? `gaps up to ${Math.round(analysis.cadence.maxIntervalMs)} ms`
        : 'large frame gaps';
    return {
      kind: 'device_retry',
      kicker: 'Playback capture check',
      evidenceLayerTitle: 'What the camera saw',
      observation: `Your browser skipped frames during analysis (${gapText}), so this serve was not evaluated yet.`,
      athleteReportedNote,
      showMeTarget: null,
      experimentLabel: 'What to try',
      exerciseTitle: 'Re-run on-device tracking',
      exerciseSteps:
        'Close heavy browser tabs and tap Analyze again. Your recording itself may already be clear.',
      nextRecordingCheck:
        'Verify that unique decoded frames match the clip length before reading timing measurements.',
    };
  }

  // 2. Missing or unreliable body checkpoints — ALWAYS prioritized ahead of recording speed!
  if (ev.stage === 'missing_knees' && toss.timestampSec !== null) {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const tossPhrase = ev.tossManual
      ? `You marked your tossing hand at ${tossTime}`
      : `Your tossing hand peak was visible around ${tossTime}`;
    const reason = normalizeReasonFragment(
      leg.reasonIfUnavailable,
      'your knees were not clearly visible through bend and extension',
    );
    return {
      kind: 'needs_better_footage',
      kicker: 'Better angle needed',
      evidenceLayerTitle: ev.evidenceLayerTitle,
      observation: `${tossPhrase}, but knee straightening couldn’t be verified because ${reason}.`,
      manualCorrectionNote: ev.manualCorrectionNote,
      speedCaveat: ev.speedCaveat,
      athleteReportedNote,
      showMeTarget: {
        mode: 'moment',
        target: 'toss_peak',
        timestampSec: toss.timestampSec,
        label: 'Show me',
      },
      experimentLabel: 'What to try (filming adjustment)',
      exerciseTitle: 'Adjust the crop or film again with your lower body in view',
      exerciseSteps: `${UNIFIED_FRAMING_INSTRUCTION} If your knees are visible in the original clip, widen the crop or trim; otherwise film from a steady side view with shoes and knees inside the frame.`,
      nextRecordingCheck:
        'Upload one side-view serve with full lower-body visibility so both checkpoints can be compared.',
    };
  }

  if (ev.stage === 'missing_toss' && leg.timestampSec !== null) {
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
    const legPhrase = ev.legManual
      ? `You marked your knees starting to straighten at ${legTime}`
      : `Your knees began straightening around ${legTime}`;
    const reason = normalizeReasonFragment(
      toss.reasonIfUnavailable,
      'your tossing wrist was obscured or cut off at the top of the frame',
    );
    const isTrimProblem =
      toss.unavailableCode === 'ambiguous_multiple_peaks' ||
      toss.unavailableCode === 'wrist_continuously_descending' ||
      toss.unavailableCode === 'wrist_still_rising_at_end';
    return {
      kind: 'needs_better_footage',
      kicker: 'Better angle needed',
      evidenceLayerTitle: ev.evidenceLayerTitle,
      observation: `${legPhrase}, but the highest point of your tossing hand couldn’t be verified because ${reason}.`,
      manualCorrectionNote: ev.manualCorrectionNote,
      speedCaveat: ev.speedCaveat,
      athleteReportedNote,
      showMeTarget: {
        mode: 'moment',
        target: 'leg_extension',
        timestampSec: leg.timestampSec,
        label: 'Show me',
      },
      experimentLabel: 'What to try (filming adjustment)',
      exerciseTitle: isTrimProblem
        ? 'Trim cleanly around one full serve'
        : 'Adjust the crop or film again with headroom above your tossing hand',
      exerciseSteps: isTrimProblem
        ? 'Adjust the clip handles to start just before your tossing arm lifts and end after your knees open, covering only one serve.'
        : `${UNIFIED_FRAMING_INSTRUCTION} Make sure your raised tossing wrist never leaves the top edge of the video.`,
      nextRecordingCheck:
        'Re-analyze the adjusted or refilmed clip so both checkpoints are visible inside the frame.',
    };
  }

  if (ev.stage === 'missing_both' || ev.stage === 'no_person') {
    const tossReason = normalizeReasonFragment(
      toss.reasonIfUnavailable,
      'the tossing wrist could not be tracked',
    );
    const legReason = normalizeReasonFragment(
      leg.reasonIfUnavailable,
      'knee opening could not be tracked',
    );
    return {
      kind: 'needs_better_footage',
      kicker: 'How to film a clearer attempt',
      evidenceLayerTitle: 'What the camera saw',
      observation: `This clip was too unclear to give serve timing feedback (${tossReason}; ${legReason}).`,
      speedCaveat: ev.speedCaveat,
      athleteReportedNote,
      showMeTarget: null,
      experimentLabel: 'What to try (filming adjustment)',
      exerciseTitle: 'Set up a clear side-view recording',
      exerciseSteps: `${UNIFIED_FRAMING_INSTRUCTION} Keep the phone steady to your side in even light with one server visible from start through landing.`,
      nextRecordingCheck:
        'Trim to a single serve from preparation through landing and run analysis again.',
    };
  }

  // 3. Both checkpoints visible, but order cannot be distinguished at available frame rate
  if (ev.stage === 'both_too_close') {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
    const minKneeText =
      analysis.kneeFlexionSummary.minKneeAngleDeg !== null && !ev.legManual
        ? ` (deepest visible 2D knee angle ~${Math.round(analysis.kneeFlexionSummary.minKneeAngleDeg)}°)`
        : '';
    return {
      kind: 'supported',
      kicker: 'What should I look at on my next serve?',
      evidenceLayerTitle: ev.evidenceLayerTitle,
      observation: ev.realTimeAllowed
        ? `${TOO_CLOSE_TO_TELL_HEADLINE} Both frames are visible (tossing hand ${tossTime}, knees ${legTime})${minKneeText}.`
        : `${TOO_CLOSE_TO_TELL_HEADLINE} Tap either frame below or press Show me to inspect both moments visually.`,
      manualCorrectionNote: ev.manualCorrectionNote,
      speedCaveat: ev.speedCaveat,
      athleteReportedNote,
      showMeTarget: { mode: 'replay_both', label: 'Show me' },
      experimentLabel: 'What to try (optional practice experiment)',
      exerciseTitle: 'Check rhythm repeatability across three relaxed serves',
      exerciseSteps:
        'Film three serves at 60 fps if your phone supports it, keeping your toss lift and knee load smooth and relaxed so finer timing differences stay visible.',
      nextRecordingCheck:
        'Use Check two more serves from this same side angle to see whether these moments stay tightly paired.',
    };
  }

  // 4. Both checkpoints visible and order is clearly distinguishable — apply recording-speed rule
  const kneesStillBending = detectKneesStillBendingAtTossPeak(analysis);

  if (!ev.realTimeAllowed) {
    const visualObs =
      analysis.timing.category === 'leg_after_toss_peak'
        ? kneesStillBending
          ? 'In this clip, your tossing hand reached the top while your knees were still bending. Tap Show me or either frame below to verify.'
          : 'In this clip, your tossing hand reached its highest point before your knees began straightening. Tap Show me or either frame below to verify.'
        : 'In this clip, your knees began straightening before your tossing hand reached its highest point. Tap Show me or either frame below to verify.';

    return {
      kind: 'supported',
      kicker: 'What should I look at on my next serve?',
      evidenceLayerTitle: ev.evidenceLayerTitle,
      observation: visualObs,
      manualCorrectionNote: ev.manualCorrectionNote,
      speedCaveat: ev.speedCaveat,
      athleteReportedNote,
      showMeTarget: { mode: 'replay_both', label: 'Watch the same moment' },
      experimentLabel: 'Practice experiment',
      exerciseTitle: 'Check whether this starting order repeats',
      exerciseSteps:
        'Keep your usual serve motion. Record three serves from this same side angle to see whether the same movement order repeats—and confirm Normal speed if you want to compare the time gaps.',
      nextRecordingCheck:
        'One serve cannot tell you whether this order repeats. Use Check two more serves from this same side angle.',
    };
  }

  const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
  const legTime = formatMomentTimestamp(leg.timestampSec, precision);
  const absSec =
    analysis.timing.deltaMs !== null ? (Math.abs(analysis.timing.deltaMs) / 1000).toFixed(2) : '0.00';
  const minKneeText =
    analysis.kneeFlexionSummary.minKneeAngleDeg !== null && !ev.legManual
      ? ` (deepest visible 2D knee angle ~${Math.round(analysis.kneeFlexionSummary.minKneeAngleDeg)}°)`
      : '';

  if (analysis.timing.category === 'leg_before_toss_peak') {
    return {
      kind: 'supported',
      kicker: 'What should I look at on my next serve?',
      evidenceLayerTitle: ev.evidenceLayerTitle,
      observation: `In this single serve, your knees began straightening at ${legTime}—about ${absSec}s before your tossing hand reached its highest point at ${tossTime}${minKneeText}. Neither order is automatically right or wrong.`,
      manualCorrectionNote: ev.manualCorrectionNote,
      athleteReportedNote,
      showMeTarget: { mode: 'replay_both', label: 'Watch the same moment' },
      experimentLabel: 'Practice experiment',
      exerciseTitle: 'Check whether your knees start first every time',
      exerciseSteps:
        'Keep your usual serve motion. Use the same starting rhythm for three attempts from this side angle, then check whether your knees keep straightening before your tossing hand peaks or whether the order shifts.',
      nextRecordingCheck:
        'One recording does not establish a pattern. Use Check two more serves from this same side angle to see whether this order repeats.',
    };
  }

  // leg_after_toss_peak — grounded strictly in observed tossing-hand / knee order (no unrelated balance/power claims)
  const afterObservation = kneesStillBending
    ? `In this single serve, your tossing hand reached the top at ${tossTime} while your knees were still bending, and visible knee straightening began about ${absSec}s later at ${legTime}${minKneeText}. Neither order is automatically ideal.`
    : `In this single serve, your tossing hand reached its highest point at ${tossTime} and visible knee straightening began about ${absSec}s later at ${legTime}${minKneeText}. Neither order is automatically ideal.`;

  return {
    kind: 'supported',
    kicker: 'What should I look at on my next serve?',
    evidenceLayerTitle: ev.evidenceLayerTitle,
    observation: afterObservation,
    manualCorrectionNote: ev.manualCorrectionNote,
    athleteReportedNote,
    showMeTarget: { mode: 'replay_both', label: 'Watch the same moment' },
    experimentLabel: 'Practice experiment',
    exerciseTitle: 'Check whether this starting order repeats',
    exerciseSteps:
      'Keep your usual serve motion. Use the same starting rhythm for three attempts from this side angle, then check whether your tossing hand keeps peaking before your knees straighten and whether the time gap stays steady.',
    nextRecordingCheck:
      'One serve cannot tell you whether this timing repeats. Use Check two more serves from this same side angle to test a 3-serve set.',
  };
}

export function buildMomentCards(
  analysis: ServeTimingAnalysis,
  playerDisplayName?: string,
): MomentCardViewModel[] {
  const precision = analysis.cadence.timestampPrecision;
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const isNamedReference = Boolean(playerDisplayName);

  const tossCard: MomentCardViewModel = {
    id: 'toss_peak',
    title: 'Tossing hand highest',
    detected: toss.detected,
    timestampText: formatMomentTimestamp(toss.timestampSec, precision),
    provenanceLabel: getProvenanceLabel(toss),
    detailLine: toss.detected
      ? toss.origin === 'user_adjusted'
        ? 'Marked manually by you on this clip.'
        : isNamedReference
          ? 'Tracks the tossing wrist only—not ball release or ball apex.'
          : 'Tracks your tossing wrist only—not ball release or ball apex.'
      : toss.reasonIfUnavailable ?? 'Tossing hand peak could not be verified.',
    thumbnailDataUrl: toss.thumbnailDataUrl ?? null,
    targetTimestampSec: toss.timestampSec,
    canNarrowClip:
      toss.unavailableCode === 'ambiguous_multiple_peaks' ||
      toss.unavailableCode === 'wrist_continuously_descending' ||
      toss.unavailableCode === 'wrist_still_rising_at_end',
  };

  const legCard: MomentCardViewModel = {
    id: 'leg_extension',
    title: 'Knees start to straighten',
    detected: leg.detected,
    timestampText: formatMomentTimestamp(leg.timestampSec, precision),
    provenanceLabel: getProvenanceLabel(leg),
    detailLine: leg.detected
      ? leg.origin === 'user_adjusted'
        ? 'Marked manually by you on this clip.'
        : analysis.legEvidenceSource === 'both'
          ? 'Estimated from consistent opening across both knees.'
          : isNamedReference
            ? `Estimated from the ${analysis.legEvidenceSource} leg, which stayed clearest in view.`
            : `Estimated from your ${analysis.legEvidenceSource} leg, which stayed clearest in view.`
      : leg.reasonIfUnavailable ?? 'Knee straightening start could not be verified.',
    thumbnailDataUrl: leg.thumbnailDataUrl ?? null,
    targetTimestampSec: leg.timestampSec,
    canNarrowClip: leg.unavailableCode === 'minimal_motion',
  };

  return [tossCard, legCard];
}

export function formatDiffMs(humanSec: number | null, autoSec: number | null): string {
  if (humanSec === null || autoSec === null) return '—';
  const diff = Math.round((autoSec - humanSec) * 1000);
  return `${diff >= 0 ? '+' : ''}${diff} ms`;
}

export interface ValidationReportParams {
  video: VideoMetadata;
  analysis: ServeTimingAnalysis;
  blind: BlindValidationMarkers;
  /** Defaults to false so personal/identifying filenames are never copied into reports. */
  includeFileName?: boolean;
}

/**
 * Generates a text-only Markdown validation report for local testing.
 * Omits original filenames by default to protect athlete privacy.
 */
export function buildValidationReportMarkdown({
  video,
  analysis,
  blind,
  includeFileName = false,
}: ValidationReportParams): string {
  const autoToss = analysis.autoTossWristPeak.timestampSec;
  const autoLeg = analysis.autoLegExtensionOnset.timestampSec;
  const humanDelta =
    blind.tossPeakSec !== null && blind.legExtensionSec !== null
      ? Math.round((blind.legExtensionSec - blind.tossPeakSec) * 1000)
      : null;
  const autoDelta = analysis.autoTiming.deltaMs;

  const clipLabel = includeFileName
    ? `\`${video.fileName}\``
    : video.isReferenceClip
      ? video.displayLabel ?? 'Verified reference serve'
      : 'Local serve clip';

  return [
    `### Local Serve Validation Entry (No Video Uploaded)`,
    `- **Clip:** ${clipLabel} (${video.width}×${video.height}, ${video.orientation}, trim ${analysis.trimWindow.startSec.toFixed(2)}s–${analysis.trimWindow.endSec.toFixed(2)}s)`,
    `- **Racket hand:** ${analysis.dominantHand}`,
    `- **Auto status:** ${analysis.status}`,
    `- **Decoding:** ${analysis.cadence.extractionMethod} (${analysis.cadence.uniqueDecodedFrameCount} unique frames / ${analysis.cadence.requestedSampleCount} samples, ${analysis.cadence.timestampPrecision})`,
    `- **Tossing hand highest:** Visual ${blind.tossPeakSec !== null ? `${blind.tossPeakSec.toFixed(2)}s` : '—'} | Auto ${autoToss !== null ? `${autoToss.toFixed(2)}s` : "couldn't verify"} | Diff: ${formatDiffMs(blind.tossPeakSec, autoToss)}`,
    `- **Knees begin to straighten:** Visual ${blind.legExtensionSec !== null ? `${blind.legExtensionSec.toFixed(2)}s` : '—'} | Auto ${autoLeg !== null ? `${autoLeg.toFixed(2)}s` : "couldn't verify"} | Diff: ${formatDiffMs(blind.legExtensionSec, autoLeg)}`,
    `- **Timing delta (leg − toss):** Visual ${humanDelta !== null ? `${humanDelta} ms` : '—'} | Auto ${autoDelta !== null ? `${autoDelta} ms` : '—'}`,
    `- **Classification:** ${blind.classification}`,
    blind.note.trim() ? `- **Note:** ${blind.note.trim()}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

export function isNoPersonAnalysis(analysis: ServeTimingAnalysis): boolean {
  return analysis.qualityIssues.some((q) => q.code === 'no_person_detected');
}

export function isDeviceSkippedAnalysis(analysis: ServeTimingAnalysis): boolean {
  return (
    !isNoPersonAnalysis(analysis) &&
    !analysis.tossWristPeak.detected &&
    !analysis.legExtensionOnset.detected &&
    (analysis.tossWristPeak.unavailableCode === 'device_skipped_frames' ||
      analysis.legExtensionOnset.unavailableCode === 'device_skipped_frames')
  );
}

export function hasAnyUserOverride(analysis: ServeTimingAnalysis): boolean {
  return (
    analysis.tossWristPeak.origin === 'user_adjusted' ||
    analysis.legExtensionOnset.origin === 'user_adjusted'
  );
}

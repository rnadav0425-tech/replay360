import type {
  BlindValidationMarkers,
  DetectedEvent,
  ServeResultTag,
  ServeTimingAnalysis,
  TimestampPrecision,
  VideoMetadata,
} from '../types/analysis';
import { formatServeResultTag } from '../analysis/consistencyAnalyzer';
import {
  describeSingleNonNormalReason,
  getRecordingSpeed,
  isRealTimeTimingAllowed,
  PLAYBACK_SPEED_CLARIFICATION,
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
  const tossManual = analysis.tossWristPeak.detected && analysis.tossWristPeak.origin === 'user_adjusted';
  const legManual =
    analysis.legExtensionOnset.detected && analysis.legExtensionOnset.origin === 'user_adjusted';
  const precision = analysis.cadence.timestampPrecision;

  if (tossManual && legManual) {
    return {
      evidenceLayerTitle: 'What you marked',
      manualCorrectionNote: `You manually marked both frames (tossing hand ${formatMomentTimestamp(analysis.tossWristPeak.timestampSec, precision)}, knees ${formatMomentTimestamp(analysis.legExtensionOnset.timestampSec, precision)}).`,
    };
  }
  if (tossManual) {
    return {
      evidenceLayerTitle: 'What the camera saw + what you marked',
      manualCorrectionNote: `You manually adjusted the tossing hand frame to ${formatMomentTimestamp(analysis.tossWristPeak.timestampSec, precision)}; the camera estimated knee straightening.`,
    };
  }
  if (legManual) {
    return {
      evidenceLayerTitle: 'What the camera saw + what you marked',
      manualCorrectionNote: `You manually adjusted the knee-straightening frame to ${formatMomentTimestamp(analysis.legExtensionOnset.timestampSec, precision)}; the camera estimated the tossing hand.`,
    };
  }
  return {
    evidenceLayerTitle: 'What the camera saw',
    manualCorrectionNote: null,
  };
}

/**
 * Builds one plain-English headline + sentence describing strictly what was observed in this clip.
 * - For slow-motion / unknown-speed clips with clean checkpoints, leads with the visible movement
 *   and puts a compact speed note alongside the withheld real-world milliseconds.
 * - Never invents a timing difference or coaching prescription when either moment is unclear.
 */
export function buildPlainEnglishSummary(
  analysis: ServeTimingAnalysis,
  playerDisplayName?: string,
): PlainEnglishSummary {
  const recSpeed = getRecordingSpeed(analysis);
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const precision = analysis.cadence.timestampPrecision;

  if (
    !toss.detected &&
    !leg.detected &&
    (toss.unavailableCode === 'device_skipped_frames' ||
      leg.unavailableCode === 'device_skipped_frames')
  ) {
    const gapText =
      analysis.cadence.maxIntervalMs !== null
        ? ` (gaps up to ${Math.round(analysis.cadence.maxIntervalMs)} ms across ${analysis.cadence.uniqueDecodedFrameCount} decoded frames)`
        : '';
    return {
      headline: 'This device skipped part of the video',
      sentence: `Frame decoding skipped stretches of the clip${gapText}, so Replay 360 couldn’t verify either moment. Your video may be completely fine—try analyzing again or closing heavy browser tabs instead of refilming.`,
    };
  }

  if (!isRealTimeTimingAllowed(recSpeed)) {
    const speedPhrase = describeSingleNonNormalReason(recSpeed);
    if (toss.detected && leg.detected && analysis.timing.available) {
      const orderHeadline =
        analysis.timing.category === 'leg_after_toss_peak'
          ? 'Tossing hand peaked before knees started to straighten'
          : analysis.timing.category === 'leg_before_toss_peak'
            ? 'Knees started straightening before tossing hand peaked'
            : 'Tossing hand peak and knee straightening happened close together';
      return {
        headline: orderHeadline,
        sentence: `Both checkpoints are visible in the frames below—tap either image to inspect it. Real-world milliseconds are withheld because this clip is ${speedPhrase}.`,
      };
    }
    return {
      headline: 'Visual replay ready — real-world timing withheld',
      sentence: `Because this recording is ${speedPhrase}, Replay 360 lets you inspect the frames visually without real-world millisecond claims. ${PLAYBACK_SPEED_CLARIFICATION}`,
    };
  }

  if (analysis.timing.available) {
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
      } else if (analysis.timing.category === 'too_close_to_tell') {
        headline = 'These moments are too close to tell which came first.';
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

  if (toss.detected && toss.timestampSec !== null && !leg.detected) {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const reason = normalizeReasonFragment(
      leg.reasonIfUnavailable,
      'the lower body was not clear enough to track knee opening',
    );
    return {
      headline: 'Tossing hand found — knees couldn’t be verified',
      sentence: `In this clip, the tossing hand peaked around ${tossTime}, but knee straightening couldn’t be verified because ${reason}. No timing difference was estimated.`,
    };
  }

  if (!toss.detected && leg.detected && leg.timestampSec !== null) {
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
    const reason = normalizeReasonFragment(
      toss.reasonIfUnavailable,
      'the tossing wrist was not clearly visible through a full rise and peak',
    );
    return {
      headline: 'Knees found — tossing hand couldn’t be verified',
      sentence: `In this clip, the knees began to straighten around ${legTime}, but the tossing-hand peak couldn’t be verified because ${reason}. No timing difference was estimated.`,
    };
  }

  if (
    !toss.detected &&
    !leg.detected &&
    (toss.unavailableCode === 'device_skipped_frames' ||
      leg.unavailableCode === 'device_skipped_frames')
  ) {
    const gapText =
      analysis.cadence.maxIntervalMs !== null
        ? ` (gaps up to ${Math.round(analysis.cadence.maxIntervalMs)} ms across ${analysis.cadence.uniqueDecodedFrameCount} decoded frames)`
        : '';
    return {
      headline: 'This device skipped part of the video',
      sentence: `Frame decoding skipped stretches of the clip${gapText}, so Replay 360 couldn’t verify either moment. Your video may be completely fine—try analyzing again or closing heavy browser tabs instead of refilming.`,
    };
  }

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

export function buildServeCoachingGuidance(
  analysis: ServeTimingAnalysis,
  resultTag?: ServeResultTag | null,
): ServeCoachingGuidance {
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const precision = analysis.cadence.timestampPrecision;
  const recSpeed = getRecordingSpeed(analysis);
  const { evidenceLayerTitle, manualCorrectionNote } = buildManualSeparation(analysis);

  const athleteReportedNote = resultTag
    ? `You marked this serve: ${formatServeResultTag(resultTag)}. Replay 360 does not detect ball flight or assume your timing caused that outcome.`
    : null;

  if (isDeviceSkippedAnalysis(analysis)) {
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

  if (!isRealTimeTimingAllowed(recSpeed)) {
    const speedCaveat =
      recSpeed === 'slow_motion'
        ? 'Real-world milliseconds are withheld because this clip is already slowed down.'
        : 'Real-world milliseconds are withheld because original recording speed was left as Not sure (tap Adjust clip to confirm Normal speed).';

    const visualObs =
      toss.detected && leg.detected && analysis.timing.available
        ? analysis.timing.category === 'leg_after_toss_peak'
          ? 'In this clip, your tossing hand reached its highest point before your knees began straightening. Tap either frame below or press Show me to watch the transition.'
          : analysis.timing.category === 'leg_before_toss_peak'
            ? 'In this clip, your knees began straightening before your tossing hand reached its highest point. Tap either frame below or press Show me to watch the transition.'
            : 'In this clip, your tossing hand peak and knee straightening occur very close together. Tap either frame below or press Show me to inspect the frames.'
        : 'Use the video player and checkpoints to inspect your motion visually.';

    return {
      kind: 'supported',
      kicker: 'What should I look at on my next serve?',
      evidenceLayerTitle,
      observation: visualObs,
      manualCorrectionNote,
      speedCaveat,
      athleteReportedNote,
      showMeTarget:
        toss.detected && leg.detected
          ? { mode: 'replay_both', label: 'Show me' }
          : toss.detected && toss.timestampSec !== null
            ? {
                mode: 'moment',
                target: 'toss_peak',
                timestampSec: toss.timestampSec,
                label: 'Show me',
              }
            : leg.detected && leg.timestampSec !== null
              ? {
                  mode: 'moment',
                  target: 'leg_extension',
                  timestampSec: leg.timestampSec,
                  label: 'Show me',
                }
              : null,
      experimentLabel: 'What to try (optional practice experiment)',
      exerciseTitle:
        recSpeed === 'unknown'
          ? 'Confirm normal speed or film 3 normal-speed serves'
          : 'Record 3 normal-speed serves from this same side angle',
      exerciseSteps:
        recSpeed === 'unknown'
          ? 'If this clip was recorded at normal phone speed, tap Adjust clip and pick Normal speed to unlock exact seconds—or keep reviewing visually.'
          : 'Use your phone’s normal-speed camera (30 or 60 fps) so Replay 360 can measure real-world timing across three serves.',
      nextRecordingCheck:
        'Use Check two more serves to see whether this visual sequence repeats.',
    };
  }

  if (analysis.timing.available && analysis.timing.deltaMs !== null) {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
    const absSec = (Math.abs(analysis.timing.deltaMs) / 1000).toFixed(2);
    const minKneeText =
      analysis.kneeFlexionSummary.minKneeAngleDeg !== null
        ? ` (deepest visible 2D knee angle ~${Math.round(analysis.kneeFlexionSummary.minKneeAngleDeg)}°)`
        : '';

    if (analysis.timing.category === 'leg_before_toss_peak') {
      return {
        kind: 'supported',
        kicker: 'What should I look at on my next serve?',
        evidenceLayerTitle,
        observation: `In this single serve, your knees began straightening at ${legTime}—about ${absSec}s before your tossing hand reached its highest point at ${tossTime}${minKneeText}. Neither order is automatically right or wrong.`,
        manualCorrectionNote,
        athleteReportedNote,
        showMeTarget: { mode: 'replay_both', label: 'Show me' },
        experimentLabel: 'What to try (optional practice experiment)',
        exerciseTitle: 'Notice how your toss lift and leg drive feel together',
        exerciseSteps:
          'Hit three relaxed serves at your natural rhythm and pay attention to whether starting leg drive while the tossing arm is still lifting feels balanced or rushed—you can also test pausing your knees slightly longer on one rep to compare the feel.',
        nextRecordingCheck:
          'One recording does not establish a habit. Use Check two more serves from this same side angle to see whether this order repeats.',
      };
    }

    if (analysis.timing.category === 'too_close_to_tell') {
      return {
        kind: 'supported',
        kicker: 'What should I look at on my next serve?',
        evidenceLayerTitle,
        observation: `In this single serve, your tossing hand peak (${tossTime}) and knee straightening (${legTime}) occurred too close together to separate at this clip’s frame resolution${minKneeText}.`,
        manualCorrectionNote,
        athleteReportedNote,
        showMeTarget: { mode: 'replay_both', label: 'Show me' },
        experimentLabel: 'What to try (optional practice experiment)',
        exerciseTitle: 'Check rhythm repeatability across three relaxed serves',
        exerciseSteps:
          'Hit a short set of three relaxed serves focusing on repeating a smooth toss lift and knee load rather than chasing extra pace, and note how your balance feels into contact.',
        nextRecordingCheck:
          'One recording does not establish a pattern. Film 3 serves at 60 fps from this same side angle and open Check two more serves to see whether these moments stay tightly paired.',
      };
    }

    // leg_after_toss_peak — neutral, zero unvalidated ms cutoffs or ideal-order assumptions
    return {
      kind: 'supported',
      kicker: 'What should I look at on my next serve?',
      evidenceLayerTitle,
      observation: `In this single serve, your tossing hand reached its highest point at ${tossTime} and visible knee straightening began about ${absSec}s later at ${legTime}${minKneeText}. Neither order is automatically ideal.`,
      manualCorrectionNote,
      athleteReportedNote,
      showMeTarget: { mode: 'replay_both', label: 'Show me' },
      experimentLabel: 'What to try (optional practice experiment)',
      exerciseTitle: 'Check balance from toss lift into leg drive',
      exerciseSteps:
        'Hit three relaxed serves paying attention to how your knee bend transitions into upward leg drive after your tossing hand reaches its peak—notice whether the motion feels smooth and repeatable.',
      nextRecordingCheck:
        'One serve cannot tell you how consistent your timing is. Use Check two more serves from this same side angle to see whether this timing repeats.',
    };
  }

  // Partial detection: show what WAS verified with a working "Show me" target, plus specific filming fix for the missing half
  if (toss.detected && toss.timestampSec !== null && !leg.detected) {
    const tossTime = formatMomentTimestamp(toss.timestampSec, precision);
    const reason = normalizeReasonFragment(
      leg.reasonIfUnavailable,
      'your knees were not clearly visible through bend and extension',
    );
    return {
      kind: 'needs_better_footage',
      kicker: 'Better angle needed',
      evidenceLayerTitle,
      observation: `Your tossing hand peak was clear around ${tossTime}, but knee straightening couldn’t be verified because ${reason}.`,
      manualCorrectionNote,
      showMeTarget: {
        mode: 'moment',
        target: 'toss_peak',
        timestampSec: toss.timestampSec,
        label: 'Show me',
      },
      experimentLabel: 'What to try (filming adjustment)',
      exerciseTitle: 'Reframe to keep both shoes and knees in view',
      exerciseSteps:
        'Move the camera 2–3 steps back (about 6–8 m to the side) and tilt slightly down so your shoes, knees, and hips stay completely inside the frame from start to landing.',
      nextRecordingCheck:
        'Upload one side-view serve with full lower-body visibility and verify that both moments show as Estimated.',
    };
  }

  if (!toss.detected && leg.detected && leg.timestampSec !== null) {
    const legTime = formatMomentTimestamp(leg.timestampSec, precision);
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
      evidenceLayerTitle,
      observation: `Your knees began straightening around ${legTime}, but the highest point of your tossing hand couldn’t be verified because ${reason}.`,
      manualCorrectionNote,
      showMeTarget: {
        mode: 'moment',
        target: 'leg_extension',
        timestampSec: leg.timestampSec,
        label: 'Show me',
      },
      experimentLabel: 'What to try (filming adjustment)',
      exerciseTitle: isTrimProblem
        ? 'Trim cleanly around one full serve'
        : 'Leave headroom above your tossing hand',
      exerciseSteps: isTrimProblem
        ? 'Adjust the clip handles to start just before your tossing arm lifts and end after your knees open, covering only one serve.'
        : 'Film from a steady side view with extra space above your raised hand and good contrast between your arm and the background.',
      nextRecordingCheck:
        'Re-analyze the adjusted or refilmed clip and verify that the highest point of your tossing hand stays clearly visible inside the frame.',
    };
  }

  // Neither moment verified (unsuitable clip / no person / severe occlusion)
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
    showMeTarget: null,
    experimentLabel: 'What to try (filming adjustment)',
    exerciseTitle: 'Set up a clear side-view recording',
    exerciseSteps:
      'Place your phone steady 6–8 meters to your side (waist height, portrait or wide landscape) with even lighting, showing one server from shoes to above the raised tossing hand.',
    nextRecordingCheck:
      'Trim to a single serve from preparation through landing and run analysis again.',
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

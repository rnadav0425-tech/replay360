import type {
  BlindValidationMarkers,
  DetectedEvent,
  ServeTimingAnalysis,
  TimestampPrecision,
  VideoMetadata,
} from '../types/analysis';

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

/**
 * Builds one plain-English headline + sentence describing strictly what was observed in this clip.
 * Never invents a timing difference or coaching prescription when either moment is unclear,
 * and never claims a featured professional's timing is the ideal target for everyone.
 */
export function buildPlainEnglishSummary(
  analysis: ServeTimingAnalysis,
  samplePlayerName?: string,
): PlainEnglishSummary {
  if (analysis.timing.available) {
    if (samplePlayerName && analysis.tossWristPeak.timestampSec !== null && analysis.legExtensionOnset.timestampSec !== null) {
      const tossTime = formatMomentTimestamp(
        analysis.tossWristPeak.timestampSec,
        analysis.cadence.timestampPrecision,
      );
      const legTime = formatMomentTimestamp(
        analysis.legExtensionOnset.timestampSec,
        analysis.cadence.timestampPrecision,
      );
      const possessive = samplePlayerName.endsWith('s')
        ? `${samplePlayerName}’`
        : `${samplePlayerName}’s`;
      const absSec =
        analysis.timing.deltaMs !== null ? (Math.abs(analysis.timing.deltaMs) / 1000).toFixed(2) : null;

      let headline = analysis.timing.headline;
      if (analysis.timing.category === 'leg_after_toss_peak' && absSec !== null) {
        headline = `${possessive} knees began to straighten ${absSec}s after her tossing hand peaked.`;
      } else if (analysis.timing.category === 'leg_before_toss_peak' && absSec !== null) {
        headline = `${possessive} knees began to straighten ${absSec}s before her tossing hand peaked.`;
      } else if (analysis.timing.category === 'too_close_to_tell') {
        headline = 'These moments are too close to tell which came first.';
      }

      return {
        headline,
        sentence: `In this clip, the tossing wrist peaked around ${tossTime} and visible knee opening began around ${legTime}. Every server has their own rhythm—one tour player’s timing isn’t an ideal target for everyone.`,
      };
    }

    return {
      headline: analysis.timing.headline,
      sentence: analysis.timing.neutralExplanation,
    };
  }

  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const precision = analysis.cadence.timestampPrecision;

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

export function buildMomentCards(
  analysis: ServeTimingAnalysis,
  samplePlayerName?: string,
): MomentCardViewModel[] {
  const precision = analysis.cadence.timestampPrecision;
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const isFeaturedClip = Boolean(samplePlayerName);

  const tossCard: MomentCardViewModel = {
    id: 'toss_peak',
    title: 'Highest point of the tossing hand',
    detected: toss.detected,
    timestampText: formatMomentTimestamp(toss.timestampSec, precision),
    provenanceLabel: getProvenanceLabel(toss),
    detailLine: toss.detected
      ? toss.origin === 'user_adjusted'
        ? 'Marked manually by you on this clip.'
        : isFeaturedClip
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
    title: 'Knees begin to straighten',
    detected: leg.detected,
    timestampText: formatMomentTimestamp(leg.timestampSec, precision),
    provenanceLabel: getProvenanceLabel(leg),
    detailLine: leg.detected
      ? leg.origin === 'user_adjusted'
        ? 'Marked manually by you on this clip.'
        : analysis.legEvidenceSource === 'both'
          ? 'Estimated from consistent opening across both knees.'
          : isFeaturedClip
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
    : video.isBundledSample
      ? 'Cleared sample clip'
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

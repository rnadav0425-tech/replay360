import type { DetectedEvent, ServeTimingAnalysis, TimestampPrecision } from '../types/analysis';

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

export function buildMomentCards(analysis: ServeTimingAnalysis): MomentCardViewModel[] {
  const precision = analysis.cadence.timestampPrecision;
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;

  const tossCard: MomentCardViewModel = {
    id: 'toss_peak',
    title: 'Tossing hand at its highest',
    detected: toss.detected,
    timestampText: formatMomentTimestamp(toss.timestampSec, precision),
    provenanceLabel: getProvenanceLabel(toss),
    detailLine: toss.detected
      ? toss.origin === 'user_adjusted'
        ? 'Marked manually by you on this clip.'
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
          : `Estimated from your ${analysis.legEvidenceSource} leg, which stayed clearest in view.`
      : leg.reasonIfUnavailable ?? 'Knee straightening start could not be verified.',
    thumbnailDataUrl: leg.thumbnailDataUrl ?? null,
    targetTimestampSec: leg.timestampSec,
    canNarrowClip: leg.unavailableCode === 'minimal_motion',
  };

  return [tossCard, legCard];
}

export function isNoPersonAnalysis(analysis: ServeTimingAnalysis): boolean {
  return analysis.qualityIssues.some((q) => q.code === 'no_person_detected');
}

export function hasAnyUserOverride(analysis: ServeTimingAnalysis): boolean {
  return (
    analysis.tossWristPeak.origin === 'user_adjusted' ||
    analysis.legExtensionOnset.origin === 'user_adjusted'
  );
}

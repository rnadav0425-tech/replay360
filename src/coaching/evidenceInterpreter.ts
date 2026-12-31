import type { AthleteContext, ServeTimingAnalysis } from '../types/analysis';

export interface ObservationCardData {
  id: 'timing' | 'toss_peak' | 'leg_extension';
  title: string;
  timestampLabel: string;
  statusLabel: string;
  confidence: ServeTimingAnalysis['tossWristPeak']['confidence'];
  origin: 'auto' | 'user_adjusted' | 'none';
  description: string;
  verificationPrompt: string;
  targetTimestampSec: number | null;
}

/**
 * Separates measured CV observations from human-readable guidance.
 * Strictly prohibits fabricating coaching advice, diagnosing faults without evidence,
 * or repeating the user's self-reported issue as an established finding.
 */
export function buildObservationCards(analysis: ServeTimingAnalysis): ObservationCardData[] {
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  const timing = analysis.timing;

  const timingCard: ObservationCardData = {
    id: 'timing',
    title: 'Toss Wrist Peak vs. Leg Extension',
    timestampLabel:
      timing.available && timing.deltaMs !== null
        ? `${timing.deltaMs >= 0 ? '+' : ''}${timing.deltaMs} ms`
        : 'Unavailable',
    statusLabel: timing.available ? timing.headline : 'Requires both events',
    confidence:
      timing.available
        ? worstConfidence(toss.confidence, leg.confidence)
        : 'unavailable',
    origin:
      toss.origin === 'user_adjusted' || leg.origin === 'user_adjusted'
        ? 'user_adjusted'
        : timing.available
          ? 'auto'
          : 'none',
    description: timing.neutralExplanation,
    verificationPrompt:
      'Use the loop button to replay the window spanning both markers in slow motion (0.25x) and confirm both timestamps align with what you see.',
    targetTimestampSec:
      toss.timestampSec !== null && leg.timestampSec !== null
        ? Math.min(toss.timestampSec, leg.timestampSec)
        : toss.timestampSec ?? leg.timestampSec,
  };

  const tossCard: ObservationCardData = {
    id: 'toss_peak',
    title: `Tossing Wrist Peak (${analysis.tossingSide === 'left' ? 'Left' : 'Right'} Wrist)`,
    timestampLabel:
      toss.detected && toss.timestampSec !== null ? `${toss.timestampSec.toFixed(3)}s` : 'Not detected',
    statusLabel:
      toss.detected && toss.metricValue !== null
        ? `${toss.metricValue.toFixed(1)}% frame height`
        : toss.reasonIfUnavailable ?? 'Insufficient wrist visibility',
    confidence: toss.confidence,
    origin: toss.detected ? toss.origin : 'none',
    description: toss.summary,
    verificationPrompt:
      'Confirm this marker sits where your tossing hand stops rising—not where the tennis ball reaches its highest point in the air.',
    targetTimestampSec: toss.timestampSec,
  };

  const legCard: ObservationCardData = {
    id: 'leg_extension',
    title: 'Leg Extension Onset',
    timestampLabel:
      leg.detected && leg.timestampSec !== null ? `${leg.timestampSec.toFixed(3)}s` : 'Not detected',
    statusLabel:
      leg.detected && leg.metricValue !== null
        ? `${leg.metricValue.toFixed(0)}° knee angle`
        : leg.reasonIfUnavailable ?? 'Insufficient lower-body visibility',
    confidence: leg.confidence,
    origin: leg.detected ? leg.origin : 'none',
    description: leg.summary,
    verificationPrompt:
      'Step one or two frames before and after this marker to verify it aligns with the moment your knees begin opening upward out of the trophy bend.',
    targetTimestampSec: leg.timestampSec,
  };

  return [timingCard, tossCard, legCard];
}

export function buildAthleteNoteHonestyBanner(context: AthleteContext): string | null {
  const trimmed = context.userNote.trim();
  if (!trimmed) return null;
  return `Your note ("${trimmed}") is saved for session context only in Milestone 1. Replay 360 does not yet run personalized coaching diagnosis or link your note to serve outcome—only the verified toss-wrist and knee-extension measurements below are supported by the footage.`;
}

function worstConfidence(
  a: ServeTimingAnalysis['tossWristPeak']['confidence'],
  b: ServeTimingAnalysis['tossWristPeak']['confidence'],
): ServeTimingAnalysis['tossWristPeak']['confidence'] {
  const rank = { unavailable: 0, low: 1, medium: 2, high: 3 } as const;
  return rank[a] <= rank[b] ? a : b;
}

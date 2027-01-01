import type {
  PracticeServeSlot,
  RecordingSpeedScale,
  ServeResultTag,
} from '../types/analysis';

export interface UsableServeInterval {
  slotIndex: 0 | 1 | 2;
  label: string;
  deltaMs: number;
  localResolutionMs: number;
  isManual: boolean;
  tossRelativeSec: number;
  legRelativeSec: number;
  resultTag: ServeResultTag | null;
}

export interface ExcludedServeNote {
  slotIndex: 0 | 1 | 2;
  label: string;
  reasonKind: 'non_normal_speed' | 'missing_moments';
  recordingSpeed: RecordingSpeedScale;
  explanation: string;
  missingToss: boolean;
  missingLeg: boolean;
}

export interface ConsistencyReport {
  totalFilledCount: number;
  usableIntervals: UsableServeInterval[];
  excludedServes: ExcludedServeNote[];
  hasAllThreeUsable: boolean;
  medianMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  rangeMs: number | null;
  combinedResolutionMs: number | null;
  /** True when the range across usable serves exceeds the combined frame-sampling resolution */
  distinguishableSpread: boolean;
  hasAnyManualCorrection: boolean;
  summaryHeadline: string;
  summarySentence: string;
  caveatLine: string;
  /** Direct comparison suggestion when athlete tagged one serve 'in' and another as a miss */
  resultComparisonSuggestion: {
    slotIndexA: 0 | 1 | 2;
    slotIndexB: 0 | 1 | 2;
    label: string;
  } | null;
}

export function formatServeResultTag(tag: ServeResultTag | null): string {
  switch (tag) {
    case 'in':
      return 'In';
    case 'net':
      return 'Net';
    case 'long':
      return 'Long';
    case 'wide':
      return 'Wide';
    case 'not_sure':
      return 'Not sure';
    default:
      return '';
  }
}

export function formatRecordingSpeedLabel(speed: RecordingSpeedScale): string {
  switch (speed) {
    case 'normal':
      return 'Normal speed';
    case 'slow_motion':
      return 'Already slowed down';
    case 'unknown':
      return 'Speed unknown';
  }
}

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function describeIntervalSec(ms: number): string {
  const abs = (Math.abs(ms) / 1000).toFixed(2);
  if (Math.abs(ms) < 25) return 'nearly together';
  return ms > 0
    ? `knees ${abs}s after tossing hand`
    : `knees ${abs}s before tossing hand`;
}

/**
 * Computes a truthful, resolution-aware consistency report across up to 3 practice serves.
 * - Never counts missing moments or non-normal-speed clips as 0 ms.
 * - Excludes slow-motion / unknown-speed recordings from real-world millisecond comparisons.
 * - Distinguishes differences within frame-sampling resolution instead of ranking noise.
 * - Preserves manual correction provenance and never claims causation from result tags.
 */
export function analyzeConsistencySet(
  slots: Array<PracticeServeSlot | null>,
): ConsistencyReport {
  const filled = slots.filter((s): s is PracticeServeSlot => s !== null);
  const usableIntervals: UsableServeInterval[] = [];
  const excludedServes: ExcludedServeNote[] = [];

  for (const slot of filled) {
    const speed = slot.recordingSpeed ?? slot.analysis.recordingSpeed ?? 'normal';
    if (speed !== 'normal') {
      excludedServes.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        reasonKind: 'non_normal_speed',
        recordingSpeed: speed,
        explanation:
          speed === 'slow_motion'
            ? `${slot.label} is marked as already slowed down with an unknown real-time scale, so it stays available for visual replay without comparing raw milliseconds against normal-speed serves.`
            : `${slot.label} has an unknown original speed, so Replay 360 does not compare its raw milliseconds against normal-speed serves.`,
        missingToss: false,
        missingLeg: false,
      });
      continue;
    }

    const timing = slot.analysis.timing;
    const toss = slot.analysis.tossWristPeak;
    const leg = slot.analysis.legExtensionOnset;
    if (
      timing.available &&
      timing.deltaMs !== null &&
      toss.timestampSec !== null &&
      leg.timestampSec !== null
    ) {
      const localRes = Math.max(
        timing.localResolutionMs ?? slot.analysis.cadence.medianIntervalMs ?? 40,
        20,
      );
      usableIntervals.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        deltaMs: timing.deltaMs,
        localResolutionMs: localRes,
        isManual:
          timing.provenance === 'manually_marked' || timing.provenance === 'mixed',
        tossRelativeSec: Math.max(0, toss.timestampSec - slot.trimWindow.startSec),
        legRelativeSec: Math.max(0, leg.timestampSec - slot.trimWindow.startSec),
        resultTag: slot.resultTag,
      });
    } else {
      const missingToss = !toss.detected;
      const missingLeg = !leg.detected;
      const reasonParts: string[] = [];
      if (missingToss) {
        reasonParts.push(
          toss.reasonIfUnavailable ?? 'the tossing hand peak could not be verified',
        );
      }
      if (missingLeg) {
        reasonParts.push(
          leg.reasonIfUnavailable ?? 'knee straightening could not be verified',
        );
      }
      excludedServes.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        reasonKind: 'missing_moments',
        recordingSpeed: speed,
        explanation: `${slot.label} could not be included in the timing range because ${reasonParts.join('; ')}. Replace it or mark the missing moment manually.`,
        missingToss,
        missingLeg,
      });
    }
  }

  // Optional direct compare suggestion when athlete tagged one serve "In" and another as a miss
  let resultComparisonSuggestion: ConsistencyReport['resultComparisonSuggestion'] = null;
  const inServe = filled.find((s) => s.resultTag === 'in');
  const missServe = filled.find(
    (s) => s.resultTag === 'long' || s.resultTag === 'net' || s.resultTag === 'wide',
  );
  if (inServe && missServe) {
    resultComparisonSuggestion = {
      slotIndexA: inServe.slotIndex,
      slotIndexB: missServe.slotIndex,
      label: `Compare ${inServe.label} (In) vs ${missServe.label} (${formatServeResultTag(missServe.resultTag)})`,
    };
  }

  const caveatLine =
    'These three serves describe this practice set—not a permanent habit or a technique grade.';
  const hasAnyManualCorrection = usableIntervals.some((u) => u.isManual);

  if (usableIntervals.length === 0) {
    return {
      totalFilledCount: filled.length,
      usableIntervals,
      excludedServes,
      hasAllThreeUsable: false,
      medianMs: null,
      minMs: null,
      maxMs: null,
      rangeMs: null,
      combinedResolutionMs: null,
      distinguishableSpread: false,
      hasAnyManualCorrection: false,
      summaryHeadline:
        filled.length === 0
          ? 'Add serves to check your consistency'
          : 'No normal-speed timing measurements are available to compare yet',
      summarySentence:
        excludedServes.length > 0
          ? excludedServes[0].explanation
          : 'Add up to three normal-speed serves to see what repeats or varies across your practice set.',
      caveatLine,
      resultComparisonSuggestion,
    };
  }

  if (usableIntervals.length === 1) {
    const only = usableIntervals[0];
    return {
      totalFilledCount: filled.length,
      usableIntervals,
      excludedServes,
      hasAllThreeUsable: false,
      medianMs: only.deltaMs,
      minMs: only.deltaMs,
      maxMs: only.deltaMs,
      rangeMs: 0,
      combinedResolutionMs: only.localResolutionMs,
      distinguishableSpread: false,
      hasAnyManualCorrection,
      summaryHeadline:
        filled.length < 3
          ? 'Add two more serves to check whether this timing repeats'
          : 'Only one serve had a usable normal-speed timing measurement',
      summarySentence: `${only.label} showed ${describeIntervalSec(only.deltaMs)}. Add or replace the remaining serves to check consistency across three attempts.`,
      caveatLine,
      resultComparisonSuggestion,
    };
  }

  const deltas = usableIntervals.map((u) => u.deltaMs);
  const medianMs = Math.round(computeMedian(deltas));
  const minMs = Math.min(...deltas);
  const maxMs = Math.max(...deltas);
  const rangeMs = maxMs - minMs;
  const combinedResolutionMs = Math.round(
    Math.max(...usableIntervals.map((u) => u.localResolutionMs)),
  );
  const distinguishableSpread = rangeMs > combinedResolutionMs;
  const hasAllThreeUsable = usableIntervals.length === 3;

  const sameOrder =
    usableIntervals.every((u) => u.deltaMs > 25) ||
    usableIntervals.every((u) => u.deltaMs < -25);

  const countLabel = hasAllThreeUsable ? 'all three serves' : `${usableIntervals.length} usable serves`;
  const rangeSec = (rangeMs / 1000).toFixed(2);
  const medianDesc = describeIntervalSec(medianMs);

  let summaryHeadline: string;
  let summarySentence: string;

  if (!distinguishableSpread) {
    summaryHeadline = `Timing stayed within frame resolution across ${countLabel}`;
    summarySentence = `Across ${countLabel}, the measured difference (${rangeSec}s spread) is too small to distinguish at this frame rate (~${combinedResolutionMs} ms resolution), centered near ${medianDesc}.`;
  } else if (sameOrder) {
    summaryHeadline = `Same movement order across ${countLabel}, with a ${rangeSec}s spread`;
    summarySentence = `Your movement order repeated across ${countLabel} (median: ${medianDesc}), with a ${rangeSec}s range from shortest to longest gap. Tap any two serves below to inspect them side by side.`;
  } else {
    summaryHeadline = `Movement order varied across ${countLabel} (${rangeSec}s spread)`;
    summarySentence = `The order between your tossing-hand peak and knee straightening shifted across ${countLabel} (range: ${rangeSec}s, median: ${medianDesc}). Tap any two serves to see the shift in slow motion.`;
  }

  if (!hasAllThreeUsable && excludedServes.length > 0) {
    summarySentence += ` ${excludedServes[0].explanation}`;
  }

  return {
    totalFilledCount: filled.length,
    usableIntervals,
    excludedServes,
    hasAllThreeUsable,
    medianMs,
    minMs,
    maxMs,
    rangeMs,
    combinedResolutionMs,
    distinguishableSpread,
    hasAnyManualCorrection,
    summaryHeadline,
    summarySentence,
    caveatLine,
    resultComparisonSuggestion,
  };
}

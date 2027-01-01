import type {
  PracticeServeSlot,
  RecordingSpeedScale,
  ServeResultTag,
  TrimWindow,
} from '../types/analysis';
import {
  formatRecordingSpeedLabel as formatSpeedLabelShared,
  getRecordingSpeed,
  isRealTimeTimingAllowed,
} from './recordingSpeedPolicy';
import { getEffectiveSourceFingerprint } from '../video/videoLoader';

export type MovementOrderClassification =
  | 'knees_after_toss'
  | 'knees_before_toss'
  | 'order_unclear';

export interface UsableServeInterval {
  slotIndex: 0 | 1 | 2;
  label: string;
  deltaMs: number;
  localResolutionMs: number;
  orderClass: MovementOrderClassification;
  isManual: boolean;
  tossRelativeSec: number;
  legRelativeSec: number;
  resultTag: ServeResultTag | null;
}

export interface ExcludedServeNote {
  slotIndex: 0 | 1 | 2;
  label: string;
  reasonKind:
    | 'non_normal_speed'
    | 'missing_moments'
    | 'duplicate_serve'
    | 'possible_duplicate';
  recordingSpeed: RecordingSpeedScale;
  explanation: string;
  missingToss: boolean;
  missingLeg: boolean;
  duplicateOfSlotIndex?: 0 | 1 | 2;
  duplicateOfLabel?: string;
}

export interface ConsistencyReport {
  totalFilledCount: number;
  usableIntervals: UsableServeInterval[];
  excludedServes: ExcludedServeNote[];
  hasAllThreeUsable: boolean;
  medianMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  /** Spread across >= 2 independent usable serves; ALWAYS null when fewer than 2 serves are usable */
  rangeMs: number | null;
  combinedResolutionMs: number | null;
  /** True when the range across usable serves exceeds the combined frame-sampling resolution */
  distinguishableSpread: boolean;
  /** True only when at least one serve clearly had knees after toss AND another clearly had knees before toss */
  orderSwitched: boolean;
  /** Number of usable serves whose gap falls within its own frame-sampling resolution */
  unclearOrderCount: number;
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
  /** Transparent pair with the clearest timing difference when evidence supports it */
  recommendedComparePair: {
    slotIndexA: 0 | 1 | 2;
    slotIndexB: 0 | 1 | 2;
    reason: string;
  } | null;
  /** Evidence-grounded next practice step */
  nextCheckSuggestion: string;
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
  return formatSpeedLabelShared(speed);
}

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function describeIntervalSec(ms: number, resolutionMs = 40): string {
  if (Math.abs(ms) <= resolutionMs) return 'nearly together (within frame resolution)';
  const abs = (Math.abs(ms) / 1000).toFixed(2);
  return ms > 0
    ? `knees ${abs}s after tossing hand`
    : `knees ${abs}s before tossing hand`;
}

/**
 * Classifies a single serve's movement order strictly relative to its OWN local frame-sampling
 * resolution (never a hardcoded 25 ms threshold that mislabels an unresolved 10 ms gap at 40 ms
 * frame spacing as a confirmed order).
 */
export function classifyMovementOrder(
  deltaMs: number,
  localResolutionMs: number,
): MovementOrderClassification {
  const floor = Math.max(localResolutionMs, 20);
  if (deltaMs > floor) return 'knees_after_toss';
  if (deltaMs < -floor) return 'knees_before_toss';
  return 'order_unclear';
}

export type DuplicateCheckResult =
  | { kind: 'distinct' }
  | { kind: 'duplicate'; reason: string }
  | { kind: 'possible_duplicate'; reason: string };

/**
 * Compares two practice slots to prevent the same serve delivery from being counted twice
 * (e.g., identical file/trim, same file selected through a new objectUrl, or slightly shifted
 * trim around the same delivery).
 * - Never flags two different recordings as duplicates just because their measured deltas match
 *   or because they share a filename.
 * - Allows a small overlap of empty lead-in or follow-through when two actual deliveries in a
 *   longer practice recording have clearly separated event timestamps.
 */
export function compareSlotsForDuplicateDelivery(
  earlier: PracticeServeSlot,
  candidate: PracticeServeSlot,
): DuplicateCheckResult {
  const fpA = getEffectiveSourceFingerprint(earlier.video);
  const fpB = getEffectiveSourceFingerprint(candidate.video);
  if (fpA !== fpB) {
    return { kind: 'distinct' };
  }

  const startDiff = Math.abs(earlier.trimWindow.startSec - candidate.trimWindow.startSec);
  const endDiff = Math.abs(earlier.trimWindow.endSec - candidate.trimWindow.endSec);

  const tossA = earlier.analysis.tossWristPeak.detected
    ? earlier.analysis.tossWristPeak.timestampSec
    : null;
  const tossB = candidate.analysis.tossWristPeak.detected
    ? candidate.analysis.tossWristPeak.timestampSec
    : null;
  const legA = earlier.analysis.legExtensionOnset.detected
    ? earlier.analysis.legExtensionOnset.timestampSec
    : null;
  const legB = candidate.analysis.legExtensionOnset.detected
    ? candidate.analysis.legExtensionOnset.timestampSec
    : null;

  const tossDiff = tossA !== null && tossB !== null ? Math.abs(tossA - tossB) : null;
  const legDiff = legA !== null && legB !== null ? Math.abs(legA - legB) : null;

  // 1. Exact or near-identical trim on the exact same source recording
  if (startDiff <= 0.15 && endDiff <= 0.15) {
    return {
      kind: 'duplicate',
      reason: `${candidate.label} uses the same clip and trim window as ${earlier.label}. Choose a different serve or trim a different portion of the recording.`,
    };
  }

  // 2. Source-relative event timestamps point to the exact same delivery (even under a shifted trim)
  const SAME_EVENT_TOL_SEC = 0.35;
  if (tossDiff !== null && legDiff !== null) {
    if (tossDiff <= SAME_EVENT_TOL_SEC && legDiff <= SAME_EVENT_TOL_SEC) {
      return {
        kind: 'duplicate',
        reason: `${candidate.label} captures the same serve delivery as ${earlier.label} (both moments match within ${Math.max(tossDiff, legDiff).toFixed(2)}s in the same video). Select a different serve instead.`,
      };
    }
    // Both events exist and are clearly separated in the recording -> genuinely distinct serves
    // even if empty lead-in / follow-through trims overlap slightly!
    if (tossDiff >= 0.6 && legDiff >= 0.6) {
      return { kind: 'distinct' };
    }
  } else if (
    (tossDiff !== null && tossDiff <= 0.25) ||
    (legDiff !== null && legDiff <= 0.25)
  ) {
    return {
      kind: 'duplicate',
      reason: `${candidate.label} appears to repeat the same serve motion as ${earlier.label} in this recording. Preview both clips or select an unused section.`,
    };
  }

  // 3. Check trim-window overlap fraction when we couldn't clearly separate both events
  const overlapStart = Math.max(earlier.trimWindow.startSec, candidate.trimWindow.startSec);
  const overlapEnd = Math.min(earlier.trimWindow.endSec, candidate.trimWindow.endSec);
  const overlapSec = Math.max(0, overlapEnd - overlapStart);
  const durA = Math.max(0.05, earlier.trimWindow.endSec - earlier.trimWindow.startSec);
  const durB = Math.max(0.05, candidate.trimWindow.endSec - candidate.trimWindow.startSec);
  const overlapRatio = overlapSec / Math.min(durA, durB);

  if (overlapRatio >= 0.55) {
    return {
      kind: 'possible_duplicate',
      reason: `${candidate.label} overlaps heavily with ${earlier.label} in the same recording and Replay 360 couldn’t confirm they are two separate serves. Preview both or re-trim to a different serve.`,
    };
  }

  return { kind: 'distinct' };
}

/**
 * Suggests the largest unused contiguous window in a shared practice recording so
 * adding Serve 2 or Serve 3 from Serve 1's video never defaults to the exact same serve.
 */
export function suggestUnusedTrimWindow(
  durationSec: number,
  usedWindows: TrimWindow[],
): TrimWindow {
  if (usedWindows.length === 0 || durationSec <= 0.5) {
    return { startSec: 0, endSec: durationSec };
  }
  const sorted = [...usedWindows]
    .map((w) => ({
      startSec: Math.max(0, Math.min(durationSec, w.startSec)),
      endSec: Math.max(0, Math.min(durationSec, w.endSec)),
    }))
    .sort((a, b) => a.startSec - b.startSec);

  const merged: TrimWindow[] = [];
  for (const w of sorted) {
    const last = merged[merged.length - 1];
    if (last && w.startSec <= last.endSec + 0.05) {
      last.endSec = Math.max(last.endSec, w.endSec);
    } else {
      merged.push({ ...w });
    }
  }

  const gaps: TrimWindow[] = [];
  let cursor = 0;
  for (const w of merged) {
    if (w.startSec - cursor >= 0.5) {
      gaps.push({ startSec: cursor, endSec: w.startSec });
    }
    cursor = Math.max(cursor, w.endSec);
  }
  if (durationSec - cursor >= 0.5) {
    gaps.push({ startSec: cursor, endSec: durationSec });
  }

  if (gaps.length === 0) {
    // Recording has no clean 0.5s unused gap — default to the second half so user sees it needs trimming
    const mid = Number((durationSec * 0.5).toFixed(2));
    return { startSec: mid, endSec: Number(durationSec.toFixed(2)) };
  }

  gaps.sort((a, b) => b.endSec - b.startSec - (a.endSec - a.startSec));
  const best = gaps[0];
  return {
    startSec: Number(best.startSec.toFixed(2)),
    endSec: Number(best.endSec.toFixed(2)),
  };
}

/**
 * Computes a truthful, resolution-aware consistency report across up to 3 practice serves.
 * - Detects and rejects duplicate deliveries (even across different objectUrls or shifted trims).
 * - Excludes slow-motion / unknown-speed recordings via the shared recordingSpeedPolicy.
 * - Separates "Did the time gap vary?" from "Did the movement order switch?" using each serve's
 *   actual local sampling resolution (never a hardcoded 25 ms cutoff).
 * - Never presents a 0.00s range or calls a player consistent when only 1 distinct serve is usable.
 */
export function analyzeConsistencySet(
  slots: Array<PracticeServeSlot | null>,
): ConsistencyReport {
  const filled = slots.filter((s): s is PracticeServeSlot => s !== null);
  const usableIntervals: UsableServeInterval[] = [];
  const excludedServes: ExcludedServeNote[] = [];
  const acceptedSlots: PracticeServeSlot[] = [];

  for (const slot of filled) {
    const speed = getRecordingSpeed(slot.recordingSpeed ?? slot.analysis.recordingSpeed);

    // 1. Check for duplicate / overlapping delivery against already-accepted slots first
    let duplicateMatch: { earlier: PracticeServeSlot; check: DuplicateCheckResult } | null = null;
    for (const prev of acceptedSlots) {
      const check = compareSlotsForDuplicateDelivery(prev, slot);
      if (check.kind !== 'distinct') {
        duplicateMatch = { earlier: prev, check };
        break;
      }
    }

    if (duplicateMatch && duplicateMatch.check.kind !== 'distinct') {
      excludedServes.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        reasonKind:
          duplicateMatch.check.kind === 'duplicate' ? 'duplicate_serve' : 'possible_duplicate',
        recordingSpeed: speed,
        explanation: duplicateMatch.check.reason,
        missingToss: false,
        missingLeg: false,
        duplicateOfSlotIndex: duplicateMatch.earlier.slotIndex,
        duplicateOfLabel: duplicateMatch.earlier.label,
      });
      continue;
    }

    acceptedSlots.push(slot);

    // 2. Enforce shared real-time speed rule
    if (!isRealTimeTimingAllowed(speed)) {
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

    // 3. Check verified timing moments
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
        orderClass: classifyMovementOrder(timing.deltaMs, localRes),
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
      const cleanReason = (raw: string | undefined, fallback: string) => {
        const s = (raw ?? fallback).trim().replace(/\.+$/, '');
        if (!s) return fallback;
        return s.charAt(0).toLowerCase() + s.slice(1);
      };
      if (missingToss) {
        reasonParts.push(
          cleanReason(toss.reasonIfUnavailable, 'the tossing hand peak could not be verified'),
        );
      }
      if (missingLeg) {
        reasonParts.push(
          cleanReason(leg.reasonIfUnavailable, 'knee straightening could not be verified'),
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

  // Optional direct compare suggestion when athlete tagged one distinct serve "In" and another as a miss
  let resultComparisonSuggestion: ConsistencyReport['resultComparisonSuggestion'] = null;
  const inServe = acceptedSlots.find((s) => s.resultTag === 'in');
  const missServe = acceptedSlots.find(
    (s) => s.resultTag === 'long' || s.resultTag === 'net' || s.resultTag === 'wide',
  );
  if (inServe && missServe && inServe.slotIndex !== missServe.slotIndex) {
    resultComparisonSuggestion = {
      slotIndexA: inServe.slotIndex,
      slotIndexB: missServe.slotIndex,
      label: `Compare ${inServe.label} (In) vs ${missServe.label} (${formatServeResultTag(missServe.resultTag)})`,
    };
  }

  const caveatLine =
    'These serves describe this practice set—not a permanent habit or a technique grade.';
  const hasAnyManualCorrection = usableIntervals.some((u) => u.isManual);
  const duplicateNotes = excludedServes.filter(
    (e) => e.reasonKind === 'duplicate_serve' || e.reasonKind === 'possible_duplicate',
  );

  if (usableIntervals.length === 0) {
    const nextCheckSuggestion =
      excludedServes.some((e) => e.reasonKind === 'missing_moments')
        ? 'Move back until your shoes and fully raised tossing hand fit with space above, then record a fresh attempt.'
        : excludedServes.some((e) => e.reasonKind === 'non_normal_speed')
          ? 'Film 2–3 serves at normal camera speed (30 or 60 fps) so Replay 360 can measure real-world timing.'
          : 'Record up to three serves in one continuous side-view video and mark each serve to compare.';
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
      orderSwitched: false,
      unclearOrderCount: 0,
      hasAnyManualCorrection: false,
      summaryHeadline:
        filled.length === 0
          ? 'Add serves to see whether your serve starts the same way'
          : 'No normal-speed timing measurements are available to compare yet',
      summarySentence:
        excludedServes.length > 0
          ? excludedServes[0].explanation
          : 'Add up to three normal-speed serves to see what repeats or varies across your practice set.',
      caveatLine,
      resultComparisonSuggestion,
      recommendedComparePair: null,
      nextCheckSuggestion,
    };
  }

  if (usableIntervals.length === 1) {
    const only = usableIntervals[0];
    const headline =
      duplicateNotes.length > 0
        ? 'Only one distinct serve was found — duplicates were excluded'
        : filled.length < 3
          ? 'Add two more serves to check whether this timing repeats'
          : 'Only one serve had a usable normal-speed timing measurement';
    const sentence =
      duplicateNotes.length > 0
        ? `${only.label} showed ${describeIntervalSec(only.deltaMs, only.localResolutionMs)}, but ${duplicateNotes.length === 1 ? 'another slot repeated' : 'the other slots repeated'} the same serve. Replace duplicates with different serves to measure consistency.`
        : `${only.label} showed ${describeIntervalSec(only.deltaMs, only.localResolutionMs)}. Add or replace the remaining serves to check consistency across distinct attempts.`;

    return {
      totalFilledCount: filled.length,
      usableIntervals,
      excludedServes,
      hasAllThreeUsable: false,
      medianMs: only.deltaMs,
      minMs: only.deltaMs,
      maxMs: only.deltaMs,
      rangeMs: null, // NEVER display 0.00s range for a single valid serve!
      combinedResolutionMs: only.localResolutionMs,
      distinguishableSpread: false,
      orderSwitched: false,
      unclearOrderCount: only.orderClass === 'order_unclear' ? 1 : 0,
      hasAnyManualCorrection,
      summaryHeadline: headline,
      summarySentence: sentence,
      caveatLine,
      resultComparisonSuggestion,
      recommendedComparePair: null,
      nextCheckSuggestion:
        duplicateNotes.length > 0
          ? 'Replace the duplicate serve slot with a genuinely different attempt from your session.'
          : 'Add one or two more distinct serves from this same side angle to see what repeats.',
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

  const afterServes = usableIntervals.filter((u) => u.orderClass === 'knees_after_toss');
  const beforeServes = usableIntervals.filter((u) => u.orderClass === 'knees_before_toss');
  const hasClearAfter = afterServes.length > 0;
  const hasClearBefore = beforeServes.length > 0;
  const unclearOrderCount = usableIntervals.filter((u) => u.orderClass === 'order_unclear').length;
  const orderSwitched = hasClearAfter && hasClearBefore;

  // Transparent recommended comparison pair ONLY when evidence supports a clear timing difference
  let recommendedComparePair: ConsistencyReport['recommendedComparePair'] = null;
  if (distinguishableSpread && usableIntervals.length >= 2) {
    const minServe = usableIntervals.reduce((best, cur) => (cur.deltaMs < best.deltaMs ? cur : best));
    const maxServe = usableIntervals.reduce((best, cur) => (cur.deltaMs > best.deltaMs ? cur : best));
    if (minServe.slotIndex !== maxServe.slotIndex) {
      const a = Math.min(minServe.slotIndex, maxServe.slotIndex) as 0 | 1 | 2;
      const b = Math.max(minServe.slotIndex, maxServe.slotIndex) as 0 | 1 | 2;
      recommendedComparePair = {
        slotIndexA: a,
        slotIndexB: b,
        reason: 'These are the two serves with the clearest difference in timing.',
      };
    }
  }

  const countLabel = hasAllThreeUsable
    ? 'all 3 serves'
    : `${usableIntervals.length} usable serves`;
  const rangeSec = (rangeMs / 1000).toFixed(2);
  const medianDesc = describeIntervalSec(medianMs, combinedResolutionMs);

  const taggedDistinctResults = new Set(
    usableIntervals
      .map((u) => u.resultTag)
      .filter((t): t is ServeResultTag => t !== null && t !== 'not_sure'),
  );
  const hasDifferingResults = taggedDistinctResults.size >= 2;

  let summaryHeadline: string;
  let summarySentence: string;
  let nextCheckSuggestion: string;

  if (!distinguishableSpread) {
    if (hasDifferingResults) {
      summaryHeadline = 'The timing we measured was similar even though you marked different results.';
      summarySentence = `We can’t separate these timings at this frame rate (~${combinedResolutionMs} ms resolution; ${rangeSec}s spread across ${countLabel}, centered near ${medianDesc}). Look at toss placement, balance, or contact in slow motion rather than assuming timing caused the difference.`;
      nextCheckSuggestion =
        'Compare an In serve against a miss in slow motion to look at toss location or balance rather than changing your knee timing.';
    } else if (hasClearAfter && !hasClearBefore && unclearOrderCount === 0) {
      summaryHeadline = hasAllThreeUsable
        ? 'Your tossing hand peaked first in all 3 serves.'
        : 'Your tossing hand peaked first in both usable serves.';
      summarySentence = `We can’t separate these timings at this frame rate (~${combinedResolutionMs} ms resolution; ${rangeSec}s spread across ${countLabel}, centered near ${medianDesc}).`;
      nextCheckSuggestion =
        'Your start sequence stayed steady in this set. Record another short 3-serve set or pick one practice focus (like toss consistency or balance) to test next.';
    } else if (hasClearBefore && !hasClearAfter && unclearOrderCount === 0) {
      summaryHeadline = hasAllThreeUsable
        ? 'Your knees started straightening first in all 3 serves.'
        : 'Your knees started straightening first in both usable serves.';
      summarySentence = `We can’t separate these timings at this frame rate (~${combinedResolutionMs} ms resolution; ${rangeSec}s spread across ${countLabel}, centered near ${medianDesc}).`;
      nextCheckSuggestion =
        'Your start sequence stayed steady in this set. Record another short 3-serve set or pick one practice focus to test next.';
    } else {
      summaryHeadline = `Timing stayed within frame resolution across ${countLabel}`;
      summarySentence = `We can’t separate these timings at this frame rate (~${combinedResolutionMs} ms resolution; ${rangeSec}s spread across ${countLabel}, centered near ${medianDesc}).`;
      nextCheckSuggestion =
        'Film another short set at 60 fps from this same side angle to inspect finer timing differences.';
    }
  } else if (orderSwitched) {
    const firstAfter = afterServes[0];
    const firstBefore = beforeServes[0];
    const pairLow = Math.min(firstAfter.slotIndex, firstBefore.slotIndex) + 1;
    const pairHigh = Math.max(firstAfter.slotIndex, firstBefore.slotIndex) + 1;
    summaryHeadline = `The order changed between Serve ${pairLow} and Serve ${pairHigh}.`;
    summarySentence = `In ${firstAfter.label}, your tossing hand peaked before your knees straightened; in ${firstBefore.label}, your knees started straightening first (${rangeSec}s spread across ${countLabel}). Tap Compare the difference to watch both side by side.`;
    nextCheckSuggestion =
      'Record another short 3-serve set from this exact side angle to check whether the order change repeats.';
  } else if (unclearOrderCount > 0) {
    summaryHeadline =
      unclearOrderCount === 1
        ? 'We can see a difference in the gap, but the order is unclear in one serve.'
        : `We can see a difference in the gap, but the order is unclear in ${unclearOrderCount} serves.`;
    summarySentence = `Across ${countLabel}, the gap varied by ${rangeSec}s (median: ${medianDesc}), but ${unclearOrderCount === 1 ? 'one serve' : `${unclearOrderCount} serves`} had moments too close to separate at this frame rate—so Replay 360 does not claim the order switched.`;
    nextCheckSuggestion =
      'Record another 3-serve set at 60 fps from this same side angle to check whether the gap difference repeats.';
  } else {
    summaryHeadline = hasClearAfter
      ? hasAllThreeUsable
        ? 'Your tossing hand peaked first in all 3 serves.'
        : 'Your tossing hand peaked first in both usable serves.'
      : hasAllThreeUsable
        ? 'Your knees started straightening first in all 3 serves.'
        : 'Your knees started straightening first in both usable serves.';
    summarySentence = `The same order repeated across ${countLabel} with a ${rangeSec}s spread from shortest to longest gap (median: ${medianDesc}). Tap Compare the difference to watch the two most different serves side by side.`;
    nextCheckSuggestion =
      'Record another short 3-serve set from this same side viewpoint to check whether that timing difference repeats.';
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
    orderSwitched,
    unclearOrderCount,
    hasAnyManualCorrection,
    summaryHeadline,
    summarySentence,
    caveatLine,
    resultComparisonSuggestion,
    recommendedComparePair,
    nextCheckSuggestion,
  };
}

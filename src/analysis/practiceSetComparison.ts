import {
  analyzeConsistencySet,
  compareSlotsForDuplicateDelivery,
  type ConsistencyReport,
  type VisibleOrderServeItem,
} from './consistencyAnalyzer';
import type { PracticeServeSlot } from '../types/analysis';

export type MovementOrderClass = VisibleOrderServeItem['orderClass'];

export interface BaselinePracticeSet {
  slots: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null];
  report: ConsistencyReport;
  capturedAtIso: string;
}

export interface CrossSetDuplicateNote {
  nextSlotIndex: 0 | 1 | 2;
  nextLabel: string;
  baselineLabel: string;
  reason: string;
}

export type SetPairSelectionMode =
  | 'order_changed'
  | 'same_order_representative'
  | 'mixed_user_choice'
  | 'unclear_followup';

export interface RecommendedSetPair {
  baselineSlot: PracticeServeSlot;
  nextSlot: PracticeServeSlot;
  ctaLabel: string;
  reason: string;
  mode: 'order_changed' | 'same_order_representative';
}

export interface FollowUpFallbackAction {
  kind: 'inspect_unclear' | 'add_another';
  slotIndex?: 0 | 1 | 2;
  label: string;
  detail: string;
}

export interface SetAttemptAccounting {
  selectedClipCount: number;
  distinctAttemptCount: number;
  visibleOrderCount: number;
  uncertainCount: number;
  timingEligibleCount: number;
  rejectedDuplicateCount: number;
}

export interface PracticeSetComparisonSummary {
  firstSetLine: string;
  nextSetLine: string;
  combinedHeadline: string;
  timingNote: string | null;
  crossSetDuplicates: CrossSetDuplicateNote[];
  /** Slot indices in Set 2 that repeat a Set 1 delivery and must NOT count as fresh practice */
  crossSetExcludedSlotIndices: Array<0 | 1 | 2>;
  /** Cleaned Set 2 report after removing cross-set duplicates */
  cleanNextReport: ConsistencyReport;
  /** Cleaned Set 1 report */
  baselineReport: ConsistencyReport;
  /** Explicit accounting separating selected clips, distinct attempts, visible order, unclear, and timed */
  firstSetCounts: SetAttemptAccounting;
  nextSetCounts: SetAttemptAccounting;
  totalDistinctAttempts: number;
  /** How the recommended comparison pair was chosen (or why none was auto-selected) */
  pairSelectionMode: SetPairSelectionMode;
  pairSelectionReason: string;
  /** Defensible serve pair for opening Set 1 vs Set 2 when evidence supports a representative choice */
  representativePair: RecommendedSetPair | null;
  /** Actionable next button when Set 2 has no verified distinct serves */
  followUpAction: FollowUpFallbackAction | null;
  /** Optional honestly labeled side-by-side preview pair when verified comparison is unavailable */
  unverifiedSideBySidePair: {
    baselineSlot: PracticeServeSlot;
    nextSlot: PracticeServeSlot;
  } | null;
  caveatLine: string;
}

type ClearOrder = 'knees_after_toss' | 'knees_before_toss';

function orderPhrase(order: ClearOrder): string {
  return order === 'knees_after_toss' ? 'hand first' : 'knees first';
}

function summarizeSetOrderCounts(
  report: ConsistencyReport,
  prefix: 'First set' | 'Next set',
): string {
  const total = report.distinctAttemptCount;
  if (total === 0) return `${prefix}: no distinct serves added yet.`;

  const handFirst = report.visibleOrderServes.filter(
    (v) => v.orderClass === 'knees_after_toss',
  ).length;
  const kneesFirst = report.visibleOrderServes.filter(
    (v) => v.orderClass === 'knees_before_toss',
  ).length;
  const tooClose = report.visibleOrderServes.filter(
    (v) => v.orderClass === 'order_unclear',
  ).length;
  const unverified = Math.max(0, total - report.visibleOrderServes.length);

  const parts: string[] = [];
  if (handFirst > 0) parts.push(`hand first in ${handFirst} of ${total}`);
  if (kneesFirst > 0) parts.push(`knees first in ${kneesFirst} of ${total}`);
  if (tooClose > 0) {
    parts.push(`${tooClose} too close to call`);
  }
  if (unverified > 0) {
    parts.push(`${unverified} unclear`);
  }

  if (parts.length === 0) {
    return `${prefix}: couldn’t verify order in ${total} ${total === 1 ? 'serve' : 'serves'}.`;
  }
  return `${prefix}: ${parts.join(', ')}.`;
}

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function determineDominantOrder(
  visible: VisibleOrderServeItem[],
): { kind: ClearOrder | 'mixed' | 'none'; matching: VisibleOrderServeItem[] } {
  const handFirst = visible.filter((v) => v.orderClass === 'knees_after_toss');
  const kneesFirst = visible.filter((v) => v.orderClass === 'knees_before_toss');
  const clearCount = handFirst.length + kneesFirst.length;
  if (clearCount === 0) return { kind: 'none', matching: [] };

  // Strict majority of all visible-order serves (including too-close-to-call)
  if (handFirst.length > visible.length / 2) {
    return { kind: 'knees_after_toss', matching: handFirst };
  }
  if (kneesFirst.length > visible.length / 2) {
    return { kind: 'knees_before_toss', matching: kneesFirst };
  }
  return { kind: 'mixed', matching: [] };
}

/**
 * Picks a defensible serve from a list of verified visible-order candidates:
 * - When >= 2 candidates have confirmed normal-speed timing, chooses the one closest to the
 *   group's median interval (typical movement rather than the most extreme outlier).
 * - Otherwise picks the middle candidate by slot order (or first if 1–2 items).
 */
function pickTypicalCandidate(
  candidates: VisibleOrderServeItem[],
  slots: Array<PracticeServeSlot | null>,
): PracticeServeSlot | null {
  if (candidates.length === 0) return null;
  const timed = candidates.filter((c) => c.isTimingEligible && c.realWorldDeltaMs !== null);
  if (timed.length >= 2) {
    const med = computeMedian(timed.map((c) => c.realWorldDeltaMs!));
    let best = timed[0];
    let bestDist = Math.abs(best.realWorldDeltaMs! - med);
    for (let i = 1; i < timed.length; i += 1) {
      const dist = Math.abs(timed[i].realWorldDeltaMs! - med);
      if (dist < bestDist - 0.5) {
        best = timed[i];
        bestDist = dist;
      }
    }
    return slots[best.slotIndex] ?? null;
  }

  const pickIdx = candidates.length >= 3 ? Math.floor(candidates.length / 2) : 0;
  return slots[candidates[pickIdx].slotIndex] ?? null;
}

function formatSignedSetTimingClause(report: ConsistencyReport, setLabel: string): string {
  const timed = report.usableIntervals;
  const countTag =
    timed.length < report.distinctAttemptCount
      ? ` (${timed.length} of ${report.distinctAttemptCount} confirmed normal-speed)`
      : '';

  const handTimed = timed.filter((t) => t.orderClass === 'knees_after_toss').length;
  const kneesTimed = timed.filter((t) => t.orderClass === 'knees_before_toss').length;

  // If confirmed normal-speed serves mix opposite movement orders, a single median is misleading!
  if (handTimed > 0 && kneesTimed > 0) {
    const parts: string[] = [];
    parts.push(`${handTimed} hand first`);
    parts.push(`${kneesTimed} knees first`);
    const unclearTimed = timed.length - handTimed - kneesTimed;
    if (unclearTimed > 0) parts.push(`${unclearTimed} too close to call`);
    return `${setLabel}${countTag}: mixed orders (${parts.join(', ')})—a single median would hide the flip`;
  }

  const medMs = report.medianMs;
  const resMs = report.combinedResolutionMs ?? 40;
  if (medMs === null) {
    return `${setLabel}${countTag}: timing unavailable`;
  }

  const spreadSec = report.rangeMs !== null ? (report.rangeMs / 1000).toFixed(2) : null;
  const spreadSuffix = spreadSec !== null ? ` (spread ${spreadSec}s)` : '';

  if (Math.abs(medMs) <= resMs) {
    return `${setLabel}${countTag}: within frame resolution (~${(resMs / 1000).toFixed(2)}s)—order too close to separate`;
  }

  const absSec = (Math.abs(medMs) / 1000).toFixed(2);
  if (medMs > 0) {
    return `${setLabel}${countTag}: Hand first by about ${absSec}s${spreadSuffix}`;
  }
  return `${setLabel}${countTag}: Knees first by about ${absSec}s${spreadSuffix}`;
}

function buildAccounting(
  slots: Array<PracticeServeSlot | null>,
  report: ConsistencyReport,
  extraRejectedCount = 0,
): SetAttemptAccounting {
  const selectedClipCount = slots.filter((s) => s !== null).length + extraRejectedCount;
  const withinSetDupCount = report.excludedServes.filter(
    (e) => e.reasonKind === 'duplicate_serve' || e.reasonKind === 'possible_duplicate',
  ).length;
  const uncertainCount =
    report.visibleOrderServes.filter((v) => v.orderClass === 'order_unclear').length +
    Math.max(0, report.distinctAttemptCount - report.visibleOrderServes.length);

  return {
    selectedClipCount,
    distinctAttemptCount: report.distinctAttemptCount,
    visibleOrderCount: report.orderVisibleCount,
    uncertainCount,
    timingEligibleCount: report.timingEligibleCount,
    rejectedDuplicateCount: withinSetDupCount + extraRejectedCount,
  };
}

/**
 * Compares Set 1 (baseline) against Set 2 (follow-up) inside the current private session:
 * - Rejects any Set 2 attempt that duplicates a delivery from Set 1 so reused clips never
 *   masquerade as new practice attempts across sets or in recaps.
 * - Picks a defensible default comparison pair that illustrates the actual finding (showing
 *   one serve of each order when the dominant order changed, representative typical serves when
 *   consistent, or letting the player choose when mixed).
 * - Never auto-selects duplicates, possible duplicates, empty slots, or unclear checkpoints.
 * - Reports signed timing directions ("Hand first by about 0.40s" vs "Knees first by about 0.23s")
 *   and refuses a misleading single median when confirmed serves mix opposite orders.
 * - Uses accurate distinct-attempt counts and never grades technique or claims improvement.
 */
export function comparePracticeSets(
  baseline: BaselinePracticeSet,
  nextSlots: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null],
): PracticeSetComparisonSummary {
  const baselineFilled = baseline.slots.filter((s): s is PracticeServeSlot => s !== null);
  const crossSetDuplicates: CrossSetDuplicateNote[] = [];
  const crossSetExcludedSlotIndices: Array<0 | 1 | 2> = [];
  const cleanNextSlots: [
    PracticeServeSlot | null,
    PracticeServeSlot | null,
    PracticeServeSlot | null,
  ] = [null, null, null];

  for (const idx of [0, 1, 2] as const) {
    const candidate = nextSlots[idx];
    if (!candidate) continue;

    let dupOf: { baselineLabel: string; reason: string } | null = null;
    for (const prev of baselineFilled) {
      const check = compareSlotsForDuplicateDelivery(prev, candidate);
      if (check.kind !== 'distinct') {
        dupOf = {
          baselineLabel: `First set ${prev.label}`,
          reason: `${candidate.label} repeats the same serve delivery as First set ${prev.label} and is excluded from Set 2 counts. Record or trim a new attempt instead.`,
        };
        break;
      }
    }

    if (dupOf) {
      crossSetDuplicates.push({
        nextSlotIndex: idx,
        nextLabel: candidate.label,
        baselineLabel: dupOf.baselineLabel,
        reason: dupOf.reason,
      });
      crossSetExcludedSlotIndices.push(idx);
    } else {
      cleanNextSlots[idx] = candidate;
    }
  }

  const baselineReport = analyzeConsistencySet(baseline.slots);
  const cleanNextReport = analyzeConsistencySet(cleanNextSlots);

  const firstSetCounts = buildAccounting(baseline.slots, baselineReport, 0);
  const nextSetCounts = buildAccounting(
    cleanNextSlots,
    cleanNextReport,
    crossSetDuplicates.length,
  );
  const totalDistinctAttempts =
    firstSetCounts.distinctAttemptCount + nextSetCounts.distinctAttemptCount;

  const firstSetLine = summarizeSetOrderCounts(baselineReport, 'First set');
  const nextSetLine = summarizeSetOrderCounts(cleanNextReport, 'Next set');
  const combinedHeadline = `${firstSetLine} ${nextSetLine}`;

  let timingNote: string | null = null;
  if (
    baselineReport.timingEligibleCount >= 2 &&
    cleanNextReport.timingEligibleCount >= 2
  ) {
    const firstClause = formatSignedSetTimingClause(baselineReport, 'First set');
    const nextClause = formatSignedSetTimingClause(cleanNextReport, 'Next set');
    timingNote = `${firstClause}. ${nextClause}. Neither timing gap is automatically better.`;
  } else if (cleanNextReport.distinctAttemptCount > 0) {
    timingNote =
      'Comparing visible movement order across sets (real-world timing requires at least 2 confirmed normal-speed serves in both sets).';
  }

  const baselineDom = determineDominantOrder(baselineReport.visibleOrderServes);
  const nextDom = determineDominantOrder(cleanNextReport.visibleOrderServes);

  let pairSelectionMode: SetPairSelectionMode;
  let pairSelectionReason: string;
  let representativePair: RecommendedSetPair | null = null;
  let followUpAction: FollowUpFallbackAction | null = null;
  let unverifiedSideBySidePair: {
    baselineSlot: PracticeServeSlot;
    nextSlot: PracticeServeSlot;
  } | null = null;

  const baselineAnyValid =
    baselineReport.visibleOrderServes.length > 0
      ? baseline.slots[baselineReport.visibleOrderServes[0].slotIndex] ?? null
      : baselineFilled[0] ?? null;
  const nextFirstDistinct = cleanNextSlots.find((s): s is PracticeServeSlot => s !== null) ?? null;

  if (
    cleanNextReport.visibleOrderServes.length === 0 ||
    baselineReport.visibleOrderServes.length === 0 ||
    nextDom.kind === 'none' ||
    baselineDom.kind === 'none'
  ) {
    pairSelectionMode = 'unclear_followup';
    if (nextFirstDistinct) {
      pairSelectionReason =
        cleanNextReport.visibleOrderServes.length === 0
          ? 'Your follow-up clip could not verify both checkpoints, so a verified side-by-side comparison is unavailable.'
          : 'Checkpoints are too close or unclear to pick a verified representative pair automatically.';
      followUpAction = {
        kind: 'inspect_unclear',
        slotIndex: nextFirstDistinct.slotIndex,
        label: 'Inspect unclear serve',
        detail: `Open ${nextFirstDistinct.label} to check framing or mark the missing checkpoint manually.`,
      };
      if (baselineAnyValid) {
        unverifiedSideBySidePair = {
          baselineSlot: baselineAnyValid,
          nextSlot: nextFirstDistinct,
        };
      }
    } else {
      pairSelectionReason =
        crossSetDuplicates.length > 0
          ? 'Every clip in Next set repeated a First set delivery—add a fresh serve attempt to compare across sets.'
          : 'Add at least one clear serve to Next set to compare across sets.';
      followUpAction = {
        kind: 'add_another',
        label: 'Add another serve',
        detail: 'Record or choose a distinct serve attempt for Next set.',
      };
    }
  } else if (baselineDom.kind === 'mixed' || nextDom.kind === 'mixed') {
    pairSelectionMode = 'mixed_user_choice';
    pairSelectionReason =
      'At least one set contains a mix of movement orders—choose any Set 1 and Set 2 serve below instead of treating one serve as typical.';
  } else if (baselineDom.kind !== nextDom.kind) {
    const basePick = pickTypicalCandidate(baselineDom.matching, baseline.slots);
    const nextPick = pickTypicalCandidate(nextDom.matching, cleanNextSlots);
    if (basePick && nextPick) {
      pairSelectionMode = 'order_changed';
      pairSelectionReason = `These two serves show the two different movement orders (${orderPhrase(baselineDom.kind)} in Set 1 vs ${orderPhrase(nextDom.kind)} in Set 2).`;
      representativePair = {
        baselineSlot: basePick,
        nextSlot: nextPick,
        ctaLabel: `See what changed · Set 1 ${basePick.label} vs Set 2 ${nextPick.label}`,
        reason: pairSelectionReason,
        mode: 'order_changed',
      };
    } else {
      pairSelectionMode = 'unclear_followup';
      pairSelectionReason = 'Could not resolve distinct verified serves from both sets.';
    }
  } else {
    const basePick = pickTypicalCandidate(baselineDom.matching, baseline.slots);
    const nextPick = pickTypicalCandidate(nextDom.matching, cleanNextSlots);
    if (basePick && nextPick) {
      pairSelectionMode = 'same_order_representative';
      const timingTail =
        baselineReport.timingEligibleCount >= 2 && cleanNextReport.timingEligibleCount >= 2
          ? ' (closest to each set’s typical interval).'
          : '.';
      pairSelectionReason = `Both sets most often showed ${orderPhrase(baselineDom.kind)}—comparing a representative serve from each set${timingTail}`;
      representativePair = {
        baselineSlot: basePick,
        nextSlot: nextPick,
        ctaLabel: `Compare Set 1 ${basePick.label} vs Set 2 ${nextPick.label}`,
        reason: pairSelectionReason,
        mode: 'same_order_representative',
      };
    } else {
      pairSelectionMode = 'unclear_followup';
      pairSelectionReason = 'Could not resolve distinct verified serves from both sets.';
    }
  }

  return {
    firstSetLine,
    nextSetLine,
    combinedHeadline,
    timingNote,
    crossSetDuplicates,
    crossSetExcludedSlotIndices,
    cleanNextReport,
    baselineReport,
    firstSetCounts,
    nextSetCounts,
    totalDistinctAttempts,
    pairSelectionMode,
    pairSelectionReason,
    representativePair,
    followUpAction,
    unverifiedSideBySidePair,
    caveatLine:
      'This describes today’s distinct attempts—not a permanent change or a technique grade.',
  };
}

export function formatVisibleOrderBadge(orderClass: MovementOrderClass): string {
  if (orderClass === 'knees_after_toss') return 'Hand first';
  if (orderClass === 'knees_before_toss') return 'Knees first';
  return 'Too close to call';
}

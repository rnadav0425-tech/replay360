import {
  analyzeConsistencySet,
  compareSlotsForDuplicateDelivery,
  type ConsistencyReport,
} from './consistencyAnalyzer';
import type { PracticeServeSlot } from '../types/analysis';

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

export interface PracticeSetComparisonSummary {
  firstSetLine: string;
  nextSetLine: string;
  combinedHeadline: string;
  timingNote: string | null;
  crossSetDuplicates: CrossSetDuplicateNote[];
  /** Representative serve pair for opening Set 1 vs Set 2 at the same checkpoint */
  representativePair: {
    baselineSlot: PracticeServeSlot;
    nextSlot: PracticeServeSlot;
  } | null;
  caveatLine: string;
}

function summarizeSetOrderCounts(
  report: ConsistencyReport,
  prefix: 'First set' | 'Next set',
): string {
  const total = report.totalFilledCount;
  if (total === 0) return `${prefix}: no serves added yet.`;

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

function pickRepresentativeSlot(
  slots: Array<PracticeServeSlot | null>,
  report: ConsistencyReport,
): PracticeServeSlot | null {
  if (report.visibleOrderServes.length > 0) {
    const idx = report.visibleOrderServes[0].slotIndex;
    return slots[idx] ?? null;
  }
  return slots.find((s): s is PracticeServeSlot => s !== null) ?? null;
}

/**
 * Compares Set 1 (baseline) against Set 2 (follow-up) inside the current private session:
 * - Rejects any Set 2 attempt that duplicates a delivery from Set 1 so reused clips never
 *   masquerade as new practice attempts across sets.
 * - Reports exact visible-order counts without counting unclear attempts as the opposite order.
 * - Restricts numerical timing comparison strictly to cases where BOTH sets have >= 2 normal-speed serves.
 * - Never claims improvement from 6 serves, calls a smaller number better, or outputs a percentage grade.
 */
export function comparePracticeSets(
  baseline: BaselinePracticeSet,
  nextSlots: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null],
): PracticeSetComparisonSummary {
  const baselineFilled = baseline.slots.filter((s): s is PracticeServeSlot => s !== null);
  const crossSetDuplicates: CrossSetDuplicateNote[] = [];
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
          reason: `${candidate.label} repeats the same serve delivery as First set ${prev.label}. Record or trim a new attempt instead.`,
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
    } else {
      cleanNextSlots[idx] = candidate;
    }
  }

  const baselineReport = analyzeConsistencySet(baseline.slots);
  const nextReport = analyzeConsistencySet(cleanNextSlots);

  const firstSetLine = summarizeSetOrderCounts(baselineReport, 'First set');
  const nextSetLine = summarizeSetOrderCounts(nextReport, 'Next set');
  const combinedHeadline = `${firstSetLine} ${nextSetLine}`;

  let timingNote: string | null = null;
  if (
    baselineReport.timingEligibleCount >= 2 &&
    nextReport.timingEligibleCount >= 2 &&
    baselineReport.medianMs !== null &&
    nextReport.medianMs !== null &&
    baselineReport.rangeMs !== null &&
    nextReport.rangeMs !== null
  ) {
    const bMed = (Math.abs(baselineReport.medianMs) / 1000).toFixed(2);
    const nMed = (Math.abs(nextReport.medianMs) / 1000).toFixed(2);
    const bRange = (baselineReport.rangeMs / 1000).toFixed(2);
    const nRange = (nextReport.rangeMs / 1000).toFixed(2);
    timingNote = `Normal-speed timing — First set median ~${bMed}s (spread ${bRange}s); Next set median ~${nMed}s (spread ${nRange}s). Neither number is automatically better.`;
  } else if (nextReport.totalFilledCount > 0) {
    timingNote =
      'Comparing visible movement order across sets (real-world timing requires at least 2 confirmed normal-speed serves in both sets).';
  }

  const baselineRep = pickRepresentativeSlot(baseline.slots, baselineReport);
  const nextRep = pickRepresentativeSlot(cleanNextSlots, nextReport);

  return {
    firstSetLine,
    nextSetLine,
    combinedHeadline,
    timingNote,
    crossSetDuplicates,
    representativePair:
      baselineRep && nextRep ? { baselineSlot: baselineRep, nextSlot: nextRep } : null,
    caveatLine:
      'Six serves show what repeated in this practice session—not a permanent change or a technique grade.',
  };
}

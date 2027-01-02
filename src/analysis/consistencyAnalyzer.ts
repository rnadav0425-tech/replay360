import type {
  PracticeServeSlot,
  RecordingSpeedScale,
  ServeResultTag,
  ServeTimingAnalysis,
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

/**
 * Answer A: Visible movement order for a distinct, continuous-forward serve attempt.
 * Valid even when original recording speed is 'unknown' or 'slow_motion', because
 * a monotonic forward clip establishes which visible checkpoint happened first
 * without manufacturing real-world millisecond intervals.
 */
export interface VisibleOrderServe {
  slotIndex: 0 | 1 | 2;
  label: string;
  orderClass: MovementOrderClassification;
  recordingSpeed: RecordingSpeedScale;
  isTimingEligible: boolean;
  isManual: boolean;
  localResolutionMs: number;
  tossTimestampSec: number;
  legTimestampSec: number;
  /** Real-world deltaMs ONLY when recordingSpeed === 'normal'; null otherwise */
  realWorldDeltaMs: number | null;
  /** True ONLY when surrounding pose frames show knee flexion still deepening at toss peak */
  kneesStillBendingAtTossPeak: boolean;
  resultTag: ServeResultTag | null;
  sourceFingerprint: string;
}

/**
 * Answer B: Real-world elapsed-time interval for a distinct, normal-speed serve attempt.
 * Restricted strictly to recordingSpeed === 'normal' so medians, ranges, and millisecond
 * comparisons never mix unknown-speed or slow-motion clips.
 */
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
    | 'possible_duplicate'
    | 'non_forward_sequence'
    | 'no_person';
  recordingSpeed: RecordingSpeedScale;
  explanation: string;
  missingToss: boolean;
  missingLeg: boolean;
  /** True when the serve still contributes to visible movement order despite lacking normal-speed timing */
  hasVisibleOrder?: boolean;
  duplicateOfSlotIndex?: 0 | 1 | 2;
  duplicateOfLabel?: string;
}

export interface UnknownSpeedSourceGroup {
  sourceFingerprint: string;
  slotIndices: Array<0 | 1 | 2>;
  slotLabels: string[];
}

export type VisibleOrderServeItem = VisibleOrderServe;

export interface ConsistencyReport {
  totalFilledCount: number;
  /** Number of non-duplicate distinct serve attempts in this set */
  distinctAttemptCount: number;
  /** Answer A: distinct continuous-forward serves with both checkpoints verified (any recording speed) */
  visibleOrderServes: VisibleOrderServe[];
  orderVisibleCount: number;
  /** Answer B: subset of visibleOrderServes eligible for real-world millisecond timing comparisons */
  usableIntervals: UsableServeInterval[];
  timingEligibleCount: number;
  excludedServes: ExcludedServeNote[];
  hasAllThreeUsable: boolean;
  /** Honest badge stating what was actually usable for visible order (e.g. "Order visible in 3 of 3") */
  orderBadgeLabel: string;
  /** Optional secondary badge shown only when helpful (e.g. "Timing available for 1 of 3") */
  timingBadgeLabel: string | null;
  /** Distinct recordings currently marked 'unknown' so the player can confirm Normal speed once per source */
  unknownSpeedSources: UnknownSpeedSourceGroup[];
  medianMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  /** Spread across >= 2 independent normal-speed serves; ALWAYS null when fewer than 2 serves are timing-eligible */
  rangeMs: number | null;
  combinedResolutionMs: number | null;
  /** True when the real-time range across >= 2 normal-speed serves exceeds combined frame resolution */
  distinguishableSpread: boolean;
  /** True when at least one visible-order serve clearly had knees after toss AND another clearly had knees before toss */
  orderSwitched: boolean;
  /** Number of visible-order serves whose gap falls within its own frame-sampling resolution */
  unclearOrderCount: number;
  hasAnyManualCorrection: boolean;
  /** True when no player body was detected across the filled slots */
  allNoPerson: boolean;
  summaryHeadline: string;
  summarySentence: string;
  caveatLine: string;
  /** Direct comparison suggestion when athlete tagged one serve 'in' and another as a miss */
  resultComparisonSuggestion: {
    slotIndexA: 0 | 1 | 2;
    slotIndexB: 0 | 1 | 2;
    label: string;
    orderSummary: string;
  } | null;
  /** Transparent pair with the clearest verified difference (order switch OR real-time timing spread) */
  recommendedComparePair: {
    slotIndexA: 0 | 1 | 2;
    slotIndexB: 0 | 1 | 2;
    reason: string;
    ctaLabel: 'Watch what changed' | 'Watch the same moment';
    mode: 'order_changed' | 'timing_spread' | 'repeatability_check';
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

/**
 * Verifies that an analysis represents a continuous forward video sequence before relying
 * on visible movement order. Rejects device-skipped clips and non-monotonic / jumped frames.
 */
export function isContinuousForwardSequence(analysis: ServeTimingAnalysis): {
  ok: boolean;
  reason?: string;
} {
  if (
    analysis.tossWristPeak.unavailableCode === 'device_skipped_frames' ||
    analysis.legExtensionOnset.unavailableCode === 'device_skipped_frames'
  ) {
    return {
      ok: false,
      reason: 'frame decoding skipped stretches of the clip, so visible order could not be confirmed',
    };
  }

  const frames = analysis.frames;
  for (let i = 1; i < frames.length; i += 1) {
    if (frames[i].timestampSec < frames[i - 1].timestampSec - 0.001) {
      return {
        ok: false,
        reason: 'frame timestamps did not move continuously forward, so visible order could not be trusted',
      };
    }
  }

  return { ok: true };
}

/**
 * Checks whether surrounding pose frames genuinely establish that the player's knees were
 * still bending (angle decreasing toward the knee trough) right at the tossing-hand peak.
 * Only returns true when directly supported by frames — never guessed from event order alone.
 */
export function detectKneesStillBendingAtTossPeak(analysis: ServeTimingAnalysis): boolean {
  const toss = analysis.tossWristPeak;
  const leg = analysis.legExtensionOnset;
  if (!toss.detected || !leg.detected || toss.timestampSec === null || leg.timestampSec === null) {
    return false;
  }
  if (leg.timestampSec <= toss.timestampSec) return false;
  if (toss.origin === 'user_adjusted' || leg.origin === 'user_adjusted') return false;

  const troughTime = analysis.kneeFlexionSummary.troughTimestampSec;
  if (troughTime === null || troughTime <= toss.timestampSec + 0.03) {
    return false;
  }

  const readLegAngle = (f: ServeTimingAnalysis['frames'][number]): number | null => {
    if (analysis.legEvidenceSource === 'left') return f.leftKneeAngleDeg;
    if (analysis.legEvidenceSource === 'right') return f.rightKneeAngleDeg;
    return f.compositeKneeAngleDeg;
  };

  // Verify surrounding knee-angle curve on the SAME tracked leg actually drops between tossPeak - 0.12s and troughTime
  const angles = analysis.frames
    .filter(
      (f) =>
        f.timestampSec >= toss.timestampSec! - 0.12 &&
        f.timestampSec <= troughTime + 0.02,
    )
    .map(readLegAngle)
    .filter((a): a is number => a !== null);

  if (angles.length < 3) return false;
  return angles[0] - angles[angles.length - 1] >= 6;
}

export type DuplicateCheckResult =
  | { kind: 'distinct' }
  | { kind: 'duplicate'; reason: string }
  | { kind: 'possible_duplicate'; reason: string };

/**
 * Compares two practice slots to prevent the same serve delivery from being counted twice
 * (e.g., identical file/trim, same file selected through a new objectUrl, or slightly shifted
 * trim around the same delivery).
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

  if (startDiff <= 0.15 && endDiff <= 0.15) {
    return {
      kind: 'duplicate',
      reason: `${candidate.label} uses the same clip and trim window as ${earlier.label}. Choose a different serve or trim a different portion of the recording.`,
    };
  }

  const SAME_EVENT_TOL_SEC = 0.35;
  if (tossDiff !== null && legDiff !== null) {
    if (tossDiff <= SAME_EVENT_TOL_SEC && legDiff <= SAME_EVENT_TOL_SEC) {
      return {
        kind: 'duplicate',
        reason: `${candidate.label} captures the same serve delivery as ${earlier.label} (both moments match within ${Math.max(tossDiff, legDiff).toFixed(2)}s in the same video). Select a different serve instead.`,
      };
    }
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

function cleanReason(raw: string | undefined, fallback: string): string {
  const s = (raw ?? fallback).trim().replace(/\.+$/, '');
  if (!s) return fallback;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/**
 * Computes TWO separate, truthful answers across up to 3 practice serves:
 *   Answer A (visibleOrderServes): Which movement was visibly first in each distinct,
 *     continuous-forward attempt (works even when recordingSpeed is 'unknown' or 'slow_motion').
 *   Answer B (usableIntervals): Which attempts support an elapsed-time comparison in
 *     real-world seconds/milliseconds (strictly restricted to recordingSpeed === 'normal').
 */
export function analyzeConsistencySet(
  slots: Array<PracticeServeSlot | null>,
): ConsistencyReport {
  const filled = slots.filter((s): s is PracticeServeSlot => s !== null);
  const visibleOrderServes: VisibleOrderServe[] = [];
  const usableIntervals: UsableServeInterval[] = [];
  const excludedServes: ExcludedServeNote[] = [];
  const acceptedSlots: PracticeServeSlot[] = [];
  const unknownSourcesMap = new Map<string, UnknownSpeedSourceGroup>();

  let noPersonCount = 0;

  for (const slot of filled) {
    const speed = getRecordingSpeed(slot.recordingSpeed ?? slot.analysis.recordingSpeed);
    const sourceFingerprint = getEffectiveSourceFingerprint(slot.video);

    // 1. Duplicate / possible-duplicate check BEFORE counting any attempt for visible order or timing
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
        hasVisibleOrder: false,
        duplicateOfSlotIndex: duplicateMatch.earlier.slotIndex,
        duplicateOfLabel: duplicateMatch.earlier.label,
      });
      continue;
    }

    acceptedSlots.push(slot);

    if (speed === 'unknown') {
      const existing = unknownSourcesMap.get(sourceFingerprint);
      if (existing) {
        existing.slotIndices.push(slot.slotIndex);
        existing.slotLabels.push(slot.label);
      } else {
        unknownSourcesMap.set(sourceFingerprint, {
          sourceFingerprint,
          slotIndices: [slot.slotIndex],
          slotLabels: [slot.label],
        });
      }
    }

    // 2. Evidence hierarchy step 1: analysis / decoding failures & no-person
    const toss = slot.analysis.tossWristPeak;
    const leg = slot.analysis.legExtensionOnset;
    const isNoPerson =
      slot.analysis.qualityIssues.some((q) => q.code === 'no_person_detected') &&
      !toss.detected &&
      !leg.detected;

    if (isNoPerson) {
      noPersonCount += 1;
      excludedServes.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        reasonKind: 'no_person',
        recordingSpeed: speed,
        explanation: `No clear player body appeared in ${slot.label}. Film from a steady side view with shoes and raised tossing hand inside the frame.`,
        missingToss: true,
        missingLeg: true,
        hasVisibleOrder: false,
      });
      continue;
    }

    const forwardCheck = isContinuousForwardSequence(slot.analysis);
    if (!forwardCheck.ok) {
      excludedServes.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        reasonKind: 'non_forward_sequence',
        recordingSpeed: speed,
        explanation: `${slot.label} could not be counted because ${forwardCheck.reason}.`,
        missingToss: !toss.detected,
        missingLeg: !leg.detected,
        hasVisibleOrder: false,
      });
      continue;
    }

    // 3. Evidence hierarchy step 2: missing or unreliable body checkpoints (ALWAYS ahead of recording speed!)
    const timing = slot.analysis.timing;
    const bothCheckpointsVisible =
      timing.available &&
      timing.deltaMs !== null &&
      toss.detected &&
      leg.detected &&
      toss.timestampSec !== null &&
      leg.timestampSec !== null;

    if (!bothCheckpointsVisible) {
      const missingToss = !toss.detected;
      const missingLeg = !leg.detected;
      const reasonParts: string[] = [];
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
        explanation: `${slot.label} could not be compared because ${reasonParts.join('; ')}. Replace it or mark the missing moment manually.`,
        missingToss,
        missingLeg,
        hasVisibleOrder: false,
      });
      continue;
    }

    // 4. Evidence hierarchy step 3: Both checkpoints visible in a continuous forward sequence -> Answer A!
    const localRes = Math.max(
      timing.localResolutionMs ?? slot.analysis.cadence.medianIntervalMs ?? 40,
      20,
    );
    const orderClass = classifyMovementOrder(timing.deltaMs!, localRes);
    const isManual =
      timing.provenance === 'manually_marked' || timing.provenance === 'mixed';
    const realTimeAllowed = isRealTimeTimingAllowed(speed);

    visibleOrderServes.push({
      slotIndex: slot.slotIndex,
      label: slot.label,
      orderClass,
      recordingSpeed: speed,
      isTimingEligible: realTimeAllowed,
      isManual,
      localResolutionMs: localRes,
      tossTimestampSec: toss.timestampSec!,
      legTimestampSec: leg.timestampSec!,
      realWorldDeltaMs: realTimeAllowed ? timing.deltaMs! : null,
      kneesStillBendingAtTossPeak: detectKneesStillBendingAtTossPeak(slot.analysis),
      resultTag: slot.resultTag,
      sourceFingerprint,
    });

    // 5. Evidence hierarchy step 4: Real-world timing eligibility -> Answer B!
    if (realTimeAllowed) {
      usableIntervals.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        deltaMs: timing.deltaMs!,
        localResolutionMs: localRes,
        orderClass,
        isManual,
        tossRelativeSec: Math.max(0, toss.timestampSec! - slot.trimWindow.startSec),
        legRelativeSec: Math.max(0, leg.timestampSec! - slot.trimWindow.startSec),
        resultTag: slot.resultTag,
      });
    } else {
      excludedServes.push({
        slotIndex: slot.slotIndex,
        label: slot.label,
        reasonKind: 'non_normal_speed',
        recordingSpeed: speed,
        explanation:
          speed === 'slow_motion'
            ? `${slot.label} is marked as already slowed down, so Replay 360 includes its visible order while withholding raw millisecond comparisons.`
            : `${slot.label} has an unconfirmed original speed, so Replay 360 includes its visible order while withholding raw millisecond comparisons.`,
        missingToss: false,
        missingLeg: false,
        hasVisibleOrder: true,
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
    const describeSlotOrder = (slotIdx: 0 | 1 | 2): string => {
      const vis = visibleOrderServes.find((v) => v.slotIndex === slotIdx);
      if (!vis) return 'order not verified';
      if (vis.orderClass === 'knees_after_toss') return 'hand peaked first';
      if (vis.orderClass === 'knees_before_toss') return 'knees started straightening first';
      return 'moments too close to separate';
    };
    const missLabel = formatServeResultTag(missServe.resultTag);
    resultComparisonSuggestion = {
      slotIndexA: inServe.slotIndex,
      slotIndexB: missServe.slotIndex,
      label: `Compare ${inServe.label} (In) vs ${missServe.label} (${missLabel})`,
      orderSummary: `${inServe.label} (In): ${describeSlotOrder(inServe.slotIndex)} · ${missServe.label} (${missLabel}): ${describeSlotOrder(missServe.slotIndex)}. Compare the motion side by side—Replay 360 does not claim this timing caused the outcome.`,
    };
  }

  const totalFilledCount = filled.length;
  const distinctAttemptCount = acceptedSlots.length;
  const orderVisibleCount = visibleOrderServes.length;
  const timingEligibleCount = usableIntervals.length;
  const unknownSpeedSources = Array.from(unknownSourcesMap.values());
  const allNoPerson = acceptedSlots.length > 0 && noPersonCount === acceptedSlots.length;

  const orderBadgeLabel = `Order visible in ${orderVisibleCount} of ${totalFilledCount}`;
  const timingBadgeLabel =
    timingEligibleCount > 0 && timingEligibleCount < totalFilledCount
      ? `Timing available for ${timingEligibleCount} of ${totalFilledCount}`
      : timingEligibleCount > 0 && orderVisibleCount === totalFilledCount && timingEligibleCount === totalFilledCount
        ? null
        : null;

  const caveatLine =
    'These serves describe this practice set—not a permanent habit or a technique grade.';
  const hasAnyManualCorrection = visibleOrderServes.some((v) => v.isManual);
  const duplicateNotes = excludedServes.filter(
    (e) => e.reasonKind === 'duplicate_serve' || e.reasonKind === 'possible_duplicate',
  );
  const missingBodyNotes = excludedServes.filter(
    (e) => e.reasonKind === 'missing_moments' || e.reasonKind === 'no_person',
  );

  // Real-time timing statistics (strictly restricted to usableIntervals)
  const hasTimingStats = timingEligibleCount >= 2;
  const deltas = usableIntervals.map((u) => u.deltaMs);
  const medianMs = timingEligibleCount >= 1 ? Math.round(computeMedian(deltas)) : null;
  const minMs = timingEligibleCount >= 1 ? Math.min(...deltas) : null;
  const maxMs = timingEligibleCount >= 1 ? Math.max(...deltas) : null;
  const rangeMs = hasTimingStats && maxMs !== null && minMs !== null ? maxMs - minMs : null;
  const combinedResolutionMs =
    timingEligibleCount >= 1
      ? Math.round(Math.max(...usableIntervals.map((u) => u.localResolutionMs)))
      : null;
  const distinguishableSpread =
    hasTimingStats && rangeMs !== null && combinedResolutionMs !== null
      ? rangeMs > combinedResolutionMs
      : false;
  const hasAllThreeUsable = timingEligibleCount === 3;

  // Visible order statistics (computed across ALL visibleOrderServes)
  const afterServes = visibleOrderServes.filter((v) => v.orderClass === 'knees_after_toss');
  const beforeServes = visibleOrderServes.filter((v) => v.orderClass === 'knees_before_toss');
  const unclearServes = visibleOrderServes.filter((v) => v.orderClass === 'order_unclear');
  const unclearOrderCount = unclearServes.length;
  const orderSwitched = afterServes.length > 0 && beforeServes.length > 0;

  // Case 0: Empty set
  if (totalFilledCount === 0) {
    return {
      totalFilledCount: 0,
      distinctAttemptCount: 0,
      visibleOrderServes,
      orderVisibleCount: 0,
      usableIntervals,
      timingEligibleCount: 0,
      excludedServes,
      hasAllThreeUsable: false,
      orderBadgeLabel: 'Order visible in 0 of 0',
      timingBadgeLabel: null,
      unknownSpeedSources,
      medianMs: null,
      minMs: null,
      maxMs: null,
      rangeMs: null,
      combinedResolutionMs: null,
      distinguishableSpread: false,
      orderSwitched: false,
      unclearOrderCount: 0,
      hasAnyManualCorrection: false,
      allNoPerson: false,
      summaryHeadline: 'Add serves to see whether your serve starts the same way',
      summarySentence:
        'Record up to three serves in one continuous side-view video to see which movement happens first across your set.',
      caveatLine,
      resultComparisonSuggestion: null,
      recommendedComparePair: null,
      nextCheckSuggestion:
        'Record up to three serves in one continuous side-view video and mark each serve to compare.',
    };
  }

  // Case 1: Nobody visible in any accepted serve -> do NOT coach!
  if (allNoPerson) {
    return {
      totalFilledCount,
      distinctAttemptCount,
      visibleOrderServes,
      orderVisibleCount: 0,
      usableIntervals,
      timingEligibleCount: 0,
      excludedServes,
      hasAllThreeUsable: false,
      orderBadgeLabel,
      timingBadgeLabel: null,
      unknownSpeedSources,
      medianMs: null,
      minMs: null,
      maxMs: null,
      rangeMs: null,
      combinedResolutionMs: null,
      distinguishableSpread: false,
      orderSwitched: false,
      unclearOrderCount: 0,
      hasAnyManualCorrection: false,
      allNoPerson: true,
      summaryHeadline: 'We couldn’t see a player clearly enough in these clips',
      summarySentence:
        'No clear player body appeared in the selected serves, so Replay 360 did not estimate movement order or timing.',
      caveatLine,
      resultComparisonSuggestion: null,
      recommendedComparePair: null,
      nextCheckSuggestion:
        'Move back until your shoes and fully raised tossing hand fit with space above, then record a fresh attempt from the side.',
    };
  }

  // Case 2: Zero serves have visible order (missing body parts / skipped / non-forward)
  if (orderVisibleCount === 0) {
    const firstMissing = excludedServes[0];
    return {
      totalFilledCount,
      distinctAttemptCount,
      visibleOrderServes,
      orderVisibleCount: 0,
      usableIntervals,
      timingEligibleCount: 0,
      excludedServes,
      hasAllThreeUsable: false,
      orderBadgeLabel,
      timingBadgeLabel: null,
      unknownSpeedSources,
      medianMs: null,
      minMs: null,
      maxMs: null,
      rangeMs: null,
      combinedResolutionMs: null,
      distinguishableSpread: false,
      orderSwitched: false,
      unclearOrderCount: 0,
      hasAnyManualCorrection: false,
      allNoPerson: false,
      summaryHeadline: 'Couldn’t verify both checkpoints across these serves yet',
      summarySentence: firstMissing
        ? firstMissing.explanation
        : 'Replace unclear serves or mark the missing checkpoint manually to inspect your movement order.',
      caveatLine,
      resultComparisonSuggestion,
      recommendedComparePair: null,
      nextCheckSuggestion:
        'Move back until your shoes and fully raised tossing hand fit with space above, then record a fresh attempt.',
    };
  }

  // Case 3: Exactly 1 interpretable serve -> describe it honestly WITHOUT calling it a pattern
  if (orderVisibleCount === 1) {
    const only = visibleOrderServes[0];
    const orderPhrase =
      only.orderClass === 'knees_after_toss'
        ? 'your tossing hand peaked before your knees started to straighten'
        : only.orderClass === 'knees_before_toss'
          ? 'your knees started to straighten before your tossing hand peaked'
          : 'both moments were too close to separate at this frame rate';
    const timingDetail =
      only.realWorldDeltaMs !== null
        ? ` (${describeIntervalSec(only.realWorldDeltaMs, only.localResolutionMs)})`
        : '';

    let headline: string;
    if (duplicateNotes.length > 0) {
      headline = 'Only one distinct serve was found — duplicates were excluded';
    } else if (only.orderClass === 'knees_after_toss') {
      headline = `${only.label} showed your tossing hand peaking first.`;
    } else if (only.orderClass === 'knees_before_toss') {
      headline = `${only.label} showed your knees straightening first.`;
    } else {
      headline = `${only.label} was too close to separate at this frame rate.`;
    }

    const extraNotes: string[] = [];
    if (duplicateNotes.length > 0) {
      extraNotes.push(
        `${duplicateNotes.length === 1 ? 'Another slot repeated' : 'The other slots repeated'} the same serve and ${duplicateNotes.length === 1 ? 'was' : 'were'} excluded.`,
      );
    }
    if (missingBodyNotes.length > 0) {
      const m = missingBodyNotes[0];
      extraNotes.push(
        m.missingLeg && !m.missingToss
          ? `We couldn’t see your knees clearly in ${m.label}.`
          : m.missingToss && !m.missingLeg
            ? `We couldn’t see your tossing hand clearly in ${m.label}.`
            : `We couldn’t verify both checkpoints in ${m.label}.`,
      );
    }
    if (only.realWorldDeltaMs === null && only.recordingSpeed === 'unknown') {
      extraNotes.push('Original speed is not confirmed, so real-world seconds are withheld.');
    } else if (only.realWorldDeltaMs === null && only.recordingSpeed === 'slow_motion') {
      extraNotes.push('This clip is already slowed down, so real-world seconds are withheld.');
    }

    const sentence = [
      `In ${only.label}, ${orderPhrase}${timingDetail}. One serve cannot show a pattern—add or replace the remaining serves to check whether this repeats.`,
      ...extraNotes,
    ].join(' ');

    return {
      totalFilledCount,
      distinctAttemptCount,
      visibleOrderServes,
      orderVisibleCount: 1,
      usableIntervals,
      timingEligibleCount,
      excludedServes,
      hasAllThreeUsable: false,
      orderBadgeLabel,
      timingBadgeLabel,
      unknownSpeedSources,
      medianMs,
      minMs,
      maxMs,
      rangeMs: null,
      combinedResolutionMs,
      distinguishableSpread: false,
      orderSwitched: false,
      unclearOrderCount,
      hasAnyManualCorrection,
      allNoPerson: false,
      summaryHeadline: headline,
      summarySentence: sentence,
      caveatLine,
      resultComparisonSuggestion,
      recommendedComparePair: null,
      nextCheckSuggestion:
        duplicateNotes.length > 0
          ? 'Replace the duplicate serve slot with a genuinely different attempt from your session.'
          : missingBodyNotes.length > 0
            ? 'Move back until your shoes and fully raised tossing hand fit with space above, then replace the unclear serve.'
            : 'Add one or two more distinct serves from this same side angle to check whether the same movement order repeats.',
    };
  }

  // Case 4: >= 2 distinct serves with visible order!
  // Select the transparent recommended comparison pair:
  // - If movement order switched -> compare the first contrasting pair ("Watch what changed")
  // - Else if real-time timing spread is distinguishable -> compare shortest vs longest ("Watch what changed")
  // - Else -> compare Serve A vs Serve B at the same checkpoint ("Watch the same moment")
  let recommendedComparePair: ConsistencyReport['recommendedComparePair'] = null;
  if (orderSwitched) {
    const aServe = afterServes[0];
    const bServe = beforeServes[0];
    const a = Math.min(aServe.slotIndex, bServe.slotIndex) as 0 | 1 | 2;
    const b = Math.max(aServe.slotIndex, bServe.slotIndex) as 0 | 1 | 2;
    recommendedComparePair = {
      slotIndexA: a,
      slotIndexB: b,
      reason: `${aServe.label} and ${bServe.label} showed opposite movement order.`,
      ctaLabel: 'Watch what changed',
      mode: 'order_changed',
    };
  } else if (distinguishableSpread && usableIntervals.length >= 2) {
    const minServe = usableIntervals.reduce((best, cur) => (cur.deltaMs < best.deltaMs ? cur : best));
    const maxServe = usableIntervals.reduce((best, cur) => (cur.deltaMs > best.deltaMs ? cur : best));
    if (minServe.slotIndex !== maxServe.slotIndex) {
      const a = Math.min(minServe.slotIndex, maxServe.slotIndex) as 0 | 1 | 2;
      const b = Math.max(minServe.slotIndex, maxServe.slotIndex) as 0 | 1 | 2;
      recommendedComparePair = {
        slotIndexA: a,
        slotIndexB: b,
        reason: 'These are the two serves with the clearest difference in timing.',
        ctaLabel: 'Watch what changed',
        mode: 'timing_spread',
      };
    }
  } else if (visibleOrderServes.length >= 2) {
    const a = visibleOrderServes[0].slotIndex;
    const b = visibleOrderServes[1].slotIndex;
    recommendedComparePair = {
      slotIndexA: a,
      slotIndexB: b,
      reason: 'Freeze both serves at the same checkpoint to verify your visual starting rhythm.',
      ctaLabel: 'Watch the same moment',
      mode: 'repeatability_check',
    };
  }

  // Build timing-specific context fragments
  const hasUnknownSpeed = visibleOrderServes.some((v) => v.recordingSpeed === 'unknown');
  const hasSlowMo = visibleOrderServes.some((v) => v.recordingSpeed === 'slow_motion');
  const allTimingNormal = timingEligibleCount === orderVisibleCount && timingEligibleCount >= 2;
  const speedReasonSentence = !hasTimingStats
    ? hasUnknownSpeed && !hasSlowMo
      ? timingEligibleCount === 1
        ? `We can see the order in ${orderVisibleCount} of ${totalFilledCount} serves, and real-time timing is available for 1 of ${totalFilledCount}. Confirm Normal speed on the other clips if you want to compare time gaps.`
        : 'We can see the order, but we don’t know the original speed, so we can’t compare the time gaps.'
      : hasSlowMo && !hasUnknownSpeed
        ? 'We can see the order, but real-world time gaps are withheld because the footage is already slowed down.'
        : 'We can see the order, but original speed isn’t confirmed as normal across at least two serves, so we can’t compare the time gaps.'
    : null;

  const missingSingleClause = (() => {
    if (missingBodyNotes.length !== 1) return null;
    const m = missingBodyNotes[0];
    if (m.missingLeg && !m.missingToss) {
      return `We couldn’t see your knees clearly in ${m.label}.`;
    }
    if (m.missingToss && !m.missingLeg) {
      return `We couldn’t see your tossing hand clearly in ${m.label}.`;
    }
    return `We couldn’t verify both moments in ${m.label}.`;
  })();

  const taggedDistinctResults = new Set(
    visibleOrderServes
      .map((v) => v.resultTag)
      .filter((t): t is ServeResultTag => t !== null && t !== 'not_sure'),
  );
  const hasDifferingResults = taggedDistinctResults.size >= 2;

  const rangeSec = rangeMs !== null ? (rangeMs / 1000).toFixed(2) : null;
  const medianDesc =
    medianMs !== null && combinedResolutionMs !== null
      ? describeIntervalSec(medianMs, combinedResolutionMs)
      : null;
  const timingCountLabel =
    timingEligibleCount === 3 ? 'all 3 serves' : `${timingEligibleCount} normal-speed serves`;

  let summaryHeadline: string;
  let summarySentence: string;
  let nextCheckSuggestion: string;

  // Branch A: Movement order genuinely switched across serves
  if (orderSwitched) {
    const firstAfter = afterServes[0];
    const firstBefore = beforeServes[0];
    const pairLow = Math.min(firstAfter.slotIndex, firstBefore.slotIndex) + 1;
    const pairHigh = Math.max(firstAfter.slotIndex, firstBefore.slotIndex) + 1;

    const afterDetail = firstAfter.kneesStillBendingAtTossPeak
      ? `In ${firstAfter.label} your tossing hand reached the top while your knees were still bending.`
      : `In ${firstAfter.label} your tossing hand peaked before your knees started to straighten.`;
    const beforeDetail = `In ${firstBefore.label} your knees were already starting to straighten before your tossing hand peaked.`;
    const unclearDetail =
      unclearServes.length > 0
        ? ` ${unclearServes.map((s) => s.label).join(' & ')} ${unclearServes.length === 1 ? 'was' : 'were'} too close to call at this frame rate.`
        : '';

    summaryHeadline =
      unclearServes.length > 0
        ? `Order switched between Serve ${pairLow} and Serve ${pairHigh}; ${unclearServes.map((s) => s.label).join(' & ')} too close to call.`
        : `The order changed between Serve ${pairLow} and Serve ${pairHigh}.`;

    const timingAddon =
      hasTimingStats && rangeSec !== null
        ? ` Real-time spread was ${rangeSec}s across ${timingCountLabel}.`
        : speedReasonSentence
          ? ` ${speedReasonSentence}`
          : '';
    summarySentence = `${afterDetail} ${beforeDetail}${unclearDetail}${timingAddon}`;
    nextCheckSuggestion =
      'Keep your usual serve motion. Use the same starting rhythm for three more attempts, then check whether the movement order repeats.';
  }
  // Branch B: One or more serves had unresolved order, with no clear order switch
  else if (unclearOrderCount > 0) {
    const clearCount = afterServes.length + beforeServes.length;
    if (clearCount === 0) {
      summaryHeadline =
        'I can see both moments, but I can’t tell which came first at this frame rate.';
      summarySentence =
        speedReasonSentence ??
        `Across all ${orderVisibleCount} serves, the tossing hand and knees fell within the available frame spacing (~${combinedResolutionMs ?? 40} ms).`;
      nextCheckSuggestion =
        'Record three more serves at 60 fps from this same side angle so finer differences between your hand and knees can be resolved.';
    } else if (hasTimingStats && distinguishableSpread && rangeSec !== null && medianDesc !== null) {
      summaryHeadline =
        unclearOrderCount === 1
          ? 'We can see a difference in the gap, but the order is unclear in one serve.'
          : `We can see a difference in the gap, but the order is unclear in ${unclearOrderCount} serves.`;
      summarySentence = `Across ${timingCountLabel}, the gap varied by ${rangeSec}s (median: ${medianDesc}), while ${unclearServes.map((s) => s.label).join(' & ')} had moments too close to separate at this frame rate—so Replay 360 does not claim the order switched.`;
      nextCheckSuggestion =
        'Record another 3-serve set at 60 fps from this same side angle to check whether the gap difference repeats.';
    } else {
      const clearKind = afterServes.length > 0 ? 'Hand first' : 'Knees first';
      summaryHeadline = `${clearKind} in ${clearCount} ${clearCount === 1 ? 'serve' : 'serves'}; ${unclearServes.map((s) => s.label).join(' & ')} too close to call.`;
      summarySentence =
        speedReasonSentence ??
        `${unclearServes.map((s) => s.label).join(' & ')} fell within the clip’s frame resolution, so Replay 360 did not assign an order to ${unclearServes.length === 1 ? 'it' : 'them'}.`;
      nextCheckSuggestion =
        'Record three more serves at 60 fps from this same side angle to see whether one clear starting order repeats.';
    }
  }
  // Branch C: All resolved serves share the SAME clear visible order!
  else {
    const isHandFirst = afterServes.length > 0;
    const shortOrderLabel = isHandFirst ? 'Hand first' : 'Knees first';
    const allOrderHeadline = isHandFirst
      ? 'Your tossing hand peaked first in all 3 serves.'
      : 'Your knees started straightening first in all 3 serves.';

    if (hasTimingStats && !distinguishableSpread && hasDifferingResults && allTimingNormal) {
      summaryHeadline =
        'The timing we measured was similar even though you marked different results.';
      summarySentence = `We can’t separate these timings at this frame rate (~${combinedResolutionMs} ms resolution; ${rangeSec}s spread across ${timingCountLabel}, centered near ${medianDesc}). Use the comparison button to watch your player-entered In vs miss serves side by side—Replay 360 does not claim timing caused the result.`;
      nextCheckSuggestion =
        'Freeze an In serve and a miss at the same checkpoint to compare what you see on screen before changing your starting rhythm.';
    } else if (orderVisibleCount === 3) {
      summaryHeadline = allOrderHeadline;
      if (hasTimingStats && distinguishableSpread && rangeSec !== null && medianDesc !== null) {
        summarySentence = `The same order repeated across all 3 serves, with a ${rangeSec}s spread in the time gap across ${timingCountLabel} (median: ${medianDesc}). Tap Watch what changed to compare the two most different serves.`;
        nextCheckSuggestion =
          'Test this on your next 3 serves from the same side angle to see whether the time gap stays varied or settles into one rhythm.';
      } else if (hasTimingStats && rangeSec !== null && medianDesc !== null) {
        summarySentence = `We can’t separate these timings at this frame rate (~${combinedResolutionMs} ms resolution; ${rangeSec}s spread across ${timingCountLabel}, centered near ${medianDesc}).`;
        nextCheckSuggestion =
          'Your starting order stayed steady in this set. Record a second 3-serve set to check whether the same sequence repeats.';
      } else {
        summarySentence = speedReasonSentence!;
        nextCheckSuggestion = hasUnknownSpeed
          ? 'If this video was filmed at normal speed, confirm Normal speed to check whether the time gaps changed—or record a second 3-serve set to test whether the same order repeats.'
          : 'Record a second 3-serve set at normal camera speed (30 or 60 fps) to check whether this same order and timing repeat.';
      }
    } else {
      // 2 serves with visible order (1 missing body part, duplicate, or empty 3rd slot)
      if (missingSingleClause) {
        summaryHeadline = `${shortOrderLabel} in 2 serves. ${missingSingleClause}`;
      } else if (duplicateNotes.length > 0) {
        summaryHeadline = `${shortOrderLabel} in both distinct serves (duplicate excluded).`;
      } else {
        summaryHeadline = isHandFirst
          ? 'Your tossing hand peaked first in both serves.'
          : 'Your knees started straightening first in both serves.';
      }

      if (hasTimingStats && distinguishableSpread && rangeSec !== null && medianDesc !== null) {
        summarySentence = `Both visible serves showed the same order with a ${rangeSec}s difference in the time gap (median: ${medianDesc}).`;
        nextCheckSuggestion = missingSingleClause
          ? 'Move back until your shoes and fully raised tossing hand fit with space above, then replace the unclear serve or record a fresh 3-serve set.'
          : 'Add a third distinct serve or test a fresh 3-serve set from this same side angle to check whether that gap repeats.';
      } else if (hasTimingStats && rangeSec !== null && medianDesc !== null) {
        summarySentence = `We can’t separate these timings at this frame rate (~${combinedResolutionMs} ms resolution; ${rangeSec}s spread across ${timingCountLabel}, centered near ${medianDesc}).`;
        nextCheckSuggestion = missingSingleClause
          ? 'Move back until your shoes and fully raised tossing hand fit with space above, then replace the unclear serve so all 3 attempts can be checked.'
          : 'Add a third distinct serve or record a second set to check whether the same starting order repeats.';
      } else {
        summarySentence = speedReasonSentence!;
        nextCheckSuggestion = missingSingleClause
          ? 'Move back until your shoes and fully raised tossing hand fit with space above, then replace the unclear serve.'
          : 'Confirm Normal speed if recorded in real time, or record a second short set to see whether the same order repeats.';
      }
    }
  }

  return {
    totalFilledCount,
    distinctAttemptCount,
    visibleOrderServes,
    orderVisibleCount,
    usableIntervals,
    timingEligibleCount,
    excludedServes,
    hasAllThreeUsable,
    orderBadgeLabel,
    timingBadgeLabel,
    unknownSpeedSources,
    medianMs,
    minMs,
    maxMs,
    rangeMs,
    combinedResolutionMs,
    distinguishableSpread,
    orderSwitched,
    unclearOrderCount,
    hasAnyManualCorrection,
    allNoPerson: false,
    summaryHeadline,
    summarySentence,
    caveatLine,
    resultComparisonSuggestion,
    recommendedComparePair,
    nextCheckSuggestion,
  };
}

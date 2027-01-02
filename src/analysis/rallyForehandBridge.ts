import { RALLY_DUPLICATE_THRESHOLD_SEC, clampRallyTimestamp, sortRallyMarks } from './rallyTimeline';
import { formatRallyTimestamp } from '../data/shotLibrary';
import type { DominantHand, TrimWindow } from '../types/analysis';
import type { ForehandSwingAttempt } from '../types/forehand';
import type {
  RallyForehandCompareSession,
  RallySession,
  RallyShotMark,
} from '../types/rally';

/** Canonical shot ID that qualifies for guided Forehand groundstroke comparison */
export const STANDARD_FOREHAND_SHOT_ID = 'forehand';

/** Default window padding around a rally bookmark when opening guided Forehand review */
export const RALLY_FOREHAND_WINDOW_PAD_SEC = 1.5;

/**
 * Returns ONLY standard Forehand groundstroke marks (`shotId === 'forehand'`) in chronological order.
 * Excludes forehand volleys, forehand returns, lobs, approach shots, etc.
 */
export function getEligibleRallyForehands(marks: RallyShotMark[]): RallyShotMark[] {
  return sortRallyMarks(marks).filter((m) => m.shotId === STANDARD_FOREHAND_SHOT_ID);
}

/**
 * Uses the exact same same-swing threshold as `compareForehandSwings` and `rallyTimeline`
 * (`<= 0.35s`) so every screen enforces one consistent rule.
 */
export function areRallyMarksTooCloseForComparison(
  markA: RallyShotMark,
  markB: RallyShotMark,
): boolean {
  if (markA.id === markB.id) return true;
  return Math.abs(markA.timestampSec - markB.timestampSec) <= RALLY_DUPLICATE_THRESHOLD_SEC;
}

export interface RallyForehandSelectionState {
  mode: 'none' | 'need_one_more' | 'ready_pair' | 'choose_two';
  eligible: RallyShotMark[];
  /** Currently selected eligible mark IDs (always pruned against live marks; max 2) */
  selectedIds: string[];
  selectedPair: [RallyShotMark, RallyShotMark] | null;
  canCompare: boolean;
  tooCloseReason: string | null;
}

/**
 * Resolves live forehand comparison eligibility and selected pair cleanly from the current rally marks.
 * Automatically updates/prunes whenever a mark is relabeled, moved, or deleted.
 */
export function resolveRallyForehandSelection(
  marks: RallyShotMark[],
  requestedSelectedIds: string[] = [],
): RallyForehandSelectionState {
  const eligible = getEligibleRallyForehands(marks);
  if (eligible.length === 0) {
    return {
      mode: 'none',
      eligible,
      selectedIds: [],
      selectedPair: null,
      canCompare: false,
      tooCloseReason: null,
    };
  }

  if (eligible.length === 1) {
    return {
      mode: 'need_one_more',
      eligible,
      selectedIds: [eligible[0].id],
      selectedPair: null,
      canCompare: false,
      tooCloseReason: null,
    };
  }

  const eligibleById = new Map(eligible.map((m) => [m.id, m]));

  if (eligible.length === 2) {
    const [a, b] = eligible;
    const tooClose = areRallyMarksTooCloseForComparison(a, b);
    return {
      mode: 'ready_pair',
      eligible,
      selectedIds: [a.id, b.id],
      selectedPair: [a, b],
      canCompare: !tooClose,
      tooCloseReason: tooClose
        ? 'Those two forehands are too close together to compare as separate swings—adjust one or mark another forehand.'
        : null,
    };
  }

  // 3+ standard forehands: preserve valid player picks (supports choosing ANY 2, e.g. 2nd & 7th of 8!)
  const validUnique: string[] = [];
  for (const id of requestedSelectedIds) {
    if (eligibleById.has(id) && !validUnique.includes(id)) {
      validUnique.push(id);
    }
    if (validUnique.length === 2) break;
  }

  // If the player hasn't selected 2 yet (or a previous selection was removed/relabeled),
  // keep their valid picks; if 0 valid remain, leave empty so they consciously choose any 2
  const selectedMarks = validUnique
    .map((id) => eligibleById.get(id)!)
    .sort((a, b) => a.timestampSec - b.timestampSec);

  if (selectedMarks.length === 2) {
    const [a, b] = selectedMarks;
    const tooClose = areRallyMarksTooCloseForComparison(a, b);
    return {
      mode: 'choose_two',
      eligible,
      selectedIds: [a.id, b.id],
      selectedPair: [a, b],
      canCompare: !tooClose,
      tooCloseReason: tooClose
        ? 'Those two forehands are too close together to compare as separate swings—pick another forehand.'
        : null,
    };
  }

  return {
    mode: 'choose_two',
    eligible,
    selectedIds: selectedMarks.map((m) => m.id),
    selectedPair: null,
    canCompare: false,
    tooCloseReason: null,
  };
}

/**
 * Toggles a forehand mark in the 2-shot picker without forcing the user to deselect other shots:
 * - Tapping an already-selected shot deselects it.
 * - Tapping a new shot when 0 or 1 selected adds it.
 * - Tapping a new shot when 2 are selected shifts `[second, newId]` so changing your mind takes one tap.
 */
export function toggleRallyForehandSelection(
  currentSelectedIds: string[],
  markId: string,
  eligible: RallyShotMark[],
): string[] {
  const validSet = new Set(eligible.map((m) => m.id));
  if (!validSet.has(markId)) return currentSelectedIds.filter((id) => validSet.has(id));

  const cleaned = currentSelectedIds.filter((id) => validSet.has(id));
  if (cleaned.includes(markId)) {
    return cleaned.filter((id) => id !== markId);
  }
  if (cleaned.length < 2) {
    return [...cleaned, markId];
  }
  return [cleaned[1], markId];
}

/**
 * Computes a clamped same-video review window around a rally bookmark (`[t - 1.5s, t + 1.5s]`).
 * Safely clamped at `0` and `durationSec` so marks near the very start or end stay valid.
 */
export function computeRallyForehandWindow(
  markTimestampSec: number,
  durationSec: number,
  padSec: number = RALLY_FOREHAND_WINDOW_PAD_SEC,
): TrimWindow {
  const safeDur = Math.max(0.2, Number.isFinite(durationSec) ? durationSec : 0.2);
  const clampedMark = clampRallyTimestamp(markTimestampSec, safeDur);
  const startSec = Number(Math.max(0, clampedMark - padSec).toFixed(3));
  const endSec = Number(Math.min(safeDur, clampedMark + padSec).toFixed(3));
  return {
    startSec,
    endSec: Math.max(startSec + Math.min(0.2, safeDur - startSec), endSec),
  };
}

/**
 * Creates a temporary, isolated 2-forehand guided comparison session from two selected Rally marks.
 * - Uses real recording timestamps in the labels (e.g. "Forehand 1 · 0:05", "Forehand 2 · 0:14").
 * - Opens near each tapped bookmark WITHOUT treating the rally tap as a confirmed contact frame.
 * - Does not assume hitting direction on either swing until confirmed.
 */
export function createRallyForehandCompareSession(params: {
  session: RallySession;
  markA: RallyShotMark;
  markB: RallyShotMark;
  dominantHand: DominantHand;
}): RallyForehandCompareSession | null {
  const { session, markA, markB, dominantHand } = params;
  if (
    markA.shotId !== STANDARD_FOREHAND_SHOT_ID ||
    markB.shotId !== STANDARD_FOREHAND_SHOT_ID ||
    areRallyMarksTooCloseForComparison(markA, markB)
  ) {
    return null;
  }

  const [first, second] =
    markA.timestampSec <= markB.timestampSec ? [markA, markB] : [markB, markA];

  const makeTemporarySwing = (
    mark: RallyShotMark,
    index: 1 | 2,
    isRef: boolean,
  ): ForehandSwingAttempt => {
    const label = `Forehand ${index} · ${formatRallyTimestamp(mark.timestampSec)}`;
    const trimWindow = computeRallyForehandWindow(mark.timestampSec, session.video.durationSec);
    return {
      id: `rally-fh-${session.id}-${mark.id}-${index}`,
      shotType: 'forehand',
      label,
      attemptNumber: index,
      provisional: true,
      video: { ...session.video, displayLabel: label },
      trimWindow,
      dominantHand,
      hittingDirection: 'left_to_right',
      directionConfirmed: false,
      isMirrored: false,
      recordingSpeed: 'unknown',
      sameCameraViewAsReference: 'same_source',
      contactMark: {
        kind: 'single_frame',
        timestampSec: clampRallyTimestamp(mark.timestampSec, session.video.durationSec),
        frameId: null,
        intervalEndSec: null,
        intervalEndFrameId: null,
        intervalEndThumbnailDataUrl: null,
        isApproximate: false,
        provenance: 'user_marked',
        ballPoint: null,
        // Intentionally null until the player confirms the actual frame in ForehandReviewScreen!
        thumbnailDataUrl: null,
      },
      poseSnapshot: {
        available: false,
        status: 'skipped_manual_only',
        poseTimestampSec: null,
        timeDeltaFromMarkMs: null,
        boundFrameId: null,
        isExactFrameMatch: false,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        torsoHeightNorm: null,
        hipSpanNormX: null,
        shoulderSpanNormX: null,
        hipVisibility: 0,
        hittingWristBefore: null,
        hittingWristAtMark: null,
        hittingWristAfter: null,
        reasonIfUnavailable: 'Choose the clearest frame near contact to check the vertical hip guide.',
      },
      resultTag: null,
      isMyReference: isRef,
    };
  };

  return {
    id: `rally-cmp-${session.id}-${Date.now()}`,
    rallySessionId: session.id,
    sourceObjectUrl: session.video.objectUrl,
    step: 'review_first',
    markAId: first.id,
    markBId: second.id,
    markATimeSec: first.timestampSec,
    markBTimeSec: second.timestampSec,
    swing1: makeTemporarySwing(first, 1, true),
    swing2: makeTemporarySwing(second, 2, false),
    swing1Confirmed: false,
    swing2Confirmed: false,
    dominantHandDefault: dominantHand,
  };
}

/**
 * Carries over recording-level preferences confirmed on Forehand 1 (hitting hand, mirrored state,
 * recording speed) onto Forehand 2 WITHOUT assuming Forehand 2's on-screen hitting direction!
 */
export function carryRecordingSettingsToSecondForehand(
  swing1: ForehandSwingAttempt,
  swing2: ForehandSwingAttempt,
): ForehandSwingAttempt {
  return {
    ...swing2,
    dominantHand: swing1.dominantHand,
    isMirrored: swing1.isMirrored,
    recordingSpeed: swing1.recordingSpeed,
    // Never silently assume hittingDirection on swing 2 — keep directionConfirmed as-is (false until confirmed)
    estimatedFrameStepSec: swing2.estimatedFrameStepSec ?? swing1.estimatedFrameStepSec,
    frameStepPrecision: swing2.frameStepPrecision ?? swing1.frameStepPrecision,
  };
}

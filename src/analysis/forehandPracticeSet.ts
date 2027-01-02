import { compareForehandSwings, evaluateForehandPosition } from './forehandAnalyzer';
import type { ForehandComparisonAssessment } from './forehandAnalyzer';
import type { ForehandSwingAttempt } from '../types/forehand';

export interface ForehandFollowUpItem {
  swing: ForehandSwingAttempt;
  comparison: ForehandComparisonAssessment;
  /** 'close' = within perturbation margin of reference; 'different' = clearly farther forward or closer; 'duplicate' = same attempt; 'visual_only' = cannot rank spacing */
  status: 'close' | 'different' | 'duplicate' | 'visual_only';
  shortTag: string;
}

export interface ForehandPracticeSetSummary {
  reference: ForehandSwingAttempt;
  followUps: ForehandFollowUpItem[];
  distinctFollowUpCount: number;
  closeCount: number;
  differentCount: number;
  visualOnlyCount: number;
  duplicateCount: number;
  /** Single honest headline right above the player */
  headline: string;
  /** Short supporting detail (never repeats headline verbatim) */
  detail: string;
  /** One specific swing ID worth jumping to first (e.g., the outlier Swing 3) */
  highlightSwingId: string | null;
  highlightButtonLabel: string | null;
  /** One concrete question to test on the next recording */
  nextPracticeQuestion: string;
  /** True when the player has added at least 2 follow-ups (enough to talk about repeat pattern) */
  isMultiAttemptSet: boolean;
}

/**
 * Enforces single-reference invariant cleanly:
 * exactly one swing is marked `isMyReference: true` when `referenceId` is selected,
 * without reordering the recordings or altering any marks.
 */
export function selectSingleForehandReference(
  swings: ForehandSwingAttempt[],
  referenceId: string,
): ForehandSwingAttempt[] {
  return swings.map((s) => ({
    ...s,
    isMyReference: s.id === referenceId,
  }));
}

/**
 * Resolves the active reference swing from a practice session (explicit `referenceId`,
 * or whichever swing carries `isMyReference: true`, or the first swing).
 */
export function resolveActiveForehandReference(
  swings: ForehandSwingAttempt[],
  referenceId?: string | null,
): ForehandSwingAttempt | null {
  if (swings.length === 0) return null;
  if (referenceId) {
    const exact = swings.find((s) => s.id === referenceId);
    if (exact) return exact;
  }
  return swings.find((s) => s.isMyReference) ?? swings[0];
}

/**
 * Summarizes 1 Reference swing against 1 to 3 follow-up forehands honestly:
 * - Excludes unresolved same-attempt duplicates from pattern counts.
 * - Single follow-up reports ONE comparison (never calls 1 follow-up a trend or pattern).
 * - Never fabricates spacing differences when camera views differ or landmarks/ball dots are missing.
 */
export function summarizeForehandPracticeSet(
  swings: ForehandSwingAttempt[],
  referenceId?: string | null,
): ForehandPracticeSetSummary | null {
  const reference = resolveActiveForehandReference(swings, referenceId);
  if (!reference) return null;

  // Ensure the reference behaves as My reference during pair comparisons
  const refWithFlag: ForehandSwingAttempt = { ...reference, isMyReference: true };
  const others = swings
    .filter((s) => s.id !== reference.id)
    .map((s) => ({ ...s, isMyReference: false }));

  const followUps: ForehandFollowUpItem[] = others.map((swing) => {
    const cmp = compareForehandSwings(refWithFlag, swing);
    if (cmp.isSameDeliveryWarning) {
      return {
        swing,
        comparison: cmp,
        status: 'duplicate',
        shortTag: 'Same swing (excluded)',
      };
    }
    if (cmp.comparableSpacing) {
      if (cmp.spacingRelation === 'similar') {
        return {
          swing,
          comparison: cmp,
          status: 'close',
          shortTag: 'Close to reference',
        };
      }
      const dirText =
        cmp.spacingRelation === 'attempt_farther_forward'
          ? 'Farther forward'
          : 'Closer to hips';
      return {
        swing,
        comparison: cmp,
        status: 'different',
        shortTag: dirText,
      };
    }
    const evalAttempt = evaluateForehandPosition(swing);
    const reasonTag =
      swing.contactMark.kind === 'cannot_see'
        ? 'Contact not visible'
        : cmp.needsCameraViewConfirmation
          ? 'Confirm camera view'
          : evalAttempt.isLikelyRearOrFrontView
            ? 'Not side view'
            : 'Visual compare';
    return {
      swing,
      comparison: cmp,
      status: 'visual_only',
      shortTag: reasonTag,
    };
  });

  const distinct = followUps.filter((f) => f.status !== 'duplicate');
  const closeItems = distinct.filter((f) => f.status === 'close');
  const diffItems = distinct.filter((f) => f.status === 'different');
  const visualItems = distinct.filter((f) => f.status === 'visual_only');
  const duplicateItems = followUps.filter((f) => f.status === 'duplicate');

  const distinctCount = distinct.length;
  const totalMeasured = closeItems.length + diffItems.length;

  // 0 distinct follow-ups
  if (distinctCount === 0) {
    if (duplicateItems.length > 0) {
      return {
        reference: refWithFlag,
        followUps,
        distinctFollowUpCount: 0,
        closeCount: 0,
        differentCount: 0,
        visualOnlyCount: 0,
        duplicateCount: duplicateItems.length,
        headline: 'Your next selection looks like the same swing as your reference.',
        detail: 'Move to a different forehand in your recording or pick another clip to compare.',
        highlightSwingId: duplicateItems[0].swing.id,
        highlightButtonLabel: `Adjust ${duplicateItems[0].swing.label}`,
        nextPracticeQuestion: 'Mark a different forehand in the same recording to compare against your reference.',
        isMultiAttemptSet: false,
      };
    }
    return {
      reference: refWithFlag,
      followUps,
      distinctFollowUpCount: 0,
      closeCount: 0,
      differentCount: 0,
      visualOnlyCount: 0,
      duplicateCount: 0,
      headline: `Reference set (${refWithFlag.label}). Add your next swing to compare.`,
      detail: 'Mark 1 to 3 more forehands from this recording or load another clip.',
      highlightSwingId: null,
      highlightButtonLabel: null,
      nextPracticeQuestion: 'Add your next forehand and hold to compare it against your reference frame.',
      isMultiAttemptSet: false,
    };
  }

  // 1 distinct follow-up: single comparison only, NEVER claim a trend!
  if (distinctCount === 1) {
    const only = distinct[0];
    return {
      reference: refWithFlag,
      followUps,
      distinctFollowUpCount: 1,
      closeCount: closeItems.length,
      differentCount: diffItems.length,
      visualOnlyCount: visualItems.length,
      duplicateCount: duplicateItems.length,
      headline: only.comparison.headline,
      detail:
        duplicateItems.length > 0
          ? `One comparison against ${refWithFlag.label} (${duplicateItems.length} duplicate excluded). Add another swing to see if this repeats.`
          : `One comparison against ${refWithFlag.label}. Add 1 or 2 more swings to see whether it repeats.`,
      highlightSwingId: only.swing.id,
      highlightButtonLabel: `Inspect ${only.swing.label}`,
      nextPracticeQuestion: only.comparison.nextPracticeQuestion,
      isMultiAttemptSet: false,
    };
  }

  // 2–3 distinct follow-ups!
  const dupNote =
    duplicateItems.length > 0
      ? ` (${duplicateItems.length} duplicate selection excluded.)`
      : '';

  // Case A: All follow-ups are visual-only (different views, unconfirmed camera, or no ball/hip marks)
  if (totalMeasured === 0) {
    const anyDiffView = visualItems.some(
      (v) => v.swing.sameCameraViewAsReference === 'different',
    );
    const anyNeedsCamConfirm = visualItems.some((v) => v.comparison.needsCameraViewConfirmation);
    const headline = anyDiffView
      ? 'Different camera views. Compare your marks visually.'
      : anyNeedsCamConfirm
        ? 'Compare your swings visually—confirm camera view to measure spacing.'
        : `Compare your ${distinctCount} follow-up marks visually against ${refWithFlag.label}.`;
    const detail = anyDiffView
      ? `Hold to compare keeps every marked frame lined up without ranking spacing across camera angles.${dupNote}`
      : `Tap Hold to see Reference on each swing, or add ball dots on a steady side view for spacing checks.${dupNote}`;

    return {
      reference: refWithFlag,
      followUps,
      distinctFollowUpCount: distinctCount,
      closeCount: 0,
      differentCount: 0,
      visualOnlyCount: visualItems.length,
      duplicateCount: duplicateItems.length,
      headline,
      detail,
      highlightSwingId: visualItems[0].swing.id,
      highlightButtonLabel: `Show ${visualItems[0].swing.label}`,
      nextPracticeQuestion:
        'Record your next 3 forehands from one steady side position with your full body and ball visible.',
      isMultiAttemptSet: true,
    };
  }

  // Case B: Clear majority close to reference + 1 outlier! (e.g. "Two of your next three marks look close to your reference. Swing 3 looks different.")
  const numWord = (n: number) => (n === 1 ? 'One' : n === 2 ? 'Two' : n === 3 ? 'Three' : String(n));
  const totalWord = (n: number) => (n === 2 ? 'two' : n === 3 ? 'three' : String(n));

  if (closeItems.length > 0 && diffItems.length === 1 && visualItems.length === 0) {
    const outlier = diffItems[0];
    const outlierDir =
      outlier.comparison.spacingRelation === 'attempt_farther_forward'
        ? 'farther forward'
        : 'closer to your hips';
    return {
      reference: refWithFlag,
      followUps,
      distinctFollowUpCount: distinctCount,
      closeCount: closeItems.length,
      differentCount: diffItems.length,
      visualOnlyCount: 0,
      duplicateCount: duplicateItems.length,
      headline: `${numWord(closeItems.length)} of your next ${totalWord(distinctCount)} marks look close to your reference. ${outlier.swing.label} looks different.`,
      detail: `${outlier.swing.label} appears ${outlierDir} than ${refWithFlag.label} from this view.${dupNote}`,
      highlightSwingId: outlier.swing.id,
      highlightButtonLabel: `Show ${outlier.swing.label}`,
      nextPracticeQuestion: `Compare ${outlier.swing.label} with ${refWithFlag.label} using Hold to compare, then test 3 more forehands from this same side angle.`,
      isMultiAttemptSet: true,
    };
  }

  // Case C: All measured follow-ups look close to reference
  if (closeItems.length === totalMeasured && diffItems.length === 0) {
    const visualNote =
      visualItems.length > 0
        ? ` ${visualItems.map((v) => v.swing.label).join(', ')} could only be compared visually.`
        : '';
    const headline =
      visualItems.length === 0
        ? `All ${totalWord(distinctCount)} follow-up marks look close to your reference.`
        : `${numWord(closeItems.length)} of your next ${totalWord(distinctCount)} marks look close to your reference.`;
    return {
      reference: refWithFlag,
      followUps,
      distinctFollowUpCount: distinctCount,
      closeCount: closeItems.length,
      differentCount: 0,
      visualOnlyCount: visualItems.length,
      duplicateCount: duplicateItems.length,
      headline,
      detail: `Your marked ball-to-hip spacing stayed near ${refWithFlag.label} in this camera view.${visualNote}${dupNote}`,
      highlightSwingId: visualItems[0]?.swing.id ?? closeItems[0].swing.id,
      highlightButtonLabel: visualItems[0]
        ? `Show ${visualItems[0].swing.label}`
        : `Show ${closeItems[0].swing.label}`,
      nextPracticeQuestion:
        'Try another set of 3 forehands—perhaps on a slightly faster or deeper ball—and check if the contact spot stays just as steady.',
      isMultiAttemptSet: true,
    };
  }

  // Case D: Multiple follow-ups differ from reference
  const primaryDiff = diffItems[0];
  const allDiff = diffItems.length === distinctCount;
  const headline = allDiff
    ? `All ${totalWord(distinctCount)} follow-up marks look different from your reference.`
    : `${numWord(diffItems.length)} of your next ${totalWord(distinctCount)} marks look different from your reference.`;
  const detailParts: string[] = [];
  if (closeItems.length > 0) {
    detailParts.push(`${closeItems.map((c) => c.swing.label).join(', ')} stayed close to ${refWithFlag.label}.`);
  }
  if (visualItems.length > 0) {
    detailParts.push(`${visualItems.map((v) => v.swing.label).join(', ')} stayed visual-only.`);
  }
  if (detailParts.length === 0) {
    detailParts.push(`Check ${primaryDiff.swing.label} with Hold to compare to see how contact shifted from ${refWithFlag.label}.`);
  }

  return {
    reference: refWithFlag,
    followUps,
    distinctFollowUpCount: distinctCount,
    closeCount: closeItems.length,
    differentCount: diffItems.length,
    visualOnlyCount: visualItems.length,
    duplicateCount: duplicateItems.length,
    headline,
    detail: `${detailParts.join(' ')}${dupNote}`,
    highlightSwingId: primaryDiff.swing.id,
    highlightButtonLabel: `Show ${primaryDiff.swing.label}`,
    nextPracticeQuestion: `Hold to compare ${primaryDiff.swing.label} against ${refWithFlag.label}, pick one visual cue you want to repeat, and record 3 more forehands from this view.`,
    isMultiAttemptSet: true,
  };
}

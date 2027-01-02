import { describe, expect, it } from 'vitest';
import {
  buildComparisonInsight,
  computeComparisonResolutionThresholdMs,
  computeComparisonSyncPlan,
  mapRelativeToClipTimes,
} from '../src/analysis/comparisonSync';
import { analyzeServeTiming, applyUserEventOverride } from '../src/analysis/serveTimingDetector';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark, ServeTimingAnalysis } from '../src/types/analysis';

function makeSyntheticServe(params: {
  durationSec: number;
  fps: number;
  tossPeakSec: number;
  kneeTroughSec: number;
  trimStartSec?: number;
  trimEndSec?: number;
  hideLegs?: boolean;
  hideToss?: boolean;
}): ServeTimingAnalysis {
  const {
    durationSec,
    fps,
    tossPeakSec,
    kneeTroughSec,
    trimStartSec = 0,
    trimEndSec = durationSec,
    hideLegs = false,
    hideToss = false,
  } = params;

  const count = Math.round((trimEndSec - trimStartSec) * fps) + 1;
  const obs = Array.from({ length: count }, (_, idx) => {
    const ts = trimStartSec + idx / fps;
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.92,
    }));

    const lift = Math.exp(-((ts - tossPeakSec) ** 2) / (2 * 0.24 * 0.24));
    lms[LANDMARK.LEFT_SHOULDER] = { x: 0.48, y: 0.34, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_SHOULDER] = { x: 0.52, y: 0.34, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_ELBOW] = { x: 0.52, y: 0.42 - 0.16 * lift, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_WRIST] = {
      x: 0.55,
      y: 0.52 - 0.36 * lift,
      z: 0,
      visibility: hideToss ? 0.0 : 0.95,
    };

    const sigma = ts <= kneeTroughSec ? 0.24 : 0.14;
    const bend = Math.exp(-((ts - kneeTroughSec) ** 2) / (2 * sigma * sigma));
    const angleDeg = 175 - 55 * bend;
    const rad = ((180 - angleDeg) * Math.PI) / 180;
    const hipY = 0.56;
    const segLen = 0.16;
    const kneeX = 0.5 + Math.sin(rad * 0.5) * segLen;
    const kneeY = hipY + Math.cos(rad * 0.5) * segLen;
    const ankleY = kneeY + Math.cos(rad * 0.5) * segLen;
    const legVis = hideLegs ? 0.0 : 0.95;

    lms[LANDMARK.LEFT_HIP] = { x: 0.49, y: hipY, z: 0, visibility: legVis };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.51, y: hipY, z: 0, visibility: legVis };
    lms[LANDMARK.LEFT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: legVis };
    lms[LANDMARK.RIGHT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: legVis };
    lms[LANDMARK.LEFT_ANKLE] = { x: 0.49, y: ankleY, z: 0, visibility: legVis };
    lms[LANDMARK.RIGHT_ANKLE] = { x: 0.51, y: ankleY, z: 0, visibility: legVis };

    return { timestampSec: ts, landmarks: lms };
  });

  const res = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 16 / 9,
    trimWindow: { startSec: trimStartSec, endSec: trimEndSec },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  res.recordingSpeed = 'normal';
  return res;
}

describe('comparisonSync — pure time-shift synchronization, dynamic sync copy, and honest reporting', () => {
  it('synchronizes by constant time shift at tossing hand or knees without stretching rhythm', () => {
    const user = makeSyntheticServe({
      durationSec: 2.52,
      fps: 25,
      tossPeakSec: 1.52,
      kneeTroughSec: 1.8,
    });
    const ref = makeSyntheticServe({
      durationSec: 2.54,
      fps: 24,
      tossPeakSec: 0.92,
      kneeTroughSec: 1.42,
    });

    const tossPlan = computeComparisonSyncPlan(user, ref, 'toss_peak');
    expect(tossPlan.canSync).toBe(true);
    expect(tossPlan.timeOffsetSec).toBeCloseTo(
      user.tossWristPeak.timestampSec! - ref.tossWristPeak.timestampSec!,
      5,
    );

    const p1 = mapRelativeToClipTimes(tossPlan, -0.4, user.trimWindow, ref.trimWindow);
    const p2 = mapRelativeToClipTimes(tossPlan, 0.0, user.trimWindow, ref.trimWindow);
    const p3 = mapRelativeToClipTimes(tossPlan, 0.5, user.trimWindow, ref.trimWindow);

    expect(p2.userTimeSec).toBeCloseTo(user.tossWristPeak.timestampSec!, 4);
    expect(p2.refTimeSec).toBeCloseTo(ref.tossWristPeak.timestampSec!, 4);
    expect(p3.userTimeSec - p1.userTimeSec).toBeCloseTo(p3.refTimeSec - p1.refTimeSec, 5);
    expect(p3.userTimeSec - p3.refTimeSec).toBeCloseTo(tossPlan.timeOffsetSec!, 5);

    const kneePlan = computeComparisonSyncPlan(user, ref, 'leg_extension');
    expect(kneePlan.canSync).toBe(true);
    const atKnees = mapRelativeToClipTimes(kneePlan, 0, user.trimWindow, ref.trimWindow);
    expect(atKnees.userTimeSec).toBeCloseTo(user.legExtensionOnset.timestampSec!, 4);
    expect(atKnees.refTimeSec).toBeCloseTo(ref.legExtensionOnset.timestampSec!, 4);
  });

  it('REGRESSION: switching sync anchor updates What to look for and evidence window without changing measured intervals', () => {
    const user = makeSyntheticServe({
      durationSec: 2.6,
      fps: 30,
      tossPeakSec: 1.2,
      kneeTroughSec: 1.46,
    });
    const ref = makeSyntheticServe({
      durationSec: 2.6,
      fps: 30,
      tossPeakSec: 1.0,
      kneeTroughSec: 1.52,
    });

    const tossPlan = computeComparisonSyncPlan(user, ref, 'toss_peak');
    const kneePlan = computeComparisonSyncPlan(user, ref, 'leg_extension');

    const tossInsight = buildComparisonInsight(user, ref, tossPlan, {
      subjectLabel: 'Your serve',
      referenceName: 'Serve B',
    });
    const kneeInsight = buildComparisonInsight(user, ref, kneePlan, {
      subjectLabel: 'Your serve',
      referenceName: 'Serve B',
    });

    // Underlying measured intervals MUST stay 100% invariant when switching alignment
    expect(tossInsight.userDeltaMs).toBe(kneeInsight.userDeltaMs);
    expect(tossInsight.refDeltaMs).toBe(kneeInsight.refDeltaMs);
    expect(tossInsight.diffMs).toBe(kneeInsight.diffMs);

    // Aligned at tossing hand peak: describes tossing hand at 0.00s and knees next (+0.xxs)
    expect(tossInsight.whatToLookFor).toMatch(/align at 0\.00s at the highest point of the tossing hand/i);
    expect(tossInsight.whatToLookFor).toMatch(/knees begin straightening/i);
    expect(tossInsight.whatToLookFor).not.toMatch(/her knee bend/i);

    // Aligned at knees straightening: MUST describe knees at 0.00s and tossing hands earlier (-0.xxs), NEVER wrists peaking together at 0.00s
    expect(kneeInsight.whatToLookFor).toMatch(/align at 0\.00s when the knees begin to straighten/i);
    expect(kneeInsight.whatToLookFor).toMatch(/tossing hand peaked/i);
    expect(kneeInsight.whatToLookFor).not.toMatch(/tossing wrists peak together at 0\.00s/i);
    expect(kneeInsight.whatToLookFor).not.toBe(tossInsight.whatToLookFor);

    // Evidence window shifts into negative relative time when synced at knees (toss precedes knees)
    expect(tossPlan.evidenceWindowRel!.endRelSec).toBeGreaterThan(0.3);
    expect(kneePlan.evidenceWindowRel!.startRelSec).toBeLessThan(-0.3);
  });

  it('plays strictly the shared time overlap when clip lengths and trim windows are unequal', () => {
    const shortUser = makeSyntheticServe({
      durationSec: 1.6,
      fps: 30,
      tossPeakSec: 0.9,
      kneeTroughSec: 1.15,
      trimStartSec: 0.2,
      trimEndSec: 1.6,
    });
    const longRef = makeSyntheticServe({
      durationSec: 4.0,
      fps: 24,
      tossPeakSec: 2.0,
      kneeTroughSec: 2.5,
      trimStartSec: 0.0,
      trimEndSec: 4.0,
    });

    const plan = computeComparisonSyncPlan(shortUser, longRef, 'toss_peak');
    expect(plan.canSync).toBe(true);
    expect(plan.sharedMinRelSec).toBeCloseTo(0.2 - shortUser.tossWristPeak.timestampSec!, 3);
    expect(plan.sharedMaxRelSec).toBeCloseTo(1.6 - shortUser.tossWristPeak.timestampSec!, 3);

    const beforeStart = mapRelativeToClipTimes(plan, -5.0, shortUser.trimWindow, longRef.trimWindow);
    const afterEnd = mapRelativeToClipTimes(plan, +5.0, shortUser.trimWindow, longRef.trimWindow);
    expect(beforeStart.userTimeSec).toBeGreaterThanOrEqual(shortUser.trimWindow.startSec - 1e-6);
    expect(beforeStart.refTimeSec).toBeGreaterThanOrEqual(longRef.trimWindow.startSec - 1e-6);
    expect(afterEnd.userTimeSec).toBeLessThanOrEqual(shortUser.trimWindow.endSec + 1e-6);
    expect(afterEnd.refTimeSec).toBeLessThanOrEqual(longRef.trimWindow.endSec + 1e-6);
  });

  it('refuses to invent a comparison when a moment is missing, then updates honestly after a manual correction', () => {
    const missingLegsUser = makeSyntheticServe({
      durationSec: 2.5,
      fps: 30,
      tossPeakSec: 1.0,
      kneeTroughSec: 1.35,
      hideLegs: true,
    });
    const ref = makeSyntheticServe({
      durationSec: 2.54,
      fps: 24,
      tossPeakSec: 0.92,
      kneeTroughSec: 1.42,
    });

    const tossPlan = computeComparisonSyncPlan(missingLegsUser, ref, 'toss_peak');
    const kneePlan = computeComparisonSyncPlan(missingLegsUser, ref, 'leg_extension');
    expect(tossPlan.canSync).toBe(true);
    expect(kneePlan.canSync).toBe(false);
    expect(kneePlan.missingUserAnchor).toBe(true);

    const missingInsight = buildComparisonInsight(missingLegsUser, ref, tossPlan);
    expect(missingInsight.status).toBe('missing_user_event');
    expect(missingInsight.diffMs).toBeNull();
    expect(missingInsight.clickable).toBe(false);
    expect(missingInsight.missingUserMoments).toEqual(['leg_extension']);

    const manuallyCorrected = applyUserEventOverride(missingLegsUser, 'leg_extension', 1.24);
    const updatedPlan = computeComparisonSyncPlan(manuallyCorrected, ref, 'toss_peak');
    const updatedInsight = buildComparisonInsight(manuallyCorrected, ref, updatedPlan, {
      referenceName: 'Serve B',
    });

    expect(updatedInsight.status).toBe('measurable_difference');
    expect(updatedInsight.usesUserCorrection).toBe(true);
    expect(updatedInsight.clickable).toBe(true);
    expect(updatedInsight.sentence).toMatch(/sooner than in Serve B/i);
    expect(updatedInsight.sentence).toMatch(/using your manual marker/i);
    expect(updatedInsight.nextStep).toMatch(/record three more serves/i);
    expect(updatedInsight.neutralReminder).toMatch(/not automatically a fault/i);
  });

  it('accounts for different frame rates (60 fps vs 24 fps) when deciding if a difference is distinguishable and updates What to look for by sync anchor', () => {
    const user60fps = makeSyntheticServe({
      durationSec: 2.5,
      fps: 60,
      tossPeakSec: 1.0,
      kneeTroughSec: 1.48,
    });
    const ref24fps = makeSyntheticServe({
      durationSec: 2.54,
      fps: 24,
      tossPeakSec: 0.92,
      kneeTroughSec: 1.42,
    });

    const thresholdMs = computeComparisonResolutionThresholdMs(user60fps, ref24fps);
    expect(thresholdMs).toBeGreaterThanOrEqual(50);

    const closeTossPlan = computeComparisonSyncPlan(user60fps, ref24fps, 'toss_peak');
    const closeTossInsight = buildComparisonInsight(user60fps, ref24fps, closeTossPlan);
    expect(closeTossInsight.status).toBe('too_close_to_tell');
    expect(closeTossInsight.sentence).toMatch(/too close to distinguish/i);
    expect(closeTossInsight.whatToLookFor).toMatch(/tossing hand reaches its highest point/i);

    const closeKneePlan = computeComparisonSyncPlan(user60fps, ref24fps, 'leg_extension');
    const closeKneeInsight = buildComparisonInsight(user60fps, ref24fps, closeKneePlan);
    expect(closeKneeInsight.status).toBe('too_close_to_tell');
    expect(closeKneeInsight.whatToLookFor).toMatch(/knees begin to straighten/i);

    const fasterUser60fps = makeSyntheticServe({
      durationSec: 2.5,
      fps: 60,
      tossPeakSec: 1.0,
      kneeTroughSec: 1.2,
    });
    const clearPlan = computeComparisonSyncPlan(fasterUser60fps, ref24fps, 'toss_peak');
    const clearInsight = buildComparisonInsight(fasterUser60fps, ref24fps, clearPlan, {
      referenceName: 'Alexander Zverev',
      isReferencePro: true,
    });
    expect(clearInsight.status).toBe('measurable_difference');
    expect(clearInsight.diffMs!).toBeLessThan(-150);
    expect(clearInsight.sentence).toMatch(/sooner than in Alexander Zverev’s serve/i);
    expect(clearInsight.neutralReminder).toMatch(/not a technique fault/i);
    expect(clearInsight.clickable).toBe(true);
    expect(clearInsight.evidenceWindowRel).not.toBeNull();
  });

  it('flags excluded moments when either clip trim cuts an event outside the shared replay window instead of promising a broken replay', () => {
    const shortEndUser = makeSyntheticServe({
      durationSec: 1.92,
      fps: 25,
      tossPeakSec: 1.52,
      kneeTroughSec: 1.78,
      trimStartSec: 0.0,
      trimEndSec: 1.92,
    });
    const userWithKnees = applyUserEventOverride(shortEndUser, 'leg_extension', 1.84);
    const ref = makeSyntheticServe({
      durationSec: 2.54,
      fps: 24,
      tossPeakSec: 0.92,
      kneeTroughSec: 1.42,
    });

    const plan = computeComparisonSyncPlan(userWithKnees, ref, 'toss_peak');
    expect(plan.canSync).toBe(true);
    expect(plan.evidenceCompleteInSharedWindow).toBe(false);
    expect(plan.excludedMoments.length).toBeGreaterThan(0);
    expect(plan.excludedMoments[0].player).toBe('reference');
    expect(plan.excludedMoments[0].moment).toBe('leg_extension');

    const insight = buildComparisonInsight(userWithKnees, ref, plan, {
      referenceName: 'Serve B',
    });
    expect(insight.status).toBe('trimmed_out_of_shared_window');
    expect(insight.clickable).toBe(false);
    expect(insight.evidenceWindowRel).toBeNull();
    expect(insight.sentence).toMatch(/cuts off Serve B’s knees beginning to straighten/i);
  });

  it('REGRESSION 2: pairing a normal recording with an already slowed-down or unknown-speed recording withholds raw millisecond differences and "sooner/later" claims while keeping visual alignment', () => {
    const normalUser = makeSyntheticServe({
      durationSec: 2.5,
      fps: 30,
      tossPeakSec: 1.0,
      kneeTroughSec: 1.25,
    });
    normalUser.recordingSpeed = 'normal';

    const slowRef = makeSyntheticServe({
      durationSec: 2.5,
      fps: 30,
      tossPeakSec: 1.0,
      kneeTroughSec: 1.48,
    });
    slowRef.recordingSpeed = 'slow_motion';

    const plan = computeComparisonSyncPlan(normalUser, slowRef, 'toss_peak');
    expect(plan.canSync).toBe(true);

    const insight = buildComparisonInsight(normalUser, slowRef, plan, {
      referenceName: 'Serve B',
    });

    // Must withhold raw millisecond comparison and NEVER say "0.23s sooner"!
    expect(insight.status).toBe('non_normal_speed');
    expect(insight.realTimeWithheld).toBe(true);
    expect(insight.diffMs).toBeNull();
    expect(insight.refDeltaMs).toBeNull();
    expect(insight.sentence).not.toMatch(/seconds? sooner|seconds? later|0\.23|\d+\s*ms/i);
    expect(insight.sentence).toMatch(/visual replay without comparing raw milliseconds/i);
    expect(insight.playbackSpeedNote).toMatch(/0\.25×/i);
    // Visual replay and alignment STILL work
    expect(insight.clickable).toBe(true);
    expect(insight.evidenceWindowRel).not.toBeNull();

    // Same rule applies symmetrically when left side is 'unknown' or missing (undefined)
    const unknownUser = { ...normalUser, recordingSpeed: 'unknown' as const };
    const normalRef = { ...slowRef, recordingSpeed: 'normal' as const };
    const symPlan = computeComparisonSyncPlan(unknownUser, normalRef, 'leg_extension');
    const symInsight = buildComparisonInsight(unknownUser, normalRef, symPlan, {
      referenceName: 'Serve B',
    });
    expect(symInsight.status).toBe('non_normal_speed');
    expect(symInsight.diffMs).toBeNull();
    expect(symInsight.userDeltaMs).toBeNull();
    expect(symInsight.sentence).not.toMatch(/seconds? sooner|seconds? later|0\.23|\d+\s*ms/i);

    const missingSpeedUser = { ...normalUser, recordingSpeed: undefined };
    const missingPlan = computeComparisonSyncPlan(missingSpeedUser, normalRef, 'toss_peak');
    const missingInsight = buildComparisonInsight(missingSpeedUser, normalRef, missingPlan, {
      referenceName: 'Serve B',
    });
    expect(missingInsight.status).toBe('non_normal_speed');
    expect(missingInsight.realTimeWithheld).toBe(true);
    expect(missingInsight.diffMs).toBeNull();
  });
});


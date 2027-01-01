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

  return analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 16 / 9,
    trimWindow: { startSec: trimStartSec, endSec: trimEndSec },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
}

describe('comparisonSync — pure time-shift synchronization and honest difference reporting', () => {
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

    // Verify 1:1 pure time shift across multiple relative points (never time-stretching)
    const p1 = mapRelativeToClipTimes(tossPlan, -0.4, user.trimWindow, ref.trimWindow);
    const p2 = mapRelativeToClipTimes(tossPlan, 0.0, user.trimWindow, ref.trimWindow);
    const p3 = mapRelativeToClipTimes(tossPlan, 0.5, user.trimWindow, ref.trimWindow);

    expect(p2.userTimeSec).toBeCloseTo(user.tossWristPeak.timestampSec!, 4);
    expect(p2.refTimeSec).toBeCloseTo(ref.tossWristPeak.timestampSec!, 4);
    expect(p3.userTimeSec - p1.userTimeSec).toBeCloseTo(p3.refTimeSec - p1.refTimeSec, 5);
    expect(p3.userTimeSec - p3.refTimeSec).toBeCloseTo(tossPlan.timeOffsetSec!, 5);

    // Switching anchor to knees aligns knees at r = 0 while preserving 1:1 rhythm
    const kneePlan = computeComparisonSyncPlan(user, ref, 'leg_extension');
    expect(kneePlan.canSync).toBe(true);
    const atKnees = mapRelativeToClipTimes(kneePlan, 0, user.trimWindow, ref.trimWindow);
    expect(atKnees.userTimeSec).toBeCloseTo(user.legExtensionOnset.timestampSec!, 4);
    expect(atKnees.refTimeSec).toBeCloseTo(ref.legExtensionOnset.timestampSec!, 4);
  });

  it('plays strictly the shared time overlap when clip lengths and trim windows are unequal', () => {
    // Short user clip (1.60s, toss near 0.90s -> [-0.90, +0.70]) vs long ref clip (4.00s, toss near 2.00s -> [-2.00, +2.00])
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
    // Shared start is bounded by shortUser's 0.20s trim start (~ -0.70s before toss)
    expect(plan.sharedMinRelSec).toBeCloseTo(0.2 - shortUser.tossWristPeak.timestampSec!, 3);
    // Shared end is bounded by shortUser's 1.60s trim end (~ +0.70s after toss)
    expect(plan.sharedMaxRelSec).toBeCloseTo(1.6 - shortUser.tossWristPeak.timestampSec!, 3);

    // Requesting out-of-range relative times clamps cleanly inside BOTH trim windows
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

    // Can still sync at tossing hand, but knee anchor cannot sync and insight refuses to fabricate a diff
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

    // User manually marks knees at 1.24s (0.24s after toss vs ref's ~0.55s -> clearly sooner)
    const manuallyCorrected = applyUserEventOverride(missingLegsUser, 'leg_extension', 1.24);
    const updatedPlan = computeComparisonSyncPlan(manuallyCorrected, ref, 'toss_peak');
    const updatedInsight = buildComparisonInsight(manuallyCorrected, ref, updatedPlan);

    expect(updatedInsight.status).toBe('measurable_difference');
    expect(updatedInsight.usesUserCorrection).toBe(true);
    expect(updatedInsight.clickable).toBe(true);
    expect(updatedInsight.sentence).toMatch(/sooner than in Zarina Diyas’ serve/i);
    expect(updatedInsight.sentence).toMatch(/using your manual marker/i);
    expect(updatedInsight.nextStep).toMatch(/record three more serves/i);
    expect(updatedInsight.neutralReminder).toMatch(/not a technique fault/i);
  });

  it('accounts for different frame rates (60 fps vs 24 fps, and low fps) when deciding if a difference is distinguishable', () => {
    // 60 fps user clip with nearly identical timing delta to 24 fps reference clip (~25ms apart)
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

    const closePlan = computeComparisonSyncPlan(user60fps, ref24fps, 'toss_peak');
    const closeInsight = buildComparisonInsight(user60fps, ref24fps, closePlan);
    expect(closeInsight.status).toBe('too_close_to_tell');
    expect(closeInsight.sentence).toMatch(/too close to distinguish/i);

    // Clear 0.24s difference between a 60 fps user clip and 24 fps reference clip IS distinguishable
    const fasterUser60fps = makeSyntheticServe({
      durationSec: 2.5,
      fps: 60,
      tossPeakSec: 1.0,
      kneeTroughSec: 1.2,
    });
    const clearPlan = computeComparisonSyncPlan(fasterUser60fps, ref24fps, 'toss_peak');
    const clearInsight = buildComparisonInsight(fasterUser60fps, ref24fps, clearPlan);
    expect(clearInsight.status).toBe('measurable_difference');
    expect(clearInsight.diffMs!).toBeLessThan(-150);
    expect(clearInsight.sentence).toMatch(/sooner than in Zarina Diyas’ serve/i);
    expect(clearInsight.clickable).toBe(true);
    expect(clearInsight.evidenceWindowRel).not.toBeNull();
  });

  it('flags excluded moments when either clip trim cuts an event outside the shared replay window instead of promising a broken replay', () => {
    // User clip ends only 0.40s after tossing hand peak, while Zarina's knees straighten ~0.55s after her tossing hand peak
    const shortEndUser = makeSyntheticServe({
      durationSec: 1.92,
      fps: 25,
      tossPeakSec: 1.52,
      kneeTroughSec: 1.78,
      trimStartSec: 0.0,
      trimEndSec: 1.92, // only +0.40s after user's 1.52s toss peak
    });
    // Ensure user's knee extension is detected inside its own clip
    const userWithKnees = applyUserEventOverride(shortEndUser, 'leg_extension', 1.84);
    const ref = makeSyntheticServe({
      durationSec: 2.54,
      fps: 24,
      tossPeakSec: 0.92,
      kneeTroughSec: 1.42, // ref knees open around ~1.47s (+0.55s after toss -> OUTSIDE user's +0.40s shared window!)
    });

    const plan = computeComparisonSyncPlan(userWithKnees, ref, 'toss_peak');
    expect(plan.canSync).toBe(true);
    expect(plan.evidenceCompleteInSharedWindow).toBe(false);
    expect(plan.excludedMoments.length).toBeGreaterThan(0);
    expect(plan.excludedMoments[0].player).toBe('reference');
    expect(plan.excludedMoments[0].moment).toBe('leg_extension');

    const insight = buildComparisonInsight(userWithKnees, ref, plan, {
      referenceName: 'Zarina Diyas',
      isDemoComparison: false,
    });
    expect(insight.status).toBe('trimmed_out_of_shared_window');
    expect(insight.clickable).toBe(false);
    expect(insight.evidenceWindowRel).toBeNull();
    expect(insight.sentence).toMatch(/cuts off Zarina Diyas’ knees beginning to straighten/i);
  });

  it('uses "Sample player" phrasing in demo mode and never calls the sample "Your serve"', () => {
    const sample = makeSyntheticServe({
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

    const plan = computeComparisonSyncPlan(sample, ref, 'toss_peak');
    const demoInsight = buildComparisonInsight(sample, ref, plan, {
      referenceName: 'Zarina Diyas',
      isDemoComparison: true,
    });
    expect(demoInsight.status).toBe('measurable_difference');
    expect(demoInsight.sentence).toMatch(/Sample player’s/i);
    expect(demoInsight.sentence).not.toMatch(/\byour knees\b/i);
    expect(demoInsight.whatToLookFor).toMatch(/tossing wrists/i);
  });
});

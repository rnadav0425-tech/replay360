import { describe, expect, it } from 'vitest';
import {
  analyzeServeTiming,
  applyUserEventOverride,
  type RawPoseObservation,
} from '../src/analysis/serveTimingDetector';
import { LANDMARK } from '../src/pose/landmarks';
import type { DominantHand, PoseLandmark } from '../src/types/analysis';

function makeBlankLandmarks(visibility = 0.95): PoseLandmark[] {
  return Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility,
  }));
}

interface SyntheticServeOptions {
  dominantHand?: DominantHand;
  tossPeakTimeSec: number;
  kneeTroughTimeSec: number;
  minKneeAngleDeg?: number;
  variableFrameRate?: boolean;
  hideLowerBody?: boolean;
  hideTossingWrist?: boolean;
  clipTopEdge?: boolean;
}

/**
 * Generates deterministic anatomical 33-landmark trajectories for unit testing
 * (explicitly synthetic mathematical kinematics — NOT claimed to be real video footage).
 */
function buildControlledServeObservations(opts: SyntheticServeOptions): RawPoseObservation[] {
  const {
    dominantHand = 'right',
    tossPeakTimeSec,
    kneeTroughTimeSec,
    minKneeAngleDeg = 122,
    variableFrameRate = false,
    hideLowerBody = false,
    hideTossingWrist = false,
    clipTopEdge = false,
  } = opts;

  const timestamps: number[] = [];
  let t = 0.2;
  let stepIdx = 0;
  while (t <= 2.4) {
    timestamps.push(Number(t.toFixed(4)));
    // Alternate intervals when testing VFR (18ms..52ms)
    const dt = variableFrameRate ? (stepIdx % 3 === 0 ? 0.018 : stepIdx % 3 === 1 ? 0.052 : 0.028) : 0.025;
    t += dt;
    stepIdx += 1;
  }

  return timestamps.map((ts) => {
    const lms = makeBlankLandmarks(0.95);

    // Torso anchored vertically
    lms[LANDMARK.LEFT_SHOULDER] = { x: 0.48, y: 0.36, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_SHOULDER] = { x: 0.52, y: 0.36, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_HIP] = { x: 0.48, y: 0.56, z: 0, visibility: hideLowerBody ? 0.1 : 0.95 };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.52, y: 0.56, z: 0, visibility: hideLowerBody ? 0.1 : 0.95 };

    // Smooth bell curve for tossing wrist rising to peak at tossPeakTimeSec
    const sigmaToss = 0.32;
    const tossLift = Math.exp(-((ts - tossPeakTimeSec) ** 2) / (2 * sigmaToss * sigmaToss));
    const peakY = clipTopEdge ? 0.015 : 0.14;
    const restY = 0.52;
    const wristY = restY - (restY - peakY) * tossLift;

    const tossWristIdx = dominantHand === 'right' ? LANDMARK.LEFT_WRIST : LANDMARK.RIGHT_WRIST;
    const tossElbowIdx = dominantHand === 'right' ? LANDMARK.LEFT_ELBOW : LANDMARK.RIGHT_ELBOW;
    const otherWristIdx = dominantHand === 'right' ? LANDMARK.RIGHT_WRIST : LANDMARK.LEFT_WRIST;

    lms[tossElbowIdx] = {
      x: 0.54,
      y: (0.36 + wristY) * 0.5,
      z: 0,
      visibility: hideTossingWrist ? 0.1 : 0.92,
    };
    lms[tossWristIdx] = {
      x: 0.56,
      y: wristY,
      z: 0,
      visibility: hideTossingWrist ? 0.08 : 0.94,
    };
    // Keep non-tossing wrist lower/static to ensure correct hand selection matters
    lms[otherWristIdx] = { x: 0.44, y: 0.48, z: 0, visibility: 0.9 };

    // Smooth knee flexion trough centered at kneeTroughTimeSec, followed by rapid leg extension
    const straightAngle = 175;
    let kneeAngleDeg = straightAngle;
    if (ts <= kneeTroughTimeSec) {
      const flexProgress = Math.exp(-((ts - kneeTroughTimeSec) ** 2) / (2 * 0.28 * 0.28));
      kneeAngleDeg = straightAngle - (straightAngle - minKneeAngleDeg) * flexProgress;
    } else {
      const extProgress = Math.exp(-((ts - kneeTroughTimeSec) ** 2) / (2 * 0.14 * 0.14));
      kneeAngleDeg = straightAngle - (straightAngle - minKneeAngleDeg) * extProgress;
    }

    // Construct exact 2D hip-knee-ankle geometry realizing kneeAngleDeg (square aspect=1)
    const thighLen = 0.16;
    const shinLen = 0.16;
    const halfDeflectionRad = ((180 - kneeAngleDeg) * Math.PI) / 360;

    const placeLeg = (hipIdx: number, kneeIdx: number, ankleIdx: number, baseX: number) => {
      const hipY = 0.56;
      const kneeX = baseX + Math.sin(halfDeflectionRad) * thighLen;
      const kneeY = hipY + Math.cos(halfDeflectionRad) * thighLen;
      const ankleX = baseX;
      const ankleY = kneeY + Math.cos(halfDeflectionRad) * shinLen;
      const vis = hideLowerBody ? 0.1 : 0.94;
      lms[hipIdx] = { x: baseX, y: hipY, z: 0, visibility: vis };
      lms[kneeIdx] = { x: kneeX, y: kneeY, z: 0, visibility: vis };
      lms[ankleIdx] = { x: ankleX, y: ankleY, z: 0, visibility: vis };
    };

    placeLeg(LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, 0.48);
    placeLeg(LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, 0.52);

    return { timestampSec: ts, landmarks: lms };
  });
}

describe('Serve timing detector (Milestone 1)', () => {
  it('detects leg extension occurring AFTER tossing wrist peak', () => {
    const observations = buildControlledServeObservations({
      dominantHand: 'right',
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('complete');
    expect(result.tossWristPeak.detected).toBe(true);
    expect(result.legExtensionOnset.detected).toBe(true);
    expect(result.tossWristPeak.timestampSec!).toBeCloseTo(1.0, 1);
    expect(result.legExtensionOnset.timestampSec!).toBeGreaterThan(1.28);
    expect(result.timing.available).toBe(true);
    expect(result.timing.category).toBe('leg_after_toss_peak');
    expect(result.timing.deltaMs!).toBeGreaterThan(200);
  });

  it('produces different timing results when movement timing changes (leg extension BEFORE toss peak)', () => {
    const observations = buildControlledServeObservations({
      dominantHand: 'right',
      tossPeakTimeSec: 1.45,
      kneeTroughTimeSec: 1.05,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('complete');
    expect(result.timing.available).toBe(true);
    expect(result.timing.category).toBe('leg_before_toss_peak');
    expect(result.timing.deltaMs!).toBeLessThan(-200);
  });

  it('tracks right wrist for left-handed players', () => {
    const observations = buildControlledServeObservations({
      dominantHand: 'left',
      tossPeakTimeSec: 1.1,
      kneeTroughTimeSec: 1.35,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'left',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.tossingSide).toBe('right');
    expect(result.tossWristPeak.detected).toBe(true);
    expect(result.tossWristPeak.timestampSec!).toBeCloseTo(1.1, 1);
  });

  it('handles variable frame rates without assuming constant FPS', () => {
    const observations = buildControlledServeObservations({
      tossPeakTimeSec: 1.05,
      kneeTroughTimeSec: 1.3,
      variableFrameRate: true,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.cadence.isVariableCadence).toBe(true);
    expect(result.qualityIssues.some((q) => q.code === 'variable_cadence')).toBe(true);
    expect(result.tossWristPeak.detected).toBe(true);
    expect(result.legExtensionOnset.detected).toBe(true);
  });

  it('returns insufficient_data and refuses fake output when NO PERSON is detected', () => {
    const emptyObs: RawPoseObservation[] = Array.from({ length: 40 }, (_, i) => ({
      timestampSec: i * 0.033,
      landmarks: [],
    }));

    const result = analyzeServeTiming({
      observations: emptyObs,
      dominantHand: 'right',
      aspectRatio: 16 / 9,
      trimWindow: { startSec: 0, endSec: 1.3 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('insufficient_data');
    expect(result.tossWristPeak.detected).toBe(false);
    expect(result.legExtensionOnset.detected).toBe(false);
    expect(result.timing.available).toBe(false);
    expect(result.timing.deltaMs).toBeNull();
    expect(result.qualityIssues.some((q) => q.code === 'no_person_detected')).toBe(true);
  });

  it('refuses to fabricate leg extension when lower body is cropped or occluded', () => {
    const observations = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.25,
      hideLowerBody: true,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('partial');
    expect(result.tossWristPeak.detected).toBe(true);
    expect(result.legExtensionOnset.detected).toBe(false);
    expect(result.timing.available).toBe(false);
    expect(result.qualityIssues.some((q) => q.code === 'lower_body_unreliable')).toBe(true);
  });

  it('refuses to fabricate toss wrist peak when tossing wrist is missing', () => {
    const observations = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.25,
      hideTossingWrist: true,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('partial');
    expect(result.tossWristPeak.detected).toBe(false);
    expect(result.legExtensionOnset.detected).toBe(true);
    expect(result.timing.available).toBe(false);
    expect(result.qualityIssues.some((q) => q.code === 'tossing_wrist_unreliable')).toBe(true);
  });

  it('flags minimal knee flexion instead of hallucinating leg extension', () => {
    const observations = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.25,
      minKneeAngleDeg: 171, // Only 4 deg bend
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.legExtensionOnset.detected).toBe(false);
    expect(result.qualityIssues.some((q) => q.code === 'minimal_knee_flexion')).toBe(true);
  });

  it('warns when tossing wrist clips the top edge of the camera frame', () => {
    const observations = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.25,
      clipTopEdge: true,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.qualityIssues.some((q) => q.code === 'frame_edge_clipping')).toBe(true);
  });

  it('recalculates timing delta on manual user override and resets cleanly', () => {
    const observations = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.3,
    });

    const autoResult = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    const adjusted = applyUserEventOverride(autoResult, 'toss_peak', 1.5);
    expect(adjusted.tossWristPeak.origin).toBe('user_adjusted');
    expect(adjusted.tossWristPeak.timestampSec).toBe(1.5);
    expect(adjusted.timing.category).toBe('leg_before_toss_peak');
    expect(adjusted.timing.deltaMs!).toBeLessThan(0);

    const reset = applyUserEventOverride(adjusted, 'toss_peak', null);
    expect(reset.tossWristPeak.origin).toBe('auto');
    expect(reset.tossWristPeak.timestampSec).toBe(autoResult.autoTossWristPeak.timestampSec);
  });
});

describe('Milestone 1.5 regression tests (independent review cases)', () => {
  it('Regression 1: refuses to report a toss peak when the wrist is occluded for ~0.31s on either side of the true 1.0s peak', () => {
    const base = buildControlledServeObservations({
      dominantHand: 'right',
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });

    const occluded = base.map((obs) => {
      if (Math.abs(obs.timestampSec - 1.0) <= 0.31) {
        const lms = obs.landmarks.map((lm, idx) =>
          idx === LANDMARK.LEFT_WRIST ? { ...lm, visibility: 0 } : lm,
        );
        return { ...obs, landmarks: lms };
      }
      return obs;
    });

    const result = analyzeServeTiming({
      observations: occluded,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.tossWristPeak.detected).toBe(false);
    expect(result.tossWristPeak.confidence).toBe('unavailable');
    expect(result.timing.available).toBe(false);
  });

  it('Regression 2: refuses to label frame 0 as a toss peak when the wrist moves continuously downward', () => {
    const base = buildControlledServeObservations({
      dominantHand: 'right',
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });

    const tStart = base[0].timestampSec;
    const tSpan = base[base.length - 1].timestampSec - tStart;

    const descending = base.map((obs) => {
      const frac = (obs.timestampSec - tStart) / tSpan;
      // Continuously moves downward (larger y = lower in image)
      const y = 0.16 + frac * 0.42;
      const lms = obs.landmarks.map((lm, idx) =>
        idx === LANDMARK.LEFT_WRIST ? { ...lm, y, visibility: 0.95 } : lm,
      );
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: descending,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.tossWristPeak.detected).toBe(false);
    expect(result.tossWristPeak.timestampSec).toBeNull();
  });

  it('Regression 3: refuses to label the final frame as a completed peak when the wrist moves continuously upward', () => {
    const base = buildControlledServeObservations({
      dominantHand: 'right',
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });

    const tStart = base[0].timestampSec;
    const tSpan = base[base.length - 1].timestampSec - tStart;

    const ascending = base.map((obs) => {
      const frac = (obs.timestampSec - tStart) / tSpan;
      // Continuously moves upward (smaller y = higher in image) through last frame
      const y = 0.58 - frac * 0.42;
      const lms = obs.landmarks.map((lm, idx) =>
        idx === LANDMARK.LEFT_WRIST ? { ...lm, y, visibility: 0.95 } : lm,
      );
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: ascending,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.tossWristPeak.detected).toBe(false);
    expect(result.tossWristPeak.timestampSec).toBeNull();
  });

  it('Regression 4: refuses to fabricate leg extension when switching visibility between a fixed bent leg and a fixed straight leg around 1.30s', () => {
    const base = buildControlledServeObservations({
      dominantHand: 'right',
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });

    const thighLen = 0.16;
    const shinLen = 0.16;
    const placeFixedLeg = (
      lms: PoseLandmark[],
      hipIdx: number,
      kneeIdx: number,
      ankleIdx: number,
      baseX: number,
      angleDeg: number,
      visibility: number,
    ) => {
      const halfDeflectionRad = ((180 - angleDeg) * Math.PI) / 360;
      const hipY = 0.56;
      const kneeX = baseX + Math.sin(halfDeflectionRad) * thighLen;
      const kneeY = hipY + Math.cos(halfDeflectionRad) * thighLen;
      const ankleY = kneeY + Math.cos(halfDeflectionRad) * shinLen;
      lms[hipIdx] = { x: baseX, y: hipY, z: 0, visibility };
      lms[kneeIdx] = { x: kneeX, y: kneeY, z: 0, visibility };
      lms[ankleIdx] = { x: baseX, y: ankleY, z: 0, visibility };
    };

    const switchedVisibility = base.map((obs) => {
      const lms = obs.landmarks.map((lm) => ({ ...lm }));
      const beforeSwitch = obs.timestampSec < 1.3;
      // Left leg stays fixed bent at 118 deg; right leg stays fixed nearly straight at 174 deg.
      // Only visibility swaps at 1.30s — neither knee actually moves.
      placeFixedLeg(
        lms,
        LANDMARK.LEFT_HIP,
        LANDMARK.LEFT_KNEE,
        LANDMARK.LEFT_ANKLE,
        0.48,
        118,
        beforeSwitch ? 0.95 : 0.05,
      );
      placeFixedLeg(
        lms,
        LANDMARK.RIGHT_HIP,
        LANDMARK.RIGHT_KNEE,
        LANDMARK.RIGHT_ANKLE,
        0.52,
        174,
        beforeSwitch ? 0.05 : 0.95,
      );
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: switchedVisibility,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.legExtensionOnset.detected).toBe(false);
    expect(result.legExtensionOnset.timestampSec).toBeNull();
  });

  it('Regression 5: manually marking events on a no-person clip never upgrades automatic status to complete or high-confidence detection, and reset restores exact original state', () => {
    const emptyObs: RawPoseObservation[] = Array.from({ length: 50 }, (_, i) => ({
      timestampSec: Number((0.2 + i * 0.025).toFixed(4)),
      landmarks: [],
    }));

    const original = analyzeServeTiming({
      observations: emptyObs,
      dominantHand: 'right',
      aspectRatio: 16 / 9,
      trimWindow: { startSec: 0.2, endSec: 1.425 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(original.status).toBe('insufficient_data');
    expect(original.qualityIssues.some((q) => q.code === 'no_person_detected')).toBe(true);

    const withToss = applyUserEventOverride(original, 'toss_peak', 0.9);
    const withBoth = applyUserEventOverride(withToss, 'leg_extension', 1.1);

    // Must NOT upgrade automatic analysis status or claim high-confidence detection
    expect(withBoth.status).toBe('insufficient_data');
    expect(withBoth.autoTossWristPeak.detected).toBe(false);
    expect(withBoth.autoLegExtensionOnset.detected).toBe(false);
    expect(withBoth.qualityIssues.some((q) => q.code === 'no_person_detected')).toBe(true);
    expect(withBoth.tossWristPeak.origin).toBe('user_adjusted');
    expect(withBoth.legExtensionOnset.origin).toBe('user_adjusted');
    expect(withBoth.tossWristPeak.confidence).not.toBe('high');
    expect(withBoth.legExtensionOnset.confidence).not.toBe('high');

    // Manual timing comparison is still computed (200 ms) clearly separated from automatic verification
    expect(withBoth.timing.available).toBe(true);
    expect(withBoth.timing.deltaMs).toBe(200);

    // Resetting both markers must restore the original analysis exactly
    const resetToss = applyUserEventOverride(withBoth, 'toss_peak', null);
    const resetBoth = applyUserEventOverride(resetToss, 'leg_extension', null);
    expect(resetBoth.status).toBe(original.status);
    expect(resetBoth.tossWristPeak).toEqual(original.tossWristPeak);
    expect(resetBoth.legExtensionOnset).toEqual(original.legExtensionOnset);
    expect(resetBoth.timing).toEqual(original.timing);
  });
});

describe('Milestone 1.5 unseen biomechanical edge-case tests', () => {
  const placeLegAngle = (
    lms: PoseLandmark[],
    hipIdx: number,
    kneeIdx: number,
    ankleIdx: number,
    baseX: number,
    angleDeg: number,
    visibility: number,
  ) => {
    const thighLen = 0.16;
    const shinLen = 0.16;
    const halfDeflectionRad = ((180 - angleDeg) * Math.PI) / 360;
    const hipY = 0.56;
    const kneeX = baseX + Math.sin(halfDeflectionRad) * thighLen;
    const kneeY = hipY + Math.cos(halfDeflectionRad) * thighLen;
    const ankleY = kneeY + Math.cos(halfDeflectionRad) * shinLen;
    lms[hipIdx] = { x: baseX, y: hipY, z: 0, visibility };
    lms[kneeIdx] = { x: kneeX, y: kneeY, z: 0, visibility };
    lms[ankleIdx] = { x: baseX, y: ankleY, z: 0, visibility };
  };

  it('flags ambiguity instead of silently picking highest when two plausible tossing peaks exist (aborted toss + real toss)', () => {
    const base = buildControlledServeObservations({
      tossPeakTimeSec: 1.5,
      kneeTroughTimeSec: 1.75,
    });
    const doubleToss = base.map((obs) => {
      const ts = obs.timestampSec;
      const peak1 = Math.exp(-((ts - 0.72) ** 2) / (2 * 0.14 * 0.14));
      const peak2 = Math.exp(-((ts - 1.55) ** 2) / (2 * 0.16 * 0.16));
      const y = 0.54 - 0.34 * peak1 - 0.38 * peak2;
      const lms = obs.landmarks.map((lm, idx) =>
        idx === LANDMARK.LEFT_WRIST ? { ...lm, y: Math.max(0.1, y), visibility: 0.95 } : lm,
      );
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: doubleToss,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.tossWristPeak.detected).toBe(false);
    expect(result.tossWristPeak.unavailableCode).toBe('ambiguous_multiple_peaks');
    expect(result.qualityIssues.some((q) => q.code === 'ambiguous_multiple_peaks')).toBe(true);
    expect((result.tossWristPeak.candidateTimestampsSec ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('tracks leg extension cleanly when only ONE leg is visible throughout the serve', () => {
    const base = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });
    const rightOnly = base.map((obs) => {
      const lms = obs.landmarks.map((lm, idx) =>
        idx === LANDMARK.LEFT_HIP || idx === LANDMARK.LEFT_KNEE || idx === LANDMARK.LEFT_ANKLE
          ? { ...lm, visibility: 0.05 }
          : lm,
      );
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: rightOnly,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('complete');
    expect(result.legExtensionOnset.detected).toBe(true);
    expect(result.legEvidenceSource).toBe('right');
    expect(result.legExtensionOnset.timestampSec!).toBeGreaterThan(1.28);
  });

  it('handles uneven knee bend angles across left and right legs cleanly', () => {
    const base = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });
    const uneven = base.map((obs) => {
      const ts = obs.timestampSec;
      const sigma = ts <= 1.28 ? 0.26 : 0.14;
      const bend = Math.exp(-((ts - 1.28) ** 2) / (2 * sigma * sigma));
      const leftAngle = 175 - (175 - 132) * bend; // front knee shallower bend
      const rightAngle = 175 - (175 - 106) * bend; // back knee deeper bend
      const lms = obs.landmarks.map((lm) => ({ ...lm }));
      placeLegAngle(lms, LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, 0.48, leftAngle, 0.94);
      placeLegAngle(lms, LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, 0.52, rightAngle, 0.94);
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: uneven,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('complete');
    expect(result.legExtensionOnset.detected).toBe(true);
    expect(result.legEvidenceSource).toBe('both');
  });

  it('ignores an isolated single-frame tracking glitch in knee angle', () => {
    const base = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });
    const spiked = base.map((obs, idx) => {
      const lms = obs.landmarks.map((lm) => ({ ...lm }));
      // Straight legs everywhere except one corrupted frame dropping to 112 deg
      const angle = idx === 42 ? 112 : 174;
      placeLegAngle(lms, LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, 0.48, angle, 0.95);
      placeLegAngle(lms, LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, 0.52, angle, 0.95);
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: spiked,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.legExtensionOnset.detected).toBe(false);
  });

  it('marks leg extension onset AFTER a long trophy-position pause rather than at initial knee bend', () => {
    const base = buildControlledServeObservations({
      tossPeakTimeSec: 1.0,
      kneeTroughTimeSec: 1.28,
    });
    const paused = base.map((obs) => {
      const ts = obs.timestampSec;
      let angle = 175;
      if (ts < 0.95) {
        // Bend down smoothly from 0.55s -> 0.95s
        const p = Math.max(0, Math.min(1, (ts - 0.55) / 0.4));
        angle = 175 - 52 * p;
      } else if (ts <= 1.38) {
        // Hold flat trophy knee bend at 123 deg for 0.43s
        angle = 123;
      } else {
        // Explosive extension starting at 1.38s
        const p = Math.min(1, (ts - 1.38) / 0.24);
        angle = 123 + 52 * p;
      }
      const lms = obs.landmarks.map((lm) => ({ ...lm }));
      placeLegAngle(lms, LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, 0.48, angle, 0.95);
      placeLegAngle(lms, LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, 0.52, angle, 0.95);
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: paused,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.legExtensionOnset.detected).toBe(true);
    // Should detect opening after the pause (~1.38s+), NOT back at 0.95s
    expect(result.legExtensionOnset.timestampSec!).toBeGreaterThanOrEqual(1.35);
    expect(result.legExtensionOnset.timestampSec!).toBeLessThanOrEqual(1.52);
  });

  it('prefers the serve drive knee extension over a second knee bend during landing', () => {
    const base = buildControlledServeObservations({
      tossPeakTimeSec: 0.95,
      kneeTroughTimeSec: 1.2,
    });
    const withLanding = base.map((obs) => {
      const ts = obs.timestampSec;
      const driveBend = Math.exp(-((ts - 1.18) ** 2) / (2 * 0.14 * 0.14));
      const landingBend = Math.exp(-((ts - 2.02) ** 2) / (2 * 0.14 * 0.14));
      const angle = 175 - 48 * driveBend - 54 * landingBend;
      const lms = obs.landmarks.map((lm) => ({ ...lm }));
      placeLegAngle(lms, LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, 0.48, Math.max(105, angle), 0.95);
      placeLegAngle(lms, LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, 0.52, Math.max(105, angle), 0.95);
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: withLanding,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.legExtensionOnset.detected).toBe(true);
    // Must select the serve drive (~1.25s), NOT the landing bend (~2.08s)
    expect(result.legExtensionOnset.timestampSec!).toBeLessThan(1.5);
  });

  it('REGRESSION: an extreme post-serve landing knee tuck (>1.15s after toss) cannot outscore a moderate serve drive', () => {
    const base = buildControlledServeObservations({
      tossPeakTimeSec: 0.92,
      kneeTroughTimeSec: 1.42,
      durationSec: 2.55,
      fps: 24,
    });
    const withHugeLandingTuck = base.map((obs) => {
      const ts = obs.timestampSec;
      // Moderate 45-degree serve drive around 1.42s (+0.50s after toss)
      const driveBend = Math.exp(-((ts - 1.42) ** 2) / (2 * 0.14 * 0.14));
      // Extreme 135-degree post-serve landing tuck around 2.26s (+1.34s after toss)
      const landingTuck = Math.exp(-((ts - 2.26) ** 2) / (2 * 0.1 * 0.1));
      const angle = Math.max(35, 174 - 45 * driveBend - 135 * landingTuck);
      const lms = obs.landmarks.map((lm) => ({ ...lm }));
      placeLegAngle(lms, LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, 0.48, angle, 0.95);
      placeLegAngle(lms, LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, 0.52, angle, 0.95);
      return { ...obs, landmarks: lms };
    });

    const result = analyzeServeTiming({
      observations: withHugeLandingTuck,
      dominantHand: 'right',
      aspectRatio: 16 / 9,
      trimWindow: { startSec: 0, endSec: 2.54 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.status).toBe('complete');
    expect(result.legExtensionOnset.detected).toBe(true);
    expect(result.legExtensionOnset.timestampSec!).toBeGreaterThanOrEqual(1.38);
    expect(result.legExtensionOnset.timestampSec!).toBeLessThanOrEqual(1.65);
  });

  it('states plainly when moments are too close to tell which came first', () => {
    const observations = buildControlledServeObservations({
      tossPeakTimeSec: 1.06,
      kneeTroughTimeSec: 1.0,
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand: 'right',
      aspectRatio: 1,
      trimWindow: { startSec: 0.2, endSec: 2.4 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(result.timing.available).toBe(true);
    expect(result.timing.category).toBe('too_close_to_tell');
    expect(result.timing.headline).toBe('These moments are too close to tell which came first.');
  });
});



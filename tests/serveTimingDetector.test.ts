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

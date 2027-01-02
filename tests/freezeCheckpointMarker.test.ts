import { describe, expect, it } from 'vitest';
import {
  mapNormPointIntoContainedBox,
  resolveFreezeCheckpointMarker,
} from '../src/visualization/freezeCheckpointMarker';
import { analyzeServeTiming, applyUserEventOverride, type RawPoseObservation } from '../src/analysis/serveTimingDetector';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark } from '../src/types/analysis';

function makeObs(hideLandmarksAtSec?: number): RawPoseObservation[] {
  const out: RawPoseObservation[] = [];
  for (let i = 0; i < 75; i += 1) {
    const t = i / 30;
    if (hideLandmarksAtSec !== undefined && Math.abs(t - hideLandmarksAtSec) < 0.2) {
      out.push({ timestampSec: t, landmarks: [] });
      continue;
    }
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.95,
    }));
    lms[LANDMARK.LEFT_SHOULDER] = { x: 0.48, y: 0.35, z: 0, visibility: 0.98 };
    lms[LANDMARK.RIGHT_SHOULDER] = { x: 0.52, y: 0.35, z: 0, visibility: 0.98 };
    lms[LANDMARK.LEFT_HIP] = { x: 0.48, y: 0.55, z: 0, visibility: 0.98 };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.52, y: 0.55, z: 0, visibility: 0.98 };

    const dtToss = t - 1.0;
    const lift = 0.24 * Math.exp(-(dtToss * dtToss) / (2 * 0.22 * 0.22));
    lms[LANDMARK.LEFT_WRIST] = { x: 0.42, y: 0.46 - lift, z: 0, visibility: 0.97 };

    const dtKnee = t - 1.28;
    const bend = Math.exp(-(dtKnee * dtKnee) / (2 * 0.22 * 0.22));
    lms[LANDMARK.LEFT_KNEE] = { x: 0.48 + 0.14 * bend, y: 0.72, z: 0, visibility: 0.97 };
    lms[LANDMARK.RIGHT_KNEE] = { x: 0.52 + 0.14 * bend, y: 0.72, z: 0, visibility: 0.97 };
    lms[LANDMARK.LEFT_ANKLE] = { x: 0.48, y: 0.9, z: 0, visibility: 0.97 };
    lms[LANDMARK.RIGHT_ANKLE] = { x: 0.52, y: 0.9, z: 0, visibility: 0.97 };
    out.push({ timestampSec: t, landmarks: lms });
  }
  return out;
}

describe('Freeze at the same moment — Landmark Marker & Contained Aspect Mapping', () => {
  it('resolves restrained lime tossing-wrist ring and cyan knee ring when landmarks are trustworthy', () => {
    const analysis = analyzeServeTiming({
      observations: makeObs(),
      dominantHand: 'right',
      aspectRatio: 16 / 9,
      trimWindow: { startSec: 0, endSec: 2.5 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    const tossRes = resolveFreezeCheckpointMarker(analysis, 'toss_peak');
    expect(tossRes.manualWithoutLandmark).toBe(false);
    expect(tossRes.marker?.tone).toBe('lime');
    expect(tossRes.marker?.normX).toBeCloseTo(0.42, 2);

    const kneeRes = resolveFreezeCheckpointMarker(analysis, 'leg_extension');
    expect(kneeRes.manualWithoutLandmark).toBe(false);
    expect(kneeRes.marker?.tone).toBe('cyan');
    expect(kneeRes.marker?.normY).toBeCloseTo(0.72, 2);
  });

  it('never invents a landmark position when user manually picks a timestamp without a trustworthy landmark', () => {
    const base = analyzeServeTiming({
      observations: makeObs(0.4),
      dominantHand: 'right',
      aspectRatio: 16 / 9,
      trimWindow: { startSec: 0, endSec: 2.5 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });
    const manualAtEmptyFrame = applyUserEventOverride(base, 'toss_peak', 0.4);
    const res = resolveFreezeCheckpointMarker(manualAtEmptyFrame, 'toss_peak');
    expect(res.marker).toBeNull();
    expect(res.manualWithoutLandmark).toBe(true);
  });

  it('maps portrait (9:16) and landscape (16:9) normalized landmarks accurately into a 4:3 object-contain frame', () => {
    // Portrait 9:16 inside 4:3 is pillarboxed horizontally; x=0.5 stays 50%, x=0 shifts inward
    const pCenter = mapNormPointIntoContainedBox(0.5, 0.25, 9 / 16, 4 / 3);
    expect(pCenter.leftPct).toBeCloseTo(50, 2);
    expect(pCenter.topPct).toBeCloseTo(25, 2);

    const pLeftEdge = mapNormPointIntoContainedBox(0, 0.5, 9 / 16, 4 / 3);
    expect(pLeftEdge.leftPct).toBeGreaterThan(25);
    expect(pLeftEdge.leftPct).toBeLessThan(35);

    // Landscape 16:9 inside 4:3 is letterboxed vertically; y=0 shifts downward from top edge
    const lTopEdge = mapNormPointIntoContainedBox(0.5, 0, 16 / 9, 4 / 3);
    expect(lTopEdge.leftPct).toBeCloseTo(50, 2);
    expect(lTopEdge.topPct).toBeCloseTo(12.5, 2);
  });
});

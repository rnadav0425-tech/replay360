import { describe, expect, it } from 'vitest';
import {
  buildDemoSettingsFingerprint,
  computeBufferSha256Hex,
  PRECOMPUTED_DEMO_SCHEMA_VERSION,
  validatePrecomputedDemoBundle,
  type ExpectedDemoFingerprint,
  type PrecomputedDemoBundle,
} from '../src/analysis/precomputedDemo';
import { analyzeServeTiming, DETECTOR_VERSION } from '../src/analysis/serveTimingDetector';
import { POSE_MODEL_SHA256 } from '../src/pose/poseEngine';

function makeMinimalAnalysis() {
  return analyzeServeTiming({
    observations: [
      { timestampSec: 0, landmarks: [] },
      { timestampSec: 0.04, landmarks: [] },
    ],
    dominantHand: 'right',
    aspectRatio: 16 / 9,
    trimWindow: { startSec: 0, endSec: 2.5 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
}

describe('precomputedDemo — automatic invalidation on footage, model, detector, or settings changes', () => {
  const expected: ExpectedDemoFingerprint = {
    detectorVersion: DETECTOR_VERSION,
    modelSha256: POSE_MODEL_SHA256,
    sampleVideoSha256: 'aaaa1111',
    proVideoSha256: 'bbbb2222',
    settingsFingerprint: buildDemoSettingsFingerprint({
      sampleTrim: { startSec: 0, endSec: 2.52 },
      sampleHand: 'right',
      proTrim: { startSec: 0, endSec: 2.54 },
      proHand: 'right',
    }),
  };

  const validBundle: PrecomputedDemoBundle = {
    schemaVersion: PRECOMPUTED_DEMO_SCHEMA_VERSION,
    generatedAtIso: '2027-01-01T00:00:00.000Z',
    detectorVersion: expected.detectorVersion,
    modelSha256: expected.modelSha256,
    sampleVideoSha256: expected.sampleVideoSha256,
    proVideoSha256: expected.proVideoSha256,
    settingsFingerprint: expected.settingsFingerprint,
    sampleAnalysis: makeMinimalAnalysis(),
    proAnalysis: makeMinimalAnalysis(),
  };

  it('accepts a bundle when schema, detector version, model SHA-256, video hashes, and settings all match', () => {
    const res = validatePrecomputedDemoBundle(validBundle, expected);
    expect(res.valid).toBe(true);
  });

  it('automatically invalidates when footage bytes change', async () => {
    const h1 = await computeBufferSha256Hex(new Uint8Array([1, 2, 3, 4]).buffer);
    const h2 = await computeBufferSha256Hex(new Uint8Array([1, 2, 3, 5]).buffer);
    expect(h1).not.toBe(h2);

    const sampleChanged = validatePrecomputedDemoBundle(
      { ...validBundle, sampleVideoSha256: 'different-hash' },
      expected,
    );
    expect(sampleChanged.valid).toBe(false);
    expect(sampleChanged.reason).toMatch(/Sample player footage changed/i);

    const proChanged = validatePrecomputedDemoBundle(
      { ...validBundle, proVideoSha256: 'different-hash' },
      expected,
    );
    expect(proChanged.valid).toBe(false);
    expect(proChanged.reason).toMatch(/Professional reference footage changed/i);
  });

  it('automatically invalidates when model checksum, detector version, or settings change', () => {
    expect(
      validatePrecomputedDemoBundle({ ...validBundle, modelSha256: 'other-model' }, expected).valid,
    ).toBe(false);
    expect(
      validatePrecomputedDemoBundle({ ...validBundle, detectorVersion: 'serve-timing-v0.0.1' }, expected)
        .valid,
    ).toBe(false);
    expect(
      validatePrecomputedDemoBundle(
        {
          ...validBundle,
          settingsFingerprint: buildDemoSettingsFingerprint({
            sampleTrim: { startSec: 0.2, endSec: 2.52 },
            sampleHand: 'right',
            proTrim: { startSec: 0, endSec: 2.54 },
            proHand: 'right',
          }),
        },
        expected,
      ).valid,
    ).toBe(false);
  });
});

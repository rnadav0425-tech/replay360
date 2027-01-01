import { describe, expect, it } from 'vitest';
import {
  ACTIVE_VERIFIED_REFERENCE,
  buildReferenceSettingsFingerprint,
  computeBufferSha256Hex,
  PRECOMPUTED_REFERENCE_SCHEMA_VERSION,
  validatePrecomputedReferenceBundle,
  type ExpectedReferenceFingerprint,
  type PrecomputedReferenceBundle,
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

describe('precomputedReference — automatic invalidation on footage, model, detector, or settings changes', () => {
  const expected: ExpectedReferenceFingerprint = {
    detectorVersion: DETECTOR_VERSION,
    modelSha256: POSE_MODEL_SHA256,
    videoSha256: 'aaaa1111',
    settingsFingerprint: buildReferenceSettingsFingerprint({
      trim: { startSec: 0, endSec: 2.5 },
      dominantHand: 'right',
    }),
    expectedPlayerName: 'Alexander Zverev',
  };

  const validBundle: PrecomputedReferenceBundle = {
    schemaVersion: PRECOMPUTED_REFERENCE_SCHEMA_VERSION,
    generatedAtIso: '2027-01-01T00:00:00.000Z',
    detectorVersion: expected.detectorVersion,
    modelSha256: expected.modelSha256,
    videoSha256: expected.videoSha256,
    settingsFingerprint: expected.settingsFingerprint,
    playerName: 'Alexander Zverev',
    serveType: 'first_serve',
    subtitle: 'First serve',
    creditLine: 'Verified test attribution',
    analysis: makeMinimalAnalysis(),
  };

  it('keeps ACTIVE_VERIFIED_REFERENCE null while verified Alexander Zverev first-serve footage is missing', () => {
    expect(ACTIVE_VERIFIED_REFERENCE).toBeNull();
  });

  it('accepts a bundle when schema, detector version, model SHA-256, video hash, first-serve tag, and settings all match', () => {
    const res = validatePrecomputedReferenceBundle(validBundle, expected);
    expect(res.valid).toBe(true);
  });

  it('automatically invalidates when footage bytes change', async () => {
    const h1 = await computeBufferSha256Hex(new Uint8Array([1, 2, 3, 4]).buffer);
    const h2 = await computeBufferSha256Hex(new Uint8Array([1, 2, 3, 5]).buffer);
    expect(h1).not.toBe(h2);

    const changed = validatePrecomputedReferenceBundle(
      { ...validBundle, videoSha256: 'different-hash' },
      expected,
    );
    expect(changed.valid).toBe(false);
    expect(changed.reason).toMatch(/Reference footage changed/i);
  });

  it('automatically invalidates stale schema, old detector version, changed model checksum, wrong player, or changed settings', () => {
    // Old v1.9.0 schema / detector version must always be rejected
    expect(
      validatePrecomputedReferenceBundle({ ...validBundle, schemaVersion: 1 }, expected).valid,
    ).toBe(false);
    expect(
      validatePrecomputedReferenceBundle(
        { ...validBundle, detectorVersion: 'serve-timing-v1.9.0' },
        expected,
      ).valid,
    ).toBe(false);
    expect(
      validatePrecomputedReferenceBundle({ ...validBundle, modelSha256: 'other-model' }, expected)
        .valid,
    ).toBe(false);
    expect(
      validatePrecomputedReferenceBundle(
        { ...validBundle, playerName: 'Different Player' },
        expected,
      ).valid,
    ).toBe(false);
    expect(
      validatePrecomputedReferenceBundle(
        {
          ...validBundle,
          settingsFingerprint: buildReferenceSettingsFingerprint({
            trim: { startSec: 0.2, endSec: 2.5 },
            dominantHand: 'right',
          }),
        },
        expected,
      ).valid,
    ).toBe(false);
  });
});

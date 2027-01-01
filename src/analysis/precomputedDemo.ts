import { DETECTOR_VERSION } from './serveTimingDetector';
import { POSE_MODEL_SHA256 } from '../pose/poseEngine';
import type { DominantHand, ServeTimingAnalysis, TrimWindow } from '../types/analysis';

export const PRECOMPUTED_DEMO_SCHEMA_VERSION = 1;
export const PRECOMPUTED_DEMO_URL = `${import.meta.env.BASE_URL}samples/precomputed-demo.json`;
export const SAMPLE_PLAYER_CLIP_URL = `${import.meta.env.BASE_URL}samples/sample-serve-side-view.mp4`;
export const PRO_REFERENCE_CLIP_URL = `${import.meta.env.BASE_URL}samples/pro-serve-zarina-diyas-wimbledon.mp4`;

export interface PrecomputedDemoBundle {
  schemaVersion: number;
  generatedAtIso: string;
  detectorVersion: string;
  modelSha256: string;
  sampleVideoSha256: string;
  proVideoSha256: string;
  settingsFingerprint: string;
  sampleAnalysis: ServeTimingAnalysis;
  proAnalysis: ServeTimingAnalysis;
}

export interface ExpectedDemoFingerprint {
  detectorVersion: string;
  modelSha256: string;
  sampleVideoSha256: string;
  proVideoSha256: string;
  settingsFingerprint: string;
}

export interface DemoValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Deterministic fingerprint of trim + handedness settings for the bundled demo pair.
 * Any change in default trim window or handedness automatically invalidates saved demo results.
 */
export function buildDemoSettingsFingerprint(params: {
  sampleTrim: TrimWindow;
  sampleHand: DominantHand;
  proTrim: TrimWindow;
  proHand: DominantHand;
}): string {
  const { sampleTrim, sampleHand, proTrim, proHand } = params;
  return [
    `sample:${sampleHand}:${sampleTrim.startSec.toFixed(3)}-${sampleTrim.endSec.toFixed(3)}`,
    `pro:${proHand}:${proTrim.startSec.toFixed(3)}-${proTrim.endSec.toFixed(3)}`,
  ].join('|');
}

/**
 * Computes lowercase SHA-256 hex digest of an ArrayBuffer using Web Crypto.
 */
export async function computeBufferSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Strictly validates a pre-analyzed demo bundle against live video hashes, pinned model hash,
 * detector version, and analysis settings. Automatically invalidates on any mismatch so stale
 * demo results are never shown. Used ONLY for the bundled demo—never for athlete uploads.
 */
export function validatePrecomputedDemoBundle(
  bundle: unknown,
  expected: ExpectedDemoFingerprint,
): DemoValidationResult {
  if (!bundle || typeof bundle !== 'object') {
    return { valid: false, reason: 'Pre-analyzed demo payload is missing or malformed.' };
  }
  const b = bundle as Partial<PrecomputedDemoBundle>;

  if (b.schemaVersion !== PRECOMPUTED_DEMO_SCHEMA_VERSION) {
    return { valid: false, reason: 'Pre-analyzed demo schema version changed.' };
  }
  if (b.detectorVersion !== expected.detectorVersion) {
    return { valid: false, reason: 'Detector version changed since demo was pre-analyzed.' };
  }
  if (b.modelSha256 !== expected.modelSha256) {
    return { valid: false, reason: 'Pose model checksum changed since demo was pre-analyzed.' };
  }
  if (b.sampleVideoSha256 !== expected.sampleVideoSha256) {
    return { valid: false, reason: 'Sample player footage changed since demo was pre-analyzed.' };
  }
  if (b.proVideoSha256 !== expected.proVideoSha256) {
    return { valid: false, reason: 'Professional reference footage changed since demo was pre-analyzed.' };
  }
  if (b.settingsFingerprint !== expected.settingsFingerprint) {
    return { valid: false, reason: 'Demo analysis settings changed.' };
  }

  if (
    !b.sampleAnalysis ||
    !b.proAnalysis ||
    !Array.isArray(b.sampleAnalysis.frames) ||
    !Array.isArray(b.proAnalysis.frames) ||
    b.sampleAnalysis.frames.length === 0 ||
    b.proAnalysis.frames.length === 0
  ) {
    return { valid: false, reason: 'Pre-analyzed demo bundle is missing frame tracking data.' };
  }

  return { valid: true };
}

/**
 * Attempts to load and strictly validate public/samples/precomputed-demo.json against the live
 * fetched demo video bytes, current detector version, and pinned model checksum.
 * Returns null whenever validation fails (triggering fresh on-device analysis automatically).
 */
export async function loadValidatedPrecomputedDemo(params: {
  sampleBytes: ArrayBuffer;
  proBytes: ArrayBuffer;
  sampleTrim: TrimWindow;
  sampleHand: DominantHand;
  proTrim: TrimWindow;
  proHand: DominantHand;
  signal?: AbortSignal;
}): Promise<{ sampleAnalysis: ServeTimingAnalysis; proAnalysis: ServeTimingAnalysis } | null> {
  try {
    const [resp, sampleVideoSha256, proVideoSha256] = await Promise.all([
      fetch(PRECOMPUTED_DEMO_URL, { signal: params.signal, cache: 'no-cache' }),
      computeBufferSha256Hex(params.sampleBytes),
      computeBufferSha256Hex(params.proBytes),
    ]);
    if (!resp.ok) return null;

    const json: unknown = await resp.json();
    const expected: ExpectedDemoFingerprint = {
      detectorVersion: DETECTOR_VERSION,
      modelSha256: POSE_MODEL_SHA256,
      sampleVideoSha256,
      proVideoSha256,
      settingsFingerprint: buildDemoSettingsFingerprint({
        sampleTrim: params.sampleTrim,
        sampleHand: params.sampleHand,
        proTrim: params.proTrim,
        proHand: params.proHand,
      }),
    };

    const check = validatePrecomputedDemoBundle(json, expected);
    if (!check.valid) return null;

    const validBundle = json as PrecomputedDemoBundle;
    return {
      sampleAnalysis: validBundle.sampleAnalysis,
      proAnalysis: validBundle.proAnalysis,
    };
  } catch {
    return null;
  }
}

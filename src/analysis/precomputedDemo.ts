import { DETECTOR_VERSION } from './serveTimingDetector';
import { POSE_MODEL_SHA256 } from '../pose/poseModelMeta';
import type { DominantHand, ServeTimingAnalysis, TrimWindow } from '../types/analysis';

export const PRECOMPUTED_REFERENCE_SCHEMA_VERSION = 2;
export const VERIFIED_REFERENCE_VIDEO_URL = `${import.meta.env.BASE_URL}reference/zverev-first-serve.mp4`;
export const VERIFIED_REFERENCE_BUNDLE_URL = `${import.meta.env.BASE_URL}reference/zverev-first-serve.json`;

export interface VerifiedReferenceDescriptor {
  id: string;
  playerName: string;
  subtitle: string;
  serveType: 'first_serve';
  videoUrl: string;
  precomputedUrl: string;
  creditLine: string;
  dominantHand: DominantHand;
}

/**
 * Active verified professional reference clip for the public build.
 * Remains null until a verified, rights-cleared Alexander Zverev first-serve clip
 * and its metadata manifest are added to public/reference/zverev-first-serve.mp4
 * and public/reference/zverev-first-serve.json.
 * Replay 360 never shows a dead button, fake preview, or substitute player while footage is absent.
 */
export const ACTIVE_VERIFIED_REFERENCE: VerifiedReferenceDescriptor | null = null;

export interface PrecomputedReferenceBundle {
  schemaVersion: number;
  generatedAtIso: string;
  detectorVersion: string;
  modelSha256: string;
  videoSha256: string;
  settingsFingerprint: string;
  playerName: string;
  serveType: 'first_serve';
  subtitle: string;
  creditLine: string;
  analysis: ServeTimingAnalysis;
}

export interface ExpectedReferenceFingerprint {
  detectorVersion: string;
  modelSha256: string;
  videoSha256: string;
  settingsFingerprint: string;
  expectedPlayerName?: string;
}

export interface ReferenceValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Deterministic fingerprint of trim + handedness settings for a verified reference clip.
 * Any change in trim window or handedness automatically invalidates saved precomputed results.
 */
export function buildReferenceSettingsFingerprint(params: {
  trim: TrimWindow;
  dominantHand: DominantHand;
}): string {
  return `ref:${params.dominantHand}:${params.trim.startSec.toFixed(3)}-${params.trim.endSec.toFixed(3)}`;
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
 * Strictly validates a pre-analyzed reference bundle against live video bytes, pinned pose model
 * checksum, detector version, and analysis settings. Automatically invalidates on any mismatch
 * so stale demo results are never shown. Used ONLY for a verified reference clip—never for uploads.
 */
export function validatePrecomputedReferenceBundle(
  bundle: unknown,
  expected: ExpectedReferenceFingerprint,
): ReferenceValidationResult {
  if (!bundle || typeof bundle !== 'object') {
    return { valid: false, reason: 'Pre-analyzed reference payload is missing or malformed.' };
  }
  const b = bundle as Partial<PrecomputedReferenceBundle>;

  if (b.schemaVersion !== PRECOMPUTED_REFERENCE_SCHEMA_VERSION) {
    return { valid: false, reason: 'Pre-analyzed reference schema version changed.' };
  }
  if (b.detectorVersion !== expected.detectorVersion) {
    return { valid: false, reason: 'Detector version changed since clip was pre-analyzed.' };
  }
  if (b.modelSha256 !== expected.modelSha256) {
    return { valid: false, reason: 'Pose model checksum changed since clip was pre-analyzed.' };
  }
  if (b.videoSha256 !== expected.videoSha256) {
    return { valid: false, reason: 'Reference footage changed since clip was pre-analyzed.' };
  }
  if (b.settingsFingerprint !== expected.settingsFingerprint) {
    return { valid: false, reason: 'Reference analysis settings changed.' };
  }
  if (b.serveType !== 'first_serve') {
    return { valid: false, reason: 'Reference bundle is not marked as a verified first serve.' };
  }
  if (
    expected.expectedPlayerName &&
    b.playerName !== expected.expectedPlayerName
  ) {
    return { valid: false, reason: 'Reference player identity does not match expected clip.' };
  }

  if (
    !b.analysis ||
    !Array.isArray(b.analysis.frames) ||
    b.analysis.frames.length === 0
  ) {
    return { valid: false, reason: 'Pre-analyzed reference bundle is missing frame tracking data.' };
  }

  return { valid: true };
}

/**
 * Loads and strictly validates a pre-analyzed reference JSON bundle against live video bytes,
 * current detector version, and pinned model checksum. Returns null if missing or invalid
 * (triggering fresh on-device analysis automatically).
 */
export async function loadValidatedPrecomputedReference(params: {
  precomputedUrl: string;
  videoBytes: ArrayBuffer;
  trim: TrimWindow;
  dominantHand: DominantHand;
  expectedPlayerName?: string;
  signal?: AbortSignal;
}): Promise<ServeTimingAnalysis | null> {
  try {
    const [resp, videoSha256] = await Promise.all([
      fetch(params.precomputedUrl, { signal: params.signal, cache: 'no-cache' }),
      computeBufferSha256Hex(params.videoBytes),
    ]);
    if (!resp.ok) return null;

    const json: unknown = await resp.json();
    const expected: ExpectedReferenceFingerprint = {
      detectorVersion: DETECTOR_VERSION,
      modelSha256: POSE_MODEL_SHA256,
      videoSha256,
      settingsFingerprint: buildReferenceSettingsFingerprint({
        trim: params.trim,
        dominantHand: params.dominantHand,
      }),
      expectedPlayerName: params.expectedPlayerName,
    };

    const check = validatePrecomputedReferenceBundle(json, expected);
    if (!check.valid) return null;

    return (json as PrecomputedReferenceBundle).analysis;
  } catch {
    return null;
  }
}

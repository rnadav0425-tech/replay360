import { describe, expect, it } from 'vitest';
import {
  compareForehandSwings,
  evaluateForehandPosition,
  mapClientPointToVideoNorm,
  mapVideoNormToContainerPct,
  setForehandBallPoint,
  updateForehandContactMark,
  updateForehandOrientation,
} from '../src/analysis/forehandAnalyzer';
import type { ForehandSwingAttempt, HittingDirection } from '../src/types/forehand';
import type { RecordingSpeedScale, ServeResultTag } from '../src/types/analysis';

function makeForehand(overrides: {
  id?: string;
  label?: 'A' | 'B';
  fp?: string;
  dominantHand?: 'right' | 'left';
  hittingDirection?: HittingDirection;
  directionConfirmed?: boolean;
  isMirrored?: boolean;
  recordingSpeed?: RecordingSpeedScale;
  markTimeSec?: number;
  markKind?: 'single_frame' | 'between_frames' | 'cannot_see';
  intervalEndSec?: number | null;
  ballNormX?: number | null;
  ballNormY?: number | null;
  hipX?: number | null;
  hipVis?: number;
  torsoHeightNorm?: number;
  poseStatus?: ForehandSwingAttempt['poseSnapshot']['status'];
  resultTag?: ServeResultTag | null;
  isMyReference?: boolean;
} = {}): ForehandSwingAttempt {
  const id = overrides.id ?? 'fh-1';
  const markTimeSec = overrides.markTimeSec ?? 1.2;
  const markKind = overrides.markKind ?? 'single_frame';
  const hipX = overrides.hipX === undefined ? 0.45 : overrides.hipX;
  const poseStatus = overrides.poseStatus ?? (hipX === null ? 'hip_obscured' : 'verified');

  return {
    id,
    shotType: 'forehand',
    label: overrides.label ?? 'A',
    video: {
      fileName: `${id}.mp4`,
      fileSizeBytes: 250_000,
      mimeType: 'video/mp4',
      durationSec: 3.5,
      width: 1280,
      height: 720,
      aspectRatio: 16 / 9,
      orientation: 'landscape',
      objectUrl: `blob:${id}`,
      sourceFingerprint: overrides.fp ?? `fp-${id}`,
    },
    trimWindow: { startSec: 0.2, endSec: 2.8 },
    dominantHand: overrides.dominantHand ?? 'right',
    hittingDirection: overrides.hittingDirection ?? 'left_to_right',
    directionConfirmed: overrides.directionConfirmed ?? true,
    isMirrored: overrides.isMirrored ?? false,
    recordingSpeed: overrides.recordingSpeed ?? 'unknown',
    contactMark: {
      kind: markKind,
      timestampSec: markTimeSec,
      intervalEndSec: overrides.intervalEndSec ?? null,
      isApproximate: markKind === 'between_frames',
      provenance: 'user_marked',
      ballPoint:
        overrides.ballNormX !== undefined && overrides.ballNormX !== null && markKind !== 'cannot_see'
          ? {
              normX: overrides.ballNormX,
              normY: overrides.ballNormY ?? 0.48,
              frameTimestampSec: markTimeSec,
            }
          : null,
      thumbnailDataUrl: 'data:image/jpeg;base64,test',
    },
    poseSnapshot: {
      available: poseStatus === 'verified',
      status: poseStatus,
      poseTimestampSec: poseStatus === 'verified' ? markTimeSec : null,
      timeDeltaFromMarkMs: poseStatus === 'verified' ? 8 : null,
      hipMidpointNormX: hipX,
      hipMidpointNormY: hipX !== null ? 0.56 : null,
      torsoHeightNorm: overrides.torsoHeightNorm ?? 0.24,
      hipVisibility: overrides.hipVis ?? (poseStatus === 'verified' ? 0.92 : 0.1),
      hittingWristBefore: null,
      hittingWristAtMark: null,
      hittingWristAfter: null,
      reasonIfUnavailable:
        poseStatus === 'verified' ? null : 'Hips were partly hidden on the marked frame.',
    },
    resultTag: overrides.resultTag ?? null,
    isMyReference: overrides.isMyReference ?? false,
  };
}

describe('Forehand Review — Coordinate Mapping, Ball Invalidation, Hip Guide & A/B Comparison', () => {
  it('maps touch coordinates accurately through letterboxing, zoom, and horizontal mirroring', () => {
    // 9:16 portrait video inside a 400x400 square container -> letterboxed horizontally:
    // drawH = 400, drawW = 400 * (9/16) = 225, offsetX = 87.5
    const unmirrored = mapClientPointToVideoNorm({
      clientX: 87.5 + 225 * 0.75,
      clientY: 400 * 0.4,
      containerRect: { left: 0, top: 0, width: 400, height: 400 },
      videoAspect: 9 / 16,
      isMirrored: false,
    });
    expect(unmirrored.insideVideo).toBe(true);
    expect(unmirrored.normX).toBeCloseTo(0.75, 2);
    expect(unmirrored.normY).toBeCloseTo(0.4, 2);

    // Mirrored display flips screen-right back to original frame-left (1 - 0.75 = 0.25)
    const mirrored = mapClientPointToVideoNorm({
      clientX: 87.5 + 225 * 0.75,
      clientY: 400 * 0.4,
      containerRect: { left: 0, top: 0, width: 400, height: 400 },
      videoAspect: 9 / 16,
      isMirrored: true,
    });
    expect(mirrored.normX).toBeCloseTo(0.25, 2);

    // Round-trip back to container % matches original tap position
    const back = mapVideoNormToContainerPct({
      normX: mirrored.normX,
      normY: mirrored.normY,
      videoAspect: 9 / 16,
      containerAspect: 1,
      isMirrored: true,
    });
    expect(back.leftPct).toBeCloseTo(((87.5 + 225 * 0.75) / 400) * 100, 1);
    expect(back.topPct).toBeCloseTo(40, 1);
  });

  it('invalidates the old ball point immediately when the contact frame moves or contact is marked hidden', () => {
    const startMark = setForehandBallPoint(makeForehand().contactMark, { normX: 0.62, normY: 0.45 });
    expect(startMark.ballPoint).not.toBeNull();

    const moved = updateForehandContactMark(startMark, { timestampSec: 1.267 });
    expect(moved.ballPointInvalidated).toBe(true);
    expect(moved.mark.ballPoint).toBeNull();

    const hidden = updateForehandContactMark(startMark, { kind: 'cannot_see' });
    expect(hidden.ballPointInvalidated).toBe(true);
    expect(hidden.mark.ballPoint).toBeNull();
  });

  it('respects left-handed, mirrored, and reversed camera directions without assuming direction from handedness', () => {
    // Left-handed player hitting right-to-left: ball at 0.30 is AHEAD of hip at 0.48!
    const lefty = makeForehand({
      dominantHand: 'left',
      hittingDirection: 'right_to_left',
      hipX: 0.48,
      ballNormX: 0.30,
    });
    const res1 = evaluateForehandPosition(lefty);
    expect(res1.positionClass).toBe('ahead_of_hip');
    expect(res1.headline).toMatch(/ahead of your hip line in this view/i);
    expect(res1.headline).not.toMatch(/cm|centimeter|inch|perfect/i);

    // Flipping direction immediately reverses the interpretation without re-running pose!
    const flipped = updateForehandOrientation(lefty, { hittingDirection: 'left_to_right' });
    const res2 = evaluateForehandPosition(flipped);
    expect(res2.positionClass).toBe('behind_hip');

    // Mirrored video where player hits left_to_right ON SCREEN (so frame-left is screen-right!)
    const mirrored = makeForehand({
      hittingDirection: 'left_to_right',
      isMirrored: true,
      hipX: 0.55,
      ballNormX: 0.35, // visually to the right of hips on mirrored display -> ahead!
    });
    expect(evaluateForehandPosition(mirrored).positionClass).toBe('ahead_of_hip');
  });

  it('handles blurred/between-frames intervals, missing hips, missing ball point, and close-to-hip honestly', () => {
    const between = makeForehand({
      markKind: 'between_frames',
      intervalEndSec: 1.24,
      ballNormX: null,
    });
    const resBetween = evaluateForehandPosition(between);
    expect(resBetween.positionClass).toBe('unavailable');
    expect(resBetween.provenanceItems[0].label).toMatch(/Approximate/);

    const missingHips = makeForehand({ hipX: null, ballNormX: 0.65 });
    const resMissingHips = evaluateForehandPosition(missingHips);
    expect(resMissingHips.positionClass).toBe('unavailable');
    expect(resMissingHips.canShowHipGuide).toBe(false);
    expect(resMissingHips.canShowBallDot).toBe(true);

    const closeToHip = makeForehand({ hipX: 0.50, ballNormX: 0.51 });
    const resClose = evaluateForehandPosition(closeToHip);
    expect(resClose.positionClass).toBe('close_to_hip');
    expect(resClose.headline).toMatch(/close to your hip line/i);
  });

  it('compares two comparable forehands honestly, withholds shared real-time clock on unknown speed, and flags mismatched camera scale or same delivery', () => {
    const swingA = makeForehand({
      id: 'a',
      label: 'A',
      hipX: 0.44,
      ballNormX: 0.64, // farther ahead
      recordingSpeed: 'unknown',
      resultTag: 'in',
      isMyReference: true,
    });
    const swingB = makeForehand({
      id: 'b',
      label: 'B',
      hipX: 0.44,
      ballNormX: 0.50, // closer to hip
      recordingSpeed: 'unknown',
      resultTag: 'net',
    });

    const cmp = compareForehandSwings(swingA, swingB);
    expect(cmp.comparableSpacing).toBe(true);
    expect(cmp.sharedRealTimeAllowed).toBe(false);
    expect(cmp.headline).toMatch(/farther ahead of your hips in A than in B/i);
    expect(cmp.outcomeNote).toMatch(/not proof that contact spacing caused the miss/i);
    expect(cmp.nextPracticeQuestion).toMatch(/reference swing/i);

    // Mismatched camera scale withholds spacing ranking
    const farB = makeForehand({
      id: 'far-b',
      label: 'B',
      hipX: 0.44,
      ballNormX: 0.50,
      torsoHeightNorm: 0.12, // 2x smaller scale than A's 0.24
    });
    const cmpMismatch = compareForehandSwings(swingA, farB);
    expect(cmpMismatch.comparableSpacing).toBe(false);
    expect(cmpMismatch.headline).toMatch(/Camera view differs/i);

    // Same delivery warning
    const dupB = makeForehand({
      id: 'dup-b',
      label: 'B',
      fp: swingA.video.sourceFingerprint,
      markTimeSec: swingA.contactMark.timestampSec + 0.05,
    });
    const cmpDup = compareForehandSwings(swingA, dupB);
    expect(cmpDup.isSameDeliveryWarning).toBe(true);
  });
});

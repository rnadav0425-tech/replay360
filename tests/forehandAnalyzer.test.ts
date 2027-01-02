import { describe, expect, it } from 'vitest';
import {
  compareForehandSwings,
  computeEdgeSafeLoupeGeometry,
  evaluateForehandPosition,
  mapClientPointToVideoNorm,
  mapVideoNormToContainerPct,
  setForehandBallPoint,
  updateForehandContactMark,
  updateForehandDominantHand,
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
    expect(cmp.headline).toMatch(/farther forward in My reference \(A\) than in B/i);
    expect(cmp.outcomeNote).toMatch(/not proof that contact spacing caused/i);
    expect(cmp.nextPracticeQuestion).toMatch(/My reference/i);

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

  it('invalidates a player-marked ball point when moving by 1/240s to a different decoded frame, while preserving it if two seeks land on the exact same decoded frame', () => {
    const baseMark = setForehandBallPoint(
      {
        ...makeForehand({ markTimeSec: 1.2 }).contactMark,
        frameId: 'fp-240::t1.200000::sigA',
      },
      { normX: 0.62, normY: 0.48 },
    );
    expect(baseMark.ballPoint).not.toBeNull();

    // Moving forward by 1/240s (4.167 ms) to a DIFFERENT decoded frame MUST invalidate the ball dot!
    const movedOne240Frame = updateForehandContactMark(baseMark, {
      timestampSec: 1.2 + 1 / 240,
      frameId: 'fp-240::t1.204167::sigB',
    });
    expect(movedOne240Frame.ballPointInvalidated).toBe(true);
    expect(movedOne240Frame.mark.ballPoint).toBeNull();

    // Moving by 1/240s even without a frameId (timestamp changed by > 0.5ms) MUST also invalidate!
    const movedNoId = updateForehandContactMark(
      { ...baseMark, frameId: undefined },
      { timestampSec: 1.2 + 1 / 240 },
    );
    expect(movedNoId.ballPointInvalidated).toBe(true);
    expect(movedNoId.mark.ballPoint).toBeNull();

    // Two seeks that land on the EXACT SAME decoded frame (same frameId) preserve the ball dot!
    const sameDecodedFrame = updateForehandContactMark(baseMark, {
      timestampSec: 1.2008,
      frameId: 'fp-240::t1.200000::sigA',
    });
    expect(sameDecodedFrame.ballPointInvalidated).toBe(false);
    expect(sameDecodedFrame.mark.ballPoint).not.toBeNull();
  });

  it('compares horizontal ball-to-hip offset in consistent upright image units across 1280x720 landscape and 720x1280 portrait videos', () => {
    // Portrait 720x1280 vs Landscape 1280x720 with identical pixel-ratio spacing:
    // Portrait: dx_px / torso_px = (0.15 * 720) / (0.24 * 1280) = 108 / 307.2 = 0.35156
    // Landscape: dx_px / torso_px = (0.15 * (9/16)/(16/9) * 1280) / (0.24 * 720) = 60.75 / 172.8 = 0.35156
    const portraitA = makeForehand({
      id: 'port-a',
      label: 'A',
      hipX: 0.45,
      ballNormX: 0.60,
      torsoHeightNorm: 0.24,
    });
    portraitA.video = { ...portraitA.video, width: 720, height: 1280, aspectRatio: 9 / 16, orientation: 'portrait' };

    const landscapeB = makeForehand({
      id: 'land-b',
      label: 'B',
      hipX: 0.45,
      ballNormX: 0.45 + 0.15 * ((9 / 16) / (16 / 9)),
      torsoHeightNorm: 0.24,
    });
    landscapeB.video = { ...landscapeB.video, width: 1280, height: 720, aspectRatio: 16 / 9, orientation: 'landscape' };

    const cmp1 = compareForehandSwings(portraitA, landscapeB);
    expect(cmp1.headline).not.toMatch(/farther ahead/i);

    // Reverse: Landscape 1280x720 (dx = 0.15) vs Portrait 720x1280 (dx = 0.15 * (16/9)/(9/16)) -> identical 1.111 ratio!
    const landscapeA = makeForehand({
      id: 'land-a',
      label: 'A',
      hipX: 0.45,
      ballNormX: 0.60,
      torsoHeightNorm: 0.24,
    });
    landscapeA.video = { ...landscapeA.video, width: 1280, height: 720, aspectRatio: 16 / 9, orientation: 'landscape' };

    const portraitB = makeForehand({
      id: 'port-b',
      label: 'B',
      hipX: 0.45,
      ballNormX: 0.45 + 0.15 * ((16 / 9) / (9 / 16)),
      torsoHeightNorm: 0.24,
    });
    portraitB.video = { ...portraitB.video, width: 720, height: 1280, aspectRatio: 9 / 16, orientation: 'portrait' };

    const cmp2 = compareForehandSwings(landscapeA, portraitB);
    expect(cmp2.headline).not.toMatch(/farther ahead/i);
  });

  it('never invents a torso scale when torsoHeightNorm is missing and respects camera view confirmation & rear-view limits', () => {
    const missingTorso = makeForehand({ id: 'no-torso', hipX: 0.45, ballNormX: 0.65 });
    missingTorso.poseSnapshot.torsoHeightNorm = null;
    const resNoTorso = evaluateForehandPosition(missingTorso);
    expect(resNoTorso.torsoRelativeOffset).toBeNull();

    // Independent second file with unconfirmed camera view ('not_sure' or 'different') must NOT claim farther ahead
    const swingA = makeForehand({ id: 'cam-a', label: 'A', hipX: 0.44, ballNormX: 0.64 });
    const swingB = makeForehand({ id: 'cam-b', label: 'B', hipX: 0.44, ballNormX: 0.50 });
    swingB.sameCameraViewAsReference = 'different';
    const cmpDiff = compareForehandSwings(swingA, swingB);
    expect(cmpDiff.comparableSpacing).toBe(false);
    expect(cmpDiff.headline).toMatch(/Different camera views|Camera view differs/i);

    // Rear-view clip (wide horizontal hip/shoulder separation relative to torso height) must withhold ahead/behind claim
    const rearView = makeForehand({ id: 'rear-1', hipX: 0.50, ballNormX: 0.68, torsoHeightNorm: 0.24 });
    rearView.poseSnapshot.hipSpanNormX = 0.16; // wide frontal/rear profile
    rearView.poseSnapshot.shoulderSpanNormX = 0.22;
    const resRear = evaluateForehandPosition(rearView);
    expect(resRear.positionClass).toBe('unavailable');
    expect(resRear.headline).toMatch(/behind|front|side view/i);
  });

  it('keeps the magnifier crosshair on the exact selected pixel near video edges and clears stale wrist data on hand switch', () => {
    // Near top-left corner (normX = 0.02, normY = 0.03): srcX/srcY clamp to 0, so crosshair MUST shift off-center!
    const topLeft = computeEdgeSafeLoupeGeometry({
      normX: 0.02,
      normY: 0.03,
      videoWidth: 1280,
      videoHeight: 720,
      loupeSizePx: 116,
    });
    expect(topLeft.srcX).toBe(0);
    expect(topLeft.srcY).toBe(0);
    expect(topLeft.crosshairX).toBeLessThan(20);
    expect(topLeft.crosshairY).toBeLessThan(20);

    // Near bottom-right corner (normX = 0.99, normY = 0.98): crosshair shifts toward bottom-right
    const botRight = computeEdgeSafeLoupeGeometry({
      normX: 0.99,
      normY: 0.98,
      videoWidth: 1280,
      videoHeight: 720,
      loupeSizePx: 116,
    });
    expect(botRight.crosshairX).toBeGreaterThan(95);
    expect(botRight.crosshairY).toBeGreaterThan(95);

    // Switching dominant hand clears stale hitting-wrist trajectory so right-wrist points are never shown as left-handed
    const rightSwing = makeForehand({ id: 'hand-1', dominantHand: 'right' });
    rightSwing.poseSnapshot.hittingWristAtMark = { normX: 0.55, normY: 0.5, timestampSec: 1.2, visibility: 0.9 };
    rightSwing.poseSnapshot.analyzedHand = 'right';
    const { swing: leftSwing, wristCleared } = updateForehandDominantHand(rightSwing, 'left');
    expect(wristCleared).toBe(true);
    expect(leftSwing.dominantHand).toBe('left');
    expect(leftSwing.poseSnapshot.hittingWristAtMark).toBeNull();
    expect(leftSwing.poseSnapshot.hipMidpointNormX).toBe(rightSwing.poseSnapshot.hipMidpointNormX);

    // Tiny difference (~1.5% of image width) stays inside perturbation uncertainty margin -> similar, not farther forward
    const s1 = makeForehand({ id: 'p1', label: 'A', hipX: 0.45, ballNormX: 0.60, isMyReference: true });
    const s2 = makeForehand({ id: 'p2', label: 'B', hipX: 0.45, ballNormX: 0.615 });
    const cmpSmall = compareForehandSwings(s1, s2);
    expect(cmpSmall.comparableSpacing).toBe(true);
    expect(cmpSmall.spacingRelation).toBe('similar');
    expect(cmpSmall.headline).toMatch(/look close|close to|similar/i);
  });
});

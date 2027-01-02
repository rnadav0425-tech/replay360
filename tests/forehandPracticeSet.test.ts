import { describe, expect, it } from 'vitest';
import {
  selectSingleForehandReference,
  summarizeForehandPracticeSet,
} from '../src/analysis/forehandPracticeSet';
import { buildForehandRecapText } from '../src/visualization/practiceRecap';
import type { ForehandSwingAttempt } from '../src/types/forehand';

function makeAttempt(opts: {
  id: string;
  label: string;
  timeSec: number;
  hipX?: number;
  ballX?: number | null;
  isMyReference?: boolean;
  sameCam?: 'same_source' | 'same_confirmed' | 'different' | 'not_sure';
  fp?: string;
  kind?: 'single_frame' | 'between_frames' | 'cannot_see';
}): ForehandSwingAttempt {
  const fp = opts.fp ?? 'fp-long-recording';
  const frameId = `frame::${fp}::t${opts.timeSec.toFixed(6)}`;
  return {
    id: opts.id,
    shotType: 'forehand',
    label: opts.label,
    video: {
      fileName: 'private-secret-player-name.mp4',
      fileSizeBytes: 5_000_000,
      mimeType: 'video/mp4',
      durationSec: 25.0,
      width: 1280,
      height: 720,
      aspectRatio: 16 / 9,
      orientation: 'landscape',
      objectUrl: `blob:${fp}`,
      sourceFingerprint: fp,
    },
    trimWindow: { startSec: Math.max(0, opts.timeSec - 1.5), endSec: Math.min(25, opts.timeSec + 1.5) },
    dominantHand: 'right',
    hittingDirection: 'left_to_right',
    directionConfirmed: true,
    isMirrored: false,
    recordingSpeed: 'unknown',
    sameCameraViewAsReference: opts.sameCam ?? 'same_source',
    contactMark: {
      kind: opts.kind ?? 'single_frame',
      timestampSec: opts.timeSec,
      frameId,
      intervalEndSec: null,
      isApproximate: false,
      provenance: 'user_marked',
      ballPoint:
        opts.ballX === null
          ? null
          : {
              normX: opts.ballX ?? 0.62,
              normY: 0.48,
              frameTimestampSec: opts.timeSec,
              boundFrameId: frameId,
            },
      thumbnailDataUrl: 'data:image/jpeg;base64,thumb',
    },
    poseSnapshot: {
      available: true,
      status: 'verified',
      poseTimestampSec: opts.timeSec,
      timeDeltaFromMarkMs: 2,
      boundFrameId: frameId,
      isExactFrameMatch: true,
      analyzedHand: 'right',
      hipMidpointNormX: opts.hipX ?? 0.45,
      hipMidpointNormY: 0.56,
      torsoHeightNorm: 0.24,
      hipSpanNormX: 0.04,
      shoulderSpanNormX: 0.06,
      hipVisibility: 0.94,
      hittingWristBefore: null,
      hittingWristAtMark: null,
      hittingWristAfter: null,
      reasonIfUnavailable: null,
    },
    resultTag: null,
    isMyReference: opts.isMyReference ?? false,
  };
}

describe('Forehand Practice Set (1 Reference vs up to 3 Follow-Ups & Coach Recap)', () => {
  it('summarizes 2 close follow-ups and 1 different follow-up with a direct jump target', () => {
    const ref = makeAttempt({ id: 's1', label: 'Swing 1', timeSec: 6.0, ballX: 0.64, isMyReference: true });
    const s2 = makeAttempt({ id: 's2', label: 'Swing 2', timeSec: 11.0, ballX: 0.63 }); // close
    const s3 = makeAttempt({ id: 's3', label: 'Swing 3', timeSec: 15.0, ballX: 0.65 }); // close
    const s4 = makeAttempt({ id: 's4', label: 'Swing 4', timeSec: 19.0, ballX: 0.49 }); // clearly closer to hips

    const summary = summarizeForehandPracticeSet([ref, s2, s3, s4]);
    expect(summary).not.toBeNull();
    expect(summary!.isMultiAttemptSet).toBe(true);
    expect(summary!.closeCount).toBe(2);
    expect(summary!.differentCount).toBe(1);
    expect(summary!.headline).toMatch(/Two of your next three marks look close to your reference\. Swing 4 looks different\./i);
    expect(summary!.highlightSwingId).toBe('s4');
    expect(summary!.highlightButtonLabel).toBe('Show Swing 4');
  });

  it('enforces single-reference invariant and updates takeaway dynamically without reordering swings', () => {
    const s1 = makeAttempt({ id: 's1', label: 'Swing 1', timeSec: 6.0, ballX: 0.64, isMyReference: true });
    const s2 = makeAttempt({ id: 's2', label: 'Swing 2', timeSec: 12.0, ballX: 0.48 });
    const s3 = makeAttempt({ id: 's3', label: 'Swing 3', timeSec: 19.0, ballX: 0.49 });

    const switched = selectSingleForehandReference([s1, s2, s3], 's2');
    expect(switched.map((s) => s.id)).toEqual(['s1', 's2', 's3']); // never reordered
    expect(switched.filter((s) => s.isMyReference).map((s) => s.id)).toEqual(['s2']);

    const summary = summarizeForehandPracticeSet(switched);
    expect(summary!.reference.id).toBe('s2');
    // Now s3 is close to s2, and s1 is the outlier!
    expect(summary!.closeCount).toBe(1);
    expect(summary!.differentCount).toBe(1);
    expect(summary!.highlightSwingId).toBe('s1');
  });

  it('treats 1 follow-up as a single comparison (not a pattern) and excludes same-attempt duplicates', () => {
    const ref = makeAttempt({ id: 's1', label: 'Swing 1', timeSec: 6.0, ballX: 0.64, isMyReference: true });
    const dup = makeAttempt({ id: 's2', label: 'Swing 2', timeSec: 6.1, ballX: 0.64 });
    const distinct = makeAttempt({ id: 's3', label: 'Swing 3', timeSec: 19.0, ballX: 0.50 });

    const summary = summarizeForehandPracticeSet([ref, dup, distinct]);
    expect(summary!.duplicateCount).toBe(1);
    expect(summary!.distinctFollowUpCount).toBe(1);
    expect(summary!.isMultiAttemptSet).toBe(false);
    expect(summary!.detail).toMatch(/1 duplicate excluded/i);
  });

  it('builds a privacy-safe local Forehand Coach Recap excluding filenames and stating provenance clearly', () => {
    const ref = makeAttempt({ id: 's1', label: 'Swing 1', timeSec: 6.0, ballX: 0.64, isMyReference: true });
    const s2 = makeAttempt({ id: 's2', label: 'Swing 2', timeSec: 19.0, ballX: 0.50 });
    const summary = summarizeForehandPracticeSet([ref, s2])!;
    const recap = buildForehandRecapText({ summary, includeImages: false });

    expect(recap.plainTextSummary).not.toMatch(/private-secret-player-name/i);
    expect(recap.plainTextSummary).toMatch(/Marked by you/i);
    expect(recap.plainTextSummary).toMatch(/pose model/i);
    expect(recap.plainTextSummary).toMatch(/My reference/i);
  });
});

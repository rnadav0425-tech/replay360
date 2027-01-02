import { describe, expect, it } from 'vitest';
import {
  areRallyMarksTooCloseForComparison,
  carryRecordingSettingsToSecondForehand,
  computeRallyForehandWindow,
  createRallyForehandCompareSession,
  getEligibleRallyForehands,
  resolveRallyForehandSelection,
  STANDARD_FOREHAND_SHOT_ID,
  toggleRallyForehandSelection,
} from '../src/analysis/rallyForehandBridge';
import type { RallySession, RallyShotMark } from '../src/types/rally';

function makeMark(id: string, timestampSec: number, shotId: string, shotLabel = shotId): RallyShotMark {
  return {
    id,
    timestampSec,
    shotId,
    shotLabel,
    createdOrder: 1,
  };
}

const MOCK_SESSION: RallySession = {
  id: 'rally-unit-1',
  video: {
    fileName: 'point.mp4',
    fileSizeBytes: 50000,
    mimeType: 'video/mp4',
    durationSec: 25.0,
    width: 1280,
    height: 720,
    aspectRatio: 16 / 9,
    orientation: 'landscape',
    objectUrl: 'blob:rally-unit-1',
    sourceFingerprint: 'fp-unit-1',
  },
  marks: [],
  preferredShotId: null,
};

describe('rallyForehandBridge', () => {
  it('qualifies ONLY canonical standard Forehand groundstrokes and excludes volleys, returns, lobs, approach shots', () => {
    const marks: RallyShotMark[] = [
      makeMark('m1', 1.2, 'serve', 'Serve'),
      makeMark('m2', 3.4, 'forehand_return', 'Forehand return'),
      makeMark('m3', 5.1, 'forehand', 'Forehand'),
      makeMark('m4', 7.0, 'forehand_volley', 'Forehand volley'),
      makeMark('m5', 9.2, 'approach_shot', 'Approach shot'),
      makeMark('m6', 11.4, 'lob', 'Lob'),
      makeMark('m7', 14.2, 'forehand', 'Forehand'),
    ];
    const eligible = getEligibleRallyForehands(marks);
    expect(eligible.map((m) => m.id)).toEqual(['m3', 'm7']);
    expect(eligible.every((m) => m.shotId === STANDARD_FOREHAND_SHOT_ID)).toBe(true);
  });

  it('handles 0, 1, 2, and 3+ (including 8) standard forehands cleanly without a 4-swing cap', () => {
    expect(resolveRallyForehandSelection([]).mode).toBe('none');

    const one = resolveRallyForehandSelection([makeMark('fh1', 4.0, 'forehand')]);
    expect(one.mode).toBe('need_one_more');
    expect(one.canCompare).toBe(false);

    const two = resolveRallyForehandSelection([
      makeMark('fh2', 12.0, 'forehand'),
      makeMark('fh1', 4.0, 'forehand'),
    ]);
    expect(two.mode).toBe('ready_pair');
    expect(two.canCompare).toBe(true);
    expect(two.selectedPair?.map((m) => m.id)).toEqual(['fh1', 'fh2']);

    // 8 forehands in a long rally: player picks 2nd and 7th freely!
    const eightMarks = Array.from({ length: 8 }, (_, idx) =>
      makeMark(`fh-${idx + 1}`, (idx + 1) * 2.5, 'forehand', 'Forehand'),
    );
    let sel: string[] = [];
    sel = toggleRallyForehandSelection(sel, 'fh-2', eightMarks);
    sel = toggleRallyForehandSelection(sel, 'fh-7', eightMarks);
    const resolved = resolveRallyForehandSelection(eightMarks, sel);
    expect(resolved.mode).toBe('choose_two');
    expect(resolved.eligible).toHaveLength(8);
    expect(resolved.canCompare).toBe(true);
    expect(resolved.selectedPair?.map((m) => m.id)).toEqual(['fh-2', 'fh-7']);

    // One-tap swap without having to deselect everything first
    const swapped = toggleRallyForehandSelection(sel, 'fh-5', eightMarks);
    expect(swapped).toEqual(['fh-7', 'fh-5']);
    const resolvedSwapped = resolveRallyForehandSelection(eightMarks, swapped);
    expect(resolvedSwapped.selectedPair?.map((m) => m.id)).toEqual(['fh-5', 'fh-7']);
  });

  it('prunes selection immediately when a selected forehand is relabeled or deleted', () => {
    const marks = [
      makeMark('fh1', 3.0, 'forehand'),
      makeMark('fh2', 8.0, 'forehand'),
      makeMark('fh3', 14.0, 'forehand'),
    ];
    // Relabel fh2 -> backhand; only 2 forehands remain -> auto-resolves to ready_pair [fh1, fh3]
    const relabeled = marks.map((m) => (m.id === 'fh2' ? { ...m, shotId: 'backhand' } : m));
    const afterRelabel = resolveRallyForehandSelection(relabeled, ['fh1', 'fh2']);
    expect(afterRelabel.mode).toBe('ready_pair');
    expect(afterRelabel.selectedPair?.map((m) => m.id)).toEqual(['fh1', 'fh3']);

    // Relabel fh3 -> backhand as well -> drops to need_one_more
    const onlyOne = relabeled.map((m) => (m.id === 'fh3' ? { ...m, shotId: 'backhand' } : m));
    const afterSecondRelabel = resolveRallyForehandSelection(onlyOne, ['fh1', 'fh3']);
    expect(afterSecondRelabel.mode).toBe('need_one_more');
    expect(afterSecondRelabel.canCompare).toBe(false);
  });

  it('blocks comparing two marks within the 0.35s same-swing window', () => {
    const a = makeMark('fh1', 5.0, 'forehand');
    const b = makeMark('fh2', 5.25, 'forehand');
    expect(areRallyMarksTooCloseForComparison(a, b)).toBe(true);

    const resolved = resolveRallyForehandSelection([a, b]);
    expect(resolved.mode).toBe('ready_pair');
    expect(resolved.canCompare).toBe(false);
    expect(resolved.tooCloseReason).toMatch(/too close/i);

    const cmp = createRallyForehandCompareSession({
      session: MOCK_SESSION,
      markA: a,
      markB: b,
      dominantHand: 'right',
    });
    expect(cmp).toBeNull();
  });

  it('clamps bookmark review windows safely near 0s and durationSec', () => {
    const nearStart = computeRallyForehandWindow(0.3, 25.0);
    expect(nearStart.startSec).toBe(0);
    expect(nearStart.endSec).toBe(1.8);

    const nearEnd = computeRallyForehandWindow(24.6, 25.0);
    expect(nearEnd.startSec).toBe(23.1);
    expect(nearEnd.endSec).toBe(25.0);
  });

  it('creates provisional bookmark swings with recording-time labels and carries hand/mirror/speed to Swing 2 WITHOUT assuming direction', () => {
    const a = makeMark('fh1', 5.0, 'forehand', 'Forehand');
    const b = makeMark('fh2', 14.0, 'forehand', 'Forehand');
    const cmp = createRallyForehandCompareSession({
      session: MOCK_SESSION,
      markA: b, // passed out of order to verify chronological normalization
      markB: a,
      dominantHand: 'right',
    });
    expect(cmp).not.toBeNull();
    expect(cmp!.step).toBe('review_first');
    expect(cmp!.swing1.label).toBe('Forehand 1 · 0:05');
    expect(cmp!.swing2.label).toBe('Forehand 2 · 0:14');
    // Rally taps are bookmarks, NOT confirmed contact frames
    expect(cmp!.swing1.provisional).toBe(true);
    expect(cmp!.swing1.contactMark.thumbnailDataUrl).toBeNull();
    expect(cmp!.swing1.contactMark.frameId).toBeNull();
    expect(cmp!.swing1.directionConfirmed).toBe(false);
    expect(cmp!.swing2.directionConfirmed).toBe(false);

    // Confirm settings on Swing 1 and carry to Swing 2
    const updatedSwing1 = {
      ...cmp!.swing1,
      dominantHand: 'left' as const,
      isMirrored: true,
      recordingSpeed: 'normal' as const,
      hittingDirection: 'right_to_left' as const,
      directionConfirmed: true,
    };
    const carriedSwing2 = carryRecordingSettingsToSecondForehand(updatedSwing1, cmp!.swing2);
    expect(carriedSwing2.dominantHand).toBe('left');
    expect(carriedSwing2.isMirrored).toBe(true);
    expect(carriedSwing2.recordingSpeed).toBe('normal');
    // Must NOT silently assume Forehand 2's hitting direction!
    expect(carriedSwing2.directionConfirmed).toBe(false);
  });
});

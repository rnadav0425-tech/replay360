import { describe, expect, it } from 'vitest';
import {
  addRallyMark,
  buildRallyFilterOptions,
  computeRallyReplayWindow,
  filterRallyMarks,
  moveRallyMarkTime,
  removeRallyMark,
  updateRallyMarkLabel,
} from '../src/analysis/rallyTimeline';
import { formatRallyTimestamp } from '../src/data/shotLibrary';
import type { RallyShotMark } from '../src/types/rally';

describe('Rally Timeline — Chronological Ordering, Edits, Duplicates, Replay Bounds & Filters', () => {
  it('keeps marks in chronological video order even when added out of order and supports more than 4 shots', () => {
    let marks: RallyShotMark[] = [];
    const inputs = [
      { t: 14.0, shotId: 'volley' },
      { t: 5.0, shotId: 'forehand' },
      { t: 11.0, shotId: 'forehand' },
      { t: 2.0, shotId: 'serve' },
      { t: 8.0, shotId: 'backhand' },
      { t: 17.5, shotId: 'slice' }, // Backhand slice saved as ONE shot, not two
      { t: 21.0, shotId: 'overhead' },
    ];

    for (const item of inputs) {
      const res = addRallyMark(marks, {
        timestampSec: item.t,
        shotId: item.shotId,
        durationSec: 25.0,
      });
      expect(res.duplicateOf).toBeNull();
      marks = res.marks;
    }

    expect(marks).toHaveLength(7);
    expect(marks.map((m) => m.timestampSec)).toEqual([2, 5, 8, 11, 14, 17.5, 21]);
    expect(marks.map((m) => m.shotLabel)).toEqual([
      'Serve',
      'Forehand',
      'Backhand',
      'Forehand',
      'Volley',
      'Backhand slice',
      'Overhead smash',
    ]);
  });

  it('guards against accidental double taps while allowing edits, moves, and removals cleanly', () => {
    let marks: RallyShotMark[] = [];
    const first = addRallyMark(marks, { timestampSec: 5.0, shotId: 'forehand', durationSec: 20 });
    marks = first.marks;
    const second = addRallyMark(marks, { timestampSec: 9.0, shotId: 'backhand', durationSec: 20 });
    marks = second.marks;

    // Accidental double tap 0.15s away returns duplicateOf instead of silently creating a duplicate
    const dup = addRallyMark(marks, { timestampSec: 5.15, shotId: 'volley', durationSec: 20 });
    expect(dup.addedMark).toBeNull();
    expect(dup.duplicateOf?.id).toBe(first.addedMark!.id);

    // Updating label on an existing mark changes only that mark
    marks = updateRallyMarkLabel(marks, second.addedMark!.id, 'drop_shot');
    expect(marks[1].shotLabel).toBe('Drop shot');

    // Moving second mark earlier than first re-sorts chronologically
    marks = moveRallyMarkTime(marks, second.addedMark!.id, 1.5, 20);
    expect(marks.map((m) => m.timestampSec)).toEqual([1.5, 5.0]);
    expect(marks[0].shotLabel).toBe('Drop shot');

    // Removing a mistake leaves the rest intact
    marks = removeRallyMark(marks, marks[0].id);
    expect(marks).toHaveLength(1);
    expect(marks[0].shotLabel).toBe('Forehand');
  });

  it('clamps short replay windows safely inside [0, durationSec] near start and end of clip', () => {
    expect(computeRallyReplayWindow(0.3, 12.0, 1.0, 1.0)).toEqual({ startSec: 0, endSec: 1.3 });
    expect(computeRallyReplayWindow(11.6, 12.0, 1.0, 1.0)).toEqual({ startSec: 10.6, endSec: 12.0 });
    expect(computeRallyReplayWindow(5.0, 12.0, 1.0, 1.0)).toEqual({ startSec: 4.0, endSec: 6.0 });
    expect(formatRallyTimestamp(2)).toBe('0:02');
    expect(formatRallyTimestamp(65)).toBe('1:05');
  });

  it('shows dynamic filters only once >1 shot type is marked and restores full list on All', () => {
    let marks: RallyShotMark[] = [];
    marks = addRallyMark(marks, { timestampSec: 5, shotId: 'forehand', durationSec: 20 }).marks;
    marks = addRallyMark(marks, { timestampSec: 11, shotId: 'forehand', durationSec: 20 }).marks;
    // Only 1 shot type marked -> no redundant filter bar yet
    expect(buildRallyFilterOptions(marks)).toEqual([]);

    marks = addRallyMark(marks, { timestampSec: 2, shotId: 'serve', durationSec: 20 }).marks;
    marks = addRallyMark(marks, { timestampSec: 8, shotId: 'backhand', durationSec: 20 }).marks;
    marks = addRallyMark(marks, { timestampSec: 14, shotId: 'volley', durationSec: 20 }).marks;

    const filters = buildRallyFilterOptions(marks);
    expect(filters.map((f) => `${f.label} ${f.count}`)).toEqual([
      'All 5',
      'Forehand 2',
      'Serve 1',
      'Backhand 1',
      'Volley 1',
    ]);

    const onlyForehands = filterRallyMarks(marks, 'forehand');
    expect(onlyForehands.map((m) => m.timestampSec)).toEqual([5, 11]);
    expect(filterRallyMarks(marks, 'all')).toHaveLength(5);
  });
});

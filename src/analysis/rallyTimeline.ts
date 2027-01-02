import { getShotDefinitionById } from '../data/shotLibrary';
import type {
  RallyFilterOption,
  RallyReplayWindow,
  RallyShotMark,
} from '../types/rally';

/** Window in seconds used to guard against accidental double-taps on the same shot */
export const RALLY_DUPLICATE_THRESHOLD_SEC = 0.35;

/** Default padding on each side of a marked rally shot during short replay */
export const RALLY_REPLAY_PAD_SEC = 1.0;

/**
 * Keeps rally marks strictly in chronological video order even when the player
 * scrubs backward and adds an earlier shot later.
 */
export function sortRallyMarks(marks: RallyShotMark[]): RallyShotMark[] {
  return [...marks].sort((a, b) => {
    if (Math.abs(a.timestampSec - b.timestampSec) > 0.0005) {
      return a.timestampSec - b.timestampSec;
    }
    return a.createdAtMs - b.createdAtMs;
  });
}

/**
 * Clamps a timestamp safely inside the actual video duration [0, durationSec].
 */
export function clampRallyTimestamp(timestampSec: number, durationSec: number): number {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const safeT = Number.isFinite(timestampSec) ? timestampSec : 0;
  return Number(Math.max(0, Math.min(safeDur, safeT)).toFixed(3));
}

/**
 * Finds an existing mark close enough to look like an accidental double-tap.
 */
export function findNearbyRallyMark(
  marks: RallyShotMark[],
  timestampSec: number,
  excludeId?: string,
  thresholdSec: number = RALLY_DUPLICATE_THRESHOLD_SEC,
): RallyShotMark | null {
  let closest: RallyShotMark | null = null;
  let bestDiff = Infinity;
  for (const m of marks) {
    if (excludeId && m.id === excludeId) continue;
    const diff = Math.abs(m.timestampSec - timestampSec);
    if (diff <= thresholdSec && diff < bestDiff) {
      bestDiff = diff;
      closest = m;
    }
  }
  return closest;
}

/**
 * Adds a single rally shot mark in chronological video order (unlimited count — no 4-swing cap).
 * If a nearby mark already exists within RALLY_DUPLICATE_THRESHOLD_SEC and `allowNearDuplicate` is false,
 * returns `duplicateOf` so the UI can let the player update that existing mark instead of trapping them.
 */
export function addRallyMark(
  marks: RallyShotMark[],
  params: {
    timestampSec: number;
    shotId: string;
    durationSec: number;
    id?: string;
    createdAtMs?: number;
    allowNearDuplicate?: boolean;
    thumbnailDataUrl?: string | null;
  },
): {
  marks: RallyShotMark[];
  addedMark: RallyShotMark | null;
  duplicateOf: RallyShotMark | null;
} {
  const clamped = clampRallyTimestamp(params.timestampSec, params.durationSec);
  if (!params.allowNearDuplicate) {
    const nearby = findNearbyRallyMark(marks, clamped);
    if (nearby) {
      return { marks, addedMark: null, duplicateOf: nearby };
    }
  }

  const def = getShotDefinitionById(params.shotId);
  const createdAtMs = params.createdAtMs ?? Date.now();
  const addedMark: RallyShotMark = {
    id: params.id ?? `rm-${createdAtMs}-${Math.round(clamped * 1000)}-${marks.length + 1}`,
    timestampSec: clamped,
    shotId: def.id,
    shotLabel: def.label,
    category: def.category,
    createdAtMs,
    thumbnailDataUrl: params.thumbnailDataUrl ?? null,
  };

  return {
    marks: sortRallyMarks([...marks, addedMark]),
    addedMark,
    duplicateOf: null,
  };
}

/**
 * Updates an existing rally mark's shot label (always stored as ONE shot).
 */
export function updateRallyMarkLabel(
  marks: RallyShotMark[],
  markId: string,
  shotId: string,
): RallyShotMark[] {
  const def = getShotDefinitionById(shotId);
  return marks.map((m) =>
    m.id === markId
      ? {
          ...m,
          shotId: def.id,
          shotLabel: def.label,
          category: def.category,
        }
      : m,
  );
}

/**
 * Moves an existing rally mark to a new timestamp (clamped to [0, durationSec]) and re-sorts chronologically.
 */
export function moveRallyMarkTime(
  marks: RallyShotMark[],
  markId: string,
  newTimestampSec: number,
  durationSec: number,
): RallyShotMark[] {
  const clamped = clampRallyTimestamp(newTimestampSec, durationSec);
  return sortRallyMarks(
    marks.map((m) => (m.id === markId ? { ...m, timestampSec: clamped } : m)),
  );
}

/**
 * Removes a rally mark cleanly by ID.
 */
export function removeRallyMark(marks: RallyShotMark[], markId: string): RallyShotMark[] {
  return marks.filter((m) => m.id !== markId);
}

/**
 * Computes a short replay window around a rally mark (~1s before through ~1s after),
 * strictly clamped inside [0, durationSec] so replays near the beginning or end stay valid.
 */
export function computeRallyReplayWindow(
  timestampSec: number,
  durationSec: number,
  padBeforeSec: number = RALLY_REPLAY_PAD_SEC,
  padAfterSec: number = RALLY_REPLAY_PAD_SEC,
): RallyReplayWindow {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const clampedMark = clampRallyTimestamp(timestampSec, safeDur);
  const startSec = Number(Math.max(0, clampedMark - Math.max(0, padBeforeSec)).toFixed(3));
  const endSec = Number(Math.min(safeDur, clampedMark + Math.max(0, padAfterSec)).toFixed(3));
  return {
    startSec,
    endSec: Math.max(startSec, endSec),
  };
}

/**
 * Builds compact filter options based ONLY on shots the player actually marked.
 * Returns an empty array until more than one shot type has been marked (keeps UI uncluttered!).
 */
export function buildRallyFilterOptions(marks: RallyShotMark[]): RallyFilterOption[] {
  if (marks.length === 0) return [];
  const counts = new Map<string, { label: string; count: number; firstIndex: number }>();
  const ordered = sortRallyMarks(marks);
  ordered.forEach((m, idx) => {
    const existing = counts.get(m.shotId);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(m.shotId, { label: m.shotLabel, count: 1, firstIndex: idx });
    }
  });

  if (counts.size <= 1) return [];

  const shotFilters: RallyFilterOption[] = [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[1].firstIndex - b[1].firstIndex)
    .map(([id, info]) => ({
      id,
      label: info.label,
      count: info.count,
    }));

  return [{ id: 'all', label: 'All', count: ordered.length }, ...shotFilters];
}

/**
 * Filters rally marks by `'all'` or a specific `shotId`, always returning chronological video order.
 */
export function filterRallyMarks(marks: RallyShotMark[], activeFilterId: string): RallyShotMark[] {
  const ordered = sortRallyMarks(marks);
  if (!activeFilterId || activeFilterId === 'all') return ordered;
  return ordered.filter((m) => m.shotId === activeFilterId);
}

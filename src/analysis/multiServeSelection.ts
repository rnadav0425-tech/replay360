import type { PracticeServeSlot, TrimWindow } from '../types/analysis';

export interface MarkedServeWindow {
  id: string;
  startSec: number;
  endSec: number;
  thumbnailDataUrl: string | null;
}

export const DEFAULT_MARKED_SERVE_WIDTH_SEC = 2.6;
export const MIN_MARKED_SERVE_WIDTH_SEC = 0.4;
export const MAX_MARKED_SERVES = 3;
export const MULTI_SERVE_OFFER_DURATION_SEC = 4.5;

/**
 * Computes overlap ratio (intersection / shorter window duration) between two trim windows.
 * Matches our duplicate-serve policy: >= 0.60 overlap on the same video represents the same delivery.
 */
export function computeWindowOverlapRatio(a: TrimWindow, b: TrimWindow): number {
  const overlap = Math.max(0, Math.min(a.endSec, b.endSec) - Math.max(a.startSec, b.startSec));
  const minLen = Math.max(0.05, Math.min(a.endSec - a.startSec, b.endSec - b.startSec));
  return overlap / minLen;
}

/**
 * Returns the 0-based index of an existing confirmed window that substantially overlaps `candidate`
 * (>= 60% of the shorter window), or -1 if `candidate` is distinct.
 */
export function findOverlappingWindowIndex(
  candidate: TrimWindow,
  existing: Array<Pick<MarkedServeWindow, 'id' | 'startSec' | 'endSec'>>,
  excludeId?: string | null,
): number {
  for (let i = 0; i < existing.length; i += 1) {
    const item = existing[i];
    if (excludeId && item.id === excludeId) continue;
    if (computeWindowOverlapRatio(candidate, item) >= 0.6) {
      return i;
    }
  }
  return -1;
}

/**
 * Proposes a short serve window centered around the playhead timestamp where the athlete saw a serve.
 * Never arbitrarily divides a long video into equal slices—always anchors directly to `anchorSec`.
 */
export function proposeServeWindowAroundPlayhead(params: {
  anchorSec: number;
  durationSec: number;
  existing: Array<Pick<MarkedServeWindow, 'id' | 'startSec' | 'endSec'>>;
  targetWidthSec?: number;
}): {
  window: TrimWindow;
  overlapsExistingIndex: number;
} {
  const duration = Math.max(MIN_MARKED_SERVE_WIDTH_SEC, params.durationSec);
  const width = Math.min(duration, Math.max(MIN_MARKED_SERVE_WIDTH_SEC, params.targetWidthSec ?? DEFAULT_MARKED_SERVE_WIDTH_SEC));
  const anchor = Math.max(0, Math.min(duration, params.anchorSec));

  // Center slightly ahead of anchor (1.1s before, 1.5s after) so tapping near toss lift captures prep through landing
  let startSec = anchor - width * 0.42;
  let endSec = startSec + width;

  if (startSec < 0) {
    startSec = 0;
    endSec = Math.min(duration, width);
  }
  if (endSec > duration) {
    endSec = duration;
    startSec = Math.max(0, duration - width);
  }

  const proposed: TrimWindow = {
    startSec: Number(startSec.toFixed(2)),
    endSec: Number(endSec.toFixed(2)),
  };

  return {
    window: proposed,
    overlapsExistingIndex: findOverlappingWindowIndex(proposed, params.existing),
  };
}

/**
 * Returns true when a recording is long enough to offer the "Review up to 3 serves from this video" selector.
 * Never claims 3 serves exist automatically—merely surfaces the manual multi-serve selection workflow.
 */
export function shouldOfferMultiServeSelection(durationSec: number): boolean {
  return Number.isFinite(durationSec) && durationSec >= MULTI_SERVE_OFFER_DURATION_SEC;
}

/**
 * Safely checks whether a local blob objectUrl is still referenced by any active primary video,
 * practice slot, or comparison video before revoking it.
 */
export function isObjectUrlReferencedElsewhere(
  url: string,
  refs: {
    primaryVideoUrl?: string | null;
    practiceSlots?: Array<PracticeServeSlot | null>;
    excludeSlotIndex?: number;
    comparisonTargetUrl?: string | null;
    comparisonSourceUrl?: string | null;
  },
): boolean {
  if (!url) return false;
  if (refs.primaryVideoUrl && refs.primaryVideoUrl === url) return true;
  if (refs.comparisonTargetUrl && refs.comparisonTargetUrl === url) return true;
  if (refs.comparisonSourceUrl && refs.comparisonSourceUrl === url) return true;
  if (refs.practiceSlots) {
    for (let i = 0; i < refs.practiceSlots.length; i += 1) {
      if (refs.excludeSlotIndex !== undefined && i === refs.excludeSlotIndex) continue;
      const slot = refs.practiceSlots[i];
      if (slot && slot.video.objectUrl === url) return true;
    }
  }
  return false;
}

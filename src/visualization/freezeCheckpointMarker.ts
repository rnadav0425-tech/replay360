import { LANDMARK } from '../pose/landmarks';
import type {
  ComparisonSyncAnchor,
  ServeTimingAnalysis,
} from '../types/analysis';

export interface FreezeCheckpointMarker {
  /** Normalized x coordinate (0..1) inside the source video frame */
  normX: number;
  /** Normalized y coordinate (0..1) inside the source video frame */
  normY: number;
  /** Restrained color cue: lime for tossing wrist, cyan for knee */
  tone: 'lime' | 'cyan';
  label: string;
}

export interface FreezeCheckpointMarkerResult {
  marker: FreezeCheckpointMarker | null;
  /** True when user manually picked a frame where no trustworthy pose landmark exists */
  manualWithoutLandmark: boolean;
}

const MIN_TRUSTWORTHY_VISIBILITY = 0.5;
const MAX_FRAME_DISTANCE_SEC = 0.12;

/**
 * Resolves a single restrained body-part marker for a frozen checkpoint frame ONLY when
 * an underlying analyzed pose frame near that timestamp has a trustworthy landmark.
 * - Never invents a landmark position for manually marked frames lacking pose data.
 * - Never presents the tossing wrist as the tennis ball or draws a made-up racket path.
 */
export function resolveFreezeCheckpointMarker(
  analysis: ServeTimingAnalysis,
  phase: ComparisonSyncAnchor,
): FreezeCheckpointMarkerResult {
  const event = phase === 'toss_peak' ? analysis.tossWristPeak : analysis.legExtensionOnset;
  if (!event.detected || event.timestampSec === null) {
    return { marker: null, manualWithoutLandmark: false };
  }

  const isManual = event.origin === 'user_adjusted';

  // Find closest analyzed pose frame to this checkpoint timestamp
  let bestFrame: ServeTimingAnalysis['frames'][number] | null = null;
  let bestDist = Infinity;
  for (const f of analysis.frames) {
    if (!f.hasPose || f.landmarks.length < 27) continue;
    const d = Math.abs(f.timestampSec - event.timestampSec);
    if (d < bestDist) {
      bestDist = d;
      bestFrame = f;
    }
  }

  if (!bestFrame || bestDist > MAX_FRAME_DISTANCE_SEC) {
    return { marker: null, manualWithoutLandmark: isManual };
  }

  if (phase === 'toss_peak') {
    const wristIdx =
      analysis.dominantHand === 'left' ? LANDMARK.RIGHT_WRIST : LANDMARK.LEFT_WRIST;
    const lm = bestFrame.landmarks[wristIdx];
    if (
      !lm ||
      !Number.isFinite(lm.x) ||
      !Number.isFinite(lm.y) ||
      lm.visibility < MIN_TRUSTWORTHY_VISIBILITY
    ) {
      return { marker: null, manualWithoutLandmark: isManual };
    }
    return {
      marker: {
        normX: Math.min(0.98, Math.max(0.02, lm.x)),
        normY: Math.min(0.98, Math.max(0.02, lm.y)),
        tone: 'lime',
        label: 'Tossing wrist',
      },
      manualWithoutLandmark: false,
    };
  }

  // Knee checkpoint: pick the tracked leg's knee landmark (never mixing across legs)
  const leftKnee = bestFrame.landmarks[LANDMARK.LEFT_KNEE];
  const rightKnee = bestFrame.landmarks[LANDMARK.RIGHT_KNEE];
  const leftOk = Boolean(leftKnee && leftKnee.visibility >= MIN_TRUSTWORTHY_VISIBILITY);
  const rightOk = Boolean(rightKnee && rightKnee.visibility >= MIN_TRUSTWORTHY_VISIBILITY);

  let chosen = null as typeof leftKnee | null;
  if (analysis.legEvidenceSource === 'left' && leftOk) {
    chosen = leftKnee;
  } else if (analysis.legEvidenceSource === 'right' && rightOk) {
    chosen = rightKnee;
  } else if (leftOk && rightOk) {
    chosen = leftKnee.visibility >= rightKnee.visibility ? leftKnee : rightKnee;
  } else if (leftOk) {
    chosen = leftKnee;
  } else if (rightOk) {
    chosen = rightKnee;
  }

  if (!chosen || !Number.isFinite(chosen.x) || !Number.isFinite(chosen.y)) {
    return { marker: null, manualWithoutLandmark: isManual };
  }

  return {
    marker: {
      normX: Math.min(0.98, Math.max(0.02, chosen.x)),
      normY: Math.min(0.98, Math.max(0.02, chosen.y)),
      tone: 'cyan',
      label: 'Tracked knee',
    },
    manualWithoutLandmark: false,
  };
}

/**
 * Maps a normalized source-frame coordinate (0..1) into percentage coordinates inside a
 * letterboxed / pillarboxed `object-fit: contain` container so markers stay aligned
 * across portrait (9:16), square, and landscape (16:9) media without distortion.
 */
export function mapNormPointIntoContainedBox(
  normX: number,
  normY: number,
  mediaAspectRatio: number,
  containerAspectRatio: number,
): { leftPct: number; topPct: number } {
  const safeMedia = Math.max(0.25, Math.min(4, mediaAspectRatio || 16 / 9));
  const safeContainer = Math.max(0.25, Math.min(4, containerAspectRatio || 16 / 9));

  if (safeMedia > safeContainer) {
    // Letterboxed top & bottom
    const renderedHeightRatio = safeContainer / safeMedia;
    const padY = (1 - renderedHeightRatio) / 2;
    return {
      leftPct: normX * 100,
      topPct: (padY + normY * renderedHeightRatio) * 100,
    };
  }
  // Pillarboxed left & right (common for portrait 9:16 inside 4:3 / 16:9 stage)
  const renderedWidthRatio = safeMedia / safeContainer;
  const padX = (1 - renderedWidthRatio) / 2;
  return {
    leftPct: (padX + normX * renderedWidthRatio) * 100,
    topPct: normY * 100,
  };
}

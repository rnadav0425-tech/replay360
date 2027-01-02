import type {
  DominantHand,
  RecordingSpeedScale,
  ServeResultTag,
  TrimWindow,
  VideoMetadata,
} from './analysis';

/** Explicit shot type attached at entry — cleanly extensible without a universal rewrite */
export type ShotType = 'serve' | 'forehand';

/** Confirmed horizontal direction the athlete hits the ball on screen (never assumed from handedness) */
export type HittingDirection = 'left_to_right' | 'right_to_left';

export type ForehandContactMarkKind = 'single_frame' | 'between_frames' | 'cannot_see';

/** Camera-view relationship to the active reference swing (never assumed identical across separate files) */
export type CameraViewRelation = 'same_source' | 'yes' | 'different' | 'not_sure';

export interface ForehandBallPoint {
  /** Normalized [0..1] X coordinate in the original unletterboxed upright video frame */
  normX: number;
  /** Normalized [0..1] Y coordinate in the original unletterboxed upright video frame */
  normY: number;
  /** Exact frame presentation time this ball point was marked on — invalidated if mark moves */
  frameTimestampSec: number;
  /** Stable frame identity binding this dot strictly to one decoded source image */
  boundFrameId?: string | null;
}

export interface ForehandContactMark {
  kind: ForehandContactMarkKind;
  /** Presentation timestamp of the marked frame (or first bounding frame for between_frames) */
  timestampSec: number;
  /** Stable decoded-frame identity tied to recording + presentation timestamp + pixel signature */
  frameId?: string | null;
  /** Retained second bounding frame presentation timestamp when kind === 'between_frames' */
  intervalEndSec: number | null;
  /** Stable identity of the second bounding frame when kind === 'between_frames' */
  intervalEndFrameId?: string | null;
  /** Thumbnail of the second bounding frame when kind === 'between_frames' */
  intervalEndThumbnailDataUrl?: string | null;
  /** True when user picked 'between_frames' or browser could not verify exact frame timing */
  isApproximate: boolean;
  /** Always explicitly player-marked; never labeled automatic contact detection */
  provenance: 'user_marked';
  /** Optional player-tapped ball location on this exact frame (null if hidden/cleared/moved) */
  ballPoint: ForehandBallPoint | null;
  /** Extracted local thumbnail of the marked frame */
  thumbnailDataUrl: string | null;
}

export interface ForehandAdjacentFrame {
  /** Stable decoded-frame identity */
  frameId: string;
  /** Presentation timestamp of the decoded frame */
  timestampSec: number;
  /** True only when browser decoded a distinct frame rather than repeating a prior seek */
  isUniqueDecodedFrame: boolean;
  dataUrl: string;
}

export interface ForehandWristSample {
  normX: number;
  normY: number;
  timestampSec: number;
  visibility: number;
}

export type ForehandPoseStatus =
  | 'verified'
  | 'nearby_estimate'
  | 'hip_obscured'
  | 'pose_failed'
  | 'skipped_manual_only'
  | 'too_far_from_mark';

export interface ForehandPoseSnapshot {
  available: boolean;
  status: ForehandPoseStatus;
  poseTimestampSec: number | null;
  timeDeltaFromMarkMs: number | null;
  /** Stable frame identity that this pose observation was computed on */
  boundFrameId?: string | null;
  /** True only when pose ran on the exact marked frame (not a nearby frame) */
  isExactFrameMatch?: boolean;
  /** Dominant hand used when extracting hittingWristBefore/AtMark/After (invalidated if hand changes) */
  analyzedHand?: DominantHand;
  /** Normalized [0..1] hip midpoint in the original video frame */
  hipMidpointNormX: number | null;
  hipMidpointNormY: number | null;
  /** Horizontal normalized distance between left & right hip (detects rear/front vs side view) */
  hipSpanNormX?: number | null;
  /** Horizontal normalized distance between left & right shoulder (detects rear/front vs side view) */
  shoulderSpanNormX?: number | null;
  /** Visible torso height (shoulder midpoint to hip midpoint) in image-height fraction */
  torsoHeightNorm: number | null;
  hipVisibility: number;
  /** Optional hitting-hand trajectory samples immediately before / at / after the marked frame */
  hittingWristBefore: ForehandWristSample | null;
  hittingWristAtMark: ForehandWristSample | null;
  hittingWristAfter: ForehandWristSample | null;
  reasonIfUnavailable: string | null;
}

export interface ForehandSwingAttempt {
  id: string;
  shotType: 'forehand';
  /** Human-readable attempt label (e.g. 'Swing 1', 'Swing 2', or 'A' / 'B') */
  label: string;
  /** 1-based attempt number in the session */
  attemptNumber?: number;
  /** True when provisionally dropped on the timeline via "Mark this swing" before refining contact */
  provisional?: boolean;
  video: VideoMetadata;
  /** Editable local swing window inside the full source video */
  trimWindow: TrimWindow;
  dominantHand: DominantHand;
  hittingDirection: HittingDirection;
  directionConfirmed: boolean;
  isMirrored: boolean;
  recordingSpeed: RecordingSpeedScale;
  /** Camera view relation to the active reference (never silently assumed 'yes' for a separate file) */
  sameCameraViewAsReference?: CameraViewRelation;
  /** Estimated source frame step in seconds discovered from this clip (not hardcoded 1/30s) */
  estimatedFrameStepSec?: number | null;
  /** Whether frame stepping verified distinct decoded frames or uses approximate seek fallback */
  frameStepPrecision?: 'exact_decoded' | 'approximate_seek';
  contactMark: ForehandContactMark;
  poseSnapshot: ForehandPoseSnapshot;
  resultTag: ServeResultTag | null;
  /** Optional player designation ("My reference" — never "Perfect technique") */
  isMyReference: boolean;
}

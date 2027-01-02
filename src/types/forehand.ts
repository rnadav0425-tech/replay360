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

export interface ForehandBallPoint {
  /** Normalized [0..1] X coordinate in the original unletterboxed video frame */
  normX: number;
  /** Normalized [0..1] Y coordinate in the original unletterboxed video frame */
  normY: number;
  /** Exact frame presentation time this ball point was marked on — invalidated if mark moves */
  frameTimestampSec: number;
}

export interface ForehandContactMark {
  kind: ForehandContactMarkKind;
  /** Presentation timestamp of the marked frame (or start frame for between_frames) */
  timestampSec: number;
  /** Retained second frame presentation timestamp when kind === 'between_frames' */
  intervalEndSec: number | null;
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
  | 'hip_obscured'
  | 'pose_failed'
  | 'skipped_manual_only'
  | 'too_far_from_mark';

export interface ForehandPoseSnapshot {
  available: boolean;
  status: ForehandPoseStatus;
  poseTimestampSec: number | null;
  timeDeltaFromMarkMs: number | null;
  /** Normalized [0..1] hip midpoint in the original video frame */
  hipMidpointNormX: number | null;
  hipMidpointNormY: number | null;
  /** Visible torso height (shoulder midpoint to hip midpoint) used ONLY as an image-plane scale check */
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
  label: 'A' | 'B';
  video: VideoMetadata;
  trimWindow: TrimWindow;
  dominantHand: DominantHand;
  hittingDirection: HittingDirection;
  directionConfirmed: boolean;
  isMirrored: boolean;
  recordingSpeed: RecordingSpeedScale;
  contactMark: ForehandContactMark;
  poseSnapshot: ForehandPoseSnapshot;
  resultTag: ServeResultTag | null;
  /** Optional player designation ("My reference" — never "Perfect technique") */
  isMyReference: boolean;
}

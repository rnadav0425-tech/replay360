export type DominantHand = 'right' | 'left';

export type SupportedMovement = 'tennis_serve';

export type AppScreen =
  | 'start'
  | 'watch_demo'
  | 'local_reference'
  | 'setup'
  | 'compare_setup'
  | 'review'
  | 'compare'
  | 'consistency'
  | 'consistency_setup'
  | 'forehand_review'
  | 'forehand_compare'
  | 'rally_review'
  | 'method';

export type RecordingSpeedScale = 'normal' | 'slow_motion' | 'unknown';

export type ServeResultTag = 'in' | 'net' | 'long' | 'wide' | 'not_sure';

export type ComparisonSyncAnchor = 'toss_peak' | 'leg_extension';

export type ObservationFocus = 'timing' | 'toss_peak' | 'leg_extension';

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'manual' | 'unavailable';

export type EventOrigin = 'auto' | 'user_adjusted';

export type TimestampPrecision = 'exact_media_time' | 'approximate_seek';

export type TimingProvenance = 'estimated' | 'manually_marked' | 'mixed' | 'unavailable';

export type LegEvidenceSource = 'left' | 'right' | 'both' | 'none';

export interface VideoMetadata {
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: number;
  orientation: 'portrait' | 'landscape' | 'square';
  objectUrl: string;
  /** Stable session-level content identity (size + duration + dimensions + sampled bytes hash, never filename alone) */
  sourceFingerprint?: string;
  /** True only when loaded from a verified bundled reference clip (never a user upload) */
  isReferenceClip?: boolean;
  /** Optional display label derived from the selected clip (e.g., player name or "Serve B") */
  displayLabel?: string;
  /** Optional short subtitle derived from clip metadata (e.g., "First serve") */
  subtitle?: string;
  /** Optional attribution/non-endorsement credit derived strictly from verified clip metadata */
  creditLine?: string;
}

export interface TrimWindow {
  startSec: number;
  endSec: number;
}

export interface AthleteContext {
  dominantHand: DominantHand;
  movement: SupportedMovement;
  /** Whether the source video is normal speed, already slowed down, or unknown */
  recordingSpeed?: RecordingSpeedScale;
  /** Optional blind-validation mode: mark moments visually before revealing estimates */
  blindValidationMode?: boolean;
}

export interface PracticeServeSlot {
  slotIndex: 0 | 1 | 2;
  label: string;
  video: VideoMetadata;
  trimWindow: TrimWindow;
  dominantHand: DominantHand;
  recordingSpeed: RecordingSpeedScale;
  /** Optional athlete-reported result (never inferred by pose tracking) */
  resultTag: ServeResultTag | null;
  analysis: ServeTimingAnalysis;
}

export interface PoseLandmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface PoseFrameSample {
  frameIndex: number;
  timestampSec: number;
  hasPose: boolean;
  landmarks: PoseLandmark[];
  /** Tossing wrist elevation in image coordinates (1 - y), higher means closer to top of frame */
  tossingWristElevation: number | null;
  tossingWristVisibility: number;
  /** Tossing wrist elevation normalized by torso length relative to hip midpoint */
  tossingWristNormalizedHeight: number | null;
  tossingWristNearTopEdge: boolean;
  /** Independent 2D interior knee angles in degrees (180 = straight leg, smaller = more flexion) */
  leftKneeAngleDeg: number | null;
  leftKneeVisibility: number;
  rightKneeAngleDeg: number | null;
  rightKneeVisibility: number;
  /** Display-only convenience value for the active tracked leg (never used to detect transitions across leg switches) */
  compositeKneeAngleDeg: number | null;
  lowerBodyVisibility: number;
  hipMidY: number | null;
  torsoScale: number | null;
}

export interface SmoothedSeriesPoint {
  frameIndex: number;
  timestampSec: number;
  rawWristElevation: number | null;
  smoothedWristElevation: number | null;
  wristVelocityPerSec: number | null;
  rawLeftKneeAngleDeg: number | null;
  smoothedLeftKneeAngleDeg: number | null;
  leftKneeVelocityDegPerSec: number | null;
  rawRightKneeAngleDeg: number | null;
  smoothedRightKneeAngleDeg: number | null;
  rightKneeVelocityDegPerSec: number | null;
  /** Primary tracked leg series for plotting (preserving null gaps) */
  rawKneeAngleDeg: number | null;
  smoothedKneeAngleDeg: number | null;
  kneeAngularVelocityDegPerSec: number | null;
  hipElevation: number | null;
  smoothedHipElevation: number | null;
}

export interface DetectedEvent {
  detected: boolean;
  timestampSec: number | null;
  frameIndex: number | null;
  origin: EventOrigin;
  confidence: ConfidenceLevel;
  metricValue: number | null;
  metricUnit: string;
  /** Local temporal spacing around this event in ms (sampling resolution, NOT validated accuracy) */
  localSamplingGapMs: number | null;
  /** Real locally extracted JPEG data URL thumbnail of the video frame at this moment */
  thumbnailDataUrl?: string | null;
  summary: string;
  reasonIfUnavailable?: string;
  unavailableCode?:
    | 'no_person'
    | 'device_skipped_frames'
    | 'insufficient_visibility'
    | 'peak_occluded_in_gap'
    | 'wrist_continuously_descending'
    | 'wrist_still_rising_at_end'
    | 'ambiguous_multiple_peaks'
    | 'minimal_motion'
    | 'frame_edge_clipping'
    | 'no_sustained_opening';
  /** Candidate timestamps when ambiguous multiple peaks are found */
  candidateTimestampsSec?: number[];
}

export interface CadenceMetrics {
  /** Number of timestamps requested/sampled during decoding */
  requestedSampleCount: number;
  /** Number of visually unique decoded video frames actually analyzed (excluding duplicate seeks) */
  uniqueDecodedFrameCount: number;
  /** Duplicate pictures skipped because seeking returned the same video frame */
  duplicateFramesSkipped: number;
  /** Backwards-compatible alias equal to uniqueDecodedFrameCount */
  analyzedFrameCount: number;
  poseDetectedFrameCount: number;
  poseDetectionRate: number;
  analyzedDurationSec: number;
  expectedTrimDurationSec: number;
  decodingIncomplete: boolean;
  /** True when large interior decoding gaps (> 160 ms) or sparse capture indicate the device skipped frames */
  hasLargeDecodingGaps: boolean;
  extractionMethod: 'paused_seek_pts' | 'decoupled_rvfc' | 'seek_dedup' | 'rvfc_sequential' | 'test';
  timestampPrecision: TimestampPrecision;
  minIntervalMs: number | null;
  medianIntervalMs: number | null;
  maxIntervalMs: number | null;
  effectiveSampleRateHz: number | null;
  isVariableCadence: boolean;
}

export type QualitySeverity = 'info' | 'warning' | 'error';

export interface QualityIssue {
  code:
    | 'no_person_detected'
    | 'device_skipped_frames'
    | 'sparse_pose_detection'
    | 'tossing_wrist_unreliable'
    | 'peak_occluded_in_gap'
    | 'wrist_continuously_descending'
    | 'wrist_still_rising_at_end'
    | 'ambiguous_multiple_peaks'
    | 'lower_body_unreliable'
    | 'minimal_knee_flexion'
    | 'minimal_wrist_rise'
    | 'frame_edge_clipping'
    | 'low_sample_rate'
    | 'short_clip'
    | 'variable_cadence'
    | 'decoding_incomplete'
    | 'approximate_timestamps';
  severity: QualitySeverity;
  title: string;
  detail: string;
}

export type TimingRelationCategory =
  | 'leg_after_toss_peak'
  | 'leg_before_toss_peak'
  | 'too_close_to_tell'
  | 'unavailable';

export interface TimingComparison {
  available: boolean;
  provenance: TimingProvenance;
  /** legExtensionOnset - tossWristPeak in milliseconds (positive = legs straighten after wrist peak) */
  deltaMs: number | null;
  /** Local sampling resolution bound around the two events (NOT a validated accuracy guarantee) */
  localResolutionMs: number | null;
  category: TimingRelationCategory;
  headline: string;
  neutralExplanation: string;
}

export interface BlindValidationMarkers {
  tossPeakSec: number | null;
  legExtensionSec: number | null;
  revealed: boolean;
  classification: 'unclassified' | 'detector_error' | 'ambiguous_footage' | 'match';
  note: string;
}

export interface ServeTimingAnalysis {
  analysisId: string;
  createdAtIso: string;
  /** Immutable automatic CV analysis status — never upgraded by user manual markers */
  status: 'complete' | 'partial' | 'insufficient_data';
  dominantHand: DominantHand;
  tossingSide: 'left' | 'right';
  /** Original recording speed reported by the athlete (defaults to 'normal') */
  recordingSpeed?: RecordingSpeedScale;
  legEvidenceSource: LegEvidenceSource;
  trimWindow: TrimWindow;
  delegateUsed: 'GPU' | 'CPU' | 'TEST';
  modelName: string;
  cadence: CadenceMetrics;
  frames: PoseFrameSample[];
  series: SmoothedSeriesPoint[];
  autoTossWristPeak: DetectedEvent;
  autoLegExtensionOnset: DetectedEvent;
  autoTiming: TimingComparison;
  tossWristPeak: DetectedEvent;
  legExtensionOnset: DetectedEvent;
  timing: TimingComparison;
  kneeFlexionSummary: {
    minKneeAngleDeg: number | null;
    maxKneeAngleDegAfterTrough: number | null;
    extensionRangeDeg: number | null;
    troughTimestampSec: number | null;
    legUsed: LegEvidenceSource;
  };
  qualityIssues: QualityIssue[];
  limitations: string[];
  /** Optional measured local performance breakdown for benchmarking (never fabricated) */
  stageTimingsMs?: {
    modelInitMs: number;
    decodingAndSeekMs: number;
    poseInferenceMs: number;
    analysisMs: number;
    thumbnailMs: number;
    totalMs: number;
  };
}

export interface AnalysisProgress {
  stage: 'loading_model' | 'extracting_frames' | 'computing_timing';
  fraction: number;
  currentFrame: number;
  totalFramesEstimate: number;
  message: string;
}

export interface OverlayVisibility {
  masterVisible: boolean;
  showTossingArm: boolean;
  showWristTrajectory: boolean;
  showLegAngles: boolean;
  showReferenceLines: boolean;
  showFullPoseDebug: boolean;
}

export interface VideoViewportRect {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

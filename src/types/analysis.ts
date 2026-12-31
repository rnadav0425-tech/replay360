export type DominantHand = 'right' | 'left';

export type SupportedMovement = 'tennis_serve';

export type AppScreen = 'start' | 'setup' | 'review' | 'method';

export type ObservationFocus = 'timing' | 'toss_peak' | 'leg_extension';

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'unavailable';

export type EventOrigin = 'auto' | 'user_adjusted';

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
}

export interface TrimWindow {
  startSec: number;
  endSec: number;
}

export interface AthleteContext {
  dominantHand: DominantHand;
  movement: SupportedMovement;
  userNote: string;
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
  /** 2D interior knee angles in degrees (180 = straight leg, smaller = more flexion) */
  leftKneeAngleDeg: number | null;
  rightKneeAngleDeg: number | null;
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
  summary: string;
  reasonIfUnavailable?: string;
}

export interface CadenceMetrics {
  analyzedFrameCount: number;
  poseDetectedFrameCount: number;
  poseDetectionRate: number;
  analyzedDurationSec: number;
  minIntervalMs: number | null;
  medianIntervalMs: number | null;
  maxIntervalMs: number | null;
  effectiveSampleRateHz: number | null;
  isVariableCadence: boolean;
  temporalUncertaintyMs: number | null;
}

export type QualitySeverity = 'info' | 'warning' | 'error';

export interface QualityIssue {
  code:
    | 'no_person_detected'
    | 'sparse_pose_detection'
    | 'tossing_wrist_unreliable'
    | 'lower_body_unreliable'
    | 'minimal_knee_flexion'
    | 'minimal_wrist_rise'
    | 'frame_edge_clipping'
    | 'low_sample_rate'
    | 'short_clip'
    | 'variable_cadence';
  severity: QualitySeverity;
  title: string;
  detail: string;
}

export type TimingRelationCategory =
  | 'leg_after_toss_peak'
  | 'leg_before_toss_peak'
  | 'approximately_simultaneous'
  | 'unavailable';

export interface TimingComparison {
  available: boolean;
  /** legExtensionOnset - tossWristPeak in milliseconds (positive = legs extend after wrist peak) */
  deltaMs: number | null;
  uncertaintyMs: number | null;
  category: TimingRelationCategory;
  headline: string;
  neutralExplanation: string;
}

export interface ServeTimingAnalysis {
  analysisId: string;
  createdAtIso: string;
  status: 'complete' | 'partial' | 'insufficient_data';
  dominantHand: DominantHand;
  tossingSide: 'left' | 'right';
  trimWindow: TrimWindow;
  delegateUsed: 'GPU' | 'CPU' | 'TEST';
  modelName: string;
  cadence: CadenceMetrics;
  frames: PoseFrameSample[];
  series: SmoothedSeriesPoint[];
  autoTossWristPeak: DetectedEvent;
  autoLegExtensionOnset: DetectedEvent;
  tossWristPeak: DetectedEvent;
  legExtensionOnset: DetectedEvent;
  timing: TimingComparison;
  kneeFlexionSummary: {
    minKneeAngleDeg: number | null;
    maxKneeAngleDegAfterTrough: number | null;
    extensionRangeDeg: number | null;
    troughTimestampSec: number | null;
  };
  qualityIssues: QualityIssue[];
  limitations: string[];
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

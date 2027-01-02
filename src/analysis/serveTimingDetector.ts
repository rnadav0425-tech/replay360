import {
  computeMedian,
  computeTimeDerivative,
  DEFAULT_MAX_CONTINUOUS_GAP_SEC,
  findContiguousSegments,
  medianPreFilterSeries,
  smoothTimeSeriesGaussian,
} from '../measurements/filtering';
import {
  computeAspectDistance,
  computeJointAngleDeg,
  midpoint2D,
} from '../measurements/geometry';
import {
  getLandmark,
  getTossingArmIndices,
  HIGH_LANDMARK_VISIBILITY,
  isLandmarkReliable,
  LANDMARK,
  MIN_LANDMARK_VISIBILITY,
} from '../pose/landmarks';
import type {
  CadenceMetrics,
  ConfidenceLevel,
  DetectedEvent,
  DominantHand,
  LegEvidenceSource,
  PoseFrameSample,
  PoseLandmark,
  QualityIssue,
  ServeTimingAnalysis,
  SmoothedSeriesPoint,
  TimestampPrecision,
  TimingComparison,
  TimingProvenance,
  TrimWindow,
} from '../types/analysis';

/** Bump whenever detector logic or thresholds change to auto-invalidate pre-analyzed reference data. */
export const DETECTOR_VERSION = 'serve-timing-v2.0.0';

export interface RawPoseObservation {
  timestampSec: number;
  landmarks: PoseLandmark[];
}

export interface ServeTimingDetectorInput {
  observations: ReadonlyArray<RawPoseObservation>;
  dominantHand: DominantHand;
  aspectRatio: number;
  trimWindow: TrimWindow;
  delegateUsed: 'GPU' | 'CPU' | 'TEST';
  modelName: string;
  extractionMeta?: {
    requestedSampleCount?: number;
    duplicateFramesSkipped?: number;
    extractionMethod?: CadenceMetrics['extractionMethod'];
    timestampPrecision?: TimestampPrecision;
    decodingIncomplete?: boolean;
  };
}

/**
 * Uncalibrated Milestone 1.5 prototype thresholds (explicitly documented in ANALYSIS.md
 * and pending empirical calibration against real filmed tennis serves).
 */
const MIN_VALID_POSE_FRAMES = 5;
const MIN_POSE_DETECTION_RATE = 0.25;
const MAX_CONTINUOUS_GAP_SEC = DEFAULT_MAX_CONTINUOUS_GAP_SEC; // 140 ms

// Wrist peak morphology thresholds (normalized frame height units)
const MIN_WRIST_RISE_BEFORE_PEAK = 0.06; // >= 6% frame height rise before peak in same segment
const MIN_WRIST_DESCENT_AFTER_PEAK = 0.022; // >= 2.2% frame height drop after peak
const MIN_PLATEAU_DURATION_SEC = 0.08; // supported plateau duration if descent is gradual
const PLATEAU_HEIGHT_TOLERANCE = 0.015;
const MIN_PRE_PEAK_SPAN_SEC = 0.06;
const MIN_POST_PEAK_SPAN_SEC = 0.05;
const MULTIPLE_PEAK_SEPARATION_SEC = 0.35;
const MULTIPLE_PEAK_MIN_RATIO = 0.55; // secondary peak prominence >= 55% of primary prominence flags ambiguity

// Independent per-leg knee extension thresholds
const MIN_KNEE_FLEXION_EXTENSION_DEG = 10; // minimum net angle opening on the SAME leg
const KNEE_EXTENSION_VELOCITY_THRESHOLD = 22; // deg/s sustained opening rate
const KNEE_EXTENSION_CONFIRM_RISE_DEG = 2.5; // deg above trough before confirming sustained opening
const MIN_SUSTAINED_OPENING_DURATION_SEC = 0.075; // opening must persist across >= 75 ms
const MIN_SUSTAINED_OPENING_SAMPLES = 3; // and across >= 3 consecutive samples on the same leg
const TROPHY_PAUSE_TOLERANCE_DEG = 3.0; // flat pause near minimum bend before opening begins
const DUAL_LEG_AGREEMENT_SEC = 0.18; // max onset spread to combine left + right leg estimates

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `r360_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Computes the local temporal spacing (largest adjacent frame gap in ms) immediately
 * surrounding `frameIndex` so local sampling gaps are never hidden behind a global median.
 */
function computeLocalSamplingGapMs(
  frames: ReadonlyArray<PoseFrameSample>,
  frameIndex: number | null,
): number | null {
  if (frameIndex === null || frames.length < 2) return null;
  const gaps: number[] = [];
  if (frameIndex > 0) {
    gaps.push((frames[frameIndex].timestampSec - frames[frameIndex - 1].timestampSec) * 1000);
  }
  if (frameIndex < frames.length - 1) {
    gaps.push((frames[frameIndex + 1].timestampSec - frames[frameIndex].timestampSec) * 1000);
  }
  if (gaps.length === 0) return null;
  return Math.round(Math.max(...gaps));
}

/**
 * Extracts structured per-frame biomechanical features from raw MediaPipe landmarks.
 * Keeps left and right knee measurements strictly independent.
 */
export function buildPoseFrameSamples(
  observations: ReadonlyArray<RawPoseObservation>,
  dominantHand: DominantHand,
  aspectRatio: number,
): PoseFrameSample[] {
  const tossArm = getTossingArmIndices(dominantHand);

  return observations.map((obs, frameIndex) => {
    const lms = obs.landmarks;
    const hasPose = lms.length >= 29;

    if (!hasPose) {
      return {
        frameIndex,
        timestampSec: obs.timestampSec,
        hasPose: false,
        landmarks: [],
        tossingWristElevation: null,
        tossingWristVisibility: 0,
        tossingWristNormalizedHeight: null,
        tossingWristNearTopEdge: false,
        leftKneeAngleDeg: null,
        leftKneeVisibility: 0,
        rightKneeAngleDeg: null,
        rightKneeVisibility: 0,
        compositeKneeAngleDeg: null,
        lowerBodyVisibility: 0,
        hipMidY: null,
        torsoScale: null,
      };
    }

    const leftShoulder = getLandmark(lms, LANDMARK.LEFT_SHOULDER);
    const rightShoulder = getLandmark(lms, LANDMARK.RIGHT_SHOULDER);
    const leftHip = getLandmark(lms, LANDMARK.LEFT_HIP);
    const rightHip = getLandmark(lms, LANDMARK.RIGHT_HIP);
    const leftKnee = getLandmark(lms, LANDMARK.LEFT_KNEE);
    const rightKnee = getLandmark(lms, LANDMARK.RIGHT_KNEE);
    const leftAnkle = getLandmark(lms, LANDMARK.LEFT_ANKLE);
    const rightAnkle = getLandmark(lms, LANDMARK.RIGHT_ANKLE);
    const tossWrist = getLandmark(lms, tossArm.wrist);

    const hipMid =
      isLandmarkReliable(leftHip) && isLandmarkReliable(rightHip)
        ? midpoint2D(leftHip, rightHip)
        : isLandmarkReliable(leftHip)
          ? { x: leftHip.x, y: leftHip.y }
          : isLandmarkReliable(rightHip)
            ? { x: rightHip.x, y: rightHip.y }
            : null;

    const shoulderMid =
      isLandmarkReliable(leftShoulder) && isLandmarkReliable(rightShoulder)
        ? midpoint2D(leftShoulder, rightShoulder)
        : isLandmarkReliable(leftShoulder)
          ? { x: leftShoulder.x, y: leftShoulder.y }
          : isLandmarkReliable(rightShoulder)
            ? { x: rightShoulder.x, y: rightShoulder.y }
            : null;

    const torsoScale =
      hipMid && shoulderMid ? computeAspectDistance(shoulderMid, hipMid, aspectRatio) : null;

    const wristReliable = isLandmarkReliable(tossWrist, MIN_LANDMARK_VISIBILITY);
    const tossingWristElevation = wristReliable ? 1 - tossWrist.y : null;
    const tossingWristNearTopEdge = wristReliable && tossWrist.y < 0.035;
    const tossingWristNormalizedHeight =
      wristReliable && hipMid && torsoScale && torsoScale > 0.05
        ? (hipMid.y - tossWrist.y) / torsoScale
        : null;

    const leftLegOk =
      isLandmarkReliable(leftHip) && isLandmarkReliable(leftKnee) && isLandmarkReliable(leftAnkle);
    const rightLegOk =
      isLandmarkReliable(rightHip) &&
      isLandmarkReliable(rightKnee) &&
      isLandmarkReliable(rightAnkle);

    const leftKneeAngleDeg = leftLegOk
      ? computeJointAngleDeg(leftHip, leftKnee, leftAnkle, aspectRatio)
      : null;
    const rightKneeAngleDeg = rightLegOk
      ? computeJointAngleDeg(rightHip, rightKnee, rightAnkle, aspectRatio)
      : null;

    const leftKneeVisibility = leftLegOk
      ? Math.min(leftHip!.visibility, leftKnee!.visibility, leftAnkle!.visibility)
      : 0;
    const rightKneeVisibility = rightLegOk
      ? Math.min(rightHip!.visibility, rightKnee!.visibility, rightAnkle!.visibility)
      : 0;

    // Display convenience only (average when both visible, otherwise whichever single leg is visible)
    const compositeKneeAngleDeg =
      leftKneeAngleDeg !== null && rightKneeAngleDeg !== null
        ? (leftKneeAngleDeg * leftKneeVisibility + rightKneeAngleDeg * rightKneeVisibility) /
          Math.max(1e-5, leftKneeVisibility + rightKneeVisibility)
        : leftKneeAngleDeg ?? rightKneeAngleDeg;

    const lowerBodyVisibility = Math.max(leftKneeVisibility, rightKneeVisibility);

    return {
      frameIndex,
      timestampSec: obs.timestampSec,
      hasPose: true,
      landmarks: lms,
      tossingWristElevation,
      tossingWristVisibility: tossWrist?.visibility ?? 0,
      tossingWristNormalizedHeight,
      tossingWristNearTopEdge,
      leftKneeAngleDeg,
      leftKneeVisibility,
      rightKneeAngleDeg,
      rightKneeVisibility,
      compositeKneeAngleDeg,
      lowerBodyVisibility,
      hipMidY: hipMid ? hipMid.y : null,
      torsoScale,
    };
  });
}

function computeCadenceMetrics(
  frames: ReadonlyArray<PoseFrameSample>,
  trimWindow: TrimWindow,
  extractionMeta?: ServeTimingDetectorInput['extractionMeta'],
): CadenceMetrics {
  const uniqueDecodedFrameCount = frames.length;
  const requestedSampleCount = extractionMeta?.requestedSampleCount ?? uniqueDecodedFrameCount;
  const duplicateFramesSkipped = extractionMeta?.duplicateFramesSkipped ?? 0;
  const poseDetectedFrameCount = frames.filter((f) => f.hasPose).length;
  const poseDetectionRate =
    uniqueDecodedFrameCount > 0 ? poseDetectedFrameCount / uniqueDecodedFrameCount : 0;
  const expectedTrimDurationSec = Math.max(0, trimWindow.endSec - trimWindow.startSec);

  const extractionMethod = extractionMeta?.extractionMethod ?? 'test';
  const timestampPrecision: TimestampPrecision =
    extractionMeta?.timestampPrecision ?? 'exact_media_time';

  if (uniqueDecodedFrameCount < 2) {
    const decodingIncomplete = extractionMeta?.decodingIncomplete ?? expectedTrimDurationSec > 0.35;
    return {
      requestedSampleCount,
      uniqueDecodedFrameCount,
      duplicateFramesSkipped,
      analyzedFrameCount: uniqueDecodedFrameCount,
      poseDetectedFrameCount,
      poseDetectionRate,
      analyzedDurationSec: 0,
      expectedTrimDurationSec,
      decodingIncomplete,
      hasLargeDecodingGaps: decodingIncomplete || expectedTrimDurationSec >= 0.4,
      extractionMethod,
      timestampPrecision,
      minIntervalMs: null,
      medianIntervalMs: null,
      maxIntervalMs: null,
      effectiveSampleRateHz: null,
      isVariableCadence: false,
    };
  }

  const intervalsMs: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const dtMs = (frames[i].timestampSec - frames[i - 1].timestampSec) * 1000;
    if (dtMs > 0.5) {
      intervalsMs.push(dtMs);
    }
  }

  const analyzedDurationSec = Math.max(
    0,
    frames[frames.length - 1].timestampSec - frames[0].timestampSec,
  );
  const minIntervalMs = intervalsMs.length ? Math.min(...intervalsMs) : null;
  const maxIntervalMs = intervalsMs.length ? Math.max(...intervalsMs) : null;
  const medianIntervalMs = computeMedian(intervalsMs);
  const effectiveSampleRateHz =
    medianIntervalMs && medianIntervalMs > 0 ? 1000 / medianIntervalMs : null;

  const isVariableCadence =
    minIntervalMs !== null &&
    maxIntervalMs !== null &&
    medianIntervalMs !== null &&
    (maxIntervalMs - minIntervalMs) / medianIntervalMs > 0.25;

  const coverageIncomplete =
    expectedTrimDurationSec > 0.5 && analyzedDurationSec < expectedTrimDurationSec * 0.72;
  const sparseDensity =
    expectedTrimDurationSec >= 0.5 && uniqueDecodedFrameCount / expectedTrimDurationSec < 10;
  const decodingIncomplete = Boolean(extractionMeta?.decodingIncomplete || coverageIncomplete);
  const hasLargeDecodingGaps = Boolean(
    decodingIncomplete ||
      (maxIntervalMs !== null && maxIntervalMs > 160) ||
      sparseDensity,
  );

  return {
    requestedSampleCount,
    uniqueDecodedFrameCount,
    duplicateFramesSkipped,
    analyzedFrameCount: uniqueDecodedFrameCount,
    poseDetectedFrameCount,
    poseDetectionRate,
    analyzedDurationSec,
    expectedTrimDurationSec,
    decodingIncomplete,
    hasLargeDecodingGaps,
    extractionMethod,
    timestampPrecision,
    minIntervalMs,
    medianIntervalMs,
    maxIntervalMs,
    effectiveSampleRateHz,
    isVariableCadence,
  };
}

export function buildTimingComparison(
  tossPeak: DetectedEvent,
  legExtension: DetectedEvent,
  cadence: CadenceMetrics,
): TimingComparison {
  if (
    !tossPeak.detected ||
    tossPeak.timestampSec === null ||
    !legExtension.detected ||
    legExtension.timestampSec === null
  ) {
    return {
      available: false,
      provenance: 'unavailable',
      deltaMs: null,
      localResolutionMs: null,
      category: 'unavailable',
      headline: 'Timing order could not be established',
      neutralExplanation:
        'Both moments must be observed (or manually marked) to compare their order.',
    };
  }

  const provenance: TimingProvenance =
    tossPeak.origin === 'user_adjusted' && legExtension.origin === 'user_adjusted'
      ? 'manually_marked'
      : tossPeak.origin === 'user_adjusted' || legExtension.origin === 'user_adjusted'
        ? 'mixed'
        : 'estimated';

  const deltaMs = Math.round((legExtension.timestampSec - tossPeak.timestampSec) * 1000);
  const localResolutionMs = Math.round(
    Math.max(
      35,
      tossPeak.localSamplingGapMs ?? 0,
      legExtension.localSamplingGapMs ?? 0,
      cadence.medianIntervalMs ?? 33,
    ),
  );

  // If the separation is within local frame spacing / resolution, do not overclaim an order.
  // For manually marked comparisons where the user deliberately placed two frames apart, still
  // apply a modest 25 ms minimum floor for near-identical timestamps.
  const tooCloseThresholdMs =
    provenance === 'manually_marked' ? 25 : Math.max(40, Math.round(localResolutionMs * 1.15));

  const absDelta = Math.abs(deltaMs);
  const secText = (absDelta / 1000).toFixed(2);
  const approxPrefix = cadence.timestampPrecision === 'approximate_seek' ? 'about ' : '';

  if (absDelta <= tooCloseThresholdMs) {
    return {
      available: true,
      provenance,
      deltaMs,
      localResolutionMs,
      category: 'too_close_to_tell',
      headline: 'These moments are too close to tell which came first.',
      neutralExplanation:
        provenance === 'manually_marked'
          ? 'Your two manual markers sit almost on top of each other in this video.'
          : 'The estimated timestamps fall within the clip’s local frame spacing, so their exact order cannot be separated reliably from this recording.',
    };
  }

  if (deltaMs > 0) {
    return {
      available: true,
      provenance,
      deltaMs,
      localResolutionMs,
      category: 'leg_after_toss_peak',
      headline:
        provenance === 'manually_marked'
          ? `Your marked knees began to straighten ${secText}s after your marked tossing-hand peak.`
          : `Your knees began to straighten ${approxPrefix}${secText}s after your tossing hand peaked.`,
      neutralExplanation:
        provenance === 'manually_marked'
          ? `Based strictly on your manual markers (${tossPeak.timestampSec.toFixed(2)}s and ${legExtension.timestampSec.toFixed(2)}s), leg straightening followed the tossing-hand peak by ${absDelta} ms.`
          : `In this clip, the tossing wrist peaked around ${tossPeak.timestampSec.toFixed(2)}s and visible knee opening began around ${legExtension.timestampSec.toFixed(2)}s. This describes the observed sequence only—neither order is automatically right or wrong.`,
    };
  }

  return {
    available: true,
    provenance,
    deltaMs,
    localResolutionMs,
    category: 'leg_before_toss_peak',
    headline:
      provenance === 'manually_marked'
        ? `Your marked knees began to straighten ${secText}s before your marked tossing-hand peak.`
        : `Your knees began to straighten ${approxPrefix}${secText}s before your tossing hand peaked.`,
    neutralExplanation:
      provenance === 'manually_marked'
        ? `Based strictly on your manual markers (${legExtension.timestampSec.toFixed(2)}s and ${tossPeak.timestampSec.toFixed(2)}s), leg straightening preceded the tossing-hand peak by ${absDelta} ms.`
        : `In this clip, visible knee opening began around ${legExtension.timestampSec.toFixed(2)}s before the tossing wrist reached its highest visible point around ${tossPeak.timestampSec.toFixed(2)}s. Replay both moments to verify against your footage.`,
  };
}

interface WristPeakCandidate {
  frameIndex: number;
  timestampSec: number;
  elevation: number;
  prominence: number;
  riseBefore: number;
  descentAfter: number;
  isPlateauSupported: boolean;
}

/**
 * Principled tossing-wrist peak detector:
 * - Never bridges across occlusion gaps (> MAX_CONTINUOUS_GAP_SEC).
 * - Requires visible upward rise before the peak AND either visible descent afterward
 *   or a clearly supported deceleration plateau inside the same contiguous segment.
 * - Rejects monotonically descending clips, monotonically ascending clips, and peaks hidden
 *   inside visibility gaps.
 * - Flags ambiguity when two or more distinct plausible peaks exist in the selected clip.
 */
function detectTossingWristPeak(
  frames: ReadonlyArray<PoseFrameSample>,
  series: ReadonlyArray<SmoothedSeriesPoint>,
  dominantHand: DominantHand,
  cadence: CadenceMetrics,
  qualityIssues: QualityIssue[],
): DetectedEvent {
  const tossArm = getTossingArmIndices(dominantHand);
  const timestamps = frames.map((f) => f.timestampSec);
  const smoothedElev = series.map((s) => s.smoothedWristElevation);
  const segments = findContiguousSegments(timestamps, smoothedElev, MAX_CONTINUOUS_GAP_SEC);

  const totalValidSamples = segments.reduce((sum, seg) => sum + seg.indices.length, 0);

  if (totalValidSamples < 5) {
    if (cadence.hasLargeDecodingGaps && frames.length < 15 && totalValidSamples > 0) {
      const gapMs = Math.round(cadence.maxIntervalMs ?? 0);
      return {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: null,
        metricUnit: '% frame height',
        localSamplingGapMs: null,
        summary: 'This device skipped part of the video, so Replay 360 couldn’t verify the tossing hand.',
        reasonIfUnavailable:
          gapMs > 0
            ? `This device skipped part of the video (gaps up to ${gapMs} ms). Your clip may be fine—try analyzing again.`
            : 'This device skipped too many frames during analysis. Your clip may be fine—try analyzing again.',
        unavailableCode: 'device_skipped_frames',
      };
    }

    qualityIssues.push({
      code: 'tossing_wrist_unreliable',
      severity: 'error',
      title: 'Tossing hand wasn’t clearly visible',
      detail: `The ${tossArm.side} wrist was visible in only ${totalValidSamples} of ${frames.length} analyzed frames. Make sure the tossing arm stays unobstructed and inside the frame.`,
    });
    return {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '% frame height',
      localSamplingGapMs: null,
      summary: 'Couldn’t track the tossing hand clearly enough to find its peak.',
      reasonIfUnavailable: `Tossing wrist was visible in only ${totalValidSamples} frames.`,
      unavailableCode: 'insufficient_visibility',
    };
  }

  // Track global observed min/max across all valid samples to diagnose occlusion-edge & monotonic cases
  let globalMinElev = Infinity;
  let globalMaxElev = -Infinity;
  let globalMaxIdx = -1;
  let globalMaxSegIdx = -1;
  let globalMaxPosInSeg = -1;

  segments.forEach((seg, sIdx) => {
    seg.indices.forEach((idx, pos) => {
      const e = smoothedElev[idx]!;
      if (e < globalMinElev) globalMinElev = e;
      if (e > globalMaxElev) {
        globalMaxElev = e;
        globalMaxIdx = idx;
        globalMaxSegIdx = sIdx;
        globalMaxPosInSeg = pos;
      }
    });
  });

  const totalExcursion = globalMaxElev - globalMinElev;
  if (totalExcursion < MIN_WRIST_RISE_BEFORE_PEAK) {
    qualityIssues.push({
      code: 'minimal_wrist_rise',
      severity: 'warning',
      title: 'Very little upward tossing motion seen',
      detail: `The ${tossArm.side} wrist moved vertically by only ${(totalExcursion * 100).toFixed(1)}% of frame height. Double-check your racket hand and make sure the trim covers the toss.`,
    });
    return {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: Number((totalExcursion * 100).toFixed(1)),
      metricUnit: '% frame height',
      localSamplingGapMs: null,
      summary: 'Couldn’t find a clear upward toss motion for the selected tossing hand.',
      reasonIfUnavailable: `Total vertical wrist movement was only ${(totalExcursion * 100).toFixed(1)}% of frame height.`,
      unavailableCode: 'minimal_motion',
    };
  }

  // Detect whether the highest visible point sits immediately next to a long occlusion or decoding gap
  const globalSeg = segments[globalMaxSegIdx];
  const nearGapAfterGlobalMax =
    globalMaxSegIdx < segments.length - 1 &&
    timestamps[globalSeg.indices[globalSeg.indices.length - 1]] - timestamps[globalMaxIdx] <= 0.1;
  const nearGapBeforeGlobalMax =
    globalMaxSegIdx > 0 && timestamps[globalMaxIdx] - timestamps[globalSeg.indices[0]] <= 0.1;

  // Distinguish genuine wrist occlusion (frames WERE decoded inside the gap, with hidden wrist)
  // from a device decoding skip (consecutive decoded frames jumped across > 160 ms with 0 frames between them).
  let occludedPeakSuspected = false;
  let occludedGapWasDeviceSkip = false;
  let occludedGapRange: [number, number] | null = null;
  for (let s = 0; s < segments.length - 1; s++) {
    const leftSeg = segments[s].indices;
    const rightSeg = segments[s + 1].indices;
    const leftEndIdx = leftSeg[leftSeg.length - 1];
    const rightStartIdx = rightSeg[0];
    const gapSec = timestamps[rightStartIdx] - timestamps[leftEndIdx];
    if (gapSec < MAX_CONTINUOUS_GAP_SEC) continue;

    const leftLookbackIdx = leftSeg[Math.max(0, leftSeg.length - 4)];
    const rightLookaheadIdx = rightSeg[Math.min(rightSeg.length - 1, 3)];
    const leftElevEnd = smoothedElev[leftEndIdx]!;
    const leftElevBefore = smoothedElev[leftLookbackIdx]!;
    const rightElevStart = smoothedElev[rightStartIdx]!;
    const rightElevAfter = smoothedElev[rightLookaheadIdx]!;

    const risingIntoGap = leftElevEnd - leftElevBefore >= 0.025;
    const fallingOutOfGap = rightElevStart - rightElevAfter >= 0.025;
    const edgeNearHighest =
      Math.max(leftElevEnd, rightElevStart) >= globalMinElev + totalExcursion * 0.72;

    if ((risingIntoGap || fallingOutOfGap) && edgeNearHighest) {
      occludedPeakSuspected = true;
      // If rightStartIdx === leftEndIdx + 1, ZERO frames were decoded inside the gap -> device skipped frames!
      occludedGapWasDeviceSkip = rightStartIdx === leftEndIdx + 1 && gapSec * 1000 > 160;
      occludedGapRange = [timestamps[leftEndIdx], timestamps[rightStartIdx]];
      break;
    }
  }

  // Scan every contiguous segment for complete interior peaks (rise before + descent or supported plateau after)
  const rawCandidates: WristPeakCandidate[] = [];

  for (const seg of segments) {
    const idxs = seg.indices;
    if (idxs.length < 5) continue;

    for (let pos = 1; pos < idxs.length - 1; pos++) {
      const idx = idxs[pos];
      const t = timestamps[idx];
      const elev = smoothedElev[idx]!;

      // Must be a local maximum inside +/- 0.14s within this contiguous segment
      let isLocalMax = true;
      for (let q = pos - 1; q >= 0 && t - timestamps[idxs[q]] <= 0.14; q--) {
        if (smoothedElev[idxs[q]]! > elev + 1e-4) {
          isLocalMax = false;
          break;
        }
      }
      if (!isLocalMax) continue;
      for (let q = pos + 1; q < idxs.length && timestamps[idxs[q]] - t <= 0.14; q++) {
        if (smoothedElev[idxs[q]]! > elev + 1e-4) {
          isLocalMax = false;
          break;
        }
      }
      if (!isLocalMax) continue;

      // Require temporal span before & after inside the SAME contiguous segment
      const spanBeforeSec = t - timestamps[idxs[0]];
      const spanAfterSec = timestamps[idxs[idxs.length - 1]] - t;
      if (spanBeforeSec < MIN_PRE_PEAK_SPAN_SEC || spanAfterSec < MIN_POST_PEAK_SPAN_SEC) {
        continue;
      }

      // Measure rise before candidate (up to 0.9s back in same segment)
      let minBefore = elev;
      for (let q = pos - 1; q >= 0 && t - timestamps[idxs[q]] <= 0.9; q--) {
        minBefore = Math.min(minBefore, smoothedElev[idxs[q]]!);
      }
      const riseBefore = elev - minBefore;
      if (riseBefore < MIN_WRIST_RISE_BEFORE_PEAK) continue;

      // Measure descent after candidate (up to 0.7s forward in same segment)
      let minAfter = elev;
      let plateauSamples = 0;
      let plateauSpanSec = 0;
      for (let q = pos + 1; q < idxs.length && timestamps[idxs[q]] - t <= 0.7; q++) {
        const eAfter = smoothedElev[idxs[q]]!;
        minAfter = Math.min(minAfter, eAfter);
        if (Math.abs(elev - eAfter) <= PLATEAU_HEIGHT_TOLERANCE) {
          plateauSamples += 1;
          plateauSpanSec = timestamps[idxs[q]] - t;
        }
      }
      const descentAfter = elev - minAfter;
      const isPlateauSupported =
        plateauSamples >= 3 &&
        plateauSpanSec >= MIN_PLATEAU_DURATION_SEC &&
        (series[idx].wristVelocityPerSec ?? 0) <= 0.08;

      if (descentAfter < MIN_WRIST_DESCENT_AFTER_PEAK && !isPlateauSupported) {
        continue;
      }

      rawCandidates.push({
        frameIndex: idx,
        timestampSec: t,
        elevation: elev,
        prominence: Math.min(riseBefore, Math.max(descentAfter, isPlateauSupported ? 0.04 : 0)),
        riseBefore,
        descentAfter,
        isPlateauSupported,
      });
    }
  }

  // Merge candidates within MULTIPLE_PEAK_SEPARATION_SEC (keep highest in each cluster)
  const mergedCandidates: WristPeakCandidate[] = [];
  for (const cand of rawCandidates.sort((a, b) => b.elevation - a.elevation)) {
    const tooClose = mergedCandidates.some(
      (existing) => Math.abs(existing.timestampSec - cand.timestampSec) < MULTIPLE_PEAK_SEPARATION_SEC,
    );
    if (!tooClose) {
      mergedCandidates.push(cand);
    }
  }
  mergedCandidates.sort((a, b) => a.timestampSec - b.timestampSec);

  // If the highest visible region sits at an occlusion gap edge (and no clearly taller interior peak exists),
  // refuse to claim an edge point as the true peak.
  const bestCompleteElev = mergedCandidates.reduce((m, c) => Math.max(m, c.elevation), -Infinity);
  if (
    (occludedPeakSuspected || nearGapAfterGlobalMax || nearGapBeforeGlobalMax) &&
    globalMaxElev > bestCompleteElev + 0.01
  ) {
    const gapText = occludedGapRange
      ? `between ${occludedGapRange[0].toFixed(2)}s and ${occludedGapRange[1].toFixed(2)}s`
      : 'around the top of the toss';

    if (occludedGapWasDeviceSkip || (cadence.hasLargeDecodingGaps && !occludedPeakSuspected)) {
      const gapMs = occludedGapRange
        ? Math.round((occludedGapRange[1] - occludedGapRange[0]) * 1000)
        : Math.round(cadence.maxIntervalMs ?? 0);
      return {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: null,
        metricUnit: '% frame height',
        localSamplingGapMs: null,
        summary: `This device skipped part of the video ${gapText}, so Replay 360 couldn’t verify when the tossing hand peaked.`,
        reasonIfUnavailable: `This device skipped part of the video (${gapMs} ms gap ${gapText}). Your footage may be fine—try analyzing again instead of refilming.`,
        unavailableCode: 'device_skipped_frames',
      };
    }

    qualityIssues.push({
      code: 'peak_occluded_in_gap',
      severity: 'warning',
      title: 'Tossing hand disappeared near the likely peak',
      detail: `Tracking of the ${tossArm.side} wrist dropped out ${gapText}, so the true highest point may have occurred while hidden. Mark it manually if you can see it, or film from a clearer angle.`,
    });
    return {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '% frame height',
      localSamplingGapMs: null,
      summary: `Tossing hand wasn’t visible ${gapText}, so Replay 360 couldn’t verify when it peaked.`,
      reasonIfUnavailable: `Tossing wrist disappeared ${gapText}.`,
      unavailableCode: 'peak_occluded_in_gap',
    };
  }

  // If no complete peak was found, distinguish device-skipped sparse decoding from geometric clip reasons
  if (mergedCandidates.length === 0) {
    if (cadence.hasLargeDecodingGaps) {
      const gapMs = Math.round(cadence.maxIntervalMs ?? 0);
      return {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: null,
        metricUnit: '% frame height',
        localSamplingGapMs: null,
        summary: 'This device skipped part of the video, so Replay 360 couldn’t verify the tossing-hand peak.',
        reasonIfUnavailable: `This device skipped part of the video (gaps up to ${gapMs} ms across ${frames.length} decoded frames). Try analyzing again instead of refilming.`,
        unavailableCode: 'device_skipped_frames',
      };
    }

    const atVeryStart = globalMaxSegIdx === 0 && globalMaxPosInSeg <= 2;
    const atVeryEnd =
      globalMaxSegIdx === segments.length - 1 &&
      globalMaxPosInSeg >= globalSeg.indices.length - 3;

    if (atVeryStart) {
      qualityIssues.push({
        code: 'wrist_continuously_descending',
        severity: 'warning',
        title: 'Tossing hand was already moving downward',
        detail:
          'The tossing wrist was highest right at the start of the selected clip and moved downward from there. Adjust the start handle earlier so the upward toss is included.',
      });
      return {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: null,
        metricUnit: '% frame height',
        localSamplingGapMs: null,
        summary: 'Tossing hand was already dropping at the start of the clip—couldn’t verify the peak.',
        reasonIfUnavailable: 'Clip started after the wrist had already begun moving downward.',
        unavailableCode: 'wrist_continuously_descending',
      };
    }

    if (atVeryEnd) {
      qualityIssues.push({
        code: 'wrist_still_rising_at_end',
        severity: 'warning',
        title: 'Tossing hand was still rising at the end of the clip',
        detail:
          'The tossing wrist kept moving upward through the final frame of the selection, so a completed peak was not observed. Extend the end handle slightly later.',
      });
      return {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: null,
        metricUnit: '% frame height',
        localSamplingGapMs: null,
        summary: 'Tossing hand was still rising at the end of the clip—couldn’t verify a completed peak.',
        reasonIfUnavailable: 'Wrist continued rising through the final frame of the trim window.',
        unavailableCode: 'wrist_still_rising_at_end',
      };
    }

    qualityIssues.push({
      code: 'minimal_wrist_rise',
      severity: 'warning',
      title: 'No clear tossing-hand peak observed',
      detail:
        'Replay 360 did not see both an upward lift and a completed peak for the selected tossing hand inside this segment. Try trimming tightly around one serve.',
    });
    return {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '% frame height',
      localSamplingGapMs: null,
      summary: 'Couldn’t verify a complete tossing-hand peak in this segment.',
      reasonIfUnavailable: 'No complete rise-and-peak pattern was observed inside a continuous tracking segment.',
      unavailableCode: 'minimal_motion',
    };
  }

  // Ambiguity check: two or more distinct substantial peaks (practice arm raise, aborted toss, multiple serves)
  if (mergedCandidates.length >= 2) {
    const byProminence = [...mergedCandidates].sort((a, b) => b.riseBefore - a.riseBefore);
    const primary = byProminence[0];
    const strongSecondary = byProminence
      .slice(1)
      .filter((c) => c.riseBefore >= primary.riseBefore * MULTIPLE_PEAK_MIN_RATIO && c.riseBefore >= 0.08);

    if (strongSecondary.length > 0) {
      const allTimes = [primary, ...strongSecondary]
        .sort((a, b) => a.timestampSec - b.timestampSec)
        .map((c) => c.timestampSec);
      const formattedTimes = allTimes.map((t) => `${t.toFixed(2)}s`).join(', ');
      qualityIssues.push({
        code: 'ambiguous_multiple_peaks',
        severity: 'warning',
        title: 'More than one tossing motion detected',
        detail: `Replay 360 saw multiple upward tossing-hand peaks (${formattedTimes})—such as a practice raise, aborted toss, or two serves. Narrow the clip to a single serve so it measures the right one.`,
      });
      return {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: null,
        metricUnit: '% frame height',
        localSamplingGapMs: null,
        summary: `Multiple tossing peaks seen (${formattedTimes}). Narrow the clip to one serve.`,
        reasonIfUnavailable: `Ambiguous clip with ${allTimes.length} plausible peaks (${formattedTimes}).`,
        unavailableCode: 'ambiguous_multiple_peaks',
        candidateTimestampsSec: allTimes,
      };
    }
  }

  // Single clear winner (pick highest elevation among remaining candidates)
  const winner = [...mergedCandidates].sort((a, b) => b.elevation - a.elevation)[0];

  // Refine within +/- 1 frame inside the same valid neighborhood using raw elevation
  let refinedIdx = winner.frameIndex;
  let refinedRaw = series[winner.frameIndex].rawWristElevation ?? winner.elevation;
  for (const offset of [-1, 1]) {
    const cand = winner.frameIndex + offset;
    if (
      cand >= 0 &&
      cand < series.length &&
      series[cand].rawWristElevation !== null &&
      Math.abs(timestamps[cand] - timestamps[winner.frameIndex]) <= MAX_CONTINUOUS_GAP_SEC
    ) {
      if (series[cand].rawWristElevation! > refinedRaw) {
        refinedRaw = series[cand].rawWristElevation!;
        refinedIdx = cand;
      }
    }
  }

  const nearTopEdge = frames[refinedIdx].tossingWristNearTopEdge;
  const peakVis = frames[refinedIdx].tossingWristVisibility;
  const localGapMs = computeLocalSamplingGapMs(frames, refinedIdx);

  if (nearTopEdge) {
    qualityIssues.push({
      code: 'frame_edge_clipping',
      severity: 'warning',
      title: 'Tossing hand reached the top edge of the video',
      detail:
        'Your tossing wrist got within 3.5% of the top edge of the frame, so the true peak may have risen out of view. Leave extra headroom above your hand when filming.',
    });
  }

  let confidence: ConfidenceLevel = 'high';
  if (
    nearTopEdge ||
    peakVis < HIGH_LANDMARK_VISIBILITY ||
    winner.descentAfter < MIN_WRIST_DESCENT_AFTER_PEAK ||
    (localGapMs !== null && localGapMs > 60)
  ) {
    confidence = 'medium';
  }
  if (nearTopEdge && peakVis < 0.6) {
    confidence = 'low';
  }

  return {
    detected: true,
    timestampSec: frames[refinedIdx].timestampSec,
    frameIndex: refinedIdx,
    origin: 'auto',
    confidence,
    metricValue: Number((refinedRaw * 100).toFixed(1)),
    metricUnit: '% frame height',
    localSamplingGapMs: localGapMs,
    summary: `Estimated ${tossArm.side} wrist peak at ${frames[refinedIdx].timestampSec.toFixed(2)}s (wrist position only—not ball release or ball apex).`,
  };
}

interface SingleLegCandidate {
  leg: 'left' | 'right';
  troughIdx: number;
  onsetIdx: number;
  troughTimestampSec: number;
  onsetTimestampSec: number;
  minKneeAngleDeg: number;
  postMaxAngleDeg: number;
  extensionRangeDeg: number;
  meanVisibility: number;
  score: number;
}

/**
 * Evaluates ONE leg independently across its own contiguous valid segments.
 * Switching visibility between left and right legs can NEVER induce a false knee opening.
 */
function detectSingleLegExtension(
  leg: 'left' | 'right',
  frames: ReadonlyArray<PoseFrameSample>,
  smoothedAngles: ReadonlyArray<number | null>,
  velocities: ReadonlyArray<number | null>,
  tossPeak: DetectedEvent,
): {
  validFrameCount: number;
  bestCandidate: SingleLegCandidate | null;
  bestObservedRangeDeg: number;
  minAngleSeen: number | null;
  maxPostAngleSeen: number | null;
  bestTroughTimeSeen: number | null;
} {
  const timestamps = frames.map((f) => f.timestampSec);
  const segments = findContiguousSegments(timestamps, smoothedAngles, MAX_CONTINUOUS_GAP_SEC);
  const validFrameCount = segments.reduce((sum, seg) => sum + seg.indices.length, 0);

  if (validFrameCount < 5) {
    return {
      validFrameCount,
      bestCandidate: null,
      bestObservedRangeDeg: 0,
      minAngleSeen: null,
      maxPostAngleSeen: null,
      bestTroughTimeSeen: null,
    };
  }

  let bestObservedRangeDeg = 0;
  let minAngleSeen: number | null = null;
  let maxPostAngleSeen: number | null = null;
  let bestTroughTimeSeen: number | null = null;
  const candidates: SingleLegCandidate[] = [];

  for (const seg of segments) {
    const idxs = seg.indices;
    if (idxs.length < 5) continue;

    // Identify local knee-flexion troughs (minima) inside this contiguous segment
    for (let pos = 0; pos < idxs.length - MIN_SUSTAINED_OPENING_SAMPLES; pos++) {
      const troughIdx = idxs[pos];
      const troughAngle = smoothedAngles[troughIdx]!;
      const troughTime = timestamps[troughIdx];

      // Check local minimality within +/- 0.14s in this same segment
      let isLocalMin = true;
      for (let q = pos - 1; q >= 0 && troughTime - timestamps[idxs[q]] <= 0.14; q--) {
        if (smoothedAngles[idxs[q]]! < troughAngle - 0.25) {
          isLocalMin = false;
          break;
        }
      }
      if (!isLocalMin) continue;
      for (let q = pos + 1; q < idxs.length && timestamps[idxs[q]] - troughTime <= 0.14; q++) {
        if (smoothedAngles[idxs[q]]! < troughAngle - 0.25) {
          isLocalMin = false;
          break;
        }
      }
      if (!isLocalMin) continue;

      // Handle long trophy-position pause: advance exitPos to the last sample staying near troughAngle
      let exitPos = pos;
      for (let q = pos + 1; q < idxs.length; q++) {
        const dt = timestamps[idxs[q]] - troughTime;
        if (dt > 0.75) break;
        if (smoothedAngles[idxs[q]]! <= troughAngle + TROPHY_PAUSE_TOLERANCE_DEG) {
          exitPos = q;
        } else {
          break;
        }
      }
      const exitTime = timestamps[idxs[exitPos]];

      // Look ahead up to 0.95s in THIS SAME contiguous segment for subsequent sustained opening
      let postMax = troughAngle;
      for (let q = exitPos + 1; q < idxs.length; q++) {
        if (timestamps[idxs[q]] - exitTime > 0.95) break;
        postMax = Math.max(postMax, smoothedAngles[idxs[q]]!);
      }

      const extensionRange = postMax - troughAngle;
      if (extensionRange > bestObservedRangeDeg) {
        bestObservedRangeDeg = extensionRange;
        minAngleSeen = troughAngle;
        maxPostAngleSeen = postMax;
        bestTroughTimeSeen = troughTime;
      }

      if (extensionRange < MIN_KNEE_FLEXION_EXTENSION_DEG) continue;

      // Require sustained opening across >= MIN_SUSTAINED_OPENING_SAMPLES and >= MIN_SUSTAINED_OPENING_DURATION_SEC
      // on THIS SAME leg (eliminating single-sample spikes).
      let onsetPos: number | null = null;
      for (let q = exitPos + 1; q < idxs.length; q++) {
        if (timestamps[idxs[q]] - exitTime > 0.85) break;
        const idxQ = idxs[q];
        const angleQ = smoothedAngles[idxQ]!;
        const velQ = velocities[idxQ];

        const risenEnough = angleQ - troughAngle >= KNEE_EXTENSION_CONFIRM_RISE_DEG;
        const openingFast = velQ !== null && velQ >= KNEE_EXTENSION_VELOCITY_THRESHOLD;

        if (!risenEnough || !openingFast) continue;

        // Verify opening continues sustainably after q (not an isolated 1-frame spike)
        let sustainedCount = 1;
        let sustainedEndIdx = idxQ;
        let peakDuringRun = angleQ;
        for (let r = q + 1; r < idxs.length; r++) {
          const idxR = idxs[r];
          if (timestamps[idxR] - timestamps[idxQ] > 0.35) break;
          const angleR = smoothedAngles[idxR]!;
          const velR = velocities[idxR];
          if (angleR >= peakDuringRun - 1.0 && (velR === null || velR > 5)) {
            sustainedCount += 1;
            sustainedEndIdx = idxR;
            peakDuringRun = Math.max(peakDuringRun, angleR);
          } else {
            break;
          }
        }

        const sustainedDuration = timestamps[sustainedEndIdx] - timestamps[idxQ];
        const sustainedGain = peakDuringRun - troughAngle;

        if (
          sustainedCount >= MIN_SUSTAINED_OPENING_SAMPLES &&
          sustainedDuration >= MIN_SUSTAINED_OPENING_DURATION_SEC &&
          sustainedGain >= MIN_KNEE_FLEXION_EXTENSION_DEG * 0.7
        ) {
          // Walk back 1 sample to inflection edge if already opening upward
          let chosenPos = q;
          if (
            q - 1 > exitPos &&
            velocities[idxs[q - 1]] !== null &&
            velocities[idxs[q - 1]]! >= KNEE_EXTENSION_VELOCITY_THRESHOLD * 0.45
          ) {
            chosenPos = q - 1;
          }
          onsetPos = chosenPos;
          break;
        }
      }

      if (onsetPos === null) continue;

      const onsetIdx = idxs[onsetPos];
      const onsetTime = timestamps[onsetIdx];

      // Compute mean visibility across trough..onset for this specific leg
      let visSum = 0;
      let visCount = 0;
      for (let q = pos; q <= Math.min(idxs.length - 1, onsetPos + 2); q++) {
        const f = frames[idxs[q]];
        visSum += leg === 'left' ? f.leftKneeVisibility : f.rightKneeVisibility;
        visCount += 1;
      }
      const meanVisibility = visCount > 0 ? visSum / visCount : 0;

      // Score physiological alignment with serve window (avoids selecting a late landing knee bend)
      let windowScore = 0;
      let inServeWindow = true;
      if (tossPeak.detected && tossPeak.timestampSec !== null) {
        const relToToss = onsetTime - tossPeak.timestampSec;
        if (relToToss >= -0.65 && relToToss <= 1.15) {
          windowScore = 40 - Math.abs(relToToss - 0.25) * 12;
          inServeWindow = true;
        } else if (relToToss > 1.15) {
          // Post-serve landing / split-step rebound occurring > 1.15s after toss peak
          windowScore = -60;
          inServeWindow = false;
        } else {
          windowScore = -25;
          inServeWindow = false;
        }
      } else {
        // Without a toss peak, prefer earlier primary serve drive over late landing rebound
        const clipStart = timestamps[0];
        const clipSpan = Math.max(0.5, timestamps[timestamps.length - 1] - clipStart);
        const relPos = (onsetTime - clipStart) / clipSpan;
        windowScore = relPos <= 0.72 ? 15 : -10;
      }

      const depthBonus = Math.max(0, 175 - troughAngle) * 0.3;
      // Cap extensionRange contribution so an extreme landing tuck (e.g. 140° kick) cannot overwhelm
      // a normal 35–60° athletic serve leg drive.
      const cappedRangeScore = Math.min(extensionRange, 65);
      const score = cappedRangeScore + depthBonus + windowScore + meanVisibility * 10;

      candidates.push({
        leg,
        troughIdx,
        onsetIdx,
        troughTimestampSec: troughTime,
        onsetTimestampSec: onsetTime,
        minKneeAngleDeg: troughAngle,
        postMaxAngleDeg: postMax,
        extensionRangeDeg: extensionRange,
        meanVisibility,
        score: inServeWindow ? score + 100 : score,
      });
    }
  }

  if (candidates.length === 0) {
    return {
      validFrameCount,
      bestCandidate: null,
      bestObservedRangeDeg,
      minAngleSeen,
      maxPostAngleSeen,
      bestTroughTimeSeen,
    };
  }

  // Deduplicate candidates close in time, keeping the highest-scoring serve-drive candidate
  candidates.sort((a, b) => b.score - a.score);
  return {
    validFrameCount,
    bestCandidate: candidates[0],
    bestObservedRangeDeg,
    minAngleSeen,
    maxPostAngleSeen,
    bestTroughTimeSeen,
  };
}

function detectLegExtensionIndependent(
  frames: ReadonlyArray<PoseFrameSample>,
  series: ReadonlyArray<SmoothedSeriesPoint>,
  tossPeak: DetectedEvent,
  cadence: CadenceMetrics,
  qualityIssues: QualityIssue[],
): {
  event: DetectedEvent;
  legUsed: LegEvidenceSource;
  summary: ServeTimingAnalysis['kneeFlexionSummary'];
} {
  const leftRes = detectSingleLegExtension(
    'left',
    frames,
    series.map((s) => s.smoothedLeftKneeAngleDeg),
    series.map((s) => s.leftKneeVelocityDegPerSec),
    tossPeak,
  );
  const rightRes = detectSingleLegExtension(
    'right',
    frames,
    series.map((s) => s.smoothedRightKneeAngleDeg),
    series.map((s) => s.rightKneeVelocityDegPerSec),
    tossPeak,
  );

  const maxValidFrames = Math.max(leftRes.validFrameCount, rightRes.validFrameCount);

  if (maxValidFrames < 5) {
    if (cadence.hasLargeDecodingGaps && frames.length < 15 && maxValidFrames > 0) {
      const gapMs = Math.round(cadence.maxIntervalMs ?? 0);
      return {
        event: {
          detected: false,
          timestampSec: null,
          frameIndex: null,
          origin: 'auto',
          confidence: 'unavailable',
          metricValue: null,
          metricUnit: '° knee angle',
          localSamplingGapMs: null,
          summary: 'This device skipped part of the video, so Replay 360 couldn’t verify knee straightening.',
          reasonIfUnavailable: `This device skipped part of the video (gaps up to ${gapMs} ms). Your footage may be fine—try analyzing again.`,
          unavailableCode: 'device_skipped_frames',
        },
        legUsed: 'none',
        summary: {
          minKneeAngleDeg: null,
          maxKneeAngleDegAfterTrough: null,
          extensionRangeDeg: null,
          troughTimestampSec: null,
          legUsed: 'none',
        },
      };
    }

    qualityIssues.push({
      code: 'lower_body_unreliable',
      severity: 'error',
      title: 'Legs weren’t clearly visible',
      detail: `Neither hip–knee–ankle chain stayed clearly visible long enough (${maxValidFrames} of ${frames.length} frames). Keep your shoes, knees, and hips inside the frame.`,
    });
    return {
      event: {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: null,
        metricUnit: '° knee angle',
        localSamplingGapMs: null,
        summary: 'Couldn’t track your knees and ankles clearly enough to detect leg straightening.',
        reasonIfUnavailable: `Only ${maxValidFrames} frames had continuous single-leg visibility.`,
        unavailableCode: 'insufficient_visibility',
      },
      legUsed: 'none',
      summary: {
        minKneeAngleDeg: null,
        maxKneeAngleDegAfterTrough: null,
        extensionRangeDeg: null,
        troughTimestampSec: null,
        legUsed: 'none',
      },
    };
  }

  const leftCand = leftRes.bestCandidate;
  const rightCand = rightRes.bestCandidate;

  if (!leftCand && !rightCand) {
    const bestRange = Math.max(leftRes.bestObservedRangeDeg, rightRes.bestObservedRangeDeg);
    const bestSide = leftRes.bestObservedRangeDeg >= rightRes.bestObservedRangeDeg ? leftRes : rightRes;

    if (cadence.hasLargeDecodingGaps) {
      const gapMs = Math.round(cadence.maxIntervalMs ?? 0);
      return {
        event: {
          detected: false,
          timestampSec: null,
          frameIndex: null,
          origin: 'auto',
          confidence: 'unavailable',
          metricValue: bestSide.minAngleSeen !== null ? Number(bestSide.minAngleSeen.toFixed(1)) : null,
          metricUnit: '° knee angle',
          localSamplingGapMs: null,
          summary: 'This device skipped part of the video, so Replay 360 couldn’t verify knee straightening.',
          reasonIfUnavailable: `This device skipped part of the video (gaps up to ${gapMs} ms across ${frames.length} decoded frames). Try analyzing again instead of refilming.`,
          unavailableCode: 'device_skipped_frames',
        },
        legUsed: 'none',
        summary: {
          minKneeAngleDeg: bestSide.minAngleSeen !== null ? Number(bestSide.minAngleSeen.toFixed(1)) : null,
          maxKneeAngleDegAfterTrough:
            bestSide.maxPostAngleSeen !== null ? Number(bestSide.maxPostAngleSeen.toFixed(1)) : null,
          extensionRangeDeg: bestRange > 0 ? Number(bestRange.toFixed(1)) : null,
          troughTimestampSec: bestSide.bestTroughTimeSeen,
          legUsed: 'none',
        },
      };
    }

    qualityIssues.push({
      code: 'minimal_knee_flexion',
      severity: 'warning',
      title: 'No sustained knee straightening detected',
      detail:
        bestRange > 0
          ? `The largest continuous single-leg knee opening seen was ${bestRange.toFixed(0)}° (requires at least ${MIN_KNEE_FLEXION_EXTENSION_DEG}° of sustained opening on the same visible leg).`
          : 'No continuous knee-bend-to-opening transition was visible on either leg. A side-view angle helps make knee bend easier to see.',
    });

    return {
      event: {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: bestSide.minAngleSeen !== null ? Number(bestSide.minAngleSeen.toFixed(1)) : null,
        metricUnit: '° knee angle',
        localSamplingGapMs: null,
        summary: 'Couldn’t verify a clear knee-straightening start on either leg.',
        reasonIfUnavailable:
          bestRange > 0
            ? `Continuous single-leg knee opening was only ${bestRange.toFixed(1)}°.`
            : 'No sustained knee opening observed on a consistently visible leg.',
        unavailableCode: 'minimal_motion',
      },
      legUsed: 'none',
      summary: {
        minKneeAngleDeg: bestSide.minAngleSeen !== null ? Number(bestSide.minAngleSeen.toFixed(1)) : null,
        maxKneeAngleDegAfterTrough:
          bestSide.maxPostAngleSeen !== null ? Number(bestSide.maxPostAngleSeen.toFixed(1)) : null,
        extensionRangeDeg: bestRange > 0 ? Number(bestRange.toFixed(1)) : null,
        troughTimestampSec: bestSide.bestTroughTimeSeen,
        legUsed: 'none',
      },
    };
  }

  let chosenIdx: number;
  let chosenTimestampSec: number;
  let chosenAngleDeg: number;
  let chosenMinAngle: number;
  let chosenPostMax: number;
  let chosenRange: number;
  let chosenTroughTime: number;
  let chosenVis: number;
  let legUsed: LegEvidenceSource;

  if (leftCand && rightCand && Math.abs(leftCand.onsetTimestampSec - rightCand.onsetTimestampSec) <= DUAL_LEG_AGREEMENT_SEC) {
    // Both legs independently detected consistent sustained opening — combine weighted by visibility
    const wL = Math.max(0.1, leftCand.meanVisibility);
    const wR = Math.max(0.1, rightCand.meanVisibility);
    const combinedTime = (leftCand.onsetTimestampSec * wL + rightCand.onsetTimestampSec * wR) / (wL + wR);
    chosenIdx = findNearestFrameIndex(frames, combinedTime) ?? leftCand.onsetIdx;
    chosenTimestampSec = frames[chosenIdx].timestampSec;
    const fAt = frames[chosenIdx];
    chosenAngleDeg =
      fAt.compositeKneeAngleDeg ??
      (leftCand.minKneeAngleDeg + rightCand.minKneeAngleDeg) * 0.5;
    chosenMinAngle = Math.min(leftCand.minKneeAngleDeg, rightCand.minKneeAngleDeg);
    chosenPostMax = Math.max(leftCand.postMaxAngleDeg, rightCand.postMaxAngleDeg);
    chosenRange = (leftCand.extensionRangeDeg * wL + rightCand.extensionRangeDeg * wR) / (wL + wR);
    chosenTroughTime = (leftCand.troughTimestampSec * wL + rightCand.troughTimestampSec * wR) / (wL + wR);
    chosenVis = (leftCand.meanVisibility + rightCand.meanVisibility) * 0.5;
    legUsed = 'both';
  } else {
    // Use the single consistently tracked leg with the stronger verified signal
    const winner =
      leftCand && rightCand
        ? leftCand.score >= rightCand.score
          ? leftCand
          : rightCand
        : (leftCand ?? rightCand)!;
    chosenIdx = winner.onsetIdx;
    chosenTimestampSec = winner.onsetTimestampSec;
    const seriesAt = series[chosenIdx];
    chosenAngleDeg =
      (winner.leg === 'left'
        ? seriesAt.smoothedLeftKneeAngleDeg
        : seriesAt.smoothedRightKneeAngleDeg) ?? winner.minKneeAngleDeg;
    chosenMinAngle = winner.minKneeAngleDeg;
    chosenPostMax = winner.postMaxAngleDeg;
    chosenRange = winner.extensionRangeDeg;
    chosenTroughTime = winner.troughTimestampSec;
    chosenVis = winner.meanVisibility;
    legUsed = winner.leg;
  }

  const localGapMs = computeLocalSamplingGapMs(frames, chosenIdx);
  let confidence: ConfidenceLevel = 'high';
  if (
    chosenRange < 18 ||
    chosenVis < HIGH_LANDMARK_VISIBILITY ||
    (localGapMs !== null && localGapMs > 60)
  ) {
    confidence = 'medium';
  }
  if (chosenRange < 13 || chosenVis < 0.55) {
    confidence = 'low';
  }

  const legLabel =
    legUsed === 'both'
      ? 'both knees'
      : legUsed === 'left'
        ? 'left knee (consistently visible)'
        : 'right knee (consistently visible)';

  return {
    event: {
      detected: true,
      timestampSec: chosenTimestampSec,
      frameIndex: chosenIdx,
      origin: 'auto',
      confidence,
      metricValue: Number(chosenAngleDeg.toFixed(1)),
      metricUnit: '° knee angle',
      localSamplingGapMs: localGapMs,
      summary: `Estimated start of knee straightening at ${chosenTimestampSec.toFixed(2)}s based on ${legLabel} (opening ~${chosenRange.toFixed(0)}° from a ${chosenMinAngle.toFixed(0)}° bend).`,
    },
    legUsed,
    summary: {
      minKneeAngleDeg: Number(chosenMinAngle.toFixed(1)),
      maxKneeAngleDegAfterTrough: Number(chosenPostMax.toFixed(1)),
      extensionRangeDeg: Number(chosenRange.toFixed(1)),
      troughTimestampSec: chosenTroughTime,
      legUsed,
    },
  };
}

/**
 * Pure, deterministic Milestone 1.5 serve-timing analyzer.
 * Uses gap-breaking smoothing, spike suppression, complete wrist-peak morphology,
 * independent per-leg knee tracking, and strict provenance separation.
 */
export function analyzeServeTiming(input: ServeTimingDetectorInput): ServeTimingAnalysis {
  const {
    observations,
    dominantHand,
    aspectRatio,
    trimWindow,
    delegateUsed,
    modelName,
    extractionMeta,
  } = input;
  const tossArm = getTossingArmIndices(dominantHand);
  const frames = buildPoseFrameSamples(observations, dominantHand, aspectRatio);
  const cadence = computeCadenceMetrics(frames, trimWindow, extractionMeta);
  const qualityIssues: QualityIssue[] = [];

  const timestamps = frames.map((f) => f.timestampSec);

  // 1. Tossing wrist series (median spike suppression + gap-breaking Gaussian)
  const rawWrist = frames.map((f) => f.tossingWristElevation);
  const despikedWrist = medianPreFilterSeries(timestamps, rawWrist, MAX_CONTINUOUS_GAP_SEC);
  const smoothedWrist = smoothTimeSeriesGaussian(
    frames.map((f, i) => ({
      timestampSec: f.timestampSec,
      value: despikedWrist[i],
      weight: f.tossingWristVisibility,
    })),
    0.036,
    0.11,
    MAX_CONTINUOUS_GAP_SEC,
  );
  const wristVel = computeTimeDerivative(timestamps, smoothedWrist, MAX_CONTINUOUS_GAP_SEC);

  // 2. Independent LEFT knee series
  const rawLeftKnee = frames.map((f) => f.leftKneeAngleDeg);
  const despikedLeftKnee = medianPreFilterSeries(timestamps, rawLeftKnee, MAX_CONTINUOUS_GAP_SEC);
  const smoothedLeftKnee = smoothTimeSeriesGaussian(
    frames.map((f, i) => ({
      timestampSec: f.timestampSec,
      value: despikedLeftKnee[i],
      weight: f.leftKneeVisibility,
    })),
    0.04,
    0.12,
    MAX_CONTINUOUS_GAP_SEC,
  );
  const leftKneeVel = computeTimeDerivative(timestamps, smoothedLeftKnee, MAX_CONTINUOUS_GAP_SEC);

  // 3. Independent RIGHT knee series
  const rawRightKnee = frames.map((f) => f.rightKneeAngleDeg);
  const despikedRightKnee = medianPreFilterSeries(timestamps, rawRightKnee, MAX_CONTINUOUS_GAP_SEC);
  const smoothedRightKnee = smoothTimeSeriesGaussian(
    frames.map((f, i) => ({
      timestampSec: f.timestampSec,
      value: despikedRightKnee[i],
      weight: f.rightKneeVisibility,
    })),
    0.04,
    0.12,
    MAX_CONTINUOUS_GAP_SEC,
  );
  const rightKneeVel = computeTimeDerivative(timestamps, smoothedRightKnee, MAX_CONTINUOUS_GAP_SEC);

  // 4. Hip elevation series
  const rawHipElevation = frames.map((f) => (f.hipMidY !== null ? 1 - f.hipMidY : null));
  const smoothedHip = smoothTimeSeriesGaussian(
    frames.map((f, idx) => ({
      timestampSec: f.timestampSec,
      value: rawHipElevation[idx],
      weight: f.lowerBodyVisibility || 0.5,
    })),
    0.042,
    0.12,
    MAX_CONTINUOUS_GAP_SEC,
  );

  // Build preliminary series (active display knee curve assigned after leg selection)
  const series: SmoothedSeriesPoint[] = frames.map((f, i) => ({
    frameIndex: f.frameIndex,
    timestampSec: f.timestampSec,
    rawWristElevation: f.tossingWristElevation,
    smoothedWristElevation: smoothedWrist[i],
    wristVelocityPerSec: wristVel[i],
    rawLeftKneeAngleDeg: f.leftKneeAngleDeg,
    smoothedLeftKneeAngleDeg: smoothedLeftKnee[i],
    leftKneeVelocityDegPerSec: leftKneeVel[i],
    rawRightKneeAngleDeg: f.rightKneeAngleDeg,
    smoothedRightKneeAngleDeg: smoothedRightKnee[i],
    rightKneeVelocityDegPerSec: rightKneeVel[i],
    rawKneeAngleDeg: f.compositeKneeAngleDeg,
    smoothedKneeAngleDeg:
      smoothedLeftKnee[i] !== null && smoothedRightKnee[i] !== null
        ? (smoothedLeftKnee[i]! + smoothedRightKnee[i]!) * 0.5
        : smoothedLeftKnee[i] ?? smoothedRightKnee[i],
    kneeAngularVelocityDegPerSec:
      leftKneeVel[i] !== null && rightKneeVel[i] !== null
        ? (leftKneeVel[i]! + rightKneeVel[i]!) * 0.5
        : leftKneeVel[i] ?? rightKneeVel[i],
    hipElevation: rawHipElevation[i],
    smoothedHipElevation: smoothedHip[i],
  }));

  if (cadence.hasLargeDecodingGaps) {
    const maxGapLabel =
      cadence.maxIntervalMs !== null ? `up to ${Math.round(cadence.maxIntervalMs)} ms` : 'significant';
    qualityIssues.push({
      code: 'device_skipped_frames',
      severity: 'warning',
      title: 'This device skipped part of the video',
      detail: `Frame decoding left gaps (${maxGapLabel}) across ${cadence.uniqueDecodedFrameCount} analyzed frames. Your footage may be completely fine—try analyzing again or closing heavy browser tabs instead of refilming.`,
    });
  }

  if (cadence.decodingIncomplete) {
    qualityIssues.push({
      code: 'decoding_incomplete',
      severity: 'warning',
      title: 'Part of this clip could not be decoded',
      detail: `Only ${cadence.analyzedDurationSec.toFixed(2)}s of your ${cadence.expectedTrimDurationSec.toFixed(2)}s selection decoded into unique frames. Try trimming slightly or exporting a standard MP4 clip.`,
    });
  }

  if (cadence.timestampPrecision === 'approximate_seek') {
    qualityIssues.push({
      code: 'approximate_timestamps',
      severity: 'info',
      title: 'Approximate frame timestamps used',
      detail:
        'This browser could not report exact presentation media times during decoding, so timestamps reflect seek-deduplicated video positions rather than exact source-frame PTS.',
    });
  }

  if (cadence.analyzedDurationSec < 0.5) {
    qualityIssues.push({
      code: 'short_clip',
      severity: 'warning',
      title: 'Very short clip selected',
      detail: `Only ${cadence.analyzedDurationSec.toFixed(2)}s of unique video frames were analyzed. Include both the toss lift and leg drive inside your selection.`,
    });
  }

  if (cadence.effectiveSampleRateHz !== null && cadence.effectiveSampleRateHz < 12) {
    qualityIssues.push({
      code: 'low_sample_rate',
      severity: 'warning',
      title: 'Low frame rate detected',
      detail: `Only ${cadence.effectiveSampleRateHz.toFixed(1)} unique frames per second were available (~${cadence.medianIntervalMs?.toFixed(0)} ms between frames), which limits timing precision.`,
    });
  }

  if (cadence.isVariableCadence) {
    qualityIssues.push({
      code: 'variable_cadence',
      severity: 'info',
      title: 'Variable frame spacing detected',
      detail: `Unique frame spacing ranged from ${cadence.minIntervalMs?.toFixed(0)} ms to ${cadence.maxIntervalMs?.toFixed(0)} ms. Calculations use actual observed timestamps rather than a fixed FPS assumption.`,
    });
  }

  const baseLimitations = [
    'Measures the highest visible position of your tossing wrist—not when the ball leaves your hand, the ball’s highest point in the air, or racket contact.',
    'Single-camera 2D angles depend on camera position; a clear side view keeps knee bend and vertical wrist travel accurate.',
    'Frame spacing sets a lower bound on timing precision, not a validated accuracy guarantee. Replay the video visually to verify both moments.',
    'This describes the observed sequence in this clip only—no single timing order is automatically ideal for every player.',
  ];

  // Gate 1: Device skipped almost the entire video even though a player WAS visible in the few frames decoded
  const deviceSkippedAlmostAllFrames =
    cadence.hasLargeDecodingGaps &&
    cadence.uniqueDecodedFrameCount < MIN_VALID_POSE_FRAMES &&
    cadence.poseDetectedFrameCount > 0;

  if (deviceSkippedAlmostAllFrames) {
    const skippedToss: DetectedEvent = {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '% frame height',
      localSamplingGapMs: null,
      summary: 'This device skipped part of the video, so Replay 360 couldn’t verify the tossing hand.',
      reasonIfUnavailable: `Only ${cadence.uniqueDecodedFrameCount} frames were decoded. Your footage may be fine—try analyzing again instead of refilming.`,
      unavailableCode: 'device_skipped_frames',
    };
    const skippedLeg: DetectedEvent = {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '° knee angle',
      localSamplingGapMs: null,
      summary: 'This device skipped part of the video, so Replay 360 couldn’t verify knee straightening.',
      reasonIfUnavailable: `Only ${cadence.uniqueDecodedFrameCount} frames were decoded. Your footage may be fine—try analyzing again instead of refilming.`,
      unavailableCode: 'device_skipped_frames',
    };
    const unavailableTiming = buildTimingComparison(skippedToss, skippedLeg, cadence);
    return {
      analysisId: createId(),
      createdAtIso: new Date().toISOString(),
      status: 'insufficient_data',
      dominantHand,
      tossingSide: tossArm.side,
      legEvidenceSource: 'none',
      trimWindow,
      delegateUsed,
      modelName,
      cadence,
      frames,
      series,
      autoTossWristPeak: skippedToss,
      autoLegExtensionOnset: skippedLeg,
      autoTiming: unavailableTiming,
      tossWristPeak: skippedToss,
      legExtensionOnset: skippedLeg,
      timing: unavailableTiming,
      kneeFlexionSummary: {
        minKneeAngleDeg: null,
        maxKneeAngleDegAfterTrough: null,
        extensionRangeDeg: null,
        troughTimestampSec: null,
        legUsed: 'none',
      },
      qualityIssues,
      limitations: baseLimitations,
    };
  }

  // Gate 2: No athlete reliably detected
  if (
    cadence.poseDetectedFrameCount < MIN_VALID_POSE_FRAMES ||
    cadence.poseDetectionRate < MIN_POSE_DETECTION_RATE
  ) {
    qualityIssues.unshift({
      code: 'no_person_detected',
      severity: 'error',
      title: 'We couldn’t see a player clearly enough',
      detail: `Body landmarks appeared in only ${cadence.poseDetectedFrameCount} of ${cadence.uniqueDecodedFrameCount} unique frames. Make sure one player is well-lit and fully visible from head to shoes.`,
    });

    const unavailableToss: DetectedEvent = {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '% frame height',
      localSamplingGapMs: null,
      summary: 'Couldn’t see a player clearly enough to locate the tossing hand.',
      reasonIfUnavailable: 'No athlete pose detected across the clip.',
      unavailableCode: 'no_person',
    };
    const unavailableLeg: DetectedEvent = {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '° knee angle',
      localSamplingGapMs: null,
      summary: 'Couldn’t see a player clearly enough to locate leg straightening.',
      reasonIfUnavailable: 'No athlete pose detected across the clip.',
      unavailableCode: 'no_person',
    };
    const unavailableTiming = buildTimingComparison(unavailableToss, unavailableLeg, cadence);

    return {
      analysisId: createId(),
      createdAtIso: new Date().toISOString(),
      status: 'insufficient_data',
      dominantHand,
      tossingSide: tossArm.side,
      legEvidenceSource: 'none',
      trimWindow,
      delegateUsed,
      modelName,
      cadence,
      frames,
      series,
      autoTossWristPeak: unavailableToss,
      autoLegExtensionOnset: unavailableLeg,
      autoTiming: unavailableTiming,
      tossWristPeak: unavailableToss,
      legExtensionOnset: unavailableLeg,
      timing: unavailableTiming,
      kneeFlexionSummary: {
        minKneeAngleDeg: null,
        maxKneeAngleDegAfterTrough: null,
        extensionRangeDeg: null,
        troughTimestampSec: null,
        legUsed: 'none',
      },
      qualityIssues,
      limitations: baseLimitations,
    };
  }

  if (cadence.poseDetectionRate < 0.75) {
    qualityIssues.push({
      code: 'sparse_pose_detection',
      severity: 'warning',
      title: 'Intermittent player tracking',
      detail: `The player was tracked in ${Math.round(cadence.poseDetectionRate * 100)}% of unique frames. Motion blur, backlighting, or background movement may affect accuracy.`,
    });
  }

  const tossWristPeak = detectTossingWristPeak(frames, series, dominantHand, cadence, qualityIssues);
  const {
    event: legExtensionOnset,
    legUsed,
    summary: kneeFlexionSummary,
  } = detectLegExtensionIndependent(frames, series, tossWristPeak, cadence, qualityIssues);

  // Align the plotted primary knee series with the leg that actually produced the measurement
  // so charts never visually splice a bent left leg into a straight right leg!
  if (legUsed === 'left') {
    for (let i = 0; i < series.length; i++) {
      series[i].rawKneeAngleDeg = series[i].rawLeftKneeAngleDeg;
      series[i].smoothedKneeAngleDeg = series[i].smoothedLeftKneeAngleDeg;
      series[i].kneeAngularVelocityDegPerSec = series[i].leftKneeVelocityDegPerSec;
    }
  } else if (legUsed === 'right') {
    for (let i = 0; i < series.length; i++) {
      series[i].rawKneeAngleDeg = series[i].rawRightKneeAngleDeg;
      series[i].smoothedKneeAngleDeg = series[i].smoothedRightKneeAngleDeg;
      series[i].kneeAngularVelocityDegPerSec = series[i].rightKneeVelocityDegPerSec;
    }
  }

  const timing = buildTimingComparison(tossWristPeak, legExtensionOnset, cadence);

  // Incomplete decoding prevents claiming a complete automatic analysis if either event is uncertain
  const status: ServeTimingAnalysis['status'] =
    tossWristPeak.detected && legExtensionOnset.detected && !cadence.decodingIncomplete
      ? 'complete'
      : tossWristPeak.detected || legExtensionOnset.detected
        ? 'partial'
        : 'insufficient_data';

  return {
    analysisId: createId(),
    createdAtIso: new Date().toISOString(),
    status,
    dominantHand,
    tossingSide: tossArm.side,
    legEvidenceSource: legUsed,
    trimWindow,
    delegateUsed,
    modelName,
    cadence,
    frames,
    series,
    autoTossWristPeak: tossWristPeak,
    autoLegExtensionOnset: legExtensionOnset,
    autoTiming: timing,
    tossWristPeak,
    legExtensionOnset,
    timing,
    kneeFlexionSummary,
    qualityIssues,
    limitations: baseLimitations,
  };
}

/**
 * Finds the nearest analyzed frame index for a given playback timestamp.
 */
export function findNearestFrameIndex(
  frames: ReadonlyArray<PoseFrameSample>,
  timestampSec: number,
): number | null {
  if (frames.length === 0) return null;
  let bestIdx = 0;
  let bestDiff = Math.abs(frames[0].timestampSec - timestampSec);
  for (let i = 1; i < frames.length; i++) {
    const diff = Math.abs(frames[i].timestampSec - timestampSec);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Applies a manual user marker (or resets back to the exact original automatic event).
 *
 * CRITICAL HONESTY INVARIANTS:
 * 1. NEVER upgrades automatic `status`, `autoTossWristPeak`, `autoLegExtensionOnset`, or `qualityIssues`.
 * 2. NEVER labels a manual marker as `confidence: 'high'` automatic detection — uses `confidence: 'manual'`.
 * 3. Preserves a separate manual/mixed `timing` comparison clearly marked with `provenance`.
 * 4. Resetting both markers restores the exact original automatic state.
 */
export function applyUserEventOverride(
  analysis: ServeTimingAnalysis,
  target: 'toss_peak' | 'leg_extension',
  newTimestampSec: number | null,
  thumbnailDataUrl?: string | null,
): ServeTimingAnalysis {
  const nearestIdx =
    newTimestampSec !== null ? findNearestFrameIndex(analysis.frames, newTimestampSec) : null;

  let nextToss = analysis.tossWristPeak;
  let nextLeg = analysis.legExtensionOnset;

  if (target === 'toss_peak') {
    if (newTimestampSec === null) {
      nextToss = analysis.autoTossWristPeak;
    } else {
      const nearestFrame = nearestIdx !== null ? analysis.frames[nearestIdx] : null;
      const metric =
        nearestFrame?.tossingWristElevation !== null &&
        nearestFrame?.tossingWristElevation !== undefined
          ? Number((nearestFrame.tossingWristElevation * 100).toFixed(1))
          : null;
      nextToss = {
        detected: true,
        timestampSec: newTimestampSec,
        frameIndex: nearestIdx,
        origin: 'user_adjusted',
        confidence: 'manual',
        metricValue: metric,
        metricUnit: '% frame height',
        localSamplingGapMs: computeLocalSamplingGapMs(analysis.frames, nearestIdx),
        thumbnailDataUrl: thumbnailDataUrl ?? null,
        summary: `Manually marked by you at ${newTimestampSec.toFixed(2)}s.`,
      };
    }
  } else {
    if (newTimestampSec === null) {
      nextLeg = analysis.autoLegExtensionOnset;
    } else {
      const nearestFrame = nearestIdx !== null ? analysis.frames[nearestIdx] : null;
      const metric =
        nearestFrame?.compositeKneeAngleDeg !== null &&
        nearestFrame?.compositeKneeAngleDeg !== undefined
          ? Number(nearestFrame.compositeKneeAngleDeg.toFixed(1))
          : null;
      nextLeg = {
        detected: true,
        timestampSec: newTimestampSec,
        frameIndex: nearestIdx,
        origin: 'user_adjusted',
        confidence: 'manual',
        metricValue: metric,
        metricUnit: '° knee angle',
        localSamplingGapMs: computeLocalSamplingGapMs(analysis.frames, nearestIdx),
        thumbnailDataUrl: thumbnailDataUrl ?? null,
        summary: `Manually marked by you at ${newTimestampSec.toFixed(2)}s.`,
      };
    }
  }

  const bothBackToAuto =
    nextToss === analysis.autoTossWristPeak && nextLeg === analysis.autoLegExtensionOnset;

  const timing = bothBackToAuto
    ? analysis.autoTiming
    : buildTimingComparison(nextToss, nextLeg, analysis.cadence);

  return {
    ...analysis,
    // Automatic `status` and `qualityIssues` are NEVER modified by user markers
    tossWristPeak: nextToss,
    legExtensionOnset: nextLeg,
    timing,
  };
}

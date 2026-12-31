import {
  computeMedian,
  computeTimeDerivative,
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
  PoseFrameSample,
  PoseLandmark,
  QualityIssue,
  ServeTimingAnalysis,
  SmoothedSeriesPoint,
  TimingComparison,
  TrimWindow,
} from '../types/analysis';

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
}

const MIN_VALID_POSE_FRAMES = 5;
const MIN_POSE_DETECTION_RATE = 0.25;
const MIN_WRIST_RISE_EXCURSION = 0.08; // Minimum vertical image elevation rise (8% of frame height)
const MIN_KNEE_FLEXION_EXTENSION_DEG = 10; // Minimum visible leg extension range after trough
const KNEE_EXTENSION_VELOCITY_THRESHOLD = 22; // deg/s sustained upward knee opening
const KNEE_EXTENSION_CONFIRM_RISE_DEG = 2.5; // deg rise from trough confirming real extension

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `r360_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Extracts structured per-frame biomechanical features from raw MediaPipe landmarks.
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
        rightKneeAngleDeg: null,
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

    let compositeKneeAngleDeg: number | null = null;
    let lowerBodyVisibility = 0;

    if (leftKneeAngleDeg !== null && rightKneeAngleDeg !== null) {
      const leftVis = Math.min(leftHip!.visibility, leftKnee!.visibility, leftAnkle!.visibility);
      const rightVis = Math.min(
        rightHip!.visibility,
        rightKnee!.visibility,
        rightAnkle!.visibility,
      );
      const weightSum = leftVis + rightVis;
      compositeKneeAngleDeg =
        weightSum > 0
          ? (leftKneeAngleDeg * leftVis + rightKneeAngleDeg * rightVis) / weightSum
          : (leftKneeAngleDeg + rightKneeAngleDeg) * 0.5;
      lowerBodyVisibility = (leftVis + rightVis) * 0.5;
    } else if (leftKneeAngleDeg !== null) {
      compositeKneeAngleDeg = leftKneeAngleDeg;
      lowerBodyVisibility = Math.min(
        leftHip!.visibility,
        leftKnee!.visibility,
        leftAnkle!.visibility,
      );
    } else if (rightKneeAngleDeg !== null) {
      compositeKneeAngleDeg = rightKneeAngleDeg;
      lowerBodyVisibility = Math.min(
        rightHip!.visibility,
        rightKnee!.visibility,
        rightAnkle!.visibility,
      );
    }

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
      rightKneeAngleDeg,
      compositeKneeAngleDeg,
      lowerBodyVisibility,
      hipMidY: hipMid ? hipMid.y : null,
      torsoScale,
    };
  });
}

function computeCadenceMetrics(frames: ReadonlyArray<PoseFrameSample>): CadenceMetrics {
  const analyzedFrameCount = frames.length;
  const poseDetectedFrameCount = frames.filter((f) => f.hasPose).length;
  const poseDetectionRate =
    analyzedFrameCount > 0 ? poseDetectedFrameCount / analyzedFrameCount : 0;

  if (analyzedFrameCount < 2) {
    return {
      analyzedFrameCount,
      poseDetectedFrameCount,
      poseDetectionRate,
      analyzedDurationSec: 0,
      minIntervalMs: null,
      medianIntervalMs: null,
      maxIntervalMs: null,
      effectiveSampleRateHz: null,
      isVariableCadence: false,
      temporalUncertaintyMs: null,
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

  // Honest temporal uncertainty: approximately +/- one frame interval
  const temporalUncertaintyMs = medianIntervalMs !== null ? Math.round(medianIntervalMs) : null;

  return {
    analyzedFrameCount,
    poseDetectedFrameCount,
    poseDetectionRate,
    analyzedDurationSec,
    minIntervalMs,
    medianIntervalMs,
    maxIntervalMs,
    effectiveSampleRateHz,
    isVariableCadence,
    temporalUncertaintyMs,
  };
}

export function buildTimingComparison(
  tossPeak: DetectedEvent,
  legExtension: DetectedEvent,
  temporalUncertaintyMs: number | null,
): TimingComparison {
  if (
    !tossPeak.detected ||
    tossPeak.timestampSec === null ||
    !legExtension.detected ||
    legExtension.timestampSec === null
  ) {
    return {
      available: false,
      deltaMs: null,
      uncertaintyMs: temporalUncertaintyMs,
      category: 'unavailable',
      headline: 'Timing relationship could not be established',
      neutralExplanation:
        'Both the tossing wrist peak and the beginning of visible leg extension must be reliably observed (or manually marked) to compute their timing difference.',
    };
  }

  const deltaMs = Math.round((legExtension.timestampSec - tossPeak.timestampSec) * 1000);
  const uncertainty = Math.max(25, temporalUncertaintyMs ?? 33);
  const absDelta = Math.abs(deltaMs);

  if (absDelta <= uncertainty) {
    return {
      available: true,
      deltaMs,
      uncertaintyMs: uncertainty,
      category: 'approximately_simultaneous',
      headline: `Approximately simultaneous (${deltaMs >= 0 ? '+' : ''}${deltaMs} ms, ±${uncertainty} ms)`,
      neutralExplanation:
        'Within the video’s temporal sampling precision, visible leg extension began around the same moment the tossing wrist reached its highest visible point. Verify visually frame-by-frame—remembering that the tennis ball typically leaves the hand earlier and rises higher than the wrist.',
    };
  }

  if (deltaMs > 0) {
    return {
      available: true,
      deltaMs,
      uncertaintyMs: uncertainty,
      category: 'leg_after_toss_peak',
      headline: `Leg extension began ${absDelta} ms after tossing wrist peak (±${uncertainty} ms)`,
      neutralExplanation: `In the analyzed clip, the tossing wrist reached its highest visible point at ${tossPeak.timestampSec.toFixed(3)}s, followed by visible upward leg extension beginning around ${legExtension.timestampSec.toFixed(3)}s. This is an observed timing sequence—not automatically a fault or proof of serve outcome.`,
    };
  }

  return {
    available: true,
    deltaMs,
    uncertaintyMs: uncertainty,
    category: 'leg_before_toss_peak',
    headline: `Leg extension began ${absDelta} ms before tossing wrist peak (±${uncertainty} ms)`,
    neutralExplanation: `In the analyzed clip, visible upward leg extension began around ${legExtension.timestampSec.toFixed(3)}s, before the tossing wrist reached its highest visible point at ${tossPeak.timestampSec.toFixed(3)}s. Inspect both frames visually before interpreting this sequence, as serve styles and camera angles vary.`,
  };
}

function detectTossingWristPeak(
  frames: ReadonlyArray<PoseFrameSample>,
  series: ReadonlyArray<SmoothedSeriesPoint>,
  dominantHand: DominantHand,
  qualityIssues: QualityIssue[],
): DetectedEvent {
  const tossArm = getTossingArmIndices(dominantHand);
  const validIndices: number[] = [];

  for (let i = 0; i < series.length; i++) {
    if (series[i].smoothedWristElevation !== null) {
      validIndices.push(i);
    }
  }

  if (validIndices.length < 4) {
    qualityIssues.push({
      code: 'tossing_wrist_unreliable',
      severity: 'error',
      title: 'Tossing wrist not reliably tracked',
      detail: `The ${tossArm.side} wrist was visible in only ${validIndices.length} of ${frames.length} analyzed frames (visibility threshold ${MIN_LANDMARK_VISIBILITY}). Ensure the tossing arm stays unobstructed and inside the frame.`,
    });
    return {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '% frame height',
      summary: 'Tossing wrist peak could not be detected due to insufficient wrist visibility.',
      reasonIfUnavailable: `Only ${validIndices.length} frames had reliable ${tossArm.side}-wrist visibility.`,
    };
  }

  let minElev = Infinity;
  let maxElev = -Infinity;
  let peakIdx = validIndices[0];

  for (const i of validIndices) {
    const elev = series[i].smoothedWristElevation!;
    if (elev < minElev) minElev = elev;
    if (elev > maxElev) {
      maxElev = elev;
      peakIdx = i;
    }
  }

  const riseExcursion = maxElev - minElev;
  if (riseExcursion < MIN_WRIST_RISE_EXCURSION) {
    qualityIssues.push({
      code: 'minimal_wrist_rise',
      severity: 'warning',
      title: 'Minimal upward tossing-arm motion detected',
      detail: `The ${tossArm.side} wrist moved vertically by only ${(riseExcursion * 100).toFixed(1)}% of frame height across the selected segment. Check that you trimmed around the actual serve toss and selected the correct racket hand.`,
    });
    return {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: Number((riseExcursion * 100).toFixed(1)),
      metricUnit: '% frame height',
      summary: 'No distinct upward toss motion was detected for the selected tossing arm.',
      reasonIfUnavailable: `Vertical wrist range was only ${(riseExcursion * 100).toFixed(1)}% of frame height.`,
    };
  }

  // Refine to the highest raw elevation within +/- 1 frame of smoothed peak to avoid over-smoothing lag
  let refinedIdx = peakIdx;
  let refinedRaw = series[peakIdx].rawWristElevation ?? series[peakIdx].smoothedWristElevation!;
  for (let offset = -1; offset <= 1; offset++) {
    const cand = peakIdx + offset;
    if (cand >= 0 && cand < series.length && series[cand].rawWristElevation !== null) {
      if (series[cand].rawWristElevation! > refinedRaw) {
        refinedRaw = series[cand].rawWristElevation!;
        refinedIdx = cand;
      }
    }
  }

  // Check if peak sits directly at the very first or very last frame (possible truncated trim)
  const atBoundary = refinedIdx === validIndices[0] || refinedIdx === validIndices[validIndices.length - 1];
  const nearTopEdge = frames[refinedIdx].tossingWristNearTopEdge;
  const peakVis = frames[refinedIdx].tossingWristVisibility;

  if (nearTopEdge) {
    qualityIssues.push({
      code: 'frame_edge_clipping',
      severity: 'warning',
      title: 'Tossing wrist reached top frame edge',
      detail:
        'At the detected peak, the tossing wrist was within 3.5% of the top edge of the video. The true highest point may have exited the camera view.',
    });
  }

  let confidence: ConfidenceLevel = 'high';
  if (nearTopEdge || atBoundary || peakVis < HIGH_LANDMARK_VISIBILITY || validIndices.length < 10) {
    confidence = 'medium';
  }
  if ((nearTopEdge && atBoundary) || peakVis < 0.55) {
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
    summary: `${tossArm.side === 'left' ? 'Left' : 'Right'} wrist reached highest visible elevation (${(refinedRaw * 100).toFixed(1)}% from bottom edge) at ${frames[refinedIdx].timestampSec.toFixed(3)}s.`,
  };
}

function detectLegExtensionOnset(
  frames: ReadonlyArray<PoseFrameSample>,
  series: ReadonlyArray<SmoothedSeriesPoint>,
  tossPeak: DetectedEvent,
  qualityIssues: QualityIssue[],
): {
  event: DetectedEvent;
  summary: ServeTimingAnalysis['kneeFlexionSummary'];
} {
  const validIndices: number[] = [];
  for (let i = 0; i < series.length; i++) {
    if (series[i].smoothedKneeAngleDeg !== null) {
      validIndices.push(i);
    }
  }

  if (validIndices.length < 5) {
    qualityIssues.push({
      code: 'lower_body_unreliable',
      severity: 'error',
      title: 'Lower body (hips, knees, ankles) not reliably visible',
      detail: `At least one full hip–knee–ankle chain was clearly visible in only ${validIndices.length} of ${frames.length} analyzed frames. Keep the athlete’s feet, knees, and hips fully inside the frame without net or fence obstruction.`,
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
        summary: 'Leg extension onset could not be determined because lower-body landmarks were missing or occluded.',
        reasonIfUnavailable: `Only ${validIndices.length} frames had reliable hip–knee–ankle visibility.`,
      },
      summary: {
        minKneeAngleDeg: null,
        maxKneeAngleDegAfterTrough: null,
        extensionRangeDeg: null,
        troughTimestampSec: null,
      },
    };
  }

  // Search for deepest knee flexion trough in a plausible serve window around toss peak (if available)
  const searchIndices = validIndices.filter((idx) => {
    if (!tossPeak.detected || tossPeak.timestampSec === null) return true;
    const t = frames[idx].timestampSec;
    return t >= tossPeak.timestampSec - 0.9 && t <= tossPeak.timestampSec + 1.6;
  });
  const candidatePool = searchIndices.length >= 4 ? searchIndices : validIndices;

  // Score candidate troughs by combining depth of knee bend and subsequent extension range
  let bestTroughIdx = candidatePool[0];
  let bestScore = -Infinity;
  let bestPostMaxAngle = series[candidatePool[0]].smoothedKneeAngleDeg!;

  for (const idx of candidatePool) {
    const troughAngle = series[idx].smoothedKneeAngleDeg!;
    const troughTime = frames[idx].timestampSec;

    // Look ahead up to 1.0s after trough for subsequent leg extension
    let postMax = troughAngle;
    for (let j = idx + 1; j < series.length; j++) {
      if (frames[j].timestampSec - troughTime > 1.0) break;
      const a = series[j].smoothedKneeAngleDeg;
      if (a !== null && a > postMax) {
        postMax = a;
      }
    }

    const extensionRange = postMax - troughAngle;
    // Prefer genuine flexion troughs followed by clear extension
    const depthBonus = Math.max(0, 175 - troughAngle) * 0.35;
    const score = extensionRange + depthBonus;
    if (score > bestScore) {
      bestScore = score;
      bestTroughIdx = idx;
      bestPostMaxAngle = postMax;
    }
  }

  const minKneeAngleDeg = series[bestTroughIdx].smoothedKneeAngleDeg!;
  const extensionRangeDeg = bestPostMaxAngle - minKneeAngleDeg;
  const troughTimestampSec = frames[bestTroughIdx].timestampSec;

  if (extensionRangeDeg < MIN_KNEE_FLEXION_EXTENSION_DEG) {
    qualityIssues.push({
      code: 'minimal_knee_flexion',
      severity: 'warning',
      title: 'Minimal measurable knee flexion / extension detected',
      detail: `Measured 2D knee extension after the deepest bend was only ${extensionRangeDeg.toFixed(1)}° (minimum required: ${MIN_KNEE_FLEXION_EXTENSION_DEG}°). This can happen with a straight-leg serve, a front/back camera angle that flattens knee bend in 2D, or an untrimmed clip.`,
    });
    return {
      event: {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: Number(minKneeAngleDeg.toFixed(1)),
        metricUnit: '° knee angle',
        summary: 'No clear knee-flexion-to-extension transition was measurable in 2D.',
        reasonIfUnavailable: `Post-trough knee extension was only ${extensionRangeDeg.toFixed(1)}°.`,
      },
      summary: {
        minKneeAngleDeg: Number(minKneeAngleDeg.toFixed(1)),
        maxKneeAngleDegAfterTrough: Number(bestPostMaxAngle.toFixed(1)),
        extensionRangeDeg: Number(extensionRangeDeg.toFixed(1)),
        troughTimestampSec,
      },
    };
  }

  // Locate onset of sustained positive extension right after the flexion trough
  let onsetIdx: number | null = null;
  for (let j = bestTroughIdx + 1; j < series.length; j++) {
    if (frames[j].timestampSec - troughTimestampSec > 0.8) break;
    const angle = series[j].smoothedKneeAngleDeg;
    const vel = series[j].kneeAngularVelocityDegPerSec;
    if (angle === null) continue;

    const riseFromTrough = angle - minKneeAngleDeg;
    const fastOpening = vel !== null && vel >= KNEE_EXTENSION_VELOCITY_THRESHOLD;

    if (riseFromTrough >= KNEE_EXTENSION_CONFIRM_RISE_DEG && fastOpening) {
      // Walk back 1 sample to the inflection edge if previous sample already had upward velocity
      onsetIdx = j;
      if (
        j - 1 > bestTroughIdx &&
        series[j - 1].kneeAngularVelocityDegPerSec !== null &&
        series[j - 1].kneeAngularVelocityDegPerSec! >= KNEE_EXTENSION_VELOCITY_THRESHOLD * 0.5
      ) {
        onsetIdx = j - 1;
      }
      break;
    }
  }

  // Fallback if extension happened gradually: first frame rising >= 3.5 deg above trough
  if (onsetIdx === null) {
    for (let j = bestTroughIdx + 1; j < series.length; j++) {
      if (frames[j].timestampSec - troughTimestampSec > 0.9) break;
      const angle = series[j].smoothedKneeAngleDeg;
      if (angle !== null && angle - minKneeAngleDeg >= 3.5) {
        onsetIdx = j;
        break;
      }
    }
  }

  if (onsetIdx === null) {
    return {
      event: {
        detected: false,
        timestampSec: null,
        frameIndex: null,
        origin: 'auto',
        confidence: 'unavailable',
        metricValue: Number(minKneeAngleDeg.toFixed(1)),
        metricUnit: '° knee angle',
        summary: 'Knee bend was visible, but a distinct extension onset could not be localized.',
        reasonIfUnavailable: 'Sustained positive knee opening velocity was not confirmed after trough.',
      },
      summary: {
        minKneeAngleDeg: Number(minKneeAngleDeg.toFixed(1)),
        maxKneeAngleDegAfterTrough: Number(bestPostMaxAngle.toFixed(1)),
        extensionRangeDeg: Number(extensionRangeDeg.toFixed(1)),
        troughTimestampSec,
      },
    };
  }

  const onsetAngle = series[onsetIdx].smoothedKneeAngleDeg ?? minKneeAngleDeg;
  const onsetVis = frames[onsetIdx].lowerBodyVisibility;

  let confidence: ConfidenceLevel = 'high';
  if (extensionRangeDeg < 18 || onsetVis < HIGH_LANDMARK_VISIBILITY || validIndices.length < 10) {
    confidence = 'medium';
  }
  if (extensionRangeDeg < 13 || onsetVis < 0.55) {
    confidence = 'low';
  }

  return {
    event: {
      detected: true,
      timestampSec: frames[onsetIdx].timestampSec,
      frameIndex: onsetIdx,
      origin: 'auto',
      confidence,
      metricValue: Number(onsetAngle.toFixed(1)),
      metricUnit: '° knee angle',
      summary: `Visible knee extension began at ${frames[onsetIdx].timestampSec.toFixed(3)}s (rising from a ${minKneeAngleDeg.toFixed(0)}° bend across a ${extensionRangeDeg.toFixed(0)}° extension range).`,
    },
    summary: {
      minKneeAngleDeg: Number(minKneeAngleDeg.toFixed(1)),
      maxKneeAngleDegAfterTrough: Number(bestPostMaxAngle.toFixed(1)),
      extensionRangeDeg: Number(extensionRangeDeg.toFixed(1)),
      troughTimestampSec,
    },
  };
}

/**
 * Pure, deterministic Milestone 1 serve-timing analyzer.
 * Computes smoothed time-domain trajectories, detects tossing wrist peak and leg extension onset,
 * quantifies temporal uncertainty, and explicitly reports visibility or footage limitations.
 */
export function analyzeServeTiming(input: ServeTimingDetectorInput): ServeTimingAnalysis {
  const { observations, dominantHand, aspectRatio, trimWindow, delegateUsed, modelName } = input;
  const tossArm = getTossingArmIndices(dominantHand);
  const frames = buildPoseFrameSamples(observations, dominantHand, aspectRatio);
  const cadence = computeCadenceMetrics(frames);
  const qualityIssues: QualityIssue[] = [];

  const timestamps = frames.map((f) => f.timestampSec);

  const smoothedWrist = smoothTimeSeriesGaussian(
    frames.map((f) => ({
      timestampSec: f.timestampSec,
      value: f.tossingWristElevation,
      weight: f.tossingWristVisibility,
    })),
    0.038,
    0.11,
  );
  const wristVel = computeTimeDerivative(timestamps, smoothedWrist);

  const smoothedKnee = smoothTimeSeriesGaussian(
    frames.map((f) => ({
      timestampSec: f.timestampSec,
      value: f.compositeKneeAngleDeg,
      weight: f.lowerBodyVisibility,
    })),
    0.042,
    0.12,
  );
  const kneeVel = computeTimeDerivative(timestamps, smoothedKnee);

  const rawHipElevation = frames.map((f) => (f.hipMidY !== null ? 1 - f.hipMidY : null));
  const smoothedHip = smoothTimeSeriesGaussian(
    frames.map((f, idx) => ({
      timestampSec: f.timestampSec,
      value: rawHipElevation[idx],
      weight: f.lowerBodyVisibility || 0.5,
    })),
    0.042,
    0.12,
  );

  const series: SmoothedSeriesPoint[] = frames.map((f, i) => ({
    frameIndex: f.frameIndex,
    timestampSec: f.timestampSec,
    rawWristElevation: f.tossingWristElevation,
    smoothedWristElevation: smoothedWrist[i],
    wristVelocityPerSec: wristVel[i],
    rawKneeAngleDeg: f.compositeKneeAngleDeg,
    smoothedKneeAngleDeg: smoothedKnee[i],
    kneeAngularVelocityDegPerSec: kneeVel[i],
    hipElevation: rawHipElevation[i],
    smoothedHipElevation: smoothedHip[i],
  }));

  if (cadence.analyzedDurationSec < 0.5) {
    qualityIssues.push({
      code: 'short_clip',
      severity: 'warning',
      title: 'Very short trimmed segment',
      detail: `Only ${cadence.analyzedDurationSec.toFixed(2)}s of footage was analyzed. Include both the toss lift and leg drive inside the trim window.`,
    });
  }

  if (cadence.effectiveSampleRateHz !== null && cadence.effectiveSampleRateHz < 12) {
    qualityIssues.push({
      code: 'low_sample_rate',
      severity: 'warning',
      title: 'Low effective frame sampling rate',
      detail: `Effective analyzed cadence was ${cadence.effectiveSampleRateHz.toFixed(1)} Hz (~${cadence.medianIntervalMs?.toFixed(0)} ms between frames), widening timing uncertainty. Trim tighter around a single serve or film at 60 fps.`,
    });
  }

  if (cadence.isVariableCadence) {
    qualityIssues.push({
      code: 'variable_cadence',
      severity: 'info',
      title: 'Variable frame intervals detected',
      detail: `Frame intervals ranged from ${cadence.minIntervalMs?.toFixed(0)} ms to ${cadence.maxIntervalMs?.toFixed(0)} ms. Replay 360 uses real decoded timestamps rather than assuming a constant frame rate.`,
    });
  }

  const baseLimitations = [
    'Tossing wrist peak measures the highest visible position of the player’s wrist—not the apex of the tennis ball, which continues rising after release.',
    'Single-camera 2D pose landmarks are sensitive to camera angle; side-view footage preserves knee flexion and vertical wrist travel much better than steep rear or overhead angles.',
    'Temporal accuracy is bounded by the actual decoded frame intervals in the uploaded footage.',
    'Milestone 1 measures timing only—it does not track the ball, racket head, serve outcome (in/net/out), or 3D kinematics.',
  ];

  // Gate: No athlete reliably detected at all
  if (
    cadence.poseDetectedFrameCount < MIN_VALID_POSE_FRAMES ||
    cadence.poseDetectionRate < MIN_POSE_DETECTION_RATE
  ) {
    qualityIssues.unshift({
      code: 'no_person_detected',
      severity: 'error',
      title: 'No athlete reliably detected in this footage',
      detail: `Pose landmarks were detected in only ${cadence.poseDetectedFrameCount} of ${cadence.analyzedFrameCount} frames (${Math.round(cadence.poseDetectionRate * 100)}%). Ensure one athlete is clearly visible, well-lit, and unoccluded.`,
    });

    const unavailableToss: DetectedEvent = {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '% frame height',
      summary: 'No athlete pose detected—tossing wrist peak cannot be measured.',
      reasonIfUnavailable: 'Pose detection failed on the majority of analyzed frames.',
    };
    const unavailableLeg: DetectedEvent = {
      detected: false,
      timestampSec: null,
      frameIndex: null,
      origin: 'auto',
      confidence: 'unavailable',
      metricValue: null,
      metricUnit: '° knee angle',
      summary: 'No athlete pose detected—leg extension onset cannot be measured.',
      reasonIfUnavailable: 'Pose detection failed on the majority of analyzed frames.',
    };

    return {
      analysisId: createId(),
      createdAtIso: new Date().toISOString(),
      status: 'insufficient_data',
      dominantHand,
      tossingSide: tossArm.side,
      trimWindow,
      delegateUsed,
      modelName,
      cadence,
      frames,
      series,
      autoTossWristPeak: unavailableToss,
      autoLegExtensionOnset: unavailableLeg,
      tossWristPeak: unavailableToss,
      legExtensionOnset: unavailableLeg,
      timing: buildTimingComparison(unavailableToss, unavailableLeg, cadence.temporalUncertaintyMs),
      kneeFlexionSummary: {
        minKneeAngleDeg: null,
        maxKneeAngleDegAfterTrough: null,
        extensionRangeDeg: null,
        troughTimestampSec: null,
      },
      qualityIssues,
      limitations: baseLimitations,
    };
  }

  if (cadence.poseDetectionRate < 0.75) {
    qualityIssues.push({
      code: 'sparse_pose_detection',
      severity: 'warning',
      title: 'Intermittent pose tracking',
      detail: `Pose was tracked on ${Math.round(cadence.poseDetectionRate * 100)}% of sampled frames. Motion blur, backlighting, or background clutter may reduce precision.`,
    });
  }

  const tossWristPeak = detectTossingWristPeak(frames, series, dominantHand, qualityIssues);
  const { event: legExtensionOnset, summary: kneeFlexionSummary } = detectLegExtensionOnset(
    frames,
    series,
    tossWristPeak,
    qualityIssues,
  );
  const timing = buildTimingComparison(
    tossWristPeak,
    legExtensionOnset,
    cadence.temporalUncertaintyMs,
  );

  const status: ServeTimingAnalysis['status'] =
    tossWristPeak.detected && legExtensionOnset.detected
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
    trimWindow,
    delegateUsed,
    modelName,
    cadence,
    frames,
    series,
    autoTossWristPeak: tossWristPeak,
    autoLegExtensionOnset: legExtensionOnset,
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
 * Applies a manual user override (or resets to auto-detected) for either serve event
 * and recalculates the timing relationship cleanly.
 */
export function applyUserEventOverride(
  analysis: ServeTimingAnalysis,
  target: 'toss_peak' | 'leg_extension',
  newTimestampSec: number | null,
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
        nearestFrame?.tossingWristElevation !== null && nearestFrame?.tossingWristElevation !== undefined
          ? Number((nearestFrame.tossingWristElevation * 100).toFixed(1))
          : null;
      nextToss = {
        detected: true,
        timestampSec: newTimestampSec,
        frameIndex: nearestIdx,
        origin: 'user_adjusted',
        confidence: 'high',
        metricValue: metric,
        metricUnit: '% frame height',
        summary: `Manually marked by athlete at ${newTimestampSec.toFixed(3)}s.`,
      };
    }
  } else {
    if (newTimestampSec === null) {
      nextLeg = analysis.autoLegExtensionOnset;
    } else {
      const nearestFrame = nearestIdx !== null ? analysis.frames[nearestIdx] : null;
      const metric =
        nearestFrame?.compositeKneeAngleDeg !== null && nearestFrame?.compositeKneeAngleDeg !== undefined
          ? Number(nearestFrame.compositeKneeAngleDeg.toFixed(1))
          : null;
      nextLeg = {
        detected: true,
        timestampSec: newTimestampSec,
        frameIndex: nearestIdx,
        origin: 'user_adjusted',
        confidence: 'high',
        metricValue: metric,
        metricUnit: '° knee angle',
        summary: `Manually marked by athlete at ${newTimestampSec.toFixed(3)}s.`,
      };
    }
  }

  const timing = buildTimingComparison(
    nextToss,
    nextLeg,
    analysis.cadence.temporalUncertaintyMs,
  );

  const status: ServeTimingAnalysis['status'] =
    nextToss.detected && nextLeg.detected
      ? 'complete'
      : nextToss.detected || nextLeg.detected
        ? 'partial'
        : 'insufficient_data';

  return {
    ...analysis,
    status,
    tossWristPeak: nextToss,
    legExtensionOnset: nextLeg,
    timing,
  };
}

import type { DominantHand, PoseLandmark } from '../types/analysis';

/**
 * Canonical MediaPipe Pose Landmarker 33-point indices.
 * Reference: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
 */
export const LANDMARK = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export const MIN_LANDMARK_VISIBILITY = 0.45;
export const HIGH_LANDMARK_VISIBILITY = 0.7;

export const FULL_POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [LANDMARK.LEFT_SHOULDER, LANDMARK.RIGHT_SHOULDER],
  [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_HIP],
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_HIP],
  [LANDMARK.LEFT_HIP, LANDMARK.RIGHT_HIP],
  [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_ELBOW],
  [LANDMARK.LEFT_ELBOW, LANDMARK.LEFT_WRIST],
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_ELBOW],
  [LANDMARK.RIGHT_ELBOW, LANDMARK.RIGHT_WRIST],
  [LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE],
  [LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE],
  [LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE],
  [LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE],
];

export interface TossingArmIndices {
  side: 'left' | 'right';
  shoulder: number;
  elbow: number;
  wrist: number;
}

/**
 * In tennis, the non-dominant hand tosses the ball while the dominant hand holds the racket.
 */
export function getTossingArmIndices(dominantHand: DominantHand): TossingArmIndices {
  if (dominantHand === 'right') {
    return {
      side: 'left',
      shoulder: LANDMARK.LEFT_SHOULDER,
      elbow: LANDMARK.LEFT_ELBOW,
      wrist: LANDMARK.LEFT_WRIST,
    };
  }
  return {
    side: 'right',
    shoulder: LANDMARK.RIGHT_SHOULDER,
    elbow: LANDMARK.RIGHT_ELBOW,
    wrist: LANDMARK.RIGHT_WRIST,
  };
}

export function getLandmark(landmarks: PoseLandmark[], index: number): PoseLandmark | null {
  if (index < 0 || index >= landmarks.length) {
    return null;
  }
  return landmarks[index] ?? null;
}

export function isLandmarkReliable(
  landmark: PoseLandmark | null,
  threshold: number = MIN_LANDMARK_VISIBILITY,
): landmark is PoseLandmark {
  if (!landmark) return false;
  if (!Number.isFinite(landmark.x) || !Number.isFinite(landmark.y)) return false;
  return landmark.visibility >= threshold;
}

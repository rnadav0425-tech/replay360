import type { RecordingSpeedScale, ServeTimingAnalysis } from '../types/analysis';

export const PLAYBACK_SPEED_CLARIFICATION =
  'Changing Replay 360’s playback speed (0.25×, 0.5×, 1×) only slows down viewing and does not change the original recording’s speed.';

export interface PairRealTimePolicyResult {
  /** True ONLY when both recordings are confirmed normal speed ('normal') */
  allowed: boolean;
  leftSpeed: RecordingSpeedScale;
  rightSpeed: RecordingSpeedScale;
  nonNormalSides: Array<'left' | 'right'>;
  headline: string | null;
  reason: string | null;
  playbackSpeedNote: string;
}

export function getRecordingSpeed(
  input: RecordingSpeedScale | Pick<ServeTimingAnalysis, 'recordingSpeed'> | null | undefined,
): RecordingSpeedScale {
  if (!input) return 'unknown';
  if (typeof input === 'string') return input;
  return input.recordingSpeed ?? 'unknown';
}

/**
 * Single shared rule enforced across single review, 2-video comparison, 3-serve consistency,
 * coaching copy, frame captions, manual overrides, and technical details:
 * real-world millisecond timing claims are ONLY permitted for 'normal' speed recordings.
 */
export function isRealTimeTimingAllowed(
  input: RecordingSpeedScale | Pick<ServeTimingAnalysis, 'recordingSpeed'> | null | undefined,
): boolean {
  return getRecordingSpeed(input) === 'normal';
}

export function formatRecordingSpeedLabel(speed: RecordingSpeedScale): string {
  switch (speed) {
    case 'normal':
      return 'Normal speed';
    case 'slow_motion':
      return 'Already slowed down';
    case 'unknown':
      return 'Speed unknown';
  }
}

export function describeSingleNonNormalReason(speed: RecordingSpeedScale): string {
  if (speed === 'slow_motion') {
    return 'already exported in slow motion with an unknown real-time scale';
  }
  return 'from a source whose original recording speed is unknown';
}

/**
 * Evaluates whether two recordings can be compared using real-world millisecond differences.
 * When EITHER clip is 'slow_motion' or 'unknown', visual playback and event alignment remain
 * available, but raw millisecond differences and "sooner/later by X.XXs" claims are withheld.
 */
export function evaluatePairRealTimePolicy(
  leftInput: RecordingSpeedScale | Pick<ServeTimingAnalysis, 'recordingSpeed'>,
  rightInput: RecordingSpeedScale | Pick<ServeTimingAnalysis, 'recordingSpeed'>,
  leftLabel = 'Your serve',
  rightLabel = 'Serve B',
): PairRealTimePolicyResult {
  const leftSpeed = getRecordingSpeed(leftInput);
  const rightSpeed = getRecordingSpeed(rightInput);
  const nonNormalSides: Array<'left' | 'right'> = [];
  if (leftSpeed !== 'normal') nonNormalSides.push('left');
  if (rightSpeed !== 'normal') nonNormalSides.push('right');

  if (nonNormalSides.length === 0) {
    return {
      allowed: true,
      leftSpeed,
      rightSpeed,
      nonNormalSides,
      headline: null,
      reason: null,
      playbackSpeedNote: PLAYBACK_SPEED_CLARIFICATION,
    };
  }

  let reason: string;
  if (nonNormalSides.length === 2) {
    reason = `Both ${leftLabel} (${formatRecordingSpeedLabel(leftSpeed).toLowerCase()}) and ${rightLabel} (${formatRecordingSpeedLabel(rightSpeed).toLowerCase()}) do not have confirmed normal recording speed, so Replay 360 aligns them for visual replay without comparing raw milliseconds or claiming one moved sooner.`;
  } else if (nonNormalSides[0] === 'left') {
    reason = `${leftLabel} is ${describeSingleNonNormalReason(leftSpeed)}, so Replay 360 aligns both serves for visual replay without comparing raw milliseconds or claiming one moved sooner.`;
  } else {
    reason = `${rightLabel} is ${describeSingleNonNormalReason(rightSpeed)}, so Replay 360 aligns both serves for visual replay without comparing raw milliseconds or claiming one moved sooner.`;
  }

  return {
    allowed: false,
    leftSpeed,
    rightSpeed,
    nonNormalSides,
    headline: 'Visual alignment only — real-time millisecond comparison withheld',
    reason,
    playbackSpeedNote: PLAYBACK_SPEED_CLARIFICATION,
  };
}

import { describe, expect, it } from 'vitest';
import { analyzeServeTiming, applyUserEventOverride } from '../src/analysis/serveTimingDetector';
import {
  buildPlainEnglishSummary,
  buildServeCoachingGuidance,
  describeServeEvidence,
  TOO_CLOSE_TO_TELL_HEADLINE,
} from '../src/coaching/evidenceInterpreter';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark, RecordingSpeedScale, ServeTimingAnalysis } from '../src/types/analysis';

function makeControlledServe(opts: {
  tossPeakSec?: number;
  kneeTroughSec?: number;
  hideKnees?: boolean;
  hideToss?: boolean;
  recordingSpeed?: RecordingSpeedScale;
}): ServeTimingAnalysis {
  const tossPeak = opts.tossPeakSec ?? 1.0;
  const kneeTrough = opts.kneeTroughSec ?? 1.28;
  const obs = Array.from({ length: 85 }, (_, i) => {
    const ts = Number((0.2 + i * 0.025).toFixed(4));
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.9,
    }));

    const lift = Math.exp(-((ts - tossPeak) ** 2) / (2 * 0.26 * 0.26));
    lms[LANDMARK.LEFT_SHOULDER] = { x: 0.5, y: 0.36, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_ELBOW] = {
      x: 0.52,
      y: 0.44 - 0.2 * lift,
      z: 0,
      visibility: opts.hideToss ? 0.04 : 0.95,
    };
    lms[LANDMARK.LEFT_WRIST] = {
      x: 0.55,
      y: 0.52 - 0.36 * lift,
      z: 0,
      visibility: opts.hideToss ? 0.04 : 0.95,
    };

    const bend = Math.exp(-((ts - kneeTrough) ** 2) / (2 * 0.2 * 0.2));
    const kneeAngleDeg = 172 - 54 * bend;
    const rad = ((180 - kneeAngleDeg) * Math.PI) / 180;
    const hipY = 0.56;
    const segLen = 0.16;
    const kneeX = 0.5 + Math.sin(rad * 0.5) * segLen;
    const kneeY = hipY + Math.cos(rad * 0.5) * segLen;
    const ankleY = kneeY + Math.cos(rad * 0.5) * segLen;
    const legVis = opts.hideKnees ? 0.04 : 0.95;

    lms[LANDMARK.LEFT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: legVis };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: legVis };
    lms[LANDMARK.LEFT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: legVis };
    lms[LANDMARK.RIGHT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: legVis };
    lms[LANDMARK.LEFT_ANKLE] = { x: 0.5, y: ankleY, z: 0, visibility: legVis };
    lms[LANDMARK.RIGHT_ANKLE] = { x: 0.5, y: ankleY, z: 0, visibility: legVis };

    return { timestampSec: ts, landmarks: lms };
  });

  const analysis = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 1,
    trimWindow: { startSec: 0.2, endSec: 2.3 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  analysis.recordingSpeed = opts.recordingSpeed ?? 'normal';
  return analysis;
}

describe('Unified Evidence Interpreter — Zero Coaching Contradictions', () => {
  it('REGRESSION 1: cropped-knee clip with unknown speed prioritizes missing knees (framing fix) ahead of recording speed', () => {
    const croppedUnknown = makeControlledServe({ hideKnees: true, recordingSpeed: 'unknown' });
    expect(croppedUnknown.tossWristPeak.detected).toBe(true);
    expect(croppedUnknown.legExtensionOnset.detected).toBe(false);

    const summary = buildPlainEnglishSummary(croppedUnknown);
    const guidance = buildServeCoachingGuidance(croppedUnknown);

    expect(summary.headline).toBe(
      'I found your tossing hand, but your knees aren’t visible enough to compare.',
    );
    expect(summary.sentence).toMatch(/knee straightening couldn’t be verified/i);
    expect(guidance.kind).toBe('needs_better_footage');
    expect(guidance.exerciseTitle).toMatch(/lower body in view/i);
    expect(guidance.exerciseTitle).not.toMatch(/confirm normal speed/i);
    expect(guidance.exerciseSteps).toMatch(/Move back until your shoes and fully raised tossing hand fit/i);
    expect(guidance.showMeTarget?.mode).toBe('moment');
    // Speed stays strictly a secondary caveat, never the primary experiment
    expect(guidance.speedCaveat).toMatch(/Not sure/i);
  });

  it('REGRESSION 2: cropped-knee clip with manual toss mark never claims the camera estimated knees', () => {
    const cropped = makeControlledServe({ hideKnees: true, recordingSpeed: 'normal' });
    const manuallyMarked = applyUserEventOverride(cropped, 'toss_peak', 1.0);

    const summary = buildPlainEnglishSummary(manuallyMarked);
    const guidance = buildServeCoachingGuidance(manuallyMarked);

    expect(guidance.kind).toBe('needs_better_footage');
    expect(guidance.evidenceLayerTitle).toBe('What you marked');
    expect(guidance.manualCorrectionNote).toBe(
      'You marked the tossing hand (1.00s). We couldn’t verify the knees.',
    );
    expect(guidance.manualCorrectionNote).not.toMatch(/camera estimated knee/i);
    expect(summary.headline).toBe(
      'I found your tossing hand, but your knees aren’t visible enough to compare.',
    );
    expect(summary.sentence).toMatch(/You marked your tossing hand at 1\.00s/i);
    expect(summary.sentence).toMatch(/couldn’t be verified/i);
  });

  it('handles reverse cropped-wrist cases (unknown speed AND manual knee mark) with zero contradiction', () => {
    const croppedWristUnknown = makeControlledServe({ hideToss: true, recordingSpeed: 'unknown' });
    expect(croppedWristUnknown.tossWristPeak.detected).toBe(false);
    expect(croppedWristUnknown.legExtensionOnset.detected).toBe(true);

    const summary = buildPlainEnglishSummary(croppedWristUnknown);
    const guidance = buildServeCoachingGuidance(croppedWristUnknown);
    expect(summary.headline).toBe(
      'I found your knees, but your tossing hand isn’t visible enough to compare.',
    );
    expect(guidance.kind).toBe('needs_better_footage');
    expect(guidance.exerciseTitle).not.toMatch(/confirm normal speed/i);
    expect(guidance.speedCaveat).toMatch(/Not sure/i);

    const manualKnee = applyUserEventOverride(croppedWristUnknown, 'leg_extension', 1.35);
    const manualGuidance = buildServeCoachingGuidance(manualKnee);
    expect(manualGuidance.evidenceLayerTitle).toBe('What you marked');
    expect(manualGuidance.manualCorrectionNote).toBe(
      'You marked the knees (1.35s). We couldn’t verify the tossing hand.',
    );
    expect(manualGuidance.manualCorrectionNote).not.toMatch(/camera estimated the tossing hand/i);
  });

  it('handles neither checkpoint visible cleanly on both normal and unknown speed', () => {
    const neither = makeControlledServe({ hideKnees: true, hideToss: true, recordingSpeed: 'unknown' });
    expect(describeServeEvidence(neither).stage).toBe('missing_both');

    const summary = buildPlainEnglishSummary(neither);
    const guidance = buildServeCoachingGuidance(neither);
    expect(summary.headline).toBe('Neither moment could be verified cleanly');
    expect(guidance.kind).toBe('needs_better_footage');
    expect(guidance.showMeTarget).toBeNull();
    expect(guidance.exerciseSteps).toMatch(/Move back until your shoes and fully raised tossing hand fit/i);
  });

  it('keeps missing knees as primary finding even on a slow-motion partial clip', () => {
    const slowPartial = makeControlledServe({ hideKnees: true, recordingSpeed: 'slow_motion' });
    const summary = buildPlainEnglishSummary(slowPartial);
    const guidance = buildServeCoachingGuidance(slowPartial);

    expect(summary.headline).toBe(
      'I found your tossing hand, but your knees aren’t visible enough to compare.',
    );
    expect(guidance.kind).toBe('needs_better_footage');
    expect(guidance.speedCaveat).toMatch(/already slowed down/i);
  });

  it('handles unknown-speed clip with both moments cleanly (visual order shown, milliseconds withheld)', () => {
    const bothUnknown = makeControlledServe({ recordingSpeed: 'unknown' });
    const summary = buildPlainEnglishSummary(bothUnknown);
    const guidance = buildServeCoachingGuidance(bothUnknown);

    expect(summary.headline).toBe('Tossing hand peaked before knees started to straighten');
    expect(summary.sentence).toMatch(/Real-world milliseconds are withheld/i);
    expect(guidance.kind).toBe('supported');
    expect(guidance.speedCaveat).toMatch(/Not sure/i);
    expect(guidance.observation).not.toMatch(/\d+\.\d+s|\d+\s*ms/i);
  });

  it('states plainly when two manually selected moments are too close to distinguish at frame rate', () => {
    const base = makeControlledServe({ recordingSpeed: 'normal' });
    const bothManualClose = applyUserEventOverride(
      applyUserEventOverride(base, 'toss_peak', 1.1),
      'leg_extension',
      1.11,
    );

    const summary = buildPlainEnglishSummary(bothManualClose);
    const guidance = buildServeCoachingGuidance(bothManualClose);

    expect(summary.headline).toBe(TOO_CLOSE_TO_TELL_HEADLINE);
    expect(summary.headline).not.toMatch(/happened close together/i);
    expect(guidance.observation).toContain(TOO_CLOSE_TO_TELL_HEADLINE);
    expect(guidance.evidenceLayerTitle).toBe('What you marked');
    expect(guidance.manualCorrectionNote).toMatch(/You marked both moments/i);
  });
});

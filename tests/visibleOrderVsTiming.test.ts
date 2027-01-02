import { describe, expect, it } from 'vitest';
import { analyzeConsistencySet } from '../src/analysis/consistencyAnalyzer';
import { analyzeServeTiming, type RawPoseObservation } from '../src/analysis/serveTimingDetector';
import type {
  PoseLandmark,
  PracticeServeSlot,
  RecordingSpeedScale,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../src/types/analysis';

function makeSyntheticObservations(
  tossPeakSec: number,
  kneeTroughSec: number,
  options: { hideKnees?: boolean; hidePerson?: boolean } = {},
): RawPoseObservation[] {
  const fps = 30;
  const durationSec = 2.5;
  const count = Math.round(fps * durationSec);
  const out: RawPoseObservation[] = [];

  for (let i = 0; i < count; i++) {
    const t = i / fps;
    if (options.hidePerson) {
      out.push({ timestampSec: t, landmarks: [] });
      continue;
    }
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.95,
    }));

    lms[11] = { x: 0.48, y: 0.35, z: 0, visibility: 0.98 };
    lms[12] = { x: 0.52, y: 0.35, z: 0, visibility: 0.98 };
    lms[23] = { x: 0.48, y: 0.55, z: 0, visibility: options.hideKnees ? 0 : 0.98 };
    lms[24] = { x: 0.52, y: 0.55, z: 0, visibility: options.hideKnees ? 0 : 0.98 };

    const dtToss = t - tossPeakSec;
    const wristLift = 0.24 * Math.exp(-(dtToss * dtToss) / (2 * 0.22 * 0.22));
    lms[15] = { x: 0.43, y: 0.46 - wristLift, z: 0, visibility: 0.97 };

    const dtKnee = t - kneeTroughSec;
    const bendFactor = Math.exp(-(dtKnee * dtKnee) / (2 * 0.22 * 0.22));
    const kneeShiftX = 0.14 * bendFactor;
    const lowerVis = options.hideKnees ? 0 : 0.97;
    lms[25] = { x: 0.48 + kneeShiftX, y: 0.72, z: 0, visibility: lowerVis };
    lms[26] = { x: 0.52 + kneeShiftX, y: 0.72, z: 0, visibility: lowerVis };
    lms[27] = { x: 0.48, y: 0.9, z: 0, visibility: lowerVis };
    lms[28] = { x: 0.52, y: 0.9, z: 0, visibility: lowerVis };

    out.push({ timestampSec: t, landmarks: lms });
  }
  return out;
}

function makeSyntheticAnalysis(
  tossPeakSec: number,
  kneeTroughSec: number,
  recordingSpeed: RecordingSpeedScale = 'unknown',
  options: { hideKnees?: boolean; hidePerson?: boolean } = {},
): ServeTimingAnalysis {
  const obs = makeSyntheticObservations(tossPeakSec, kneeTroughSec, options);
  const res = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 16 / 9,
    trimWindow: { startSec: 0, endSec: 2.5 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  res.recordingSpeed = recordingSpeed;
  return res;
}

function makeSlot(
  slotIndex: 0 | 1 | 2,
  id: string,
  analysis: ServeTimingAnalysis,
  recordingSpeed: RecordingSpeedScale,
  fp?: string,
): PracticeServeSlot {
  const video: VideoMetadata = {
    fileName: `${id}.mp4`,
    fileSizeBytes: 400_000,
    mimeType: 'video/mp4',
    durationSec: 2.5,
    width: 1280,
    height: 720,
    aspectRatio: 16 / 9,
    orientation: 'landscape',
    objectUrl: `blob:test-${id}`,
    sourceFingerprint: fp ?? `fp-${id}`,
  };
  return {
    slotIndex,
    label: `Serve ${slotIndex + 1}`,
    video,
    trimWindow: { startSec: 0, endSec: 2.5 },
    dominantHand: 'right',
    recordingSpeed,
    resultTag: null,
    analysis,
  };
}

describe('Priority 1 — Visible Movement Order vs. Real-World Timing Eligibility', () => {
  it('REPRO: 3 distinct unknown-speed serves (toss 1.00s, knees 1.26/1.31/1.36s) give collective visible-order answer while withholding time-gap comparisons', () => {
    const a1 = makeSyntheticAnalysis(1.0, 1.26, 'unknown');
    const a2 = makeSyntheticAnalysis(1.0, 1.31, 'unknown');
    const a3 = makeSyntheticAnalysis(1.0, 1.36, 'unknown');

    // Confirm each individual serve resolves tossing hand peaking first
    expect(a1.timing.category).toBe('leg_after_toss_peak');
    expect(a2.timing.category).toBe('leg_after_toss_peak');
    expect(a3.timing.category).toBe('leg_after_toss_peak');

    const report = analyzeConsistencySet([
      makeSlot(0, 'unk-1', a1, 'unknown'),
      makeSlot(1, 'unk-2', a2, 'unknown'),
      makeSlot(2, 'unk-3', a3, 'unknown'),
    ]);

    expect(report.summaryHeadline).toBe('Your tossing hand peaked first in all 3 serves.');
    expect(report.summarySentence).toMatch(
      /We can see the order, but we don’t know the original speed, so we can’t compare the time gaps/i,
    );
    expect(report.orderVisibleCount).toBe(3);
    expect(report.timingEligibleCount).toBe(0);
    expect(report.usableIntervals).toHaveLength(0);
    expect(report.medianMs).toBeNull();
    expect(report.rangeMs).toBeNull();
    expect(report.orderBadgeLabel).toBe('Order visible in 3 of 3');
    expect(report.timingBadgeLabel).toBeNull();
  });

  it('mixed speeds (1 normal + 2 unknown) still gives collective 3-of-3 order answer and notes Timing available for 1 of 3 without inventing a range', () => {
    const a1 = makeSyntheticAnalysis(1.0, 1.26, 'normal');
    const a2 = makeSyntheticAnalysis(1.0, 1.31, 'unknown');
    const a3 = makeSyntheticAnalysis(1.0, 1.36, 'unknown');

    const report = analyzeConsistencySet([
      makeSlot(0, 'mix-1', a1, 'normal'),
      makeSlot(1, 'mix-2', a2, 'unknown'),
      makeSlot(2, 'mix-3', a3, 'unknown'),
    ]);

    expect(report.summaryHeadline).toBe('Your tossing hand peaked first in all 3 serves.');
    expect(report.orderVisibleCount).toBe(3);
    expect(report.timingEligibleCount).toBe(1);
    expect(report.usableIntervals).toHaveLength(1);
    expect(report.rangeMs).toBeNull();
    expect(report.orderBadgeLabel).toBe('Order visible in 3 of 3');
    expect(report.timingBadgeLabel).toBe('Timing available for 1 of 3');
  });

  it('2 hand-first unknown-speed serves + 1 hidden-knees serve reports exact visible order and missing Serve 3 knees', () => {
    const a1 = makeSyntheticAnalysis(1.0, 1.26, 'unknown');
    const a2 = makeSyntheticAnalysis(1.0, 1.31, 'unknown');
    const a3 = makeSyntheticAnalysis(1.0, 1.36, 'unknown', { hideKnees: true });

    const report = analyzeConsistencySet([
      makeSlot(0, 'hk-1', a1, 'unknown'),
      makeSlot(1, 'hk-2', a2, 'unknown'),
      makeSlot(2, 'hk-3', a3, 'unknown'),
    ]);

    expect(report.summaryHeadline).toBe(
      'Hand first in 2 serves. We couldn’t see your knees clearly in Serve 3.',
    );
    expect(report.orderVisibleCount).toBe(2);
    expect(report.orderBadgeLabel).toBe('Order visible in 2 of 3');
    expect(report.excludedServes.some((e) => e.slotIndex === 2 && e.missingLeg)).toBe(true);
  });

  it('1 hand-first + 1 knees-first + 1 too-close-to-call states all three outcomes honestly', () => {
    const handFirst = makeSyntheticAnalysis(1.0, 1.3, 'unknown');
    const kneesFirst = makeSyntheticAnalysis(1.3, 0.9, 'unknown');
    const tooClose = makeSyntheticAnalysis(1.0, 1.3, 'unknown');
    // Force exact unresolved order (delta within 1 frame = 20ms < 33ms resolution)
    tooClose.legExtensionOnset = {
      ...tooClose.legExtensionOnset,
      timestampSec: (tooClose.tossWristPeak.timestampSec ?? 1.0) + 0.015,
    };
    tooClose.timing = {
      ...tooClose.timing,
      deltaMs: 15,
      localResolutionMs: 33,
      category: 'too_close_to_tell',
    };

    const report = analyzeConsistencySet([
      makeSlot(0, 'cf-1', handFirst, 'unknown'),
      makeSlot(1, 'cf-2', kneesFirst, 'unknown'),
      makeSlot(2, 'cf-3', tooClose, 'unknown'),
    ]);

    expect(report.orderSwitched).toBe(true);
    expect(report.unclearOrderCount).toBe(1);
    expect(report.summaryHeadline).toMatch(/Serve 1/i);
    expect(report.summaryHeadline).toMatch(/Serve 2/i);
    expect(report.summarySentence).toMatch(/Serve 3.*too close/i);
  });

  it('only 1 interpretable serve describes it without calling it a pattern, and no-person set does not coach', () => {
    const single = makeSyntheticAnalysis(1.0, 1.3, 'unknown');
    const reportOne = analyzeConsistencySet([makeSlot(0, 'one-1', single, 'unknown'), null, null]);
    expect(reportOne.orderVisibleCount).toBe(1);
    expect(reportOne.summaryHeadline).not.toMatch(/all|pattern|consistent/i);
    expect(reportOne.summarySentence).toMatch(/Serve 1/i);

    const noPerson1 = makeSyntheticAnalysis(1.0, 1.3, 'unknown', { hidePerson: true });
    const noPerson2 = makeSyntheticAnalysis(1.0, 1.3, 'unknown', { hidePerson: true });
    const reportNone = analyzeConsistencySet([
      makeSlot(0, 'np-1', noPerson1, 'unknown'),
      makeSlot(1, 'np-2', noPerson2, 'unknown'),
      null,
    ]);
    expect(reportNone.orderVisibleCount).toBe(0);
    expect(reportNone.summaryHeadline).toMatch(/couldn’t see a player/i);
    expect(reportNone.nextCheckSuggestion).toMatch(/shoes and fully raised tossing hand/i);
  });

  it('preserves duplicate delivery rejection before counting visible-order attempts and rejects non-forward/skipped clips', () => {
    const a1 = makeSyntheticAnalysis(1.0, 1.28, 'unknown');
    const dupReport = analyzeConsistencySet([
      makeSlot(0, 'd1', a1, 'unknown', 'fp-same'),
      makeSlot(1, 'd2', a1, 'unknown', 'fp-same'),
      null,
    ]);
    expect(dupReport.orderVisibleCount).toBe(1);
    expect(dupReport.excludedServes.some((e) => e.reasonKind === 'duplicate_serve')).toBe(true);

    // Non-monotonic / non-forward timestamps must NOT be trusted for visible order
    const nonForward = makeSyntheticAnalysis(1.0, 1.28, 'unknown');
    nonForward.frames = [
      ...nonForward.frames.slice(0, 10),
      { ...nonForward.frames[5], timestampSec: 0.05 }, // timestamp jumps backward!
      ...nonForward.frames.slice(10),
    ];
    const nfReport = analyzeConsistencySet([
      makeSlot(0, 'nf-1', nonForward, 'unknown'),
      makeSlot(1, 'nf-2', a1, 'unknown'),
      null,
    ]);
    expect(nfReport.orderVisibleCount).toBe(1);
    expect(nfReport.excludedServes.some((e) => e.slotIndex === 0)).toBe(true);
  });
});

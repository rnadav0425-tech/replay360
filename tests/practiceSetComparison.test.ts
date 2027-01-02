import { describe, expect, it } from 'vitest';
import { analyzeConsistencySet } from '../src/analysis/consistencyAnalyzer';
import { comparePracticeSets } from '../src/analysis/practiceSetComparison';
import { analyzeServeTiming, type RawPoseObservation } from '../src/analysis/serveTimingDetector';
import type {
  PoseLandmark,
  PracticeServeSlot,
  RecordingSpeedScale,
  VideoMetadata,
} from '../src/types/analysis';

function makeSlot(
  slotIndex: 0 | 1 | 2,
  id: string,
  tossSec: number,
  kneeSec: number,
  recordingSpeed: RecordingSpeedScale = 'unknown',
  options: { hideKnees?: boolean; fp?: string; startSec?: number; endSec?: number } = {},
): PracticeServeSlot {
  const obs: RawPoseObservation[] = [];
  for (let i = 0; i < 75; i += 1) {
    const t = i / 30;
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
    const lift = 0.24 * Math.exp(-((t - tossSec) ** 2) / (2 * 0.22 * 0.22));
    lms[15] = { x: 0.43, y: 0.46 - lift, z: 0, visibility: 0.97 };
    const bend = Math.exp(-((t - kneeSec) ** 2) / (2 * 0.22 * 0.22));
    const vis = options.hideKnees ? 0 : 0.97;
    lms[25] = { x: 0.48 + 0.14 * bend, y: 0.72, z: 0, visibility: vis };
    lms[26] = { x: 0.52 + 0.14 * bend, y: 0.72, z: 0, visibility: vis };
    lms[27] = { x: 0.48, y: 0.9, z: 0, visibility: vis };
    lms[28] = { x: 0.52, y: 0.9, z: 0, visibility: vis };
    obs.push({ timestampSec: t, landmarks: lms });
  }
  const startSec = options.startSec ?? 0;
  const endSec = options.endSec ?? 2.5;
  const analysis = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 16 / 9,
    trimWindow: { startSec, endSec },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  analysis.recordingSpeed = recordingSpeed;

  const video: VideoMetadata = {
    fileName: `${id}.mp4`,
    fileSizeBytes: 300_000,
    mimeType: 'video/mp4',
    durationSec: 6.0,
    width: 1280,
    height: 720,
    aspectRatio: 16 / 9,
    orientation: 'landscape',
    objectUrl: `blob:test-${id}`,
    sourceFingerprint: options.fp ?? `fp-${id}`,
  };

  return {
    slotIndex,
    label: `Serve ${slotIndex + 1}`,
    video,
    trimWindow: { startSec, endSec },
    dominantHand: 'right',
    recordingSpeed,
    resultTag: null,
    analysis,
  };
}

describe('Priority 4 — Set 1 vs Set 2 Practice Loop Comparison', () => {
  it('summarizes First set vs Next set honestly (including unclear attempts) without grading or claiming improvement', () => {
    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 's1-1', 1.0, 1.28, 'unknown'),
      makeSlot(1, 's1-2', 1.0, 1.32, 'unknown'),
      makeSlot(2, 's1-3', 1.0, 1.30, 'unknown', { hideKnees: true }),
    ];
    const set2: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 's2-1', 1.0, 1.26, 'unknown'),
      makeSlot(1, 's2-2', 1.0, 1.31, 'unknown'),
      makeSlot(2, 's2-3', 1.0, 1.35, 'unknown'),
    ];

    const summary = comparePracticeSets(
      { slots: set1, report: analyzeConsistencySet(set1), capturedAtIso: '2027-01-02T00:00:00Z' },
      set2,
    );

    expect(summary.combinedHeadline).toBe(
      'First set: hand first in 2 of 3, 1 unclear. Next set: hand first in 3 of 3.',
    );
    expect(summary.crossSetDuplicates).toHaveLength(0);
    expect(summary.representativePair).not.toBeNull();
    expect(summary.caveatLine).toMatch(/not a permanent change or a technique grade/i);
    expect(summary.combinedHeadline).not.toMatch(/improved|better|%/i);
  });

  it('prevents a reused delivery from Set 1 from masquerading as a new attempt in Set 2', () => {
    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 's1-shared', 1.0, 1.28, 'normal', { fp: 'fp-continuous', startSec: 0, endSec: 2.5 }),
      makeSlot(1, 's1-b', 1.0, 1.32, 'normal', { fp: 'fp-other-1' }),
      null,
    ];
    const set2: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      // Exact same delivery reused from Set 1!
      makeSlot(0, 's2-reused', 1.0, 1.28, 'normal', { fp: 'fp-continuous', startSec: 0.05, endSec: 2.45 }),
      // Genuinely new recording
      makeSlot(1, 's2-new', 1.0, 1.35, 'normal', { fp: 'fp-new-2' }),
      null,
    ];

    const summary = comparePracticeSets(
      { slots: set1, report: analyzeConsistencySet(set1), capturedAtIso: '2027-01-02T00:00:00Z' },
      set2,
    );

    expect(summary.crossSetDuplicates).toHaveLength(1);
    expect(summary.crossSetDuplicates[0].nextLabel).toBe('Serve 1');
    expect(summary.crossSetDuplicates[0].baselineLabel).toBe('First set Serve 1');
    expect(summary.nextSetLine).toBe('Next set: hand first in 1 of 1.');
  });

  it('changing one manual marker updates the main finding, recommended comparison, follow-up summary, and exported recap together', async () => {
    const { applyUserEventOverride } = await import('../src/analysis/serveTimingDetector');
    const { buildPracticeSetRecapText } = await import('../src/visualization/practiceRecap');

    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'b-1', 1.0, 1.28, 'normal'),
      makeSlot(1, 'b-2', 1.0, 1.32, 'normal'),
      makeSlot(2, 'b-3', 1.0, 1.30, 'normal'),
    ];
    const baseline = {
      slots: set1,
      report: analyzeConsistencySet(set1),
      capturedAtIso: '2027-01-02T00:00:00Z',
    };

    const set2Before: [
      PracticeServeSlot | null,
      PracticeServeSlot | null,
      PracticeServeSlot | null,
    ] = [
      makeSlot(0, 'n-1', 1.0, 1.28, 'normal'),
      makeSlot(1, 'n-2', 1.0, 1.32, 'normal'),
      makeSlot(2, 'n-3', 1.0, 1.30, 'normal'),
    ];

    const repBefore = analyzeConsistencySet(set2Before);
    expect(repBefore.orderSwitched).toBe(false);
    expect(repBefore.summaryHeadline).toBe('Your tossing hand peaked first in all 3 serves.');

    // Manually move Serve 2's knee straightening earlier than its tossing hand peak (0.75s < 1.00s)
    const editedAnalysis = applyUserEventOverride(set2Before[1]!.analysis, 'leg_extension', 0.75);
    const set2After: [
      PracticeServeSlot | null,
      PracticeServeSlot | null,
      PracticeServeSlot | null,
    ] = [set2Before[0], { ...set2Before[1]!, analysis: editedAnalysis }, set2Before[2]];

    const repAfter = analyzeConsistencySet(set2After);
    const followUpAfter = comparePracticeSets(baseline, set2After);
    const recapAfter = buildPracticeSetRecapText({
      slots: set2After,
      report: repAfter,
      includeImages: false,
    });

    // 1. Main finding updates immediately
    expect(repAfter.orderSwitched).toBe(true);
    expect(repAfter.summaryHeadline).toMatch(/order changed between Serve 1 and Serve 2/i);
    // 2. Recommended comparison switches to Watch what changed on Serve 1 vs Serve 2
    expect(repAfter.recommendedComparePair?.ctaLabel).toBe('Watch what changed');
    expect(repAfter.recommendedComparePair?.slotIndexA).toBe(0);
    expect(repAfter.recommendedComparePair?.slotIndexB).toBe(1);
    // 3. Follow-up comparison reflects 2 hand-first + 1 knees-first in Next set
    expect(followUpAfter.nextSetLine).toMatch(/hand first in 2 of 3, knees first in 1 of 3/i);
    // 4. Exported recap carries the exact same updated headline and manual mark provenance
    expect(recapAfter.findingHeadline).toBe(repAfter.summaryHeadline);
    expect(recapAfter.plainTextSummary).toMatch(/knees first, includes your mark/i);
  });

  it('reproduces and fixes the misleading Set 1 vs Set 2 comparison: picks a hand-first Set 1 serve vs a knees-first Set 2 serve instead of both Serve 1s', () => {
    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'm29-s1-1', 1.0, 1.35, 'normal'),
      makeSlot(1, 'm29-s1-2', 1.0, 1.32, 'normal'),
      makeSlot(2, 'm29-s1-3', 1.0, 1.30, 'normal'),
    ];
    const set2: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'm29-s2-1', 1.0, 1.35, 'normal'), // hand first!
      makeSlot(1, 'm29-s2-2', 1.0, 0.65, 'normal'), // knees first!
      makeSlot(2, 'm29-s2-3', 1.0, 0.70, 'normal'), // knees first!
    ];

    const summary = comparePracticeSets(
      { slots: set1, report: analyzeConsistencySet(set1), capturedAtIso: '2027-01-02T00:00:00Z' },
      set2,
    );

    expect(summary.firstSetLine).toBe('First set: hand first in 3 of 3.');
    expect(summary.nextSetLine).toBe('Next set: hand first in 1 of 3, knees first in 2 of 3.');
    expect(summary.pairSelectionMode).toBe('order_changed');
    expect(summary.representativePair).not.toBeNull();
    // MUST NOT pick Set 2 Serve 1 (hand-first)! Must pick one of the knees-first Set 2 serves (Serve 2 or Serve 3).
    expect(summary.representativePair!.nextSlot.slotIndex).not.toBe(0);
    expect([1, 2]).toContain(summary.representativePair!.nextSlot.slotIndex);
    // CTA must explicitly name the chosen serves and explain what changed
    expect(summary.representativePair!.ctaLabel).toMatch(/See what changed · Set 1 Serve [123] vs Set 2 Serve [23]/);
    expect(summary.pairSelectionReason).toMatch(/two different movement orders/i);
    // Mixed confirmed orders in Set 2 must NOT display a single misleading median!
    expect(summary.timingNote).toMatch(/Hand first by about/i);
    expect(summary.timingNote).toMatch(/mixed orders/i);
  });

  it('never says "Six serves" for a 3+1 session and reports accurate distinct attempt counts', () => {
    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'four-1', 1.0, 1.32, 'unknown'),
      makeSlot(1, 'four-2', 1.0, 1.30, 'unknown'),
      makeSlot(2, 'four-3', 1.0, 1.34, 'unknown'),
    ];
    const set2: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'four-4', 1.0, 1.28, 'unknown'),
      null,
      null,
    ];

    const summary = comparePracticeSets(
      { slots: set1, report: analyzeConsistencySet(set1), capturedAtIso: '2027-01-02T00:00:00Z' },
      set2,
    );

    expect(summary.totalDistinctAttempts).toBe(4);
    expect(summary.caveatLine).not.toMatch(/six serves/i);
    expect(summary.combinedHeadline).toBe(
      'First set: hand first in 3 of 3. Next set: hand first in 1 of 1.',
    );
  });

  it('withholds verified comparison when the only follow-up clip has hidden knees and offers Inspect unclear serve', () => {
    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'unc-s1-1', 1.0, 1.32, 'normal'),
      makeSlot(1, 'unc-s1-2', 1.0, 1.30, 'normal'),
      null,
    ];
    const set2: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'unc-s2-1', 1.0, 1.30, 'normal', { hideKnees: true }),
      null,
      null,
    ];

    const summary = comparePracticeSets(
      { slots: set1, report: analyzeConsistencySet(set1), capturedAtIso: '2027-01-02T00:00:00Z' },
      set2,
    );

    expect(summary.pairSelectionMode).toBe('unclear_followup');
    expect(summary.representativePair).toBeNull();
    expect(summary.followUpAction?.kind).toBe('inspect_unclear');
    expect(summary.followUpAction?.label).toBe('Inspect unclear serve');
    // Honestly labeled unverified side-by-side remains available
    expect(summary.unverifiedSideBySidePair).not.toBeNull();
  });

  it('displays signed movement directions for opposite-signed medians and partial confirmed-speed sample counts', () => {
    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'sgn-s1-1', 1.0, 1.40, 'normal'),
      makeSlot(1, 'sgn-s1-2', 1.0, 1.40, 'normal'),
      makeSlot(2, 'sgn-s1-3', 1.0, 1.38, 'unknown'), // only 2 of 3 confirmed normal-speed!
    ];
    const set2: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'sgn-s2-1', 1.0, 0.72, 'normal'),
      makeSlot(1, 'sgn-s2-2', 1.0, 0.75, 'normal'),
      makeSlot(2, 'sgn-s2-3', 1.0, 0.70, 'normal'),
    ];

    const summary = comparePracticeSets(
      { slots: set1, report: analyzeConsistencySet(set1), capturedAtIso: '2027-01-02T00:00:00Z' },
      set2,
    );

    expect(summary.timingNote).toMatch(/2 of 3 confirmed normal-speed/i);
    expect(summary.timingNote).toMatch(/Hand first by about/i);
    expect(summary.timingNote).toMatch(/Knees first by about/i);
    expect(summary.timingNote).toMatch(/Neither timing gap is automatically better/i);
    expect(summary.timingNote).not.toMatch(/improved|grade|score/i);
  });

  it('excludes a reused Set 1 delivery from Set 2 two-set recap counts and labels it explicitly', async () => {
    const { buildPracticeSetRecapText } = await import('../src/visualization/practiceRecap');
    const set1: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'rec-s1-1', 1.0, 1.30, 'normal', { fp: 'fp-shared-rec', startSec: 0, endSec: 2.5 }),
      makeSlot(1, 'rec-s1-2', 1.0, 1.32, 'normal', { fp: 'fp-s1-2' }),
      null,
    ];
    const set2: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] = [
      makeSlot(0, 'rec-s2-dup', 1.0, 1.30, 'normal', { fp: 'fp-shared-rec', startSec: 0.04, endSec: 2.46 }),
      makeSlot(1, 'rec-s2-fresh', 1.0, 0.70, 'normal', { fp: 'fp-s2-fresh' }),
      null,
    ];

    const summary = comparePracticeSets(
      { slots: set1, report: analyzeConsistencySet(set1), capturedAtIso: '2027-01-02T00:00:00Z' },
      set2,
    );
    const recap = buildPracticeSetRecapText({
      slots: set2,
      report: summary.cleanNextReport,
      includeImages: false,
      followUpComparison: summary,
    });

    expect(summary.totalDistinctAttempts).toBe(3);
    expect(recap.title).toMatch(/3 distinct attempts/i);
    expect(recap.serveLines[0]).toMatch(/Excluded duplicate of First set Serve 1/i);
    expect(recap.plainTextSummary).toMatch(/Next set: knees first in 1 of 1/i);
  });
});

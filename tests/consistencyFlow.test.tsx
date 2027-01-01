import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { analyzeConsistencySet } from '../src/analysis/consistencyAnalyzer';
import {
  buildPlainEnglishSummary,
  buildServeCoachingGuidance,
} from '../src/coaching/evidenceInterpreter';
import { analyzeServeTiming, type RawPoseObservation } from '../src/analysis/serveTimingDetector';
import { App } from '../src/App';
import type {
  PoseLandmark,
  PracticeServeSlot,
  RecordingSpeedScale,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../src/types/analysis';

vi.mock('../src/video/videoLoader', () => ({
  loadLocalVideoMetadata: vi.fn(),
}));

vi.mock('../src/analysis/pipeline', () => ({
  runServeAnalysisPipeline: vi.fn(),
}));

vi.mock('../src/video/frameExtractor', () => ({
  captureLocalFrameThumbnail: vi.fn().mockResolvedValue('data:image/jpeg;base64,thumb'),
}));

import { loadLocalVideoMetadata } from '../src/video/videoLoader';
import { runServeAnalysisPipeline } from '../src/analysis/pipeline';

function makeSyntheticObservations(
  tossPeakSec: number,
  kneeTroughSec: number,
  hideKnees = false,
): RawPoseObservation[] {
  const fps = 30;
  const durationSec = 2.5;
  const count = Math.round(fps * durationSec);
  const out: RawPoseObservation[] = [];

  for (let i = 0; i < count; i++) {
    const t = i / fps;
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.95,
    }));

    // Shoulders and hips
    lms[11] = { x: 0.48, y: 0.35, z: 0, visibility: 0.98 };
    lms[12] = { x: 0.52, y: 0.35, z: 0, visibility: 0.98 };
    lms[23] = { x: 0.48, y: 0.55, z: 0, visibility: hideKnees ? 0 : 0.98 };
    lms[24] = { x: 0.52, y: 0.55, z: 0, visibility: hideKnees ? 0 : 0.98 };

    // Left (tossing) wrist rises cleanly to peak at tossPeakSec then descends
    const dtToss = t - tossPeakSec;
    const wristLift = 0.24 * Math.exp(-(dtToss * dtToss) / (2 * 0.22 * 0.22));
    lms[15] = { x: 0.43, y: 0.46 - wristLift, z: 0, visibility: 0.97 };

    // Knees bend down to trough at kneeTroughSec then straighten cleanly
    const dtKnee = t - kneeTroughSec;
    const bendFactor = Math.exp(-(dtKnee * dtKnee) / (2 * 0.22 * 0.22));
    const kneeShiftX = 0.14 * bendFactor;
    const lowerVis = hideKnees ? 0 : 0.97;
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
  recordingSpeed: RecordingSpeedScale = 'normal',
): ServeTimingAnalysis {
  const obs = makeSyntheticObservations(tossPeakSec, kneeTroughSec, false);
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

function makeCroppedAnalysis(): ServeTimingAnalysis {
  const obs = makeSyntheticObservations(1.0, 1.28, true);
  const res = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 16 / 9,
    trimWindow: { startSec: 0, endSec: 2.5 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  res.recordingSpeed = 'normal';
  return res;
}

function makeVideo(id: string): VideoMetadata {
  return {
    fileName: `${id}.mp4`,
    fileSizeBytes: 500_000,
    mimeType: 'video/mp4',
    durationSec: 2.5,
    width: 1280,
    height: 720,
    aspectRatio: 16 / 9,
    orientation: 'landscape',
    objectUrl: `blob:test-${id}`,
  };
}

describe('analyzeConsistencySet — 3-serve practice set math, speed guards, cropped clips & result tags', () => {
  it('computes exact median and range across 3 distinct normal-speed recordings with caveated practice-set wording', () => {
    const s1 = makeSyntheticAnalysis(1.0, 1.20); // ~+200ms
    const s2 = makeSyntheticAnalysis(1.0, 1.32); // ~+320ms
    const s3 = makeSyntheticAnalysis(1.0, 1.44); // ~+440ms
    const slots: PracticeServeSlot[] = [
      {
        slotIndex: 0,
        label: 'Serve 1',
        video: makeVideo('s1'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: 'in',
        analysis: s1,
      },
      {
        slotIndex: 1,
        label: 'Serve 2',
        video: makeVideo('s2'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: 'long',
        analysis: s2,
      },
      {
        slotIndex: 2,
        label: 'Serve 3',
        video: makeVideo('s3'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: 'in',
        analysis: s3,
      },
    ];

    const report = analyzeConsistencySet(slots);
    expect(report.hasAllThreeUsable).toBe(true);
    expect(report.usableIntervals).toHaveLength(3);
    expect(report.excludedServes).toHaveLength(0);
    expect(report.medianMs).not.toBeNull();
    expect(report.rangeMs).not.toBeNull();
    expect(report.rangeMs!).toBeGreaterThan(150);
    expect(report.distinguishableSpread).toBe(true);
    expect(report.caveatLine).toMatch(/practice set/i);
    expect(report.caveatLine).toMatch(/not a permanent habit/i);
    // Suggests direct In vs Long comparison without claiming causation
    expect(report.resultComparisonSuggestion).toEqual({
      slotIndexA: 0,
      slotIndexB: 1,
      label: 'Compare Serve 1 (In) vs Serve 2 (Long)',
    });
  });

  it('never counts a cropped recording as 0 ms and identifies the missing evidence clearly', () => {
    const slots: PracticeServeSlot[] = [
      {
        slotIndex: 0,
        label: 'Serve 1',
        video: makeVideo('s1'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: null,
        analysis: makeSyntheticAnalysis(1.0, 1.28),
      },
      {
        slotIndex: 1,
        label: 'Serve 2',
        video: makeVideo('s2'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: null,
        analysis: makeSyntheticAnalysis(1.0, 1.32),
      },
      {
        slotIndex: 2,
        label: 'Serve 3',
        video: makeVideo('s3-cropped'),
        trimWindow: { startSec: 0, endSec: 2.4 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: null,
        analysis: makeCroppedAnalysis(),
      },
    ];

    const report = analyzeConsistencySet(slots);
    expect(report.hasAllThreeUsable).toBe(false);
    expect(report.usableIntervals).toHaveLength(2);
    expect(report.excludedServes).toHaveLength(1);
    expect(report.excludedServes[0].reasonKind).toBe('missing_moments');
    expect(report.excludedServes[0].missingLeg).toBe(true);
    expect(report.excludedServes[0].explanation).toMatch(/Serve 3/i);
    // Range must reflect only the 2 usable serves (~40ms), NOT a fabricated 0ms 3rd serve
    expect(report.rangeMs!).toBeLessThan(120);
  });

  it('withholds real-world millisecond claims for already-slowed-down and unknown-speed recordings', () => {
    const slowAnalysis = makeSyntheticAnalysis(1.0, 1.28, 'slow_motion');
    const unknownAnalysis = makeSyntheticAnalysis(1.0, 1.32, 'unknown');

    expect(buildPlainEnglishSummary(slowAnalysis).headline).toMatch(/Visual replay only/i);
    expect(buildPlainEnglishSummary(unknownAnalysis).headline).toMatch(/Visual replay only/i);
    expect(buildServeCoachingGuidance(slowAnalysis, 'long').observation).toMatch(/already slowed down/i);
    expect(buildServeCoachingGuidance(slowAnalysis, 'long').athleteReportedNote).toMatch(
      /does not detect ball flight/i,
    );

    const report = analyzeConsistencySet([
      {
        slotIndex: 0,
        label: 'Serve 1',
        video: makeVideo('s1'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: null,
        analysis: makeSyntheticAnalysis(1.0, 1.28, 'normal'),
      },
      {
        slotIndex: 1,
        label: 'Serve 2',
        video: makeVideo('s2-slow'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'slow_motion',
        resultTag: null,
        analysis: slowAnalysis,
      },
      {
        slotIndex: 2,
        label: 'Serve 3',
        video: makeVideo('s3-unknown'),
        trimWindow: { startSec: 0, endSec: 2.5 },
        dominantHand: 'right',
        recordingSpeed: 'unknown',
        resultTag: null,
        analysis: unknownAnalysis,
      },
    ]);

    expect(report.usableIntervals).toHaveLength(1);
    expect(report.excludedServes).toHaveLength(2);
    expect(report.excludedServes.every((e) => e.reasonKind === 'non_normal_speed')).toBe(true);
  });

  it('says differences are too small to distinguish at frame rate rather than ranking noise', () => {
    const identical = makeSyntheticAnalysis(1.0, 1.28, 'normal');
    const slots: PracticeServeSlot[] = [0, 1, 2].map((i) => ({
      slotIndex: i as 0 | 1 | 2,
      label: `Serve ${i + 1}`,
      video: makeVideo(`same-${i}`),
      trimWindow: { startSec: 0, endSec: 2.5 },
      dominantHand: 'right',
      recordingSpeed: 'normal',
      resultTag: null,
      analysis: identical,
    }));

    const report = analyzeConsistencySet(slots);
    expect(report.distinguishableSpread).toBe(false);
    expect(report.summarySentence).toMatch(/too small to distinguish at this frame rate/i);
  });
});

describe('App — Check my consistency workflow, cancellation, manual edit recomputation & Clear session', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs Serve 1 -> Check my consistency -> cancels Serve 2 while processing (preserving Serve 1) -> completes Serve 2 & 3 -> updates manual marker -> clears session', async () => {
    const v1 = makeVideo('serve1');
    const v2 = makeVideo('serve2');
    const v3 = makeVideo('serve3');
    const a1 = makeSyntheticAnalysis(1.0, 1.20);
    const a2 = makeSyntheticAnalysis(1.0, 1.40);
    const a3 = makeCroppedAnalysis();

    vi.mocked(loadLocalVideoMetadata)
      .mockResolvedValueOnce(v1)
      .mockResolvedValueOnce(v2)
      .mockResolvedValueOnce(v3);

    // 1st call: Serve 1 succeeds; 2nd call: Serve 2 waits on abort signal so we can test cancellation;
    // 3rd call: Serve 2 succeeds; 4th call: Serve 3 cropped succeeds.
    vi.mocked(runServeAnalysisPipeline)
      .mockResolvedValueOnce(a1)
      .mockImplementationOnce(
        ({ signal }) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              reject(new DOMException('Cancelled', 'AbortError'));
            });
          }),
      )
      .mockResolvedValueOnce(a2)
      .mockResolvedValueOnce(a3);

    render(<App verifiedReferenceOverride={null} />);

    // 1. Upload & analyze Serve 1
    fireEvent.change(document.getElementById('input-video-file')!, {
      target: { files: [new File(['1'], 'serve1.mp4', { type: 'video/mp4' })] },
    });
    await waitFor(() => expect(document.getElementById('btn-run-analysis')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-run-analysis')!);
    await waitFor(() => expect(document.getElementById('btn-check-consistency')).toBeInTheDocument());

    // Tag Serve 1 as "In" and open Check my consistency
    fireEvent.click(document.getElementById('btn-review-result-in')!);
    expect(document.getElementById('coaching-athlete-reported')!.textContent).toMatch(/In/);
    fireEvent.click(document.getElementById('btn-check-consistency')!);
    await waitFor(() => expect(document.getElementById('consistency-slot-1')).toBeInTheDocument());

    // 2. Add Serve 2, start analyzing, then CANCEL mid-run -> Serve 1 MUST stay preserved!
    fireEvent.change(document.getElementById('input-slot-file-2')!, {
      target: { files: [new File(['2'], 'serve2.mp4', { type: 'video/mp4' })] },
    });
    await waitFor(() => expect(document.getElementById('btn-run-analysis')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-run-analysis')!);
    await waitFor(() => expect(document.getElementById('btn-cancel-analysis')).toBeInTheDocument());
    expect(document.getElementById('analysis-progress-card')!.textContent).toMatch(/serve 2 of 3/i);
    fireEvent.click(document.getElementById('btn-cancel-analysis')!);
    await waitFor(() => expect(document.getElementById('analysis-error-alert')).toBeInTheDocument());

    // Run Serve 2 again -> succeeds
    fireEvent.click(document.getElementById('btn-run-analysis')!);
    await waitFor(() => expect(document.getElementById('consistency-slot-2')).toBeInTheDocument());
    expect(document.getElementById('consistency-slot-1')!.textContent).toMatch(/Serve 1/);

    // 3. Add Serve 3 (cropped) -> missing moment note appears, NOT counted as 0ms
    fireEvent.change(document.getElementById('input-slot-file-3')!, {
      target: { files: [new File(['3'], 'serve3.mp4', { type: 'video/mp4' })] },
    });
    await waitFor(() => expect(document.getElementById('btn-run-analysis')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-run-analysis')!);
    await waitFor(() => expect(document.getElementById('consistency-excluded-notes')).toBeInTheDocument());
    expect(document.getElementById('consistency-excluded-notes')!.textContent).toMatch(/Serve 3/i);

    // 4. Inspect Serve 3 & manually mark missing knee straightening -> consistency immediately recomputes with 3 usable serves!
    fireEvent.click(document.getElementById('btn-inspect-slot-3')!);
    await waitFor(() => expect(document.getElementById('btn-toggle-adjust-drawer')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-toggle-adjust-drawer')!);
    fireEvent.click(document.getElementById('btn-override-leg')!);
    // Navigate back to consistency -> Serve 3 now shows Manually marked badge & excluded notes disappear!
    fireEvent.click(document.getElementById('btn-check-consistency')!);
    await waitFor(() => expect(document.getElementById('consistency-slot-3')).toBeInTheDocument());
    expect(document.getElementById('consistency-slot-3')!.textContent).toMatch(/Manually marked/i);
    expect(document.getElementById('consistency-excluded-notes')).toBeNull();

    // 5. Clear session revokes all blob URLs and resets cleanly to Start
    fireEvent.click(document.getElementById('btn-clear-session')!);
    await waitFor(() => expect(document.getElementById('btn-choose-video')).toBeInTheDocument());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-serve1');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-serve2');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-serve3');
  });
});

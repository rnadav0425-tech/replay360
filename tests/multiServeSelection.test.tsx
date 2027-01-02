import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findOverlappingWindowIndex,
  isObjectUrlReferencedElsewhere,
  proposeServeWindowAroundPlayhead,
  shouldOfferMultiServeSelection,
} from '../src/analysis/multiServeSelection';
import { analyzeServeTiming } from '../src/analysis/serveTimingDetector';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark, ServeTimingAnalysis, TrimWindow, VideoMetadata } from '../src/types/analysis';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

let pipelineCalls: Array<{ trimWindow: TrimWindow; dominantHand: string; recordingSpeed?: string }> = [];
let analysisSeq = 0;

function makeServeResult(trimWindow: TrimWindow, tossOffset = 1.0, kneeOffset = 1.3): ServeTimingAnalysis {
  analysisSeq += 1;
  const start = trimWindow.startSec;
  const end = trimWindow.endSec;
  const tossSec = start + tossOffset;
  const kneeSec = start + kneeOffset;
  const obs = Array.from({ length: 85 }, (_, i) => {
    const ts = Number((start + (i / 84) * (end - start)).toFixed(4));
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.9,
    }));
    const lift = Math.exp(-((ts - tossSec) ** 2) / (2 * 0.24 * 0.24));
    lms[LANDMARK.LEFT_WRIST] = { x: 0.55, y: 0.52 - 0.36 * lift, z: 0, visibility: 0.95 };

    const bend = Math.exp(-((ts - kneeSec) ** 2) / (2 * 0.18 * 0.18));
    const kneeAngleDeg = 172 - 54 * bend;
    const rad = ((180 - kneeAngleDeg) * Math.PI) / 180;
    const hipY = 0.56;
    const segLen = 0.16;
    const kneeX = 0.5 + Math.sin(rad * 0.5) * segLen;
    const kneeY = hipY + Math.cos(rad * 0.5) * segLen;
    const ankleY = kneeY + Math.cos(rad * 0.5) * segLen;
    lms[LANDMARK.LEFT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_ANKLE] = { x: 0.5, y: ankleY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_ANKLE] = { x: 0.5, y: ankleY, z: 0, visibility: 0.95 };
    return { timestampSec: ts, landmarks: lms };
  });

  const res = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 16 / 9,
    trimWindow,
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  res.analysisId = `multi-${analysisSeq}`;
  res.recordingSpeed = 'normal';
  return res;
}

vi.mock('../src/video/videoLoader', async () => {
  const actual = await vi.importActual<typeof import('../src/video/videoLoader')>(
    '../src/video/videoLoader',
  );
  return {
    ...actual,
    loadLocalVideoMetadata: vi.fn(async (file: File): Promise<VideoMetadata> => ({
      fileName: file.name,
      fileSizeBytes: Math.max(4000, file.size),
      mimeType: file.type || 'video/mp4',
      durationSec: 18.0,
      width: 1280,
      height: 720,
      aspectRatio: 16 / 9,
      orientation: 'landscape',
      objectUrl: 'blob:http://localhost/long-practice-session',
      sourceFingerprint: 'fp-long-session-18s',
    })),
  };
});

vi.mock('../src/video/frameExtractor', async () => {
  const actual = await vi.importActual<typeof import('../src/video/frameExtractor')>(
    '../src/video/frameExtractor',
  );
  return {
    ...actual,
    sampleVideoFilmstrip: vi.fn(async ({ onProgress }) => {
      const thumbs = [
        { timestampSec: 0, dataUrl: 'data:image/jpeg;base64,F0' },
        { timestampSec: 6, dataUrl: 'data:image/jpeg;base64,F1' },
        { timestampSec: 12, dataUrl: 'data:image/jpeg;base64,F2' },
        { timestampSec: 17, dataUrl: 'data:image/jpeg;base64,F3' },
      ];
      thumbs.forEach((t, idx) => onProgress?.(idx + 1, thumbs.length, t));
      return thumbs;
    }),
    captureLocalFrameThumbnail: vi.fn(async () => 'data:image/jpeg;base64,MID_THUMB'),
  };
});

vi.mock('../src/analysis/pipeline', () => ({
  runServeAnalysisPipeline: vi.fn(async (params: {
    trimWindow: TrimWindow;
    dominantHand: string;
    recordingSpeed?: string;
    onProgress?: (p: { stage: string; fraction: number; currentFrame: number; totalFramesEstimate: number; message: string }) => void;
  }) => {
    pipelineCalls.push({
      trimWindow: params.trimWindow,
      dominantHand: params.dominantHand,
      recordingSpeed: params.recordingSpeed,
    });
    params.onProgress?.({
      stage: 'extracting_frames',
      fraction: 0.5,
      currentFrame: 10,
      totalFramesEstimate: 20,
      message: 'Measuring motion...',
    });
    const idx = pipelineCalls.length;
    return makeServeResult(params.trimWindow, 0.9, 1.15 + idx * 0.05);
  }),
}));

import App from '../src/App';

describe('One-Recording, Three-Serve Selection Flow', () => {
  beforeEach(() => {
    pipelineCalls = [];
    analysisSeq = 0;
  });

  it('proposes serve windows centered around the playhead, rejects >=60% overlaps, and ref-counts shared objectUrls safely', () => {
    expect(shouldOfferMultiServeSelection(2.5)).toBe(false);
    expect(shouldOfferMultiServeSelection(12.0)).toBe(true);

    // Anchored at 14.0s of a 60s practice video -> proposes ~12.9s..15.5s (NOT arbitrary 0..20s slice!)
    const p1 = proposeServeWindowAroundPlayhead({
      anchorSec: 14.0,
      durationSec: 60.0,
      existing: [],
    });
    expect(p1.overlapsExistingIndex).toBe(-1);
    expect(p1.window.startSec).toBeGreaterThan(12.0);
    expect(p1.window.endSec).toBeLessThan(16.0);

    // Attempting to mark almost the same spot flags overlap with Serve 1
    const pDup = proposeServeWindowAroundPlayhead({
      anchorSec: 14.3,
      durationSec: 60.0,
      existing: [{ id: 's1', ...p1.window }],
    });
    expect(pDup.overlapsExistingIndex).toBe(0);

    // Distinct serve later in video succeeds
    const p2 = proposeServeWindowAroundPlayhead({
      anchorSec: 32.0,
      durationSec: 60.0,
      existing: [{ id: 's1', ...p1.window }],
    });
    expect(p2.overlapsExistingIndex).toBe(-1);
    expect(
      findOverlappingWindowIndex(p2.window, [{ id: 's1', ...p1.window }]),
    ).toBe(-1);

    // Shared objectUrl stays protected when removing 1 slot while 2 other slots still reference it
    const sharedUrl = 'blob:http://localhost/shared';
    const fakeSlot = (slotIndex: 0 | 1 | 2) =>
      ({
        slotIndex,
        label: `Serve ${slotIndex + 1}`,
        video: { objectUrl: sharedUrl },
      }) as unknown as import('../src/types/analysis').PracticeServeSlot;
    expect(
      isObjectUrlReferencedElsewhere(sharedUrl, {
        practiceSlots: [fakeSlot(0), fakeSlot(1), fakeSlot(2)],
        excludeSlotIndex: 1,
      }),
    ).toBe(true);
    expect(
      isObjectUrlReferencedElsewhere(sharedUrl, {
        practiceSlots: [null, fakeSlot(1), null],
        excludeSlotIndex: 1,
      }),
    ).toBe(false);
  });

  it('lets an athlete mark 3 serves from 1 continuous recording, blocks overlap, supports Undo remove, and runs sequential analysis into the practice set', async () => {
    render(<App />);

    const file = new File(['practice-18s'], 'three-serves.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [file] } });
    await waitFor(() => expect(document.getElementById('btn-mode-multi-serve')).toBeInTheDocument());

    // Switch to "Review up to 3 serves from this video" + set Normal speed + Left-handed once
    fireEvent.click(document.getElementById('btn-mode-multi-serve')!);
    expect(document.getElementById('multi-serve-selector')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-hand-left')!);
    fireEvent.click(document.getElementById('btn-recording-speed-normal')!);

    // Mark Serve 1 around start (0.0s..2.6s)
    fireEvent.click(document.getElementById('btn-mark-serve-moment')!);
    expect(document.getElementById('multi-draft-editor')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-confirm-marked-serve')!);
    expect(document.getElementById('marked-serve-card-1')).toBeInTheDocument();
    expect(document.getElementById('btn-run-multi-analysis')!.textContent).toMatch(/Review 1 serve/i);

    // Attempt to mark Serve 2 at the same position -> overlap warning blocks confirmation!
    fireEvent.click(document.getElementById('btn-mark-serve-moment')!);
    expect(document.getElementById('multi-draft-overlap-warning')).toBeInTheDocument();
    expect(document.getElementById('btn-confirm-marked-serve')).toBeDisabled();

    // Slide draft sliders to Serve 2 window (6.0s..8.6s) -> overlap clears -> confirm Serve 2!
    fireEvent.change(document.getElementById('draft-trim-end')!, { target: { value: '8.6' } });
    fireEvent.change(document.getElementById('draft-trim-start')!, { target: { value: '6.0' } });
    expect(document.getElementById('multi-draft-overlap-warning')).toBeNull();
    fireEvent.click(document.getElementById('btn-confirm-marked-serve')!);
    expect(document.getElementById('marked-serve-card-2')).toBeInTheDocument();

    // Test Remove + Undo remove
    fireEvent.click(document.getElementById('btn-remove-marked-serve-2')!);
    expect(document.getElementById('marked-serve-card-2')).toBeNull();
    expect(document.getElementById('multi-undo-remove-bar')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-undo-remove-serve')!);
    expect(document.getElementById('marked-serve-card-2')).toBeInTheDocument();

    // Mark Serve 3 (12.0s..14.6s)
    fireEvent.click(document.getElementById('btn-mark-serve-moment')!);
    fireEvent.change(document.getElementById('draft-trim-end')!, { target: { value: '14.6' } });
    fireEvent.change(document.getElementById('draft-trim-start')!, { target: { value: '12.0' } });
    fireEvent.click(document.getElementById('btn-confirm-marked-serve')!);
    expect(document.getElementById('marked-serve-card-3')).toBeInTheDocument();

    // Primary button reads "Review 3 serves" -> run sequential batch analysis!
    const runBtn = document.getElementById('btn-run-multi-analysis')!;
    expect(runBtn.textContent).toMatch(/Review 3 serves/i);
    fireEvent.click(runBtn);

    // Lands straight in the 3-serve Consistency practice set with all 3 serves analyzed using shared hand & speed!
    await waitFor(() =>
      expect(document.getElementById('consistency-summary-headline')).toBeInTheDocument(),
    );
    expect(pipelineCalls).toHaveLength(3);
    expect(pipelineCalls.every((c) => c.dominantHand === 'left' && c.recordingSpeed === 'normal')).toBe(
      true,
    );
    expect(document.getElementById('consistency-usable-badge')!.textContent).toMatch(/Order visible in 3 of 3/i);
  });
});

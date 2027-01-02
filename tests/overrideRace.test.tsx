import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeServeTiming } from '../src/analysis/serveTimingDetector';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark, ServeTimingAnalysis, VideoMetadata } from '../src/types/analysis';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

interface DeferredThumb {
  url: string;
  timestampSec: number;
  resolve: (val: string | null) => void;
}

const deferredThumbs: DeferredThumb[] = [];
let analysisCounter = 0;

function makeServeAnalysis(tossSec = 1.0, kneeSec = 1.28): ServeTimingAnalysis {
  analysisCounter += 1;
  const obs = Array.from({ length: 85 }, (_, i) => {
    const ts = Number((0.2 + i * 0.025).toFixed(4));
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.9,
    }));
    const lift = Math.exp(-((ts - tossSec) ** 2) / (2 * 0.25 * 0.25));
    lms[LANDMARK.LEFT_WRIST] = { x: 0.55, y: 0.52 - 0.36 * lift, z: 0, visibility: 0.95 };

    const bend = Math.exp(-((ts - kneeSec) ** 2) / (2 * 0.2 * 0.2));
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
    aspectRatio: 1,
    trimWindow: { startSec: 0.2, endSec: 2.3 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  res.analysisId = `race-analysis-${analysisCounter}`;
  res.recordingSpeed = 'normal';
  res.tossWristPeak.thumbnailDataUrl = 'data:image/jpeg;base64,AUTO_TOSS';
  res.legExtensionOnset.thumbnailDataUrl = 'data:image/jpeg;base64,AUTO_LEG';
  return res;
}

let loadSeq = 0;

vi.mock('../src/video/videoLoader', async () => {
  const actual = await vi.importActual<typeof import('../src/video/videoLoader')>(
    '../src/video/videoLoader',
  );
  return {
    ...actual,
    loadLocalVideoMetadata: vi.fn(async (file: File): Promise<VideoMetadata> => {
      loadSeq += 1;
      return {
        fileName: file.name,
        fileSizeBytes: Math.max(1000, file.size),
        mimeType: file.type || 'video/mp4',
        durationSec: 2.5,
        width: 1280,
        height: 720,
        aspectRatio: 1280 / 720,
        orientation: 'landscape',
        objectUrl: `blob:http://localhost/race-video-${loadSeq}`,
        sourceFingerprint: `fp-race-${file.name}-${loadSeq}`,
      };
    }),
  };
});

vi.mock('../src/analysis/pipeline', () => ({
  runServeAnalysisPipeline: vi.fn(async () => makeServeAnalysis(1.0, 1.28)),
}));

vi.mock('../src/video/frameExtractor', async () => {
  const actual = await vi.importActual<typeof import('../src/video/frameExtractor')>(
    '../src/video/frameExtractor',
  );
  return {
    ...actual,
    captureLocalFrameThumbnail: vi.fn((url: string, timestampSec: number) => {
      return new Promise<string | null>((resolve) => {
        deferredThumbs.push({ url, timestampSec, resolve });
      });
    }),
  };
});

import App from '../src/App';

describe('App handleOverrideEvent — Asynchronous Thumbnail Race Protection', () => {
  beforeAll(async () => {
    // Pre-warm React.lazy chunk once before assertions so parallel Vitest module transform
    // latency never eats into waitFor's 1000ms budget (without weakening test assertions).
    await import('../src/components/ConsistencyScreen');
  });

  beforeEach(() => {
    deferredThumbs.length = 0;
    analysisCounter = 0;
    loadSeq = 0;
  });

  it('prevents out-of-order thumbnails from overwriting a newer edit, reversing Undo, or mutating a replaced clip in the 3-serve path', async () => {
    render(<App />);

    // 1. Upload Serve 1 -> Normal speed -> Analyze -> Open Consistency -> Inspect Serve 1 (slotIdx = 0)
    const file1 = new File(['serve1-bytes'], 'serve-1.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [file1] } });
    await waitFor(() => expect(document.getElementById('btn-run-analysis')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-recording-speed-normal')!);
    fireEvent.click(document.getElementById('btn-run-analysis')!);
    await waitFor(() => expect(document.getElementById('main-finding-card')).toBeInTheDocument());

    fireEvent.click(document.getElementById('btn-check-consistency')!);
    await waitFor(() => expect(document.getElementById('consistency-slot-1')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-inspect-slot-1')!);
    await waitFor(() => expect(document.getElementById('review-video')).toBeInTheDocument());

    // 2. Make TWO rapid edits on tossing hand: Edit A (step +2 frames -> 1.05s), then Edit B (step +4 more -> 1.15s)
    fireEvent.click(document.getElementById('btn-wrong-frame-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-save-toss_peak')!);

    await waitFor(() => expect(deferredThumbs.length).toBe(1));
    const timeA = deferredThumbs[0].timestampSec;
    expect(timeA).toBeGreaterThan(1.0);
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain(
      `${timeA.toFixed(2)}s`,
    );

    // Immediately make Edit B further ahead BEFORE Edit A's thumbnail resolves
    fireEvent.click(document.getElementById('btn-wrong-frame-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-save-toss_peak')!);

    await waitFor(() => expect(deferredThumbs.length).toBe(2));
    const timeB = deferredThumbs[1].timestampSec;
    expect(timeB).toBeGreaterThan(timeA);
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain(
      `${timeB.toFixed(2)}s`,
    );

    // Resolve Edit B FIRST (newest), then resolve Edit A LATE (stale!)
    await act(async () => {
      deferredThumbs[1].resolve('data:image/jpeg;base64,THUMB_EDIT_B');
      await Promise.resolve();
    });
    await act(async () => {
      deferredThumbs[0].resolve('data:image/jpeg;base64,THUMB_STALE_A');
      await Promise.resolve();
    });

    // Timestamp MUST remain timeB and thumbnail MUST remain THUMB_EDIT_B (NEVER overwritten by THUMB_STALE_A!)
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain(
      `${timeB.toFixed(2)}s`,
    );
    const thumbImg = document.querySelector('#moment-card-toss_peak img') as HTMLImageElement;
    expect(thumbImg.src).toContain('THUMB_EDIT_B');

    // 3. Repeat with UNDO: start Edit C, immediately click Undo BEFORE Edit C's thumbnail resolves
    fireEvent.click(document.getElementById('btn-wrong-frame-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-save-toss_peak')!);
    await waitFor(() => expect(deferredThumbs.length).toBe(3));
    const timeC = deferredThumbs[2].timestampSec;
    expect(timeC).toBeGreaterThan(timeB);

    // Click Undo while Edit C's thumbnail is still in flight -> restores timeB immediately
    fireEvent.click(document.getElementById('btn-inline-undo-mark')!);
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain(
      `${timeB.toFixed(2)}s`,
    );

    // Now resolve Edit C's late thumbnail — MUST NOT reverse Undo back to timeC!
    await act(async () => {
      deferredThumbs[2].resolve('data:image/jpeg;base64,THUMB_ZOMBIE_C');
      await Promise.resolve();
    });
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain(
      `${timeB.toFixed(2)}s`,
    );
    expect(document.getElementById('moment-card-toss_peak')!.textContent).not.toContain(
      `${timeC.toFixed(2)}s`,
    );

    // Also test Reset to auto while another thumbnail is in flight
    const countBeforeResetEdit = deferredThumbs.length;
    fireEvent.click(document.getElementById('btn-wrong-frame-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-save-toss_peak')!);
    await waitFor(() => expect(deferredThumbs.length).toBe(countBeforeResetEdit + 1));
    const resetEditIdx = deferredThumbs.length - 1;
    fireEvent.click(document.getElementById('btn-wrong-frame-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-reset-toss_peak')!);
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain('Estimated');
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain('1.00s');
    await act(async () => {
      deferredThumbs[resetEditIdx].resolve('data:image/jpeg;base64,THUMB_ZOMBIE_RESET');
      await Promise.resolve();
    });
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain('Estimated');
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain('1.00s');
    expect(document.getElementById('coaching-evidence-layer')!.textContent).toMatch(
      /What the camera saw$/i,
    );

    // 4. Repeat with CLIP REPLACEMENT: start Edit E, then replace with a fresh serve clip BEFORE thumbnail resolves
    const countBeforeReplaceEdit = deferredThumbs.length;
    fireEvent.click(document.getElementById('btn-wrong-frame-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-step-fwd-toss_peak')!);
    fireEvent.click(document.getElementById('btn-inline-save-toss_peak')!);
    await waitFor(() => expect(deferredThumbs.length).toBe(countBeforeReplaceEdit + 1));
    const replaceEditIdx = deferredThumbs.length - 1;

    const file2 = new File(['serve2-bytes'], 'serve-2.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-try-another-serve')!, {
      target: { files: [file2] },
    });
    await waitFor(() => expect(document.getElementById('btn-run-analysis')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-recording-speed-normal')!);
    fireEvent.click(document.getElementById('btn-run-analysis')!);
    await waitFor(() => expect(document.getElementById('main-finding-card')).toBeInTheDocument());

    // Resolve Edit E from the previous clip late — MUST NOT touch the new clip!
    await act(async () => {
      deferredThumbs[replaceEditIdx].resolve('data:image/jpeg;base64,THUMB_OLD_CLIP_E');
      await Promise.resolve();
    });
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain('Estimated');
    expect(document.getElementById('moment-card-toss_peak')!.textContent).toContain('1.00s');
    const newThumbImg = document.querySelector('#moment-card-toss_peak img') as HTMLImageElement;
    expect(newThumbImg.src).toContain('AUTO_TOSS');
  });

  it('clearing the session during an in-flight analysis aborts cleanly and ignores late results', async () => {
    const pipelineMod = await import('../src/analysis/pipeline');
    let resolvePendingAnalysis: ((val: ServeTimingAnalysis) => void) | null = null;
    vi.mocked(pipelineMod.runServeAnalysisPipeline).mockImplementationOnce(
      () =>
        new Promise<ServeTimingAnalysis>((resolve) => {
          resolvePendingAnalysis = resolve;
        }),
    );

    render(<App />);
    const file = new File(['in-flight-bytes'], 'inflight.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [file] } });
    await waitFor(() => expect(document.getElementById('btn-run-analysis')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-run-analysis')!);
    await waitFor(() => expect(document.getElementById('btn-cancel-analysis')).toBeInTheDocument());

    // Tap Clear session while analysis is still in flight
    fireEvent.click(document.getElementById('btn-clear-session')!);
    await waitFor(() => expect(document.getElementById('btn-choose-video')).toBeInTheDocument());

    // Resolve the stale in-flight analysis late — MUST NOT leave Start screen or populate Review!
    await act(async () => {
      resolvePendingAnalysis?.(makeServeAnalysis(1.0, 1.28));
      await Promise.resolve();
    });
    expect(document.getElementById('btn-choose-video')).toBeInTheDocument();
    expect(document.getElementById('main-finding-card')).toBeNull();
  });
});

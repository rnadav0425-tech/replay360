import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeServeTiming } from '../src/analysis/serveTimingDetector';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark, ServeTimingAnalysis, VideoMetadata } from '../src/types/analysis';

const loadLocalVideoMetadataMock = vi.fn();
const runServeAnalysisPipelineMock = vi.fn();

vi.mock('../src/video/videoLoader', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/video/videoLoader')>();
  return {
    ...actual,
    loadLocalVideoMetadata: (...args: unknown[]) => loadLocalVideoMetadataMock(...args),
  };
});

vi.mock('../src/analysis/pipeline', () => ({
  runServeAnalysisPipeline: (...args: unknown[]) => runServeAnalysisPipelineMock(...args),
}));

vi.mock('../src/video/frameExtractor', () => ({
  captureLocalFrameThumbnail: vi.fn().mockResolvedValue(null),
}));

import { App } from '../src/App';

function makeServeAnalysis(params: {
  dominantHand: 'right' | 'left';
  trimWindow: { startSec: number; endSec: number };
  tossPeakSec: number;
  kneeTroughSec: number;
}): ServeTimingAnalysis {
  const { dominantHand, trimWindow, tossPeakSec, kneeTroughSec } = params;
  const fps = 25;
  const count = Math.max(10, Math.round((trimWindow.endSec - trimWindow.startSec) * fps) + 1);
  const obs = Array.from({ length: count }, (_, idx) => {
    const ts = trimWindow.startSec + idx / fps;
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.92,
    }));

    const lift = Math.exp(-((ts - tossPeakSec) ** 2) / (2 * 0.22 * 0.22));
    const tossingWristIdx = dominantHand === 'right' ? LANDMARK.LEFT_WRIST : LANDMARK.RIGHT_WRIST;
    const tossingElbowIdx = dominantHand === 'right' ? LANDMARK.LEFT_ELBOW : LANDMARK.RIGHT_ELBOW;
    lms[LANDMARK.LEFT_SHOULDER] = { x: 0.48, y: 0.34, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_SHOULDER] = { x: 0.52, y: 0.34, z: 0, visibility: 0.95 };
    lms[tossingElbowIdx] = { x: 0.52, y: 0.42 - 0.16 * lift, z: 0, visibility: 0.95 };
    lms[tossingWristIdx] = { x: 0.55, y: 0.52 - 0.36 * lift, z: 0, visibility: 0.95 };

    const sigma = ts <= kneeTroughSec ? 0.24 : 0.14;
    const bend = Math.exp(-((ts - kneeTroughSec) ** 2) / (2 * sigma * sigma));
    const angleDeg = 175 - 55 * bend;
    const rad = ((180 - angleDeg) * Math.PI) / 180;
    const hipY = 0.56;
    const segLen = 0.16;
    const kneeX = 0.5 + Math.sin(rad * 0.5) * segLen;
    const kneeY = hipY + Math.cos(rad * 0.5) * segLen;
    const ankleY = kneeY + Math.cos(rad * 0.5) * segLen;

    lms[LANDMARK.LEFT_HIP] = { x: 0.49, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.51, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_ANKLE] = { x: 0.49, y: ankleY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_ANKLE] = { x: 0.51, y: ankleY, z: 0, visibility: 0.95 };

    return { timestampSec: ts, landmarks: lms };
  });

  return analyzeServeTiming({
    observations: obs,
    dominantHand,
    aspectRatio: 16 / 9,
    trimWindow,
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
}

function makeVideoMeta(name: string, durationSec: number): VideoMetadata {
  return {
    fileName: name,
    fileSizeBytes: 250000,
    mimeType: 'video/mp4',
    durationSec,
    width: 1280,
    height: 720,
    aspectRatio: 16 / 9,
    orientation: 'landscape',
    objectUrl: `blob:http://localhost/${name}-${Math.random().toString(36).slice(2)}`,
  };
}

describe('App comparison flows — Serve B independent setup, safe cancellation, and verified-reference wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  it('gives Serve B its own trim + handedness setup, preserves Serve A on cancel, and supports left-handed vs right-handed comparison', async () => {
    loadLocalVideoMetadataMock.mockImplementation(async (file: File) =>
      makeVideoMeta(file.name, file.name.includes('serve-b') ? 3.0 : 2.5),
    );
    runServeAnalysisPipelineMock.mockImplementation(async (opts: {
      video: VideoMetadata;
      trimWindow: { startSec: number; endSec: number };
      dominantHand: 'right' | 'left';
    }) =>
      makeServeAnalysis({
        dominantHand: opts.dominantHand,
        trimWindow: opts.trimWindow,
        tossPeakSec: opts.video.displayLabel === 'Serve B' ? 1.1 : 1.0,
        kneeTroughSec: opts.video.displayLabel === 'Serve B' ? 1.6 : 1.28,
      }),
    );

    render(<App verifiedReferenceOverride={null} />);

    // 1. Upload Serve A (right-handed) -> Setup -> Analyze -> Review
    const fileA = new File(['a'], 'serve-a.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [fileA] } });
    await screen.findByRole('button', { name: /Analyze serve/i });
    fireEvent.click(screen.getByRole('button', { name: /Analyze serve/i }));
    await screen.findByRole('button', { name: /Compare with another serve/i });

    // Synchronized Zverev comparison button MUST stay hidden when only YouTube viewing demo is available
    expect(
      screen.queryByRole('button', { name: /Compare my serve with Alexander Zverev/i }),
    ).not.toBeInTheDocument();

    const serveATossBefore = document.querySelector('#moment-card-toss_peak .moment-card-time')!.textContent;

    // 2. Pick Serve B -> opens independent Serve B setup -> Cancel MUST preserve Serve A intact!
    const fileB = new File(['b'], 'serve-b.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-compare-video-file')!, {
      target: { files: [fileB] },
    });
    await screen.findByText(/Prepare Serve B for comparison/i);

    fireEvent.click(document.getElementById('btn-cancel-serve-b-setup')!);
    await screen.findByRole('button', { name: /Compare with another serve/i });
    expect(document.querySelector('#moment-card-toss_peak .moment-card-time')!.textContent).toBe(
      serveATossBefore,
    );

    // 3. Pick Serve B again -> set Left-handed AND trim Serve B independently (+0.1s start, -0.1s end)
    fireEvent.change(document.getElementById('input-compare-video-file')!, {
      target: { files: [fileB] },
    });
    await screen.findByText(/Prepare Serve B for comparison/i);

    fireEvent.click(document.getElementById('btn-hand-left')!);
    const plusStartBtn = screen.getAllByRole('button', { name: /\+0\.1s/i })[0];
    const minusEndBtn = screen.getAllByRole('button', { name: /−0\.1s/i })[1];
    fireEvent.click(plusStartBtn);
    fireEvent.click(plusStartBtn); // startSec = 0.20
    fireEvent.click(minusEndBtn); // endSec = 2.90

    fireEvent.click(screen.getByRole('button', { name: /Analyze Serve B & compare/i }));
    await screen.findByText('Serve B');

    // Verify Serve B was analyzed with its OWN left-handed setting and independent trim window!
    expect(runServeAnalysisPipelineMock).toHaveBeenCalledTimes(2);
    const serveBCall = runServeAnalysisPipelineMock.mock.calls[1][0];
    expect(serveBCall.dominantHand).toBe('left');
    expect(serveBCall.trimWindow.startSec).toBeCloseTo(0.2, 2);
    expect(serveBCall.trimWindow.endSec).toBeCloseTo(2.9, 2);

    // CompareScreen shows Serve B, Replace video, and distinct handedness in Technical details
    expect(screen.getByText('Your serve')).toBeInTheDocument();
    expect(screen.getByText('Serve B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Replace video/i })).toBeInTheDocument();
    expect(screen.queryByText(/Second serve/i)).not.toBeInTheDocument();

    fireEvent.click(document.getElementById('btn-compare-tech-toggle')!);
    expect(screen.getByText(/Right · 0\.00–2\.50s/i)).toBeInTheDocument();
    expect(screen.getByText(/Left · 0\.20–2\.90s/i)).toBeInTheDocument();
  });

  it('wires onCompareWithVerifiedReference when a verified reference exists and preserves Serve A video, trim, handedness, and manual overrides', async () => {
    loadLocalVideoMetadataMock.mockImplementation(async (file: File) =>
      makeVideoMeta(file.name, 2.5),
    );
    runServeAnalysisPipelineMock.mockImplementation(async (opts: {
      video: VideoMetadata;
      trimWindow: { startSec: number; endSec: number };
      dominantHand: 'right' | 'left';
    }) =>
      makeServeAnalysis({
        dominantHand: opts.dominantHand,
        trimWindow: opts.trimWindow,
        tossPeakSec: opts.video.isReferenceClip ? 0.92 : 1.0,
        kneeTroughSec: opts.video.isReferenceClip ? 1.46 : 1.28,
      }),
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('.json')) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(new Uint8Array([0, 1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4' },
      });
    });

    render(
      <App
        verifiedReferenceOverride={{
          id: 'zverev-first-serve',
          playerName: 'Alexander Zverev',
          subtitle: 'First serve',
          serveType: 'first_serve',
          videoUrl: '/reference/zverev-first-serve.mp4',
          precomputedUrl: '/reference/zverev-first-serve.json',
          creditLine: 'Verified source · Not an endorsement',
          dominantHand: 'right',
        }}
      />,
    );

    // Upload Serve A, set Left-handed and custom trim, analyze
    const fileA = new File(['a'], 'serve-a.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [fileA] } });
    await screen.findByRole('button', { name: /Analyze serve/i });
    fireEvent.click(document.getElementById('btn-hand-left')!);
    fireEvent.click(screen.getAllByRole('button', { name: /\+0\.1s/i })[0]); // startSec = 0.10
    fireEvent.click(screen.getByRole('button', { name: /Analyze serve/i }));

    // ReviewScreen shows Compare my serve with Alexander Zverev
    const compareRefBtn = await screen.findByRole('button', {
      name: /Compare my serve with Alexander Zverev/i,
    });

    // Apply a manual frame override on Serve A before comparing
    fireEvent.click(document.getElementById('btn-toggle-adjust-drawer')!);
    fireEvent.click(document.getElementById('btn-override-toss')!);
    await waitFor(() => {
      expect(screen.getAllByText('Manually marked').length).toBeGreaterThanOrEqual(1);
    });

    // Trigger wired onCompareWithVerifiedReference handler
    fireEvent.click(compareRefBtn);
    await screen.findByText('Alexander Zverev');

    // Verify CompareScreen preserved Serve A's manual marker, left-handed setting, and 0.10-2.50s trim!
    expect(screen.getByText('Your serve')).toBeInTheDocument();
    expect(screen.getByText('Alexander Zverev')).toBeInTheDocument();
    expect(screen.getByText('Manually marked')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-compare-tech-toggle')!);
    expect(screen.getByText(/Left · 0\.10–2\.50s/i)).toBeInTheDocument();
    expect(screen.getByText(/Right · 0\.00–2\.50s/i)).toBeInTheDocument();

    fetchSpy.mockRestore();
  });
});

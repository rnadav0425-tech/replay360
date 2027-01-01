import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { analyzeServeTiming, applyUserEventOverride } from '../src/analysis/serveTimingDetector';
import { buildValidationReportMarkdown } from '../src/coaching/evidenceInterpreter';
import { ReviewScreen } from '../src/components/ReviewScreen';
import { StartScreen } from '../src/components/StartScreen';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark, ServeTimingAnalysis, VideoMetadata } from '../src/types/analysis';

// Minimal ResizeObserver mock for jsdom
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

const mockVideo: VideoMetadata = {
  fileName: 'IMG_9941_Jane_Doe_Private_Serve.MOV',
  fileSizeBytes: 2_000_000,
  mimeType: 'video/mp4',
  durationSec: 2.4,
  width: 1080,
  height: 1920,
  aspectRatio: 1080 / 1920,
  orientation: 'portrait',
  objectUrl: 'blob:http://localhost/mock-video',
};

function makeEmptyAnalysis(): ServeTimingAnalysis {
  return analyzeServeTiming({
    observations: Array.from({ length: 30 }, (_, i) => ({
      timestampSec: Number((0.2 + i * 0.033).toFixed(4)),
      landmarks: [],
    })),
    dominantHand: 'right',
    aspectRatio: mockVideo.aspectRatio,
    trimWindow: { startSec: 0.2, endSec: 1.2 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
}

function makePartialServeAnalysis(): ServeTimingAnalysis {
  // Visible tossing wrist peak at 1.0s, but lower body hidden
  const obs = Array.from({ length: 85 }, (_, i) => {
    const ts = Number((0.2 + i * 0.025).toFixed(4));
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.9,
    }));
    const lift = Math.exp(-((ts - 1.0) ** 2) / (2 * 0.28 * 0.28));
    lms[LANDMARK.LEFT_WRIST] = { x: 0.55, y: 0.52 - 0.36 * lift, z: 0, visibility: 0.95 };
    for (const idx of [
      LANDMARK.LEFT_HIP,
      LANDMARK.RIGHT_HIP,
      LANDMARK.LEFT_KNEE,
      LANDMARK.RIGHT_KNEE,
      LANDMARK.LEFT_ANKLE,
      LANDMARK.RIGHT_ANKLE,
    ]) {
      lms[idx] = { x: 0.5, y: 0.7, z: 0, visibility: 0.05 };
    }
    return { timestampSec: ts, landmarks: lms };
  });

  return analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 1,
    trimWindow: { startSec: 0.2, endSec: 2.3 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
}

function makeFullServeAnalysis(): ServeTimingAnalysis {
  // Controlled full serve with toss peak at 1.00s and knee extension onset around 1.28s
  const obs = Array.from({ length: 85 }, (_, i) => {
    const ts = Number((0.2 + i * 0.025).toFixed(4));
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.9,
    }));
    const lift = Math.exp(-((ts - 1.0) ** 2) / (2 * 0.28 * 0.28));
    lms[LANDMARK.LEFT_SHOULDER] = { x: 0.5, y: 0.36, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_ELBOW] = { x: 0.52, y: 0.44 - 0.2 * lift, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_WRIST] = { x: 0.55, y: 0.52 - 0.36 * lift, z: 0, visibility: 0.95 };

    // Knee bend trough at 1.25s opening sharply through 1.65s
    const bend = Math.exp(-((ts - 1.25) ** 2) / (2 * 0.2 * 0.2));
    const kneeAngleDeg = 172 - 54 * bend;
    const rad = ((180 - kneeAngleDeg) * Math.PI) / 180;
    const hipY = 0.56;
    const segLen = 0.16;
    const kneeX = 0.5 + Math.sin(rad * 0.5) * segLen;
    const kneeY = hipY + Math.cos(rad * 0.5) * segLen;
    const ankleX = 0.5;
    const ankleY = kneeY + Math.cos(rad * 0.5) * segLen;

    lms[LANDMARK.LEFT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_ANKLE] = { x: ankleX, y: ankleY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_ANKLE] = { x: ankleX, y: ankleY, z: 0, visibility: 0.95 };

    return { timestampSec: ts, landmarks: lms };
  });

  return analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 1,
    trimWindow: { startSec: 0.2, endSec: 2.3 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
}

describe('Athlete Review UI & Show-Me-A-Real-Serve workflows', () => {
  it('StartScreen keeps Choose video primary, Record secondary, and exposes Try a real serve beside playable preview', () => {
    const onTrySampleServe = vi.fn();
    render(
      <StartScreen
        isLoadingVideo={false}
        errorMessage={null}
        onSelectFile={vi.fn()}
        onTrySampleServe={onTrySampleServe}
        onDismissError={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /Choose video/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Record/i })).toBeInTheDocument();
    const trySampleBtn = screen.getByRole('button', { name: /Try a real serve/i });
    expect(trySampleBtn).toBeInTheDocument();
    expect(document.getElementById('sample-serve-preview-video')).toBeInTheDocument();

    fireEvent.click(trySampleBtn);
    expect(onTrySampleServe).toHaveBeenCalledTimes(1);
  });

  it('renders ONE concise recovery card when no player is detected instead of repetitive unavailable cards', () => {
    const analysis = makeEmptyAnalysis();

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={analysis}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(screen.getByText(/We couldn’t see a player clearly enough/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Adjust clip/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /How to film/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Choose another video/i })).toBeInTheDocument();
    expect(screen.queryByText(/unavailable confidence/i)).not.toBeInTheDocument();
  });

  it('shows plain-English explanation on a partial analysis naming which moment succeeded and why the other failed', () => {
    const partial = makePartialServeAnalysis();
    expect(partial.status).toBe('partial');

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={partial}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(screen.getByText(/Tossing hand found — knees couldn’t be verified/i)).toBeInTheDocument();
    expect(screen.getByText(/No timing difference was estimated/i)).toBeInTheDocument();
    expect(screen.getByText('Estimated')).toBeInTheDocument();
    expect(screen.getAllByText("Couldn't verify").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Slow-mo replay/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pause on frame/i })).toBeInTheDocument();
  });

  it('REGRESSION: no-player blind review keeps comparison table and Copy report visible after Reveal', () => {
    const empty = makeEmptyAnalysis();

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={empty}
        blindValidationInitial={true}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(screen.getByText(/Mark both moments by eye first/i)).toBeInTheDocument();
    const markButtons = screen.getAllByRole('button', { name: /Mark 0\.20s/i });
    fireEvent.click(markButtons[0]);
    fireEvent.click(screen.getByRole('button', { name: /Reveal estimate & compare/i }));

    // Both the clean no-person explanation AND the blind comparison / Copy report must remain visible
    expect(screen.getByText(/We couldn’t see a player clearly enough/i)).toBeInTheDocument();
    expect(screen.getByText(/Blind Validation Comparison/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy report/i })).toBeInTheDocument();
  });

  it('REGRESSION: keyboard shortcuts cannot reveal automatic timing window or overlays before user finishes marking', () => {
    const full = makeFullServeAnalysis();
    expect(full.tossWristPeak.detected).toBe(true);
    expect(full.legExtensionOnset.detected).toBe(true);

    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={full}
        blindValidationInitial={true}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    const videoEl = document.getElementById('review-video') as HTMLVideoElement;
    expect(videoEl).toBeTruthy();
    expect(videoEl.currentTime).toBeCloseTo(0.2, 2);

    // Attempt to enable event looping (L) and replay (R) or toggle overlay (H) while blind-locked
    fireEvent.keyDown(window, { key: 'l' });
    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.keyDown(window, { key: 'h' });

    // Playhead must stay at trimWindow.startSec (0.20s), NEVER jump to automatic loop window (~0.65s)
    expect(videoEl.currentTime).toBeCloseTo(0.2, 2);
    expect(document.getElementById('marker-toss-peak')).not.toBeInTheDocument();
    expect(document.getElementById('marker-leg-extension')).not.toBeInTheDocument();

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('REGRESSION: copied validation reports omit original personal filenames by default', async () => {
    const partial = makePartialServeAnalysis();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={partial}
        blindValidationInitial={true}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    const markButtons = screen.getAllByRole('button', { name: /Mark 0\.20s/i });
    fireEvent.click(markButtons[0]);
    fireEvent.click(screen.getByRole('button', { name: /Reveal estimate & compare/i }));
    fireEvent.click(screen.getByRole('button', { name: /Copy report/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copiedText = writeText.mock.calls[0][0] as string;
    expect(copiedText).toContain('Local serve clip');
    expect(copiedText).not.toContain('IMG_9941');
    expect(copiedText).not.toContain('Jane_Doe');

    // Bundled sample clip uses generic cleared sample label without leaking local paths
    const sampleReport = buildValidationReportMarkdown({
      video: { ...mockVideo, isBundledSample: true, fileName: 'sample-serve-side-view.mp4' },
      analysis: partial,
      blind: {
        tossPeakSec: 1.0,
        legExtensionSec: null,
        revealed: true,
        classification: 'match',
        note: '',
      },
    });
    expect(sampleReport).toContain('Cleared sample clip');
    expect(sampleReport).not.toContain('sample-serve-side-view.mp4');
  });

  it('starts normal-speed 1x replay, shows clear Play serve button if autoplay is blocked, and lets tapping a finding replay in slow motion', async () => {
    const full = makeFullServeAnalysis();
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new Error('Autoplay blocked'))
      .mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={full}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    const videoEl = document.getElementById('review-video') as HTMLVideoElement;
    expect(videoEl.playbackRate).toBe(1);

    // Clear Play serve overlay button appears when browser blocks autoplay
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Play serve/i })).toBeInTheDocument();
    });

    // Tapping the tossing-hand finding replays the surrounding window at 0.25x slow motion
    const tossCard = document.getElementById('moment-card-toss_peak')!;
    fireEvent.click(tossCard);
    expect(videoEl.playbackRate).toBe(0.25);

    // Clicking "Pause on frame" jumps right to the estimated timestamp and pauses
    const pauseOnFrameBtn = document.getElementById('btn-show-toss_peak')!;
    fireEvent.click(pauseOnFrameBtn);
    expect(videoEl.currentTime).toBeCloseTo(full.tossWristPeak.timestampSec!, 2);

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('preserves no-person warning and labels timing Manually marked when user places two manual markers', () => {
    const base = makeEmptyAnalysis();
    const withBoth = applyUserEventOverride(
      applyUserEventOverride(base, 'toss_peak', 0.9),
      'leg_extension',
      1.1,
    );

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={withBoth}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/Automatic player detection did not find a player in this clip/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Manually marked/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: /Replay both in slow motion/i })).toBeInTheDocument();
  });
});

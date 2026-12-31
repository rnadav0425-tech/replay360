import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { analyzeServeTiming, applyUserEventOverride } from '../src/analysis/serveTimingDetector';
import { ReviewScreen } from '../src/components/ReviewScreen';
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
  fileName: 'serve_test.mp4',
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
    // Hide lower body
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

describe('Athlete Review UI workflows (Milestone 1.5)', () => {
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
    // Must NOT show repetitive unavailable cards or empty dashboard
    expect(screen.queryByText(/unavailable confidence/i)).not.toBeInTheDocument();
  });

  it('shows only the supported estimate on a partial analysis and explains why the other moment failed', () => {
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

    expect(screen.getByText(/Only one moment could be verified/i)).toBeInTheDocument();
    expect(screen.getByText('Estimated')).toBeInTheDocument();
    expect(screen.getAllByText("Couldn't verify").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Show me/i })).toBeInTheDocument();
  });

  it('supports Blind Validation Mode: hides automatic estimates until user marks visually and clicks Reveal', () => {
    const partial = makePartialServeAnalysis();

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

    // Automatic estimate must be hidden behind blind gate
    expect(screen.getByText(/Mark both moments by eye first/i)).toBeInTheDocument();
    expect(screen.queryByText(/Only one moment could be verified/i)).not.toBeInTheDocument();

    // Mark both moments visually, then reveal
    const markButtons = screen.getAllByRole('button', { name: /Mark 0\.20s/i });
    fireEvent.click(markButtons[0]);
    fireEvent.click(markButtons[1]);
    const revealBtn = screen.getByRole('button', { name: /Reveal estimate & compare/i });
    expect(revealBtn).not.toBeDisabled();
    fireEvent.click(revealBtn);

    // Side-by-side comparison table and Copy report button now appear
    expect(screen.getByText(/Blind Validation Comparison/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy report/i })).toBeInTheDocument();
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

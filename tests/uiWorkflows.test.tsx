import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { analyzeServeTiming, applyUserEventOverride } from '../src/analysis/serveTimingDetector';
import { buildValidationReportMarkdown } from '../src/coaching/evidenceInterpreter';
import { CompareScreen } from '../src/components/CompareScreen';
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
  it('StartScreen exposes one obvious Try a comparison action alongside Analyze my serve and dual playable preview', () => {
    const onTryComparisonDemo = vi.fn();
    render(
      <StartScreen
        isLoadingVideo={false}
        errorMessage={null}
        onSelectFile={vi.fn()}
        onTryComparisonDemo={onTryComparisonDemo}
        onDismissError={vi.fn()}
      />,
    );

    const tryComparisonButtons = screen.getAllByRole('button', { name: /Try a comparison/i });
    expect(tryComparisonButtons).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Analyze my serve/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Record on this device/i })).toBeInTheDocument();
    expect(document.getElementById('start-preview-sample-video')).toBeInTheDocument();
    expect(document.getElementById('start-preview-pro-video')).toBeInTheDocument();
    expect(screen.getByText(/not an endorsement/i)).toBeInTheDocument();

    fireEvent.click(tryComparisonButtons[0]);
    expect(onTryComparisonDemo).toHaveBeenCalledTimes(1);
  });

  it('ReviewScreen explains a featured pro serve neutrally without claiming one pro timing is ideal for everyone', () => {
    const full = makeFullServeAnalysis();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <ReviewScreen
        video={{
          ...mockVideo,
          isBundledSample: true,
          samplePlayerName: 'Zarina Diyas',
          sampleAttribution:
            'Zarina Diyas · Wimbledon 2017 · Filmed by John Lees Edmondson (CC BY-SA 4.0) · Not an endorsement',
        }}
        analysis={full}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(screen.getByText(/Zarina Diyas’ knees began to straighten/i)).toBeInTheDocument();
    expect(
      screen.getByText(/one tour player’s timing isn’t an ideal target for everyone/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Not an endorsement/i)).toBeInTheDocument();

    playSpy.mockRestore();
    pauseSpy.mockRestore();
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

  it('REGRESSION: distinguishes "This device skipped part of the video" from wrist invisibility and does not tell the user to refilm', () => {
    // Simulates a 2.52s clip where a slow device only decoded 12 frames with a 480 ms gap across the peak
    const sparseTimestamps = [0.0, 0.24, 0.48, 0.72, 1.2, 1.44, 1.68, 1.92, 2.16, 2.28, 2.4, 2.48];
    const obs = sparseTimestamps.map((ts) => {
      const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
        x: 0.5,
        y: 0.5,
        z: 0,
        visibility: 0.92,
      }));
      const lift = Math.exp(-((ts - 1.0) ** 2) / (2 * 0.25 * 0.25));
      lms[LANDMARK.LEFT_WRIST] = { x: 0.55, y: 0.52 - 0.35 * lift, z: 0, visibility: 0.95 };
      lms[LANDMARK.LEFT_HIP] = { x: 0.5, y: 0.56, z: 0, visibility: 0.95 };
      lms[LANDMARK.LEFT_KNEE] = { x: 0.53, y: 0.72, z: 0, visibility: 0.95 };
      lms[LANDMARK.LEFT_ANKLE] = { x: 0.5, y: 0.88, z: 0, visibility: 0.95 };
      return { timestampSec: ts, landmarks: lms };
    });

    const skippedAnalysis = analyzeServeTiming({
      observations: obs,
      dominantHand: 'right',
      aspectRatio: 4 / 3,
      trimWindow: { startSec: 0, endSec: 2.52 },
      delegateUsed: 'TEST',
      modelName: 'Test Model',
    });

    expect(skippedAnalysis.cadence.hasLargeDecodingGaps).toBe(true);
    expect(skippedAnalysis.tossWristPeak.unavailableCode).toBe('device_skipped_frames');
    expect(skippedAnalysis.legExtensionOnset.unavailableCode).toBe('device_skipped_frames');

    const onRetry = vi.fn();
    render(
      <ReviewScreen
        video={mockVideo}
        analysis={skippedAnalysis}
        onOverrideEvent={vi.fn()}
        onRetryAnalysis={onRetry}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(screen.getByText(/This device skipped part of the video/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Analyze again/i })).toBeInTheDocument();
    // Must NOT blame filming or wrist visibility when the software skipped frames
    expect(screen.queryByRole('button', { name: /How to film/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Tossing hand wasn’t clearly visible/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Analyze again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('REGRESSION: hides body highlight when nearest analyzed frame is too far from the frame currently on screen', async () => {
    const { selectSynchronizedFrame } = await import('../src/visualization/overlayRenderer');
    const full = makeFullServeAnalysis();
    // Keep only frames at 0.20s and 0.68s (480ms gap between them)
    const gappedFrames = [full.frames[0], full.frames[19]];

    // Right on top of frame 0 (0.20s) -> synchronized highlight allowed
    const onFrame = selectSynchronizedFrame(gappedFrames, 0.21, 40);
    expect(onFrame.synchronizedFrame).not.toBeNull();

    // Right in the middle of the 480ms gap (0.44s is 240ms away from either analyzed frame!) -> highlight MUST hide
    const inGap = selectSynchronizedFrame(gappedFrames, 0.44, 40);
    expect(inGap.synchronizedFrame).toBeNull();
  });

  it('shows one prominent Compare with Zarina Diyas button on user serve reviews and hides it on the bundled demo itself', () => {
    const full = makeFullServeAnalysis();
    const onCompare = vi.fn();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    const { unmount } = render(
      <ReviewScreen
        video={mockVideo}
        analysis={full}
        onOverrideEvent={vi.fn()}
        onCompareWithPro={onCompare}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    const compareBtn = screen.getByRole('button', { name: /Compare with Zarina Diyas/i });
    expect(compareBtn).toBeInTheDocument();
    fireEvent.click(compareBtn);
    expect(onCompare).toHaveBeenCalledTimes(1);
    unmount();

    // Bundled Zarina Diyas demo itself should NOT show "Compare with Zarina Diyas"
    render(
      <ReviewScreen
        video={{ ...mockVideo, isBundledSample: true, samplePlayerName: 'Zarina Diyas' }}
        analysis={full}
        onOverrideEvent={vi.fn()}
        onCompareWithPro={onCompare}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /Compare with Zarina Diyas/i })).not.toBeInTheDocument();

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('CompareScreen starts at 1x normal speed, uses Highest point of the tossing hand, and Show me the difference replays at 0.25x', () => {
    const userServe = makeFullServeAnalysis(); // ~0.34s leg after toss
    const refServe = applyUserEventOverride(
      applyUserEventOverride(makeFullServeAnalysis(), 'toss_peak', 0.9),
      'leg_extension',
      1.52,
    );
    refServe.tossWristPeak.origin = 'auto';
    refServe.legExtensionOnset.origin = 'auto';

    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <CompareScreen
        userVideo={mockVideo}
        userAnalysis={userServe}
        referenceVideo={{
          ...mockVideo,
          objectUrl: 'blob:http://localhost/ref-video',
          isBundledSample: true,
          samplePlayerName: 'Zarina Diyas',
        }}
        referenceAnalysis={refServe}
        referencePlayerName="Zarina Diyas"
        onOverrideUserEvent={vi.fn()}
        onBackToReview={vi.fn()}
      />,
    );

    const uVideo = document.getElementById('compare-video-user') as HTMLVideoElement;
    const rVideo = document.getElementById('compare-video-ref') as HTMLVideoElement;
    // Starts at 1x normal speed first
    expect(uVideo.playbackRate).toBe(1);
    expect(rVideo.playbackRate).toBe(1);

    expect(screen.getByText('Your serve')).toBeInTheDocument();
    expect(screen.getByText('Zarina Diyas')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Highest point of the tossing hand/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Knees begin to straighten/i })).toBeInTheDocument();

    // One prominent "Show me the difference" button + What to look for + practical 3-serve check
    const showDiffBtn = screen.getByRole('button', { name: /Show me the difference/i });
    expect(showDiffBtn).toBeInTheDocument();
    expect(screen.getByText(/What to look for:/i)).toBeInTheDocument();
    expect(screen.getByText(/Record three more serves/i)).toBeInTheDocument();
    expect(screen.getByText(/not a technique fault/i)).toBeInTheDocument();

    // Clicking "Show me the difference" replays at quarter speed (0.25x)
    fireEvent.click(showDiffBtn);
    expect(uVideo.playbackRate).toBe(0.25);
    expect(rVideo.playbackRate).toBe(0.25);

    // Switching speed updates both videos identically
    fireEvent.click(screen.getByRole('button', { name: /^0\.5x$/i }));
    expect(uVideo.playbackRate).toBe(0.5);
    expect(rVideo.playbackRate).toBe(0.5);

    // Switching to Knees begin to straighten updates active anchor
    const kneesSyncBtn = screen.getByRole('button', { name: /Knees begin to straighten/i });
    fireEvent.click(kneesSyncBtn);
    expect(kneesSyncBtn).toHaveAttribute('data-active', 'true');

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('CompareScreen labels demo mode as Sample player + Pre-analyzed example with Run analysis again and never calls it Your serve', () => {
    const sampleServe = makeFullServeAnalysis();
    const refServe = applyUserEventOverride(
      applyUserEventOverride(makeFullServeAnalysis(), 'toss_peak', 0.9),
      'leg_extension',
      1.52,
    );
    refServe.tossWristPeak.origin = 'auto';
    refServe.legExtensionOnset.origin = 'auto';

    const onRerunLive = vi.fn();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <CompareScreen
        userVideo={{ ...mockVideo, isBundledSample: true, samplePlayerName: 'Sample player' }}
        userAnalysis={sampleServe}
        referenceVideo={{
          ...mockVideo,
          objectUrl: 'blob:http://localhost/ref-video',
          isBundledSample: true,
          samplePlayerName: 'Zarina Diyas',
        }}
        referenceAnalysis={refServe}
        referencePlayerName="Zarina Diyas"
        isDemoComparison={true}
        isPrecomputedDemo={true}
        onRerunDemoLive={onRerunLive}
        onOverrideUserEvent={vi.fn()}
        onBackToReview={vi.fn()}
      />,
    );

    expect(screen.getByText('Sample player')).toBeInTheDocument();
    expect(screen.queryByText('Your serve')).not.toBeInTheDocument();
    expect(screen.getByText(/Pre-analyzed example/i)).toBeInTheDocument();

    const rerunBtn = screen.getByRole('button', { name: /Run analysis again/i });
    fireEvent.click(rerunBtn);
    expect(onRerunLive).toHaveBeenCalledTimes(1);

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('CompareScreen explains excluded trimmed moments and offers Adjust trim + Inspect clips separately instead of promising a broken replay', () => {
    const tightUser = makeFullServeAnalysis();
    // Clip trim ends right at 1.25s (~0.25s after toss), cutting off Zarina's 1.52s (+0.62s) knee moment!
    tightUser.trimWindow = { startSec: 0.2, endSec: 1.38 };
    const refServe = applyUserEventOverride(
      applyUserEventOverride(makeFullServeAnalysis(), 'toss_peak', 0.9),
      'leg_extension',
      1.52,
    );
    refServe.tossWristPeak.origin = 'auto';
    refServe.legExtensionOnset.origin = 'auto';

    const onAdjustTrim = vi.fn();
    const onInspectSeparately = vi.fn();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <CompareScreen
        userVideo={mockVideo}
        userAnalysis={tightUser}
        referenceVideo={{
          ...mockVideo,
          objectUrl: 'blob:http://localhost/ref-video',
          isBundledSample: true,
          samplePlayerName: 'Zarina Diyas',
        }}
        referenceAnalysis={refServe}
        referencePlayerName="Zarina Diyas"
        onOverrideUserEvent={vi.fn()}
        onAdjustTrim={onAdjustTrim}
        onInspectSeparately={onInspectSeparately}
        onBackToReview={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Show me the difference/i })).not.toBeInTheDocument();
    expect(document.getElementById('compare-trimmed-out-card')).toBeInTheDocument();
    expect(screen.getByText(/cuts off Zarina Diyas’ knees beginning to straighten/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Adjust trim/i }));
    expect(onAdjustTrim).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Inspect clips separately/i }));
    expect(onInspectSeparately).toHaveBeenCalledTimes(1);

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('CompareScreen refuses to invent a comparison on missing user events and lets the athlete mark manually', () => {
    const partialUser = makePartialServeAnalysis(); // toss detected, knees missing
    const fullRef = makeFullServeAnalysis();
    const onOverride = vi.fn();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <CompareScreen
        userVideo={mockVideo}
        userAnalysis={partialUser}
        referenceVideo={{
          ...mockVideo,
          objectUrl: 'blob:http://localhost/ref-video',
          isBundledSample: true,
          samplePlayerName: 'Zarina Diyas',
        }}
        referenceAnalysis={fullRef}
        referencePlayerName="Zarina Diyas"
        onOverrideUserEvent={onOverride}
        onBackToReview={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Show me the difference/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/No timing difference was calculated because your knees beginning to straighten/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Knees begin to straighten/i })).toBeDisabled();

    const markKneesBtn = document.getElementById('btn-compare-mark-knees')!;
    expect(markKneesBtn).toBeInTheDocument();
    fireEvent.click(markKneesBtn);
    expect(onOverride).toHaveBeenCalledWith('leg_extension', expect.any(Number));

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });
});


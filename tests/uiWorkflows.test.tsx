import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { analyzeServeTiming, applyUserEventOverride } from '../src/analysis/serveTimingDetector';
import { buildValidationReportMarkdown } from '../src/coaching/evidenceInterpreter';
import { CompareScreen } from '../src/components/CompareScreen';
import { ConsistencyScreen } from '../src/components/ConsistencyScreen';
import { MethodPrivacyScreen } from '../src/components/MethodPrivacyScreen';
import { ReviewScreen } from '../src/components/ReviewScreen';
import { StartScreen } from '../src/components/StartScreen';
import { DEMO_CARRYOVER_QUESTION } from '../src/analysis/viewingDemoConfig';
import { LANDMARK } from '../src/pose/landmarks';
import type {
  PoseLandmark,
  PracticeServeSlot,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../src/types/analysis';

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

  const result = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 1,
    trimWindow: { startSec: 0.2, endSec: 2.3 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  result.recordingSpeed = 'normal';
  return result;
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

  const result = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 1,
    trimWindow: { startSec: 0.2, endSec: 2.3 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  result.recordingSpeed = 'normal';
  return result;
}

import { ZVEREV_VIEWING_DEMO } from '../src/analysis/viewingDemoConfig';
import { WatchZverevScreen } from '../src/components/WatchZverevScreen';

describe('Athlete Review UI, Viewing Demo & Serve B Comparison workflows', () => {
  it('StartScreen keeps Zverev demo honestly unavailable until a complete 2-checkpoint guided lesson exists, renders interactive illustration, and never shows old players or loads YouTube upfront', () => {
    const onOpenDemo = vi.fn();
    const { rerender } = render(
      <StartScreen
        isLoadingVideo={false}
        errorMessage={null}
        viewingDemo={ZVEREV_VIEWING_DEMO}
        onSelectFile={vi.fn()}
        onOpenViewingDemo={onOpenDemo}
        onDismissError={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /Analyze my serve/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Record a serve/i })).toBeInTheDocument();
    // Interactive illustration is clearly labeled as an illustration, not a video analysis
    expect(document.getElementById('interactive-how-it-works')).toBeInTheDocument();
    expect(document.getElementById('badge-illustration-disclaimer')!.textContent).toMatch(
      /Illustration · Not a video analysis/i,
    );
    fireEvent.click(document.getElementById('btn-illustration-knees')!);
    expect(document.getElementById('btn-illustration-knees')).toHaveAttribute('data-active', 'true');
    // While blocked, must NOT advertise a functioning demo button, only quiet secondary note
    expect(document.getElementById('zverev-demo-status-note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try the demo/i })).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.queryByText(/Zarina/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sample player/i)).not.toBeInTheDocument();

    // A segment with 0 prompts MUST STILL NOT unlock the guided demo!
    rerender(
      <StartScreen
        isLoadingVideo={false}
        errorMessage={null}
        viewingDemo={{
          ...ZVEREV_VIEWING_DEMO,
          verifiedSegment: {
            sourceKey: 'youtube:FxLdbzwcbDQ',
            startSec: 4,
            endSec: 18,
            prompts: [],
          },
        }}
        onSelectFile={vi.fn()}
        onOpenViewingDemo={onOpenDemo}
        onDismissError={vi.fn()}
      />,
    );
    expect(document.getElementById('zverev-demo-status-note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try the demo/i })).toBeNull();

    // Once a COMPLETE verified Zverev 1st-serve 2-checkpoint guided lesson exists, "Try the demo" unlocks cleanly
    rerender(
      <StartScreen
        isLoadingVideo={false}
        errorMessage={null}
        viewingDemo={{
          ...ZVEREV_VIEWING_DEMO,
          verifiedSegment: {
            sourceKey: 'youtube:FxLdbzwcbDQ',
            lessonId: 'zverev-first-serve-guided-demo',
            athleteName: 'Alexander Zverev',
            serveType: 'first_serve',
            deliveryId: 'cincy-2014-first-serve-1',
            firstServeEvidence: 'Creator description & scoreboard confirm 1st serve.',
            assetId: 'youtube:FxLdbzwcbDQ',
            revision: 'yt-v1',
            recordingSpeed: 'slow_motion',
            reviewedOrder: 'tossing_hand_first',
            startSec: 4,
            endSec: 18,
            prompts: [
              {
                id: 'tossing_hand',
                label: 'Tossing hand highest',
                timestampSec: 8,
                explanation: 'Tossing wrist reaches its highest visible point.',
              },
              {
                id: 'knees',
                label: 'Knees start to straighten',
                timestampSec: 11,
                explanation: 'Knees begin driving upward out of the trophy bend.',
              },
            ],
          },
        }}
        onSelectFile={vi.fn()}
        onOpenViewingDemo={onOpenDemo}
        onDismissError={vi.fn()}
      />,
    );
    const demoBtn = screen.getByRole('button', { name: /Try the demo/i });
    expect(demoBtn).toBeInTheDocument();
    fireEvent.click(demoBtn);
    expect(onOpenDemo).toHaveBeenCalledTimes(1);
  });

  it('WatchZverevScreen initializes official YouTube IFrame API on demand, keeps clean public copy, and preserves structured lesson handoff', () => {
    const onSelectOwnFile = vi.fn();
    const onBackHome = vi.fn();
    const receivedOptions: Array<{
      videoId: string;
      playerVars?: Record<string, string | number>;
    }> = [];

    const mockFactory = (_el: HTMLElement, opts: import('../src/video/youtubeIframeApi').YTPlayerCreateOptions) => {
      receivedOptions.push({ videoId: opts.videoId, playerVars: opts.playerVars });
      const instance: import('../src/video/youtubeIframeApi').YTPlayerInstance = {
        playVideo: vi.fn(),
        pauseVideo: vi.fn(),
        seekTo: vi.fn(),
        loadVideoById: vi.fn(),
        cueVideoById: vi.fn(),
        getCurrentTime: () => 0,
        getDuration: () => 90,
        getPlayerState: () => 5,
        destroy: vi.fn(),
      };
      opts.events?.onReady?.({ target: instance });
      return instance;
    };

    const { unmount } = render(
      <WatchZverevScreen
        clip={ZVEREV_VIEWING_DEMO}
        playerFactory={mockFactory}
        onSelectOwnFile={onSelectOwnFile}
        onBackHome={onBackHome}
      />,
    );

    expect(receivedOptions[0].videoId).toBe('FxLdbzwcbDQ');
    expect(receivedOptions[0].playerVars?.playsinline).toBe(1);
    expect(receivedOptions[0].playerVars?.start).toBeUndefined();
    expect(receivedOptions[0].playerVars?.end).toBeUndefined();
    expect(screen.getAllByText(/Slow motion/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/TennisUnleashed/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Not an endorsement/i)).toBeInTheDocument();
    expect(document.getElementById('watch-demo-multistroke-note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Replay this serve/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Restart video/i })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/bot check/i);
    expect(document.body.textContent).not.toMatch(/not locked in/i);

    const ownFile = new File(['x'], 'my-serve.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-demo-own-video')!, {
      target: { files: [ownFile] },
    });
    expect(onSelectOwnFile).toHaveBeenCalledWith(
      ownFile,
      expect.objectContaining({
        question: expect.stringMatching(/knees/i),
        fromGuidedDemo: false,
      }),
    );
    unmount();

    render(
      <WatchZverevScreen
        clip={{
          ...ZVEREV_VIEWING_DEMO,
          verifiedSegment: {
            sourceKey: 'youtube:FxLdbzwcbDQ',
            lessonId: 'zverev-first-serve-guided-demo',
            athleteName: 'Alexander Zverev',
            serveType: 'first_serve',
            deliveryId: 'cincy-2014-first-serve-1',
            firstServeEvidence: 'Creator description & scoreboard confirm 1st serve.',
            assetId: 'youtube:FxLdbzwcbDQ',
            revision: 'yt-v1',
            recordingSpeed: 'slow_motion',
            reviewedOrder: 'tossing_hand_first',
            startSec: 4,
            endSec: 18,
            prompts: [
              {
                id: 'tossing_hand',
                label: 'Tossing hand highest',
                timestampSec: 9,
                explanation: 'Visible tossing arm elevation in slow motion.',
              },
              {
                id: 'knees',
                label: 'Knees start to straighten',
                timestampSec: 12,
                explanation: 'Visible knee load and opening in slow motion.',
              },
            ],
          },
        }}
        playerFactory={mockFactory}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /Replay this serve/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tossing hand highest/i }));
    expect(document.getElementById('watch-demo-prompt-explanation')!.textContent).toMatch(
      /Visible tossing arm elevation/i,
    );
    expect(screen.getByRole('button', { name: /Find these moments in my serve/i })).toBeInTheDocument();
  });

  it('ReviewScreen explains a verified reference serve neutrally using derived clip metadata', () => {
    const full = makeFullServeAnalysis();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <ReviewScreen
        video={{
          ...mockVideo,
          isReferenceClip: true,
          displayLabel: 'Alexander Zverev',
          subtitle: 'First serve',
          creditLine: 'Verified source · Not an endorsement',
        }}
        analysis={full}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(screen.getByText(/Alexander Zverev’s knees began to straighten/i)).toBeInTheDocument();
    expect(screen.getByText(/one serve isn’t an ideal target for everyone/i)).toBeInTheDocument();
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

    expect(
      screen.getByText(/I found your tossing hand, but your knees aren’t visible enough to compare/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/No timing difference was estimated/i)).toBeInTheDocument();
    expect(screen.getAllByText('Estimated').length).toBeGreaterThanOrEqual(1);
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

    // Reference serve clip uses its displayLabel without leaking local paths
    const refReport = buildValidationReportMarkdown({
      video: {
        ...mockVideo,
        isReferenceClip: true,
        displayLabel: 'Reference serve clip',
        fileName: 'private-local-file.mp4',
      },
      analysis: partial,
      blind: {
        tossPeakSec: 1.0,
        legExtensionSec: null,
        revealed: true,
        classification: 'match',
        note: '',
      },
    });
    expect(refReport).toContain('Reference serve clip');
    expect(refReport).not.toContain('private-local-file.mp4');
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

  it('ReviewScreen shows measured observation first, Show me replay, optional practice experiment (no unvalidated 380ms/0.08s cutoffs), and multi-clip consistency check', () => {
    const serveA = makeFullServeAnalysis(); // ~0.34s leg after toss
    const serveB = applyUserEventOverride(
      applyUserEventOverride(makeFullServeAnalysis(), 'toss_peak', 0.9),
      'leg_extension',
      1.52,
    );
    const earlyLegServe = applyUserEventOverride(
      applyUserEventOverride(makeFullServeAnalysis(), 'toss_peak', 1.2),
      'leg_extension',
      0.95,
    );
    const partialServe = makePartialServeAnalysis();

    const onSelectComparisonFile = vi.fn();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    const { unmount } = render(
      <ReviewScreen
        video={mockVideo}
        analysis={serveA}
        onOverrideEvent={vi.fn()}
        onSelectComparisonFile={onSelectComparisonFile}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /Compare with another serve/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Zarina/i })).not.toBeInTheDocument();
    // Consolidated single set of extracted checkpoint frames (no duplicate strip)
    expect(document.getElementById('review-evidence-strip')).toBeNull();
    expect(document.getElementById('moment-card-toss_peak')).toBeInTheDocument();
    expect(document.getElementById('moment-card-leg_extension')).toBeInTheDocument();

    // Coaching card separates What the camera saw, What to try, and Check two more serves (without unvalidated cutoffs)
    const cardText = document.getElementById('coaching-guidance-card')!.textContent!;
    expect(cardText).toMatch(/What should I look at on my next serve/i);
    expect(document.getElementById('coaching-evidence-layer')!.textContent).toMatch(/What the camera saw/i);
    expect(cardText).toMatch(/Practice experiment/i);
    expect(cardText).toMatch(/Check two more serves/i);
    expect(cardText).not.toMatch(/0\.08s/i);
    expect(cardText).not.toMatch(/380\s*ms/i);

    // Optional local practice recap modal opens cleanly and stays client-side
    const recapBtn = document.getElementById('btn-save-practice-recap')!;
    expect(recapBtn).toBeInTheDocument();
    fireEvent.click(recapBtn);
    expect(document.getElementById('recap-preview-modal')).toBeInTheDocument();
    expect(document.getElementById('checkbox-recap-images')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close/i }));

    const showMeBtn = screen.getByRole('button', { name: /Watch the same moment|Show me/i });
    fireEvent.click(showMeBtn);
    const reviewVideo = document.getElementById('review-video') as HTMLVideoElement;
    expect(reviewVideo.playbackRate).toBe(0.25);

    const fileInput = document.getElementById('input-compare-video-file') as HTMLInputElement;
    const secondFile = new File(['mock'], 'serve-b.mp4', { type: 'video/mp4' });
    fireEvent.change(fileInput, { target: { files: [secondFile] } });
    expect(onSelectComparisonFile).toHaveBeenCalledWith(secondFile);
    unmount();

    // Longer leg-after-toss separation (with manual markers) clearly separates What you marked
    const r2 = render(
      <ReviewScreen
        video={mockVideo}
        analysis={serveB}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );
    expect(document.getElementById('coaching-evidence-layer')!.textContent).toMatch(/What you marked/i);
    expect(document.getElementById('coaching-manual-note')!.textContent).toMatch(/You marked both moments/i);
    const obsB = document.getElementById('coaching-observation-text')!.textContent!;
    expect(obsB).toMatch(/0\.90s/);
    expect(obsB).toMatch(/1\.52s/);
    expect(obsB).toMatch(/0\.62s/);
    expect(document.getElementById('coaching-guidance-card')!.textContent).not.toMatch(/0\.08s/i);
    r2.unmount();

    // Slow-motion and missing-speed clips show visual-first findings + speed caveat without real-world ms
    const slowServe: ServeTimingAnalysis = { ...makeFullServeAnalysis(), recordingSpeed: 'slow_motion' };
    const rSlow = render(
      <ReviewScreen
        video={mockVideo}
        analysis={slowServe}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );
    expect(document.getElementById('coaching-speed-caveat')!.textContent).toMatch(/already slowed down/i);
    expect(document.getElementById('coaching-observation-text')!.textContent).not.toMatch(/\d+\.\d+s after/i);
    rSlow.unmount();

    const missingSpeedServe: ServeTimingAnalysis = { ...makeFullServeAnalysis(), recordingSpeed: undefined };
    const rMissing = render(
      <ReviewScreen
        video={mockVideo}
        analysis={missingSpeedServe}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );
    expect(document.getElementById('badge-review-speed')!.textContent).toMatch(/Speed not confirmed/i);
    expect(document.getElementById('coaching-speed-caveat')!.textContent).toMatch(/Not sure/i);
    rMissing.unmount();

    // Early leg drive produces its own distinct observation and experiment
    const r3 = render(
      <ReviewScreen
        video={mockVideo}
        analysis={earlyLegServe}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );
    expect(document.getElementById('coaching-observation-text')!.textContent).toMatch(
      /before your tossing hand reached its highest point/i,
    );
    r3.unmount();

    // Partial / unclear clip explains how to film a better attempt instead of inventing an experiment
    render(
      <ReviewScreen
        video={mockVideo}
        analysis={partialServe}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );
    expect(screen.getByText(/Better angle needed/i)).toBeInTheDocument();
    expect(screen.getByText(/lower body in view/i)).toBeInTheDocument();

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('REGRESSION: CompareScreen uses Serve B / B / Replace video labels and updates What to look for, timeline ticks, and pause controls when switching sync anchor', () => {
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
          objectUrl: 'blob:http://localhost/serve-b-video',
          displayLabel: 'Serve B',
        }}
        referenceAnalysis={refServe}
        onSelectComparisonFile={vi.fn()}
        onOverrideUserEvent={vi.fn()}
        onBackToReview={vi.fn()}
      />,
    );

    const uVideo = document.getElementById('compare-video-user') as HTMLVideoElement;
    const rVideo = document.getElementById('compare-video-ref') as HTMLVideoElement;
    expect(uVideo.playbackRate).toBe(1);
    expect(rVideo.playbackRate).toBe(1);

    expect(screen.getByText('Your serve')).toBeInTheDocument();
    expect(screen.getByText('Serve B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Replace video/i })).toBeInTheDocument();
    expect(document.getElementById('btn-pause-ref-secondary')!.textContent).toMatch(/Pause: B knees/i);
    // Zero "Second serve" / "Swap 2nd serve" / old player copy
    expect(screen.queryByText(/Second serve/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Swap 2nd/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Zarina/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Wimbledon/i)).not.toBeInTheDocument();

    // Synced at Highest point of the tossing hand by default
    const lookForEl = document.getElementById('compare-what-to-look-for')!;
    const tossLookFor = lookForEl.textContent!;
    expect(tossLookFor).toMatch(/align at 0\.00s at the highest point of the tossing hand/i);
    expect(tossLookFor).toMatch(/Serve B’s knees begin straightening/i);

    // Clicking "Show me the difference" replays at quarter speed (0.25x)
    const showDiffBtn = screen.getByRole('button', { name: /Show me the difference/i });
    fireEvent.click(showDiffBtn);
    expect(uVideo.playbackRate).toBe(0.25);
    expect(rVideo.playbackRate).toBe(0.25);

    // Switching speed updates both videos identically
    fireEvent.click(screen.getByRole('button', { name: /^0\.5x$/i }));
    expect(uVideo.playbackRate).toBe(0.5);
    expect(rVideo.playbackRate).toBe(0.5);

    // Switching to "Knees begin to straighten" MUST update What to look for!
    const kneesSyncBtn = screen.getByRole('button', { name: /Knees begin to straighten/i });
    fireEvent.click(kneesSyncBtn);
    expect(kneesSyncBtn).toHaveAttribute('data-active', 'true');

    const kneesLookFor = document.getElementById('compare-what-to-look-for')!.textContent!;
    expect(kneesLookFor).toMatch(/align at 0\.00s when the knees begin to straighten/i);
    expect(kneesLookFor).toMatch(/Serve B’s tossing hand peaked/i);
    expect(kneesLookFor).not.toMatch(/tossing wrists peak together at 0\.00s/i);
    expect(kneesLookFor).not.toBe(tossLookFor);

    expect(document.getElementById('btn-pause-sync-anchor')!.textContent).toMatch(/knees straighten/i);
    expect(document.getElementById('btn-pause-ref-secondary')!.textContent).toMatch(/Pause: B tossing hand/i);

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('CompareScreen derives player name, subtitle, and credit strictly from referenceVideo metadata when comparing against a verified reference', () => {
    const userServe = makeFullServeAnalysis();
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
          isReferenceClip: true,
          displayLabel: 'Alexander Zverev',
          subtitle: 'First serve',
          creditLine: 'Verified source credit · Not an endorsement',
        }}
        referenceAnalysis={refServe}
        onOverrideUserEvent={vi.fn()}
        onBackToReview={vi.fn()}
      />,
    );

    expect(screen.getByText('Your serve')).toBeInTheDocument();
    expect(screen.getByText('Alexander Zverev')).toBeInTheDocument();
    expect(screen.getByText('First serve')).toBeInTheDocument();
    expect(screen.getByText(/Verified source credit/i)).toBeInTheDocument();

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('CompareScreen explains excluded trimmed moments and offers Adjust trim + Inspect clips separately instead of promising a broken replay', () => {
    const tightUser = makeFullServeAnalysis();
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
          displayLabel: 'Serve B',
        }}
        referenceAnalysis={refServe}
        onOverrideUserEvent={vi.fn()}
        onAdjustTrim={onAdjustTrim}
        onInspectSeparately={onInspectSeparately}
        onBackToReview={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Show me the difference/i })).not.toBeInTheDocument();
    expect(document.getElementById('compare-trimmed-out-card')).toBeInTheDocument();
    expect(screen.getByText(/cuts off Serve B’s knees beginning to straighten/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Adjust trim/i }));
    expect(onAdjustTrim).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Inspect clips separately/i }));
    expect(onInspectSeparately).toHaveBeenCalledTimes(1);

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('CompareScreen refuses to invent a comparison on missing user events and lets the athlete mark manually', () => {
    const partialUser = makePartialServeAnalysis();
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
          displayLabel: 'Serve B',
        }}
        referenceAnalysis={fullRef}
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

  it('Commit 3 UX: StartScreen shows athlete headline + interactive illustration without build hashes, while MethodPrivacy shows build ID', () => {
    const { unmount } = render(
      <StartScreen
        isLoadingVideo={false}
        errorMessage={null}
        viewingDemo={ZVEREV_VIEWING_DEMO}
        onSelectFile={vi.fn()}
        onOpenViewingDemo={vi.fn()}
        onDismissError={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: /See your shots, frame by frame\./i })).toBeInTheDocument();
    expect(document.getElementById('shot-type-selector')).toBeInTheDocument();
    expect(document.getElementById('btn-choose-video')).toBeInTheDocument();
    expect(document.getElementById('btn-record-video')).toBeInTheDocument();
    expect(document.getElementById('interactive-how-it-works')).toBeInTheDocument();
    expect(document.getElementById('method-build-info')).toBeNull();
    unmount();

    render(<MethodPrivacyScreen />);
    expect(document.getElementById('method-build-info')).toBeInTheDocument();
  });

  it('Commit 3 UX: ReviewScreen surfaces Hide marks, That frame looks wrong with Undo, carryover question, and Try it again', () => {
    const full = makeFullServeAnalysis();
    const onOverride = vi.fn();
    const onSelectComparison = vi.fn();

    render(
      <ReviewScreen
        video={mockVideo}
        analysis={full}
        carryoverQuestion={DEMO_CARRYOVER_QUESTION}
        onOverrideEvent={onOverride}
        onSelectComparisonFile={onSelectComparison}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    // Carryover question from demo is displayed cleanly
    expect(document.getElementById('review-carryover-question')!.textContent).toMatch(/knees/i);

    // Inline Hide marks toggle is directly visible without opening any drawer
    const hideBtn = document.getElementById('btn-inline-toggle-marks')!;
    expect(hideBtn.textContent).toMatch(/Hide marks/i);
    fireEvent.click(hideBtn);
    expect(hideBtn.textContent).toMatch(/Show marks/i);

    // Inline "That frame looks wrong" opens frame-step + Use this frame + Undo
    const wrongBtn = document.getElementById('btn-wrong-frame-toss_peak')!;
    expect(wrongBtn.textContent).toMatch(/That frame looks wrong/i);
    fireEvent.click(wrongBtn);
    expect(document.getElementById('inline-fix-bar-toss_peak')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-inline-save-toss_peak')!);
    expect(onOverride).toHaveBeenCalledWith('toss_peak', expect.any(Number));

    // Undo button appears immediately and restores automatic detection (null)
    const undoBtn = document.getElementById('btn-inline-undo-mark')!;
    expect(undoBtn).toBeInTheDocument();
    fireEvent.click(undoBtn);
    expect(onOverride).toHaveBeenLastCalledWith('toss_peak', null);

    // Try it again CTA exists inside the coaching card
    expect(document.getElementById('btn-try-it-again')).toBeInTheDocument();
  });

  it('Commit 3 UX: ConsistencyScreen toggles all thumbnails between tossing hand & knees and anchors shared timeline at 0s', () => {
    const a1 = makeFullServeAnalysis();
    a1.tossWristPeak.thumbnailDataUrl = 'data:image/jpeg;base64,TOSS1';
    a1.legExtensionOnset.thumbnailDataUrl = 'data:image/jpeg;base64,KNEES1';
    const a2 = makeFullServeAnalysis();
    a2.tossWristPeak.thumbnailDataUrl = 'data:image/jpeg;base64,TOSS2';
    a2.legExtensionOnset.thumbnailDataUrl = 'data:image/jpeg;base64,KNEES2';
    const a3Cropped = makePartialServeAnalysis();

    const slots: [PracticeServeSlot, PracticeServeSlot, PracticeServeSlot] = [
      {
        slotIndex: 0,
        label: 'Serve 1',
        video: { ...mockVideo, sourceFingerprint: 'fp-c1' },
        trimWindow: { startSec: 0, endSec: 2.4 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: 'in',
        analysis: a1,
      },
      {
        slotIndex: 1,
        label: 'Serve 2',
        video: { ...mockVideo, sourceFingerprint: 'fp-c2' },
        trimWindow: { startSec: 0, endSec: 2.4 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: 'long',
        analysis: a2,
      },
      {
        slotIndex: 2,
        label: 'Serve 3',
        video: { ...mockVideo, sourceFingerprint: 'fp-c3' },
        trimWindow: { startSec: 0, endSec: 2.4 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: null,
        analysis: a3Cropped,
      },
    ];

    render(
      <ConsistencyScreen
        slots={slots}
        canReuseServe1Video={true}
        onAddSlotFromFile={vi.fn()}
        onAddSlotFromExistingVideo={vi.fn()}
        onInspectSlot={vi.fn()}
        onUpdateResultTag={vi.fn()}
        onCompareSlots={vi.fn()}
        onBackToReview={vi.fn()}
      />,
    );

    // Phase toggle switches thumbnails from TOSS to KNEES
    const thumb1 = document.querySelector('#consistency-slot-1 img') as HTMLImageElement;
    expect(thumb1.src).toContain('TOSS1');
    fireEvent.click(document.getElementById('btn-phase-knees')!);
    expect((document.querySelector('#consistency-slot-1 img') as HTMLImageElement).src).toContain('KNEES1');

    // Cropped slot shows short actionable message directly on card
    expect(document.getElementById('consistency-slot-3')!.textContent).toMatch(
      /Knees out of frame — replace this serve/i,
    );

    // Movement-anchored timeline has 0s anchor toggle
    expect(document.getElementById('btn-timeline-anchor-toss')).toBeInTheDocument();
    expect(document.getElementById('btn-timeline-anchor-knees')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-timeline-anchor-knees')!);
    expect(document.getElementById('consistency-shared-timeline')!.textContent).toMatch(
      /0s = knees start to straighten/i,
    );
  });

  it('ReviewScreen preserves lesson checkpoint focus, exposes Look back at lesson & Try another serve, and never implies Zverev on direct uploads', () => {
    const full = makeFullServeAnalysis();
    const onLookBackAtLesson = vi.fn();
    const onTryAnotherServe = vi.fn();

    const { unmount } = render(
      <ReviewScreen
        video={mockVideo}
        analysis={full}
        carryoverQuestion={DEMO_CARRYOVER_QUESTION}
        initialFocusCheckpoint="leg_extension"
        onLookBackAtLesson={onLookBackAtLesson}
        onTryAnotherServe={onTryAnotherServe}
        onOverrideEvent={vi.fn()}
        onRetrim={vi.fn()}
        onShowFilmingGuide={vi.fn()}
        onNewVideo={vi.fn()}
      />,
    );

    // Opens directly focused on the handed-off checkpoint (leg_extension)
    const videoEl = document.getElementById('review-video') as HTMLVideoElement;
    expect(videoEl.currentTime).toBeCloseTo(full.legExtensionOnset.timestampSec!, 2);
    expect(document.getElementById('moment-card-leg_extension')?.getAttribute('data-selected')).toBe('true');

    // Look back at lesson button preserves review state and fires callback
    const lookBackBtn = document.getElementById('btn-look-back-at-lesson')!;
    expect(lookBackBtn).toBeInTheDocument();
    fireEvent.click(lookBackBtn);
    expect(onLookBackAtLesson).toHaveBeenCalledTimes(1);

    // Try another serve button triggers fast next-serve file picker
    const tryAnotherBtn = document.getElementById('btn-try-another-serve')!;
    expect(tryAnotherBtn).toBeInTheDocument();
    const nextFile = new File(['mp4'], 'next-serve.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-try-another-serve')!, {
      target: { files: [nextFile] },
    });
    expect(onTryAnotherServe).toHaveBeenCalledWith(nextFile);
    unmount();

    // Direct upload without demo handoff shows ZERO Zverev references or lesson carryover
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
    expect(document.getElementById('review-carryover-question')).toBeNull();
    expect(document.getElementById('btn-look-back-at-lesson')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Zverev/i);
  });

  it('MethodPrivacyScreen exposes optional local reference viewer quietly without masquerading as Zverev demo', () => {
    const onOpenLocalRef = vi.fn();
    render(<MethodPrivacyScreen onOpenLocalReference={onOpenLocalRef} />);

    const btn = document.getElementById('btn-method-open-local-ref')!;
    expect(btn).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Alexander Zverev/i);
    fireEvent.click(btn);
    expect(onOpenLocalRef).toHaveBeenCalledTimes(1);
  });
});




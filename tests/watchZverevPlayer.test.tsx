import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { WatchZverevScreen } from '../src/components/WatchZverevScreen';
import { MarkServeDevTool } from '../src/components/MarkServeDevTool';
import {
  ZVEREV_VIEWING_DEMO,
  type ViewingDemoClip,
} from '../src/analysis/viewingDemoConfig';
import {
  YT_PLAYER_STATE,
  type YouTubePlayerFactory,
  type YTPlayerCreateOptions,
  type YTPlayerInstance,
} from '../src/video/youtubeIframeApi';

/**
 * Controllable official YouTube IFrame Player harness for deterministic state-machine testing.
 */
interface HarnessController {
  factory: YouTubePlayerFactory;
  createdCount: () => number;
  currentOptions: () => YTPlayerCreateOptions;
  currentInstance: () => YTPlayerInstance;
  loadCalls: Array<{ videoId: string; startSeconds?: number; endSeconds?: number }>;
  pauseCalls: () => number;
  destroyCalls: () => number;
  emitReady: () => void;
  emitState: (state: number, timeSec?: number) => void;
  emitError: (code: number) => void;
  setTime: (timeSec: number) => void;
  setState: (state: number) => void;
}

function createYouTubeHarness(): HarnessController {
  let count = 0;
  let lastOpts: YTPlayerCreateOptions | null = null;
  let lastInst: YTPlayerInstance | null = null;
  let currentTime = 0;
  let currentState: number = YT_PLAYER_STATE.UNSTARTED;
  let pauseCount = 0;
  let destroyCount = 0;
  const loadCalls: Array<{ videoId: string; startSeconds?: number; endSeconds?: number }> = [];

  const factory: YouTubePlayerFactory = (_el, options) => {
    count += 1;
    lastOpts = options;
    currentState = YT_PLAYER_STATE.UNSTARTED;
    currentTime = Number(options.playerVars?.start ?? 0);

    const inst: YTPlayerInstance = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(() => {
        pauseCount += 1;
        currentState = YT_PLAYER_STATE.PAUSED;
      }),
      seekTo: vi.fn((sec: number) => {
        currentTime = sec;
      }),
      loadVideoById: vi.fn((opts) => {
        loadCalls.push(opts);
        currentTime = opts.startSeconds ?? 0;
      }),
      cueVideoById: vi.fn(),
      getCurrentTime: () => currentTime,
      getDuration: () => 95,
      getPlayerState: () => currentState,
      destroy: vi.fn(() => {
        destroyCount += 1;
      }),
    };
    lastInst = inst;
    return inst;
  };

  return {
    factory,
    createdCount: () => count,
    currentOptions: () => {
      if (!lastOpts) throw new Error('Player not created yet');
      return lastOpts;
    },
    currentInstance: () => {
      if (!lastInst) throw new Error('Player not created yet');
      return lastInst;
    },
    loadCalls,
    pauseCalls: () => pauseCount,
    destroyCalls: () => destroyCount,
    emitReady: () => {
      currentState = YT_PLAYER_STATE.CUED;
      lastOpts?.events?.onReady?.({ target: lastInst! });
    },
    emitState: (state: number, timeSec?: number) => {
      currentState = state;
      if (typeof timeSec === 'number') {
        currentTime = timeSec;
      }
      lastOpts?.events?.onStateChange?.({ target: lastInst!, data: state });
    },
    emitError: (code: number) => {
      lastOpts?.events?.onError?.({ target: lastInst!, data: code });
    },
    setTime: (timeSec: number) => {
      currentTime = timeSec;
    },
    setState: (state: number) => {
      currentState = state;
    },
  };
}

const SAMPLE_VERIFIED_CLIP: ViewingDemoClip = {
  ...ZVEREV_VIEWING_DEMO,
  verifiedSegment: {
    startSec: 4,
    endSec: 16,
    prompts: [
      {
        id: 'tossing_hand',
        label: 'Watch the tossing hand',
        timestampSec: 8,
        explanation: 'Visible tossing arm rising cleanly in slow motion.',
      },
      {
        id: 'knees',
        label: 'Watch the knees',
        timestampSec: 11,
        explanation: 'Visible knee load and drive upward into contact.',
      },
    ],
  },
};

describe('WatchZverevScreen — official YouTube IFrame Player API state machine & bounded replay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('disables Replay and moment buttons before player readiness and ignores early clicks', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_CLIP}
        playerFactory={harness.factory}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    const status = document.getElementById('watch-demo-player-status')!;
    expect(status.dataset.state).toBe('loading');
    expect(document.getElementById('watch-demo-loading-overlay')).toBeInTheDocument();

    const replayBtn = document.getElementById('btn-demo-replay') as HTMLButtonElement;
    const prompt1 = document.getElementById('btn-demo-prompt-tossing_hand') as HTMLButtonElement;
    const prompt2 = document.getElementById('btn-demo-prompt-knees') as HTMLButtonElement;
    expect(replayBtn.disabled).toBe(true);
    expect(prompt1.disabled).toBe(true);
    expect(prompt2.disabled).toBe(true);

    // Clicking before ready must NOT fire any YouTube API commands
    fireEvent.click(replayBtn);
    fireEvent.click(prompt1);
    expect(harness.loadCalls).toHaveLength(0);

    // Once onReady fires, controls enable and loading overlay disappears
    act(() => {
      harness.emitReady();
    });
    expect(status.dataset.state).toBe('ready');
    expect(document.getElementById('watch-demo-loading-overlay')).toBeNull();
    expect(replayBtn.disabled).toBe(false);
    expect(prompt1.disabled).toBe(false);
    expect(prompt2.disabled).toBe(false);
  });

  it('transitions automatically to unavailable with Try again, Watch on YouTube, and Analyze my serve when player never becomes ready', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={ZVEREV_VIEWING_DEMO}
        playerFactory={harness.factory}
        initTimeoutMs={2000}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('loading');

    // Advance past init timeout without onReady ever firing
    act(() => {
      vi.advanceTimersByTime(2100);
    });

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('unavailable');
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();
    expect(document.getElementById('watch-demo-error-reason')!.textContent).toMatch(/did not become ready/i);
    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();
    expect(document.getElementById('link-fallback-watch-youtube')).toHaveAttribute(
      'href',
      'https://www.youtube.com/watch?v=FxLdbzwcbDQ',
    );
    expect(document.getElementById('btn-fallback-analyze-own')).toBeInTheDocument();
  });

  it('handles a real YouTube onError event immediately without waiting for user action', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={ZVEREV_VIEWING_DEMO}
        playerFactory={harness.factory}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    act(() => {
      harness.emitError(150);
    });

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('unavailable');
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();
    expect(document.getElementById('watch-demo-error-reason')!.textContent).toMatch(
      /restricted embedded playback/i,
    );
  });

  it('detects blocked autoplay and shows a clear Play action instead of spinning, then confirms playing when clock advances', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_CLIP}
        playerFactory={harness.factory}
        playbackWatchdogMs={1200}
        pollIntervalMs={100}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    act(() => {
      harness.emitReady();
    });

    // Click Replay, but simulate browser blocking autoplay (player stays CUED / UNSTARTED, clock stuck at 4.0)
    fireEvent.click(document.getElementById('btn-demo-replay')!);
    expect(harness.loadCalls).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(1300);
    });

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('needs_tap');
    const tapPlayBtn = document.getElementById('btn-demo-tap-play')!;
    expect(tapPlayBtn).toBeInTheDocument();
    expect(tapPlayBtn.textContent).toMatch(/Play first serve/i);

    // User taps the Play button; player starts playing AND clock advances past 4.05s
    fireEvent.click(tapPlayBtn);
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 4.0);
      harness.setTime(4.3);
      vi.advanceTimersByTime(150);
    });

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('playing');
    expect(document.getElementById('watch-demo-needs-tap-overlay')).toBeNull();
    expect(document.getElementById('watch-demo-player-status')!.textContent).toMatch(/Playing/i);
  });

  it('marks playback unavailable if player stays stalled/buffering and clock never advances after user request', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_CLIP}
        playerFactory={harness.factory}
        playbackWatchdogMs={1200}
        pollIntervalMs={100}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    act(() => {
      harness.emitReady();
    });

    fireEvent.click(document.getElementById('btn-demo-replay')!);
    act(() => {
      // Stuck in BUFFERING with non-advancing clock
      harness.emitState(YT_PLAYER_STATE.BUFFERING, 4.0);
      vi.advanceTimersByTime(1300);
    });

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('unavailable');
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();
  });

  it('destroys old player on Try again and recovers cleanly when recreated player becomes ready', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={ZVEREV_VIEWING_DEMO}
        playerFactory={harness.factory}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    expect(harness.createdCount()).toBe(1);

    act(() => {
      harness.emitError(101);
    });
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();

    fireEvent.click(document.getElementById('btn-retry-demo-embed')!);
    expect(harness.destroyCalls()).toBe(1);
    expect(harness.createdCount()).toBe(2);
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('loading');

    act(() => {
      harness.emitReady();
    });
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ready');
    expect(document.getElementById('watch-demo-fallback-card')).toBeNull();
  });

  it('enforces start and end boundaries across 3 consecutive replays (including replay after ended) so playback stops before the next stroke every time', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_CLIP}
        playerFactory={harness.factory}
        pollIntervalMs={100}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    act(() => {
      harness.emitReady();
    });

    for (let attempt = 1; attempt <= 3; attempt++) {
      fireEvent.click(document.getElementById('btn-demo-replay')!);
      expect(harness.loadCalls[attempt - 1]).toEqual({
        videoId: 'FxLdbzwcbDQ',
        startSeconds: 4,
        endSeconds: 16,
      });

      // Simulate active playback advancing through the serve
      act(() => {
        harness.emitState(YT_PLAYER_STATE.PLAYING, 4.1);
        harness.setTime(10.5);
        vi.advanceTimersByTime(150);
      });
      expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('playing');

      // Even if YouTube ignores endSeconds, our independent clock check pauses right at 16.0s
      act(() => {
        harness.setTime(16.0);
        vi.advanceTimersByTime(150);
      });
      expect(harness.pauseCalls()).toBe(attempt);
      expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ended');
      expect(document.getElementById('watch-demo-player-status')!.textContent).toMatch(
        /First serve complete/i,
      );
    }
  });

  it('jumps cleanly on both moment buttons and stops at the same verified endSec without bleeding into the next stroke', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_CLIP}
        playerFactory={harness.factory}
        pollIntervalMs={100}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    act(() => {
      harness.emitReady();
    });

    // Moment 1: Tossing hand (8s -> stops at 16s)
    fireEvent.click(document.getElementById('btn-demo-prompt-tossing_hand')!);
    expect(harness.loadCalls[0]).toEqual({
      videoId: 'FxLdbzwcbDQ',
      startSeconds: 8,
      endSeconds: 16,
    });
    expect(document.getElementById('watch-demo-prompt-explanation')!.textContent).toMatch(
      /tossing arm/i,
    );
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 8.2);
      harness.setTime(15.97);
      vi.advanceTimersByTime(150);
    });
    expect(harness.pauseCalls()).toBe(1);
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ended');

    // Moment 2: Knees (11s -> stops at 16s)
    fireEvent.click(document.getElementById('btn-demo-prompt-knees')!);
    expect(harness.loadCalls[1]).toEqual({
      videoId: 'FxLdbzwcbDQ',
      startSeconds: 11,
      endSeconds: 16,
    });
    expect(document.getElementById('watch-demo-prompt-explanation')!.textContent).toMatch(
      /knee load/i,
    );
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 11.3);
      harness.setTime(16.05);
      vi.advanceTimersByTime(150);
    });
    expect(harness.pauseCalls()).toBe(2);
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ended');
  });

  it('supports native inline <video> playback when an authorized clip URL is supplied', () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <WatchZverevScreen
        clip={{
          ...SAMPLE_VERIFIED_CLIP,
          nativeVideoUrl: '/local-authorized-zverev.mp4',
        }}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    const video = document.getElementById('zverev-native-video') as HTMLVideoElement;
    expect(video).toBeInTheDocument();
    expect(video.hasAttribute('playsinline')).toBe(true);

    fireEvent(video, new Event('loadedmetadata'));
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ready');

    fireEvent.click(document.getElementById('btn-demo-replay')!);
    expect(playSpy).toHaveBeenCalled();

    Object.defineProperty(video, 'paused', { value: false, configurable: true });
    video.currentTime = 16.02;
    fireEvent(video, new Event('timeupdate'));
    expect(pauseSpy).toHaveBeenCalled();
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ended');
  });
});

describe('MarkServeDevTool — private development-only timestamp marker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('marks start, end, and two visible moments, previews bounded range, and copies valid config JSON with one click', async () => {
    const harness = createYouTubeHarness();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const onApply = vi.fn();

    render(
      <MarkServeDevTool
        clip={ZVEREV_VIEWING_DEMO}
        playerFactory={harness.factory}
        onApplyForPreview={onApply}
        onExit={vi.fn()}
      />,
    );

    // Buttons wait until player is ready
    expect((document.getElementById('btn-mark-start') as HTMLButtonElement).disabled).toBe(true);

    act(() => {
      harness.emitReady();
    });
    expect((document.getElementById('btn-mark-start') as HTMLButtonElement).disabled).toBe(false);

    // Mark start at 3.4s
    harness.setTime(3.4);
    fireEvent.click(document.getElementById('btn-mark-start')!);

    // Mark moment 1 at 7.2s
    harness.setTime(7.2);
    fireEvent.click(document.getElementById('btn-mark-moment-1')!);

    // Mark moment 2 at 10.6s
    harness.setTime(10.6);
    fireEvent.click(document.getElementById('btn-mark-moment-2')!);

    // Mark end at 15.8s
    harness.setTime(15.8);
    fireEvent.click(document.getElementById('btn-mark-end')!);

    // Preview selection uses bounded loadVideoById and stops cleanly at end
    const previewBtn = document.getElementById('btn-preview-marked') as HTMLButtonElement;
    expect(previewBtn.disabled).toBe(false);
    fireEvent.click(previewBtn);
    expect(harness.loadCalls[0]).toEqual({
      videoId: 'FxLdbzwcbDQ',
      startSeconds: 3.4,
      endSeconds: 15.8,
    });

    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 15.8);
      vi.advanceTimersByTime(150);
    });
    expect(harness.pauseCalls()).toBe(1);

    // Copy configuration writes clean JSON with one click
    await act(async () => {
      fireEvent.click(document.getElementById('btn-copy-marked-config')!);
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedObj = JSON.parse(writeText.mock.calls[0][0]);
    expect(copiedObj.youtubeVideoId).toBe('FxLdbzwcbDQ');
    expect(copiedObj.verifiedSegment.startSec).toBe(3.4);
    expect(copiedObj.verifiedSegment.endSec).toBe(15.8);
    expect(copiedObj.verifiedSegment.prompts).toHaveLength(2);
    expect(copiedObj.verifiedSegment.prompts[0].timestampSec).toBe(7.2);
    expect(copiedObj.verifiedSegment.prompts[1].timestampSec).toBe(10.6);

    // Apply in live session preview
    fireEvent.click(document.getElementById('btn-apply-marked-session')!);
    expect(onApply).toHaveBeenCalledWith(copiedObj.verifiedSegment);
  });
});

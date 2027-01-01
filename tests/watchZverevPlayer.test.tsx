import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { WatchZverevScreen } from '../src/components/WatchZverevScreen';
import { LocalReferenceViewer } from '../src/components/LocalReferenceViewer';
import { MarkServeDevTool } from '../src/components/MarkServeDevTool';
import {
  buildYouTubeWatchUrl,
  canSwitchLessonSources,
  getVerifiedSegmentForSource,
  getViewingDemoCtaLabel,
  isGuidedLessonReady,
  isLocalMarkServeAllowed,
  resolveDemoSourceOrder,
  resolveYouTubeDestinationUrl,
  validateGuidedLesson,
  validateVerifiedSegment,
  ZVEREV_VIEWING_DEMO,
  type ViewingDemoClip,
} from '../src/analysis/viewingDemoConfig';
import {
  describeYouTubeErrorCode,
  loadYouTubeIframeApi,
  resetYouTubeApiLoaderForTest,
  YT_PLAYER_STATE,
  type YouTubePlayerFactory,
  type YTPlayerCreateOptions,
  type YTPlayerInstance,
} from '../src/video/youtubeIframeApi';

interface HarnessController {
  factory: YouTubePlayerFactory;
  createdCount: () => number;
  allOptions: YTPlayerCreateOptions[];
  loadCalls: Array<{ videoId: string; startSeconds?: number; endSeconds?: number }>;
  pauseCalls: () => number;
  stopCalls: () => number;
  destroyCalls: () => number;
  emitReady: (attemptIdx?: number) => void;
  emitState: (state: number, timeSec?: number, attemptIdx?: number) => void;
  emitError: (code: number, attemptIdx?: number) => void;
  setTime: (timeSec: number) => void;
}

function createYouTubeHarness(): HarnessController {
  let count = 0;
  const allOptions: YTPlayerCreateOptions[] = [];
  const allInstances: YTPlayerInstance[] = [];
  let currentTime = 0;
  let currentState: number = YT_PLAYER_STATE.UNSTARTED;
  let pauseCount = 0;
  let stopCount = 0;
  let destroyCount = 0;
  const loadCalls: Array<{ videoId: string; startSeconds?: number; endSeconds?: number }> = [];

  const factory: YouTubePlayerFactory = (_el, options) => {
    count += 1;
    allOptions.push(options);
    currentState = YT_PLAYER_STATE.UNSTARTED;
    currentTime = Number(options.playerVars?.start ?? 0);

    const inst: YTPlayerInstance = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(() => {
        pauseCount += 1;
        currentState = YT_PLAYER_STATE.PAUSED;
      }),
      stopVideo: vi.fn(() => {
        stopCount += 1;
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
    allInstances.push(inst);
    return inst;
  };

  return {
    factory,
    createdCount: () => count,
    allOptions,
    loadCalls,
    pauseCalls: () => pauseCount,
    stopCalls: () => stopCount,
    destroyCalls: () => destroyCount,
    emitReady: (attemptIdx?: number) => {
      const idx = attemptIdx ?? allOptions.length - 1;
      currentState = YT_PLAYER_STATE.CUED;
      allOptions[idx]?.events?.onReady?.({ target: allInstances[idx] });
    },
    emitState: (state: number, timeSec?: number, attemptIdx?: number) => {
      const idx = attemptIdx ?? allOptions.length - 1;
      currentState = state;
      if (typeof timeSec === 'number') {
        currentTime = timeSec;
      }
      allOptions[idx]?.events?.onStateChange?.({ target: allInstances[idx], data: state });
    },
    emitError: (code: number, attemptIdx?: number) => {
      const idx = attemptIdx ?? allOptions.length - 1;
      allOptions[idx]?.events?.onError?.({ target: allInstances[idx], data: code });
    },
    setTime: (timeSec: number) => {
      currentTime = timeSec;
    },
  };
}

const SAMPLE_VERIFIED_YT_CLIP: ViewingDemoClip = {
  ...ZVEREV_VIEWING_DEMO,
  verifiedSegment: {
    sourceKey: 'youtube:FxLdbzwcbDQ',
    startSec: 4,
    endSec: 16,
    prompts: [
      {
        id: 'tossing_hand',
        label: 'Tossing hand',
        timestampSec: 8,
        explanation: 'Visible tossing arm rising smoothly in slow motion.',
      },
      {
        id: 'knees',
        label: 'Knee drive',
        timestampSec: 11,
        explanation: 'Visible knee load and drive upward into contact.',
      },
    ],
  },
};

const SAMPLE_VERIFIED_NATIVE_CLIP: ViewingDemoClip = {
  ...ZVEREV_VIEWING_DEMO,
  nativeVideoUrl: 'https://media.example.com/zverev-first-serve.mp4',
  verifiedSegment: {
    sourceKey: 'native:https://media.example.com/zverev-first-serve.mp4',
    startSec: 1.0,
    endSec: 4.5,
    prompts: [
      {
        id: 'tossing_hand',
        label: 'Tossing hand',
        timestampSec: 2.1,
        explanation: 'Tossing arm reaches peak height cleanly.',
      },
      {
        id: 'knees',
        label: 'Knee drive',
        timestampSec: 2.6,
        explanation: 'Both knees load and drive upward.',
      },
    ],
  },
};

describe('viewingDemoConfig — source selection, segment validation & local-only gate', () => {
  it('prefers approved native media URL over YouTube, and skips YouTube for temporary local previews', () => {
    expect(resolveDemoSourceOrder(ZVEREV_VIEWING_DEMO)).toEqual(['youtube']);
    expect(resolveDemoSourceOrder(SAMPLE_VERIFIED_NATIVE_CLIP)).toEqual(['native', 'youtube']);
    expect(
      resolveDemoSourceOrder({
        ...SAMPLE_VERIFIED_NATIVE_CLIP,
        isTemporaryLocalPreview: true,
      }),
    ).toEqual(['native']);
  });

  it('invalidates stale, mismatched-source, out-of-duration, or out-of-range segments', () => {
    const valid = SAMPLE_VERIFIED_YT_CLIP.verifiedSegment!;
    expect(validateVerifiedSegment(valid, 'youtube:FxLdbzwcbDQ', 95)).toEqual(valid);
    // Must NEVER reuse YouTube timestamps on a separately trimmed native clip
    expect(
      validateVerifiedSegment(valid, 'native:https://media.example.com/zverev.mp4', 10),
    ).toBeNull();
    // Out-of-duration endSec rejected
    expect(validateVerifiedSegment(valid, 'youtube:FxLdbzwcbDQ', 10)).toBeNull();
    // Reversed start/end rejected
    expect(
      validateVerifiedSegment({ ...valid, startSec: 16, endSec: 4 }, 'youtube:FxLdbzwcbDQ', 95),
    ).toBeNull();
    // Prompt outside [startSec, endSec] rejected
    expect(
      validateVerifiedSegment(
        {
          ...valid,
          prompts: [{ id: 'tossing_hand', label: 'Tossing hand', timestampSec: 20, explanation: 'x' }],
        },
        'youtube:FxLdbzwcbDQ',
        95,
      ),
    ).toBeNull();

    // CTA stays honest when segment doesn't match active source
    expect(
      getViewingDemoCtaLabel({
        ...SAMPLE_VERIFIED_YT_CLIP,
        nativeVideoUrl: 'https://media.example.com/other.mp4',
      }),
    ).toBe('Demo unavailable (awaiting authorized clip)');
  });

  it('restricts Mark this serve strictly to loopback localhost with explicit DEV or flag', () => {
    expect(isLocalMarkServeAllowed({ hostname: 'localhost', isDev: true, explicitlyEnabled: false })).toBe(true);
    expect(isLocalMarkServeAllowed({ hostname: '127.0.0.1', isDev: false, explicitlyEnabled: true })).toBe(true);
    // Remotely served dev build MUST NOT expose the tool
    expect(isLocalMarkServeAllowed({ hostname: 'preview.replay360.app', isDev: true, explicitlyEnabled: true })).toBe(false);
    // Unflagged production localhost MUST NOT expose the tool
    expect(isLocalMarkServeAllowed({ hostname: 'localhost', isDev: false, explicitlyEnabled: false })).toBe(false);
  });

  it('distinguishes YouTube error 150/101 from error 153 accurately without claiming cloud-IP proof', () => {
    expect(describeYouTubeErrorCode(150)).toMatch(/150\/101/i);
    expect(describeYouTubeErrorCode(150)).not.toMatch(/cloud-ip/i);
    expect(describeYouTubeErrorCode(153)).toMatch(/referrer|configuration/i);
    expect(describeYouTubeErrorCode(153)).toMatch(/153/);
  });
});

describe('youtubeIframeApi — script retry cleanup & shared script preservation', () => {
  beforeEach(() => {
    resetYouTubeApiLoaderForTest();
    delete window.YT;
    delete window.onYouTubeIframeAPIReady;
    document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').forEach((s) => s.remove());
  });

  afterEach(() => {
    resetYouTubeApiLoaderForTest();
    delete window.YT;
    delete window.onYouTubeIframeAPIReady;
    document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').forEach((s) => s.remove());
    vi.useRealTimers();
  });

  it('removes a failed Replay360-owned script tag so retrying after restoring network injects a fresh script and succeeds', async () => {
    const firstPromise = loadYouTubeIframeApi(5000);
    const firstScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    expect(firstScript).not.toBeNull();
    expect(firstScript?.getAttribute('data-replay360-yt-api')).toBe('1');

    // Simulate network failure on first load
    firstScript?.onerror?.(new Event('error'));
    await expect(firstPromise).rejects.toThrow(/Could not reach YouTube/i);

    // Failed Replay360-owned script MUST be cleaned up so retry makes a real new request
    expect(document.querySelector('script[src="https://www.youtube.com/iframe_api"]')).toBeNull();

    // Retry after restoring network creates a fresh script and resolves when ready fires
    const secondPromise = loadYouTubeIframeApi(5000);
    const secondScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    expect(secondScript).not.toBeNull();
    expect(secondScript).not.toBe(firstScript);

    const fakePlayerCtor = vi.fn() as unknown as NonNullable<Window['YT']>['Player'];
    window.YT = { Player: fakePlayerCtor };
    window.onYouTubeIframeAPIReady?.();

    const yt = await secondPromise;
    expect(yt.Player).toBe(fakePlayerCtor);
  });

  it('preserves an existing shared YouTube script tag without creating duplicates or removing it on timeout', async () => {
    vi.useFakeTimers();
    const sharedScript = document.createElement('script');
    sharedScript.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(sharedScript);

    const p = loadYouTubeIframeApi(1000);
    // Must not inject a duplicate script tag
    expect(document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]')).toHaveLength(1);

    vi.advanceTimersByTime(1100);
    await expect(p).rejects.toThrow(/timed out/i);

    // Shared script NOT owned by Replay360 must remain intact
    expect(document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]')).toHaveLength(1);
    expect(document.querySelector('script[src="https://www.youtube.com/iframe_api"]')).toBe(sharedScript);
  });
});

describe('WatchZverevScreen — official YouTube API, native startup timeout, dual delivery & bounded replay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('enforces startup timeout on native <video> when metadata never loads (never stuck spinning forever)', () => {
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_NATIVE_CLIP}
        preferSourceOrder={['native']}
        initTimeoutMs={3000}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('loading');
    expect(document.getElementById('watch-demo-loading-overlay')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3100);
    });

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('unavailable');
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();
    expect(document.getElementById('watch-demo-error-reason')!.textContent).toMatch(/timed out/i);
  });

  it('does NOT mislabel a broken/unsupported native video as blocked autoplay, and recovers on Try again', async () => {
    const unsupportedErr = new DOMException('Format not supported', 'NotSupportedError');
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValueOnce(unsupportedErr);

    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_NATIVE_CLIP}
        preferSourceOrder={['native']}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    const video = document.getElementById('zverev-native-video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { value: 6, configurable: true });
    fireEvent(video, new Event('loadedmetadata'));

    await act(async () => {
      fireEvent.click(document.getElementById('btn-demo-replay')!);
      await Promise.resolve();
    });

    expect(playSpy).toHaveBeenCalled();
    // Must be unavailable (NOT needs_tap / blocked autoplay!)
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('unavailable');
    expect(document.getElementById('watch-demo-needs-tap-overlay')).toBeNull();
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();

    // Retry recovers cleanly
    playSpy.mockResolvedValueOnce(undefined);
    fireEvent.click(document.getElementById('btn-retry-demo-embed')!);
    const freshVideo = document.getElementById('zverev-native-video') as HTMLVideoElement;
    Object.defineProperty(freshVideo, 'duration', { value: 6, configurable: true });
    fireEvent(freshVideo, new Event('loadedmetadata'));
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ready');
  });

  it('switches cleanly to the approved native alternative when YouTube embed fails', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_NATIVE_CLIP}
        preferSourceOrder={['youtube', 'native']}
        playerFactory={harness.factory}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    // YouTube fails with error 150
    act(() => {
      harness.emitError(150);
    });

    // Automatically switches to the approved native video player!
    expect(document.getElementById('watch-demo-source-badge')!.dataset.source).toBe('native');
    expect(document.getElementById('watch-demo-source-fallback-notice')).toBeInTheDocument();
    const video = document.getElementById('zverev-native-video') as HTMLVideoElement;
    expect(video).toBeInTheDocument();

    Object.defineProperty(video, 'duration', { value: 6, configurable: true });
    fireEvent(video, new Event('loadedmetadata'));
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ready');
    // Verified segment matches native sourceKey so Replay this serve is active
    expect(screen.getByRole('button', { name: /Replay this serve/i })).toBeInTheDocument();
  });

  it('applies the same non-advancing-clock check on the first press of the embedded player’s OWN Play button', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_YT_CLIP}
        playerFactory={harness.factory}
        playbackWatchdogMs={1500}
        pollIntervalMs={100}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    act(() => {
      harness.emitReady();
    });

    // Visitor presses YouTube's OWN built-in Play button (no Replay button click in Replay360),
    // but the player enters PLAYING/BUFFERING and the clock NEVER advances past 4.0s!
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 4.0);
      vi.advanceTimersByTime(1600);
    });

    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('unavailable');
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();
  });

  it('ignores late callbacks from a failed prior player after Try again, stops audio on unmount, and handles repeated reopens', () => {
    const harness = createYouTubeHarness();
    const { unmount } = render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_YT_CLIP}
        playerFactory={harness.factory}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    // Attempt 0 fails
    act(() => {
      harness.emitError(150, 0);
    });
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('unavailable');

    // User clicks Try again -> creates Attempt 1
    fireEvent.click(document.getElementById('btn-retry-demo-embed')!);
    expect(harness.createdCount()).toBe(2);

    // Attempt 1 becomes ready
    act(() => {
      harness.emitReady(1);
    });
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ready');

    // Stale late error from Attempt 0 MUST be ignored and must NOT hijack Attempt 1
    act(() => {
      harness.emitError(100, 0);
    });
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ready');

    // Leaving the demo stops audio and destroys the player cleanly
    unmount();
    expect(harness.stopCalls()).toBeGreaterThanOrEqual(1);
    expect(harness.destroyCalls()).toBeGreaterThanOrEqual(2);
  });

  it('enforces 3 consecutive bounded replays and lead-in auto-pause on both checkpoints followed by bounded resume before the next stroke', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_YT_CLIP}
        playerFactory={harness.factory}
        pollIntervalMs={100}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    act(() => {
      harness.emitReady();
    });

    // 3 consecutive replays
    for (let attempt = 1; attempt <= 3; attempt++) {
      fireEvent.click(document.getElementById('btn-demo-replay')!);
      expect(harness.loadCalls[attempt - 1]).toEqual({
        videoId: 'FxLdbzwcbDQ',
        startSeconds: 4,
        endSeconds: 16,
      });

      act(() => {
        harness.emitState(YT_PLAYER_STATE.PLAYING, 4.1);
        harness.setTime(9.5);
        vi.advanceTimersByTime(150);
      });
      expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('playing');

      act(() => {
        harness.setTime(16.0);
        vi.advanceTimersByTime(150);
      });
      expect(harness.pauseCalls()).toBe(attempt);
      expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ended');
    }

    // Checkpoint 1: brief 0.35s lead-in (7.65s) -> auto-pauses right ON 8.0s -> Resume full serve ends at 16.0s
    fireEvent.click(document.getElementById('btn-demo-prompt-tossing_hand')!);
    expect(harness.loadCalls[3]).toEqual({ videoId: 'FxLdbzwcbDQ', startSeconds: 7.65, endSeconds: 16 });
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 7.75);
      harness.setTime(8.0);
      vi.advanceTimersByTime(150);
    });
    expect(harness.pauseCalls()).toBe(4);
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('paused');
    expect(document.getElementById('watch-demo-player-status')!.textContent).toMatch(/Paused at Tossing hand/i);

    fireEvent.click(document.getElementById('btn-demo-resume-serve')!);
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 8.2);
      harness.setTime(15.98);
      vi.advanceTimersByTime(150);
    });
    expect(harness.pauseCalls()).toBe(5);
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ended');

    // Checkpoint 2: brief 0.35s lead-in (10.65s) -> auto-pauses right ON 11.0s -> Resume full serve ends at 16.0s
    fireEvent.click(document.getElementById('btn-demo-prompt-knees')!);
    expect(harness.loadCalls[5]).toEqual({ videoId: 'FxLdbzwcbDQ', startSeconds: 10.65, endSeconds: 16 });
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 10.75);
      harness.setTime(11.0);
      vi.advanceTimersByTime(150);
    });
    expect(harness.pauseCalls()).toBe(6);
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('paused');
    expect(document.getElementById('watch-demo-player-status')!.textContent).toMatch(/Paused at Knee drive/i);

    fireEvent.click(document.getElementById('btn-demo-resume-serve')!);
    act(() => {
      harness.emitState(YT_PLAYER_STATE.PLAYING, 11.2);
      harness.setTime(16.02);
      vi.advanceTimersByTime(150);
    });
    expect(harness.pauseCalls()).toBe(7);
    expect(document.getElementById('watch-demo-player-status')!.dataset.state).toBe('ended');
  });
});

describe('MarkServeDevTool — local authorized MP4 & YouTube private calibration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports local MP4 playback, frame stepping, bounded preview, sanitized Copy verified settings (zero blob/filename leaks), Use for this preview, and Clear file', async () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local-secret-zverev');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const onApply = vi.fn();

    render(
      <MarkServeDevTool
        clip={ZVEREV_VIEWING_DEMO}
        onApplyForPreview={onApply}
        onExit={vi.fn()}
      />,
    );

    expect(document.getElementById('mark-local-privacy-notice')).toBeInTheDocument();

    const file = new File(['mp4'], 'private-founder-folder-zverev.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-mark-local-file')!, {
      target: { files: [file] },
    });
    expect(createUrlSpy).toHaveBeenCalledWith(file);

    const video = document.getElementById('mark-serve-local-video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { value: 8, configurable: true });
    fireEvent(video, new Event('loadedmetadata'));

    // Frame step forward & mark start/moments/end
    video.currentTime = 1.2;
    fireEvent.click(document.getElementById('btn-mark-step-forward')!);
    expect(pauseSpy).toHaveBeenCalled();
    expect(video.currentTime).toBeGreaterThan(1.2);

    video.currentTime = 1.2;
    fireEvent.click(document.getElementById('btn-mark-start')!);
    video.currentTime = 2.1;
    fireEvent.click(document.getElementById('btn-mark-moment-1')!);
    video.currentTime = 2.7;
    fireEvent.click(document.getElementById('btn-mark-moment-2')!);
    video.currentTime = 4.6;
    fireEvent.click(document.getElementById('btn-mark-end')!);

    // Preview selection plays from startSec
    fireEvent.click(document.getElementById('btn-preview-marked')!);
    expect(playSpy).toHaveBeenCalled();
    expect(video.currentTime).toBeCloseTo(1.2, 2);

    // Copy verified settings MUST NOT leak blob URL or personal filename
    await act(async () => {
      fireEvent.click(document.getElementById('btn-copy-marked-config')!);
    });
    const copiedRaw = writeText.mock.calls[0][0] as string;
    expect(copiedRaw).not.toContain('blob:');
    expect(copiedRaw).not.toContain('private-founder-folder');
    const copiedJson = JSON.parse(copiedRaw);
    expect(copiedJson.verifiedSegment.startSec).toBe(1.2);
    expect(copiedJson.verifiedSegment.endSec).toBe(4.6);
    expect(copiedJson.verifiedSegment.prompts).toHaveLength(2);

    // Use for this preview hands off localObjectUrl cleanly
    fireEvent.click(document.getElementById('btn-apply-marked-session')!);
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'local_file',
        localObjectUrl: 'blob:local-secret-zverev',
      }),
    );

    // Clear file revokes the blob URL and resets the editor
    fireEvent.click(document.getElementById('btn-mark-clear-file')!);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:local-secret-zverev');
    expect(document.getElementById('mark-serve-local-video')).toBeNull();
  });
});

describe('Per-source revisioned segments, honest fallback & default ZVEREV_VIEWING_DEMO error 150', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keys verified segments per source + asset revision and invalidates annotations when an MP4 revision changes under the same URL', () => {
    const dualClip: ViewingDemoClip = {
      ...ZVEREV_VIEWING_DEMO,
      nativeVideoUrl: 'https://media.example.com/zverev.mp4',
      nativeAssetId: 'zverev-cincy-mp4',
      nativeRevision: 'rev-2',
      verifiedSegment: null,
      segmentsBySource: {
        'native:zverev-cincy-mp4@rev-1': {
          sourceKey: 'native:zverev-cincy-mp4@rev-1',
          assetId: 'zverev-cincy-mp4',
          revision: 'rev-1',
          startSec: 0.5,
          endSec: 3.5,
          prompts: [],
        },
        'youtube:FxLdbzwcbDQ': {
          sourceKey: 'youtube:FxLdbzwcbDQ',
          assetId: 'youtube:FxLdbzwcbDQ',
          revision: 'v1',
          startSec: 12,
          endSec: 24,
          prompts: [],
        },
      },
    };

    // Because nativeRevision is now rev-2, the stale rev-1 MP4 segment MUST NOT be inherited,
    // and the YouTube segment MUST NOT bleed onto the native player!
    expect(getVerifiedSegmentForSource(dualClip, 'native', 8)).toBeNull();
    // Meanwhile, YouTube still gets its own verified segment cleanly
    expect(getVerifiedSegmentForSource(dualClip, 'youtube', 95)?.startSec).toBe(12);

    // When nativeRevision matches rev-1, native resolves its own segment
    const matchingClip: ViewingDemoClip = { ...dualClip, nativeRevision: 'rev-1' };
    expect(getVerifiedSegmentForSource(matchingClip, 'native', 8)?.startSec).toBe(0.5);
  });

  it('refuses silent downgrade from a verified native first-serve clip into an unverified YouTube compilation', () => {
    const harness = createYouTubeHarness();
    render(
      <WatchZverevScreen
        clip={SAMPLE_VERIFIED_NATIVE_CLIP}
        preferSourceOrder={['native', 'youtube']}
        playerFactory={harness.factory}
        initTimeoutMs={2000}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    // Native clip fails to load metadata (timeout)
    act(() => {
      vi.advanceTimersByTime(2100);
    });

    // Must NOT silently switch to unverified YouTube compilation
    expect(harness.createdCount()).toBe(0);
    expect(document.getElementById('watch-demo-fallback-card')).toBeInTheDocument();
    // Offers explicit opt-in to open general YouTube footage instead
    const backupBtn = document.getElementById('btn-open-unverified-backup');
    expect(backupBtn).toBeInTheDocument();
    fireEvent.click(backupBtn!);
    expect(harness.createdCount()).toBe(1);
    expect(document.getElementById('watch-demo-source-badge')!.dataset.source).toBe('youtube');
  });

  it('REGRESSION 4: default production ZVEREV_VIEWING_DEMO config uses youtube-only order, null verifiedSegment, is NOT guided-lesson-ready, and handles error 150 honestly', () => {
    expect(resolveDemoSourceOrder(ZVEREV_VIEWING_DEMO)).toEqual(['youtube']);
    expect(ZVEREV_VIEWING_DEMO.verifiedSegment).toBeNull();
    expect(isGuidedLessonReady(ZVEREV_VIEWING_DEMO)).toBe(false);
    expect(getViewingDemoCtaLabel(ZVEREV_VIEWING_DEMO)).toBe(
      'Demo unavailable (awaiting authorized clip)',
    );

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
    expect(document.getElementById('watch-demo-error-reason')!.textContent).toMatch(/150\/101/i);
    expect(document.getElementById('btn-retry-demo-embed')).toBeInTheDocument();
    expect(document.getElementById('link-fallback-watch-youtube')).toBeInTheDocument();
    expect(document.getElementById('btn-demo-analyze-own-cta')).toBeInTheDocument();
    // Local file viewer must NOT masquerade inside WatchZverevScreen
    expect(document.getElementById('btn-open-local-reference')).toBeNull();
  });

  it('LocalReferenceViewer plays, marks start/end, previews, steps cleanly within bounds with honest labels, replaces, and clears without mislabeling as Zverev', () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local-ref-clip');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(<LocalReferenceViewer onSelectOwnServe={vi.fn()} onBack={vi.fn()} />);

    // Must never claim an arbitrary local file is Alexander Zverev
    expect(document.body.textContent).not.toMatch(/Alexander Zverev/i);
    expect(document.body.textContent).toMatch(/Private playback on this device only/i);

    const file = new File(['mp4'], 'my-local-ref.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-local-reference-file')!, {
      target: { files: [file] },
    });
    expect(createUrlSpy).toHaveBeenCalledWith(file);

    const video = document.getElementById('local-reference-video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { value: 6, configurable: true });
    fireEvent(video, new Event('loadedmetadata'));

    // Honest step label (must not claim "-1f" / "+1f" without verified media fps)
    expect(document.getElementById('btn-local-ref-step-back')!.textContent).toContain('0.03s');
    expect(document.getElementById('btn-local-ref-step-fwd')!.textContent).toContain('0.03s');

    video.currentTime = 1.0;
    fireEvent.click(document.getElementById('btn-local-ref-mark-start')!);
    video.currentTime = 3.2;
    fireEvent.click(document.getElementById('btn-local-ref-mark-end')!);

    fireEvent.click(document.getElementById('btn-local-ref-preview')!);
    expect(playSpy).toHaveBeenCalled();
    expect(video.currentTime).toBeCloseTo(1.0, 2);

    // Stepping backward at startSec MUST stay clamped at 1.0s
    fireEvent.click(document.getElementById('btn-local-ref-step-back')!);
    expect(video.currentTime).toBeCloseTo(1.0, 2);

    fireEvent.click(document.getElementById('btn-local-ref-step-fwd')!);
    expect(video.currentTime).toBeGreaterThan(1.0);

    fireEvent.click(document.getElementById('btn-local-ref-clear')!);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:local-ref-clip');
    expect(document.getElementById('local-reference-video')).toBeNull();
  });
});

describe('Guided lesson integrity — cross-source timestamp isolation, 2-checkpoint requirement, clamped stepping & mobile lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('REGRESSION: never transfers a native MP4 timestamp (2.6s) into a YouTube URL across all 3 destination cases', () => {
    const baseNativeSegment = {
      sourceKey: 'native:zverev-mp4@rev-1',
      assetId: 'zverev-mp4',
      revision: 'rev-1',
      deliveryId: 'cincy-2014-first-serve-1',
      startSec: 1.0,
      endSec: 4.5,
      prompts: [
        {
          id: 'tossing_hand',
          label: 'Tossing hand',
          timestampSec: 2.1,
          explanation: 'Tossing hand reaches its highest point.',
        },
        {
          id: 'knees',
          label: 'Knee drive',
          timestampSec: 2.6,
          explanation: 'Knees begin to straighten.',
        },
      ],
    };

    // Case 1: Native knee = 2.6s, verified YouTube knee = deliberately different synthetic 14.0s -> resolves to &t=14s
    const clipWithBothMapped: ViewingDemoClip = {
      ...ZVEREV_VIEWING_DEMO,
      nativeVideoUrl: 'https://media.example.com/zverev.mp4',
      nativeAssetId: 'zverev-mp4',
      nativeRevision: 'rev-1',
      verifiedSegment: null,
      segmentsBySource: {
        'native:zverev-mp4@rev-1': baseNativeSegment,
        'youtube:FxLdbzwcbDQ': {
          sourceKey: 'youtube:FxLdbzwcbDQ',
          assetId: 'youtube:FxLdbzwcbDQ',
          revision: 'yt-rev-1',
          deliveryId: 'cincy-2014-first-serve-1',
          startSec: 9.0,
          endSec: 20.0,
          prompts: [
            {
              id: 'tossing_hand',
              label: 'Tossing hand',
              timestampSec: 12.0,
              explanation: 'YouTube tossing hand.',
            },
            {
              id: 'knees',
              label: 'Knee drive',
              timestampSec: 14.0,
              explanation: 'YouTube knees.',
            },
          ],
        },
      },
    };
    const dest1 = resolveYouTubeDestinationUrl(clipWithBothMapped, 'knees');
    expect(dest1.mappedToLesson).toBe(true);
    expect(dest1.url).toBe(`${ZVEREV_VIEWING_DEMO.watchUrl}&t=14s`);
    expect(dest1.url).not.toContain('t=2s');
    expect(buildYouTubeWatchUrl(clipWithBothMapped, 'knees')).toBe(
      `${ZVEREV_VIEWING_DEMO.watchUrl}&t=14s`,
    );

    // Case 2: Native knee = 2.6s, NO verified YouTube segment at all -> bare URL with NO t=
    const clipNoYtSegment: ViewingDemoClip = {
      ...clipWithBothMapped,
      segmentsBySource: {
        'native:zverev-mp4@rev-1': baseNativeSegment,
      },
    };
    const dest2 = resolveYouTubeDestinationUrl(clipNoYtSegment, 'knees');
    expect(dest2.mappedToLesson).toBe(false);
    expect(dest2.url).toBe(ZVEREV_VIEWING_DEMO.watchUrl);
    expect(dest2.url).not.toMatch(/[?&]t=/);

    // Case 3: Native knee = 2.6s, verified YouTube segment exists but lacks a matching 'knees' prompt -> bare URL with NO t=
    const clipYtMissingKnees: ViewingDemoClip = {
      ...clipWithBothMapped,
      segmentsBySource: {
        'native:zverev-mp4@rev-1': baseNativeSegment,
        'youtube:FxLdbzwcbDQ': {
          sourceKey: 'youtube:FxLdbzwcbDQ',
          assetId: 'youtube:FxLdbzwcbDQ',
          revision: 'yt-rev-1',
          deliveryId: 'cincy-2014-first-serve-1',
          startSec: 9.0,
          endSec: 20.0,
          prompts: [
            {
              id: 'tossing_hand',
              label: 'Tossing hand',
              timestampSec: 12.0,
              explanation: 'Only tossing hand verified on YouTube.',
            },
          ],
        },
      },
    };
    const dest3 = resolveYouTubeDestinationUrl(clipYtMissingKnees, 'knees');
    expect(dest3.mappedToLesson).toBe(false);
    expect(dest3.url).toBe(ZVEREV_VIEWING_DEMO.watchUrl);
    expect(dest3.url).not.toMatch(/[?&]t=/);

    // Also verify in rendered WatchZverevScreen UI: clicking native knee cue (2.6s) in Case 2 NEVER puts &t=2s on the link or fallback link
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    render(
      <WatchZverevScreen
        clip={clipNoYtSegment}
        preferSourceOrder={['native']}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );
    const video = document.getElementById('zverev-native-video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { value: 6, configurable: true });
    fireEvent(video, new Event('loadedmetadata'));
    fireEvent.click(document.getElementById('btn-demo-prompt-knees')!);

    const link = document.getElementById('link-watch-on-youtube') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(ZVEREV_VIEWING_DEMO.watchUrl);
    expect(link.getAttribute('href')).not.toContain('t=2');
    expect(link.dataset.mappedToLesson).toBe('false');
    playSpy.mockRestore();
  });

  it('separates a valid video segment from a complete 2-checkpoint guided lesson and requires matching deliveryId to switch sources', () => {
    const validBase = {
      sourceKey: 'native:zverev-mp4@rev-1',
      assetId: 'zverev-mp4',
      revision: 'rev-1',
      deliveryId: 'delivery-A',
      startSec: 1.0,
      endSec: 4.5,
    };

    // 0 prompts -> valid segment, NOT a complete guided lesson
    const zeroPrompts = { ...validBase, prompts: [] };
    expect(validateVerifiedSegment(zeroPrompts, validBase.sourceKey, 6)).not.toBeNull();
    expect(validateGuidedLesson(zeroPrompts, validBase.sourceKey, 6)).toBeNull();

    // 1 prompt -> rejected by validateGuidedLesson
    const onePrompt = {
      ...validBase,
      prompts: [{ id: 'tossing_hand', label: 'Tossing hand', timestampSec: 2.0, explanation: 'Peak.' }],
    };
    expect(validateGuidedLesson(onePrompt, validBase.sourceKey, 6)).toBeNull();

    // Duplicate IDs -> rejected
    const dupIds = {
      ...validBase,
      prompts: [
        { id: 'tossing_hand', label: 'Tossing hand', timestampSec: 2.0, explanation: 'Peak.' },
        { id: 'tossing_hand', label: 'Duplicate', timestampSec: 2.6, explanation: 'Dup.' },
      ],
    };
    expect(validateGuidedLesson(dupIds, validBase.sourceKey, 6)).toBeNull();

    // Duplicate timestamps -> rejected
    const dupTimes = {
      ...validBase,
      prompts: [
        { id: 'tossing_hand', label: 'Tossing hand', timestampSec: 2.5, explanation: 'Peak.' },
        { id: 'knees', label: 'Knees', timestampSec: 2.5, explanation: 'Knees.' },
      ],
    };
    expect(validateGuidedLesson(dupTimes, validBase.sourceKey, 6)).toBeNull();

    // Nonfinite timestamp -> rejected
    const nanTime = {
      ...validBase,
      prompts: [
        { id: 'tossing_hand', label: 'Tossing hand', timestampSec: Number.NaN, explanation: 'Peak.' },
        { id: 'knees', label: 'Knees', timestampSec: 2.6, explanation: 'Knees.' },
      ],
    };
    expect(validateGuidedLesson(nanTime, validBase.sourceKey, 6)).toBeNull();

    // Out-of-range / duration mismatch -> rejected
    const twoGood = {
      ...validBase,
      prompts: [
        { id: 'tossing_hand', label: 'Tossing hand', timestampSec: 2.1, explanation: 'Peak.' },
        { id: 'knees', label: 'Knees', timestampSec: 2.6, explanation: 'Knees.' },
      ],
    };
    expect(validateGuidedLesson(twoGood, validBase.sourceKey, 6)).not.toBeNull();
    expect(validateGuidedLesson(twoGood, validBase.sourceKey, 3.0)).toBeNull(); // media shorter than endSec

    // Delivery matching check for source switching
    const clipDiffDelivery: ViewingDemoClip = {
      ...ZVEREV_VIEWING_DEMO,
      nativeVideoUrl: 'https://media.example.com/zverev.mp4',
      nativeAssetId: 'zverev-mp4',
      nativeRevision: 'rev-1',
      verifiedSegment: null,
      segmentsBySource: {
        'native:zverev-mp4@rev-1': twoGood,
        'youtube:FxLdbzwcbDQ': {
          ...twoGood,
          sourceKey: 'youtube:FxLdbzwcbDQ',
          assetId: 'youtube:FxLdbzwcbDQ',
          deliveryId: 'delivery-B-different-serve',
        },
      },
    };
    expect(canSwitchLessonSources(clipDiffDelivery, 'native', 'youtube')).toBe(false);

    const clipSameDelivery: ViewingDemoClip = {
      ...clipDiffDelivery,
      segmentsBySource: {
        ...clipDiffDelivery.segmentsBySource,
        'youtube:FxLdbzwcbDQ': {
          ...twoGood,
          sourceKey: 'youtube:FxLdbzwcbDQ',
          assetId: 'youtube:FxLdbzwcbDQ',
          deliveryId: 'delivery-A',
        },
      },
    };
    expect(canSwitchLessonSources(clipSameDelivery, 'native', 'youtube')).toBe(true);
  });

  it('native guided lesson plays lead-in, auto-pauses on verified checkpoint, toggles verified marker, clamps honest step controls, and pauses on visibilitychange', () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    const nativeWithMarker: ViewingDemoClip = {
      ...SAMPLE_VERIFIED_NATIVE_CLIP,
      verifiedSegment: {
        ...SAMPLE_VERIFIED_NATIVE_CLIP.verifiedSegment!,
        prompts: [
          SAMPLE_VERIFIED_NATIVE_CLIP.verifiedSegment!.prompts[0],
          {
            ...SAMPLE_VERIFIED_NATIVE_CLIP.verifiedSegment!.prompts[1],
            marker: { x: 0.48, y: 0.68, color: 'cyan' },
          },
        ],
      },
    };

    const { rerender } = render(
      <WatchZverevScreen
        clip={nativeWithMarker}
        preferSourceOrder={['native']}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );

    const video = document.getElementById('zverev-native-video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { value: 6, configurable: true });
    Object.defineProperty(video, 'paused', { value: false, configurable: true });
    fireEvent(video, new Event('loadedmetadata'));

    // Without verified frameRateFps, step buttons MUST NOT claim "-1f" / "+1f"
    expect(document.getElementById('btn-demo-step-back')!.textContent).toContain('0.03s');
    expect(document.getElementById('btn-demo-step-fwd')!.textContent).toContain('0.03s');

    // Clamp at startSec (1.0) and endSec (4.5)
    video.currentTime = 1.0;
    fireEvent.click(document.getElementById('btn-demo-step-back')!);
    expect(video.currentTime).toBeCloseTo(1.0, 2);

    video.currentTime = 4.5;
    fireEvent.click(document.getElementById('btn-demo-step-fwd')!);
    expect(video.currentTime).toBeCloseTo(4.5, 2);

    // Selecting knee checkpoint (2.6s) starts lead-in at 2.25s and auto-pauses ON 2.6s
    fireEvent.click(document.getElementById('btn-demo-prompt-knees')!);
    expect(video.currentTime).toBeCloseTo(2.25, 2);
    video.currentTime = 2.6;
    fireEvent(video, new Event('timeupdate'));
    expect(pauseSpy).toHaveBeenCalled();
    expect(document.getElementById('watch-demo-player-status')!.textContent).toMatch(/Paused at Knee drive/i);
    expect(document.getElementById('lesson-checkpoint-marker')).toBeInTheDocument();

    // Hide marks toggle hides the marker cleanly
    fireEvent.click(document.getElementById('btn-demo-toggle-marks')!);
    expect(document.getElementById('lesson-checkpoint-marker')).toBeNull();

    // Backgrounding the tab (visibilitychange -> hidden) pauses playback cleanly
    fireEvent.click(document.getElementById('btn-demo-resume-serve')!);
    const priorPauses = pauseSpy.mock.calls.length;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    fireEvent(document, new Event('visibilitychange'));
    expect(pauseSpy.mock.calls.length).toBeGreaterThan(priorPauses);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });

    // When frameRateFps IS verified (e.g. 30 fps), honest "-1f" / "+1f" labels are allowed
    rerender(
      <WatchZverevScreen
        clip={{
          ...nativeWithMarker,
          verifiedSegment: {
            ...nativeWithMarker.verifiedSegment!,
            frameRateFps: 30,
          },
        }}
        preferSourceOrder={['native']}
        onSelectOwnFile={vi.fn()}
        onBackHome={vi.fn()}
      />,
    );
    expect(document.getElementById('btn-demo-step-back')!.textContent).toContain('1f');
    expect(document.getElementById('btn-demo-step-fwd')!.textContent).toContain('1f');

    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });
});



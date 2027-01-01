import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  buildYouTubeWatchUrl,
  type ViewingDemoClip,
  type ViewingDemoPrompt,
} from '../analysis/viewingDemoConfig';
import {
  createOfficialYouTubePlayer,
  describeYouTubeErrorCode,
  YT_PLAYER_STATE,
  type YouTubePlayerFactory,
  type YTPlayerCreateOptions,
  type YTPlayerInstance,
} from '../video/youtubeIframeApi';

export type DemoPlayerState =
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'needs_tap'
  | 'unavailable';

interface WatchZverevScreenProps {
  clip: ViewingDemoClip;
  /** Optional override for QA/testing the unavailable fallback cleanly */
  simulateUnavailable?: boolean;
  /** Optional YouTube player factory override used by automated tests */
  playerFactory?: YouTubePlayerFactory;
  /** Optional API initialization timeout in ms (defaults to 10000) */
  initTimeoutMs?: number;
  /** Optional playback confirmation watchdog in ms (defaults to 4500) */
  playbackWatchdogMs?: number;
  /** Optional clock polling interval in ms (defaults to 100) */
  pollIntervalMs?: number;
  onSelectOwnFile: (file: File) => void;
  onBackHome: () => void;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function WatchZverevScreen({
  clip,
  simulateUnavailable = false,
  playerFactory,
  initTimeoutMs = 10_000,
  playbackWatchdogMs = 4_500,
  pollIntervalMs = 100,
  onSelectOwnFile,
  onBackHome,
}: WatchZverevScreenProps) {
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const ownFileInputRef = useRef<HTMLInputElement | null>(null);

  const watchdogTimerRef = useRef<number | null>(null);
  const pollIntervalRef = useRef<number | null>(null);
  const playbackBaselineRef = useRef<number>(0);
  const playbackConfirmedRef = useRef<boolean>(false);
  const userRequestedPlaybackRef = useRef<boolean>(false);
  const awaitingSeekResetRef = useRef<boolean>(false);
  const ytRawStateRef = useRef<number>(YT_PLAYER_STATE.UNSTARTED);

  const queryUnavailable =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('simulateDemoUnavailable') === '1';

  const isNativeVideo = Boolean(clip.nativeVideoUrl);
  const verifiedSegment = clip.verifiedSegment;

  const [playerState, setPlayerState] = useState<DemoPlayerState>(
    simulateUnavailable || queryUnavailable ? 'unavailable' : 'loading',
  );
  const [errorReason, setErrorReason] = useState<string | null>(
    simulateUnavailable || queryUnavailable
      ? 'Embedded playback is unavailable in this preview session.'
      : null,
  );
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(verifiedSegment?.startSec ?? 0);
  const [playbackConfirmed, setPlaybackConfirmed] = useState<boolean>(false);
  const [activePromptId, setActivePromptId] = useState<string | null>(null);
  const [externalTargetSec, setExternalTargetSec] = useState<number | null>(
    verifiedSegment?.startSec ?? null,
  );

  const clearTimers = useCallback(() => {
    if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
    if (pollIntervalRef.current !== null) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const stopBoundedPlaybackIfReached = useCallback(
    (timeSec: number): boolean => {
      if (!verifiedSegment) return false;
      if (awaitingSeekResetRef.current) {
        if (timeSec < verifiedSegment.endSec - 0.25) {
          awaitingSeekResetRef.current = false;
        } else {
          // Ignore stale end-of-segment timestamp momentarily reported before loadVideoById seeks back
          return false;
        }
      }
      if (timeSec >= verifiedSegment.endSec - 0.05) {
        if (isNativeVideo) {
          const v = nativeVideoRef.current;
          if (v && !v.paused) {
            v.pause();
          }
        } else {
          try {
            ytPlayerRef.current?.pauseVideo();
          } catch {
            // Ignore pause error if player destroyed
          }
        }
        userRequestedPlaybackRef.current = false;
        if (watchdogTimerRef.current !== null) {
          window.clearTimeout(watchdogTimerRef.current);
          watchdogTimerRef.current = null;
        }
        setCurrentTimeSec(verifiedSegment.endSec);
        setPlayerState('ended');
        return true;
      }
      return false;
    },
    [verifiedSegment, isNativeVideo],
  );

  const armPlaybackWatchdog = useCallback(
    (baselineSec: number) => {
      if (watchdogTimerRef.current !== null) {
        window.clearTimeout(watchdogTimerRef.current);
      }
      playbackBaselineRef.current = baselineSec;
      playbackConfirmedRef.current = false;
      setPlaybackConfirmed(false);
      userRequestedPlaybackRef.current = true;

      watchdogTimerRef.current = window.setTimeout(() => {
        watchdogTimerRef.current = null;
        if (!userRequestedPlaybackRef.current || playbackConfirmedRef.current) return;

        // Inspect live player state + clock to distinguish blocked autoplay (needs tap) from stalled/unavailable
        let liveTime = baselineSec;
        let rawState = ytRawStateRef.current;
        if (isNativeVideo) {
          const v = nativeVideoRef.current;
          liveTime = v ? v.currentTime : baselineSec;
          if (v && !v.paused && liveTime > baselineSec + 0.05) {
            playbackConfirmedRef.current = true;
            setPlaybackConfirmed(true);
            setPlayerState('playing');
            return;
          }
          setPlayerState('needs_tap');
          return;
        }

        try {
          if (ytPlayerRef.current) {
            liveTime = ytPlayerRef.current.getCurrentTime();
            rawState = ytPlayerRef.current.getPlayerState();
          }
        } catch {
          setErrorReason('The embedded YouTube player stopped responding.');
          setPlayerState('unavailable');
          return;
        }

        if (rawState === YT_PLAYER_STATE.PLAYING && liveTime > baselineSec + 0.05) {
          playbackConfirmedRef.current = true;
          setPlaybackConfirmed(true);
          setPlayerState('playing');
          return;
        }

        if (
          rawState === YT_PLAYER_STATE.UNSTARTED ||
          rawState === YT_PLAYER_STATE.CUED ||
          rawState === YT_PLAYER_STATE.PAUSED
        ) {
          // Browser blocked programmatic playback — prompt visitor for one clear Play tap
          setPlayerState('needs_tap');
        } else {
          // Stuck loading/buffering or player never advanced clock
          setErrorReason('Playback did not start in the embedded YouTube player.');
          setPlayerState('unavailable');
        }
      }, playbackWatchdogMs);
    },
    [isNativeVideo, playbackWatchdogMs],
  );

  // ==================== OFFICIAL YOUTUBE IFRAME PLAYER API LIFECYCLE ====================
  useEffect(() => {
    if (isNativeVideo) return;
    if (simulateUnavailable || queryUnavailable) return;

    let cancelled = false;
    let readyTimer: number | null = null;
    clearTimers();

    const mountPlayer = async () => {
      const container = ytContainerRef.current;
      if (!container) return;

      container.innerHTML = '';
      const mountNode = document.createElement('div');
      mountNode.id = 'zverev-yt-player-mount';
      mountNode.style.width = '100%';
      mountNode.style.height = '100%';
      container.appendChild(mountNode);

      const origin =
        typeof window !== 'undefined' && window.location.origin.startsWith('http')
          ? window.location.origin
          : undefined;

      const playerVars: Record<string, string | number> = {
        rel: 0,
        playsinline: 1,
        modestbranding: 1,
        enablejsapi: 1,
      };
      if (origin) {
        playerVars.origin = origin;
      }
      if (verifiedSegment) {
        playerVars.start = Math.floor(verifiedSegment.startSec);
        playerVars.end = Math.ceil(verifiedSegment.endSec);
      }

      // Guard against YouTube creating an iframe that never fires onReady
      readyTimer = window.setTimeout(() => {
        if (cancelled) return;
        setErrorReason('The embedded YouTube player did not become ready in time.');
        setPlayerState('unavailable');
      }, initTimeoutMs);

      const options: YTPlayerCreateOptions = {
        videoId: clip.youtubeVideoId,
        host: 'https://www.youtube-nocookie.com',
        width: '100%',
        height: '100%',
        playerVars,
        events: {
          onReady: ({ target }) => {
            if (cancelled) return;
            if (readyTimer !== null) {
              window.clearTimeout(readyTimer);
              readyTimer = null;
            }
            ytPlayerRef.current = target;
            ytRawStateRef.current = YT_PLAYER_STATE.CUED;
            setErrorReason(null);
            setPlayerState('ready');

            // Start clock polling to confirm actual clock advancement AND independently enforce verifiedSegment.endSec
            pollIntervalRef.current = window.setInterval(() => {
              if (cancelled || !ytPlayerRef.current) return;
              try {
                const t = ytPlayerRef.current.getCurrentTime();
                const st = ytPlayerRef.current.getPlayerState();
                ytRawStateRef.current = st;
                if (Number.isFinite(t)) {
                  setCurrentTimeSec(t);
                  if (st === YT_PLAYER_STATE.PLAYING) {
                    if (t > playbackBaselineRef.current + 0.05 && !playbackConfirmedRef.current) {
                      playbackConfirmedRef.current = true;
                      setPlaybackConfirmed(true);
                      if (watchdogTimerRef.current !== null) {
                        window.clearTimeout(watchdogTimerRef.current);
                        watchdogTimerRef.current = null;
                      }
                      setPlayerState('playing');
                    }
                    stopBoundedPlaybackIfReached(t);
                  }
                }
              } catch {
                // Ignore transient polling errors
              }
            }, pollIntervalMs);
          },
          onStateChange: ({ target, data }) => {
            if (cancelled) return;
            ytRawStateRef.current = data;
            let t = 0;
            try {
              t = target.getCurrentTime();
            } catch {
              t = 0;
            }
            if (Number.isFinite(t)) {
              setCurrentTimeSec(t);
            }

            if (data === YT_PLAYER_STATE.PLAYING) {
              if (stopBoundedPlaybackIfReached(t)) return;
              if (!userRequestedPlaybackRef.current) {
                playbackBaselineRef.current = t;
              }
              if (t > playbackBaselineRef.current + 0.05) {
                playbackConfirmedRef.current = true;
                setPlaybackConfirmed(true);
                if (watchdogTimerRef.current !== null) {
                  window.clearTimeout(watchdogTimerRef.current);
                  watchdogTimerRef.current = null;
                }
                setPlayerState('playing');
              } else {
                // Stay attentive until clock genuinely advances
                setPlayerState('playing');
              }
            } else if (data === YT_PLAYER_STATE.PAUSED) {
              if (verifiedSegment && t >= verifiedSegment.endSec - 0.08) {
                setPlayerState('ended');
              } else if (!userRequestedPlaybackRef.current || playbackConfirmedRef.current) {
                setPlayerState('paused');
              }
            } else if (data === YT_PLAYER_STATE.ENDED) {
              userRequestedPlaybackRef.current = false;
              if (watchdogTimerRef.current !== null) {
                window.clearTimeout(watchdogTimerRef.current);
                watchdogTimerRef.current = null;
              }
              setPlayerState('ended');
            }
          },
          onError: ({ data }) => {
            if (cancelled) return;
            if (readyTimer !== null) {
              window.clearTimeout(readyTimer);
              readyTimer = null;
            }
            clearTimers();
            userRequestedPlaybackRef.current = false;
            if (ytPlayerRef.current) {
              try {
                ytPlayerRef.current.destroy();
              } catch {
                // Ignore destroy error
              }
              ytPlayerRef.current = null;
            }
            if (ytContainerRef.current) {
              ytContainerRef.current.innerHTML = '';
            }
            setErrorReason(describeYouTubeErrorCode(data));
            setPlayerState('unavailable');
          },
        },
      };

      try {
        const instance = playerFactory
          ? playerFactory(mountNode, options)
          : await createOfficialYouTubePlayer(mountNode, options, initTimeoutMs);
        if (cancelled) {
          try {
            instance.destroy();
          } catch {
            // Ignore cleanup failure
          }
          return;
        }
        ytPlayerRef.current = instance;
      } catch (err) {
        if (cancelled) return;
        if (readyTimer !== null) {
          window.clearTimeout(readyTimer);
          readyTimer = null;
        }
        clearTimers();
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not initialize the embedded YouTube player.';
        setErrorReason(msg);
        setPlayerState('unavailable');
      }
    };

    void mountPlayer();

    return () => {
      cancelled = true;
      if (readyTimer !== null) {
        window.clearTimeout(readyTimer);
      }
      clearTimers();
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore destroy failure
        }
        ytPlayerRef.current = null;
      }
    };
  }, [
    isNativeVideo,
    simulateUnavailable,
    queryUnavailable,
    clip.youtubeVideoId,
    verifiedSegment,
    playerFactory,
    initTimeoutMs,
    pollIntervalMs,
    retryNonce,
    clearTimers,
    stopBoundedPlaybackIfReached,
  ]);

  // ==================== OPTIONAL NATIVE INLINE VIDEO LIFECYCLE ====================
  useEffect(() => {
    if (!isNativeVideo) return;
    if (simulateUnavailable || queryUnavailable) return;

    const el = nativeVideoRef.current;
    if (!el) return;

    const onLoadedMetadata = () => {
      if (verifiedSegment) {
        el.currentTime = verifiedSegment.startSec;
        setCurrentTimeSec(verifiedSegment.startSec);
      }
      setErrorReason(null);
      setPlayerState('ready');
    };

    const onTimeUpdate = () => {
      const t = el.currentTime;
      setCurrentTimeSec(t);
      if (!el.paused) {
        if (t > playbackBaselineRef.current + 0.05 && !playbackConfirmedRef.current) {
          playbackConfirmedRef.current = true;
          setPlaybackConfirmed(true);
          if (watchdogTimerRef.current !== null) {
            window.clearTimeout(watchdogTimerRef.current);
            watchdogTimerRef.current = null;
          }
          setPlayerState('playing');
        }
        stopBoundedPlaybackIfReached(t);
      }
    };

    const onPlay = () => {
      setPlayerState('playing');
    };
    const onPause = () => {
      if (verifiedSegment && el.currentTime >= verifiedSegment.endSec - 0.08) {
        setPlayerState('ended');
      } else {
        setPlayerState('paused');
      }
    };
    const onEnded = () => {
      setPlayerState('ended');
    };
    const onError = () => {
      setErrorReason('Could not load the video stream in this browser.');
      setPlayerState('unavailable');
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);
    return () => {
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
    };
  }, [isNativeVideo, simulateUnavailable, queryUnavailable, verifiedSegment, retryNonce, stopBoundedPlaybackIfReached]);

  const isPlayerReady = playerState !== 'loading' && playerState !== 'unavailable';

  /**
   * Starts or restarts playback cleanly at targetSec while preserving the exact verifiedSegment.endSec
   * boundary via official loadVideoById (never relying on seekTo+playVideo which can drop endSeconds).
   */
  const playBoundedFrom = useCallback(
    (targetSec: number) => {
      if (!isPlayerReady) return;
      setExternalTargetSec(targetSec);
      awaitingSeekResetRef.current = Boolean(
        verifiedSegment && targetSec < verifiedSegment.endSec - 0.25,
      );
      setPlayerState((prev) => (prev === 'needs_tap' || prev === 'ended' ? 'ready' : prev));
      armPlaybackWatchdog(targetSec);

      if (isNativeVideo) {
        const el = nativeVideoRef.current;
        if (!el) return;
        el.currentTime = targetSec;
        if (verifiedSegment && targetSec < verifiedSegment.endSec - 0.25) {
          awaitingSeekResetRef.current = false;
        }
        setCurrentTimeSec(targetSec);
        const p = el.play();
        if (p) {
          p.catch(() => {
            userRequestedPlaybackRef.current = false;
            setPlayerState('needs_tap');
          });
        }
        return;
      }

      const player = ytPlayerRef.current;
      if (!player) return;

      try {
        if (verifiedSegment) {
          // Reload bounded segment via official API so endSeconds stays enforced across repeated replays and jumps
          player.loadVideoById({
            videoId: clip.youtubeVideoId,
            startSeconds: targetSec,
            endSeconds: verifiedSegment.endSec,
          });
          try {
            const liveNow = player.getCurrentTime();
            if (Number.isFinite(liveNow) && liveNow < verifiedSegment.endSec - 0.25) {
              awaitingSeekResetRef.current = false;
            }
          } catch {
            // Keep awaitingSeekResetRef active until poll/stateChange observes the reset clock
          }
        } else {
          player.loadVideoById({
            videoId: clip.youtubeVideoId,
            startSeconds: targetSec,
          });
        }
        setCurrentTimeSec(targetSec);
      } catch {
        setErrorReason('Could not start playback in the embedded YouTube player.');
        setPlayerState('unavailable');
      }
    },
    [isPlayerReady, armPlaybackWatchdog, isNativeVideo, verifiedSegment, clip.youtubeVideoId],
  );

  const handleReplay = () => {
    if (!isPlayerReady) return;
    setActivePromptId(null);
    playBoundedFrom(verifiedSegment ? verifiedSegment.startSec : 0);
  };

  const handleSelectPrompt = (prompt: ViewingDemoPrompt) => {
    if (!isPlayerReady) return;
    setActivePromptId(prompt.id);
    playBoundedFrom(prompt.timestampSec);
  };

  const handleTapPlay = () => {
    if (!isPlayerReady) return;
    const startSec =
      activePromptId && verifiedSegment
        ? verifiedSegment.prompts.find((p) => p.id === activePromptId)?.timestampSec ??
          verifiedSegment.startSec
        : verifiedSegment?.startSec ?? currentTimeSec;
    playBoundedFrom(startSec);
  };

  const handleRetry = () => {
    clearTimers();
    userRequestedPlaybackRef.current = false;
    playbackConfirmedRef.current = false;
    setPlaybackConfirmed(false);
    setErrorReason(null);
    setActivePromptId(null);
    setPlayerState('loading');
    setRetryNonce((n) => n + 1);
  };

  const handleOwnFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectOwnFile(file);
    }
    e.target.value = '';
  };

  const externalWatchUrl = buildYouTubeWatchUrl(clip, externalTargetSec);
  const activePrompt = verifiedSegment?.prompts.find((p) => p.id === activePromptId) ?? null;

  const statusText =
    playerState === 'loading'
      ? 'Loading player...'
      : playerState === 'ready'
        ? 'Ready'
        : playerState === 'playing'
          ? playbackConfirmed
            ? `Playing · ${formatClock(currentTimeSec)}`
            : 'Starting playback...'
          : playerState === 'paused'
            ? `Paused · ${formatClock(currentTimeSec)}`
            : playerState === 'ended'
              ? verifiedSegment
                ? 'First serve complete'
                : 'Ended'
              : playerState === 'needs_tap'
                ? 'Tap Play to start'
                : 'Unavailable';

  return (
    <main className="watch-demo-page">
      <div className="watch-demo-topbar">
        <button
          id="btn-watch-demo-back"
          type="button"
          className="btn btn-sm"
          onClick={onBackHome}
        >
          <ArrowLeft size={14} />
          <span>Home</span>
        </button>

        <div className="watch-demo-badges">
          {clip.isSlowMotion && <span className="badge badge-warn">Slow motion</span>}
          <span className="badge">
            {isNativeVideo ? 'Viewing only' : 'Viewing only · via YouTube'}
          </span>
          <span id="watch-demo-player-status" className="badge mono" data-state={playerState}>
            {statusText}
          </span>
        </div>

        <button
          id="btn-demo-analyze-own"
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => ownFileInputRef.current?.click()}
        >
          <Upload size={14} />
          <span>Analyze my serve</span>
        </button>
        <input
          ref={ownFileInputRef}
          id="input-demo-own-video"
          type="file"
          accept="video/*,.mp4,.mov,.webm,.m4v"
          style={{ display: 'none' }}
          onChange={handleOwnFileChange}
        />
      </div>

      <div className="watch-demo-layout">
        {/* Dominant single player column */}
        <section className="watch-demo-stage" aria-label={`${clip.playerName} serve player`}>
          <div className="watch-demo-player-frame">
            {playerState === 'unavailable' ? (
              <div
                key="fallback"
                id="watch-demo-fallback-card"
                className="watch-demo-fallback"
                role="alert"
              >
                <AlertCircle size={26} style={{ color: 'var(--status-warn)' }} />
                <h2 className="watch-demo-fallback-title">
                  Video playback couldn’t start here
                </h2>
                <p id="watch-demo-error-reason" className="watch-demo-fallback-desc">
                  {errorReason ??
                    'Your browser, network, or YouTube blocked embedded playback.'}{' '}
                  You can try again, open the original clip on YouTube, or analyze your own serve
                  privately on this device.
                </p>
                <div className="watch-demo-fallback-actions">
                  <button
                    id="btn-retry-demo-embed"
                    type="button"
                    className="btn btn-primary"
                    onClick={handleRetry}
                  >
                    <RotateCcw size={14} />
                    <span>Try again</span>
                  </button>
                  <a
                    id="link-fallback-watch-youtube"
                    href={externalWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn"
                  >
                    <ExternalLink size={15} />
                    <span>Watch on YouTube</span>
                  </a>
                  <button
                    id="btn-fallback-analyze-own"
                    type="button"
                    className="btn btn-secondary-lime"
                    onClick={() => ownFileInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    <span>Analyze my serve</span>
                  </button>
                </div>
              </div>
            ) : (
              <div key="player-stage" className="watch-demo-iframe">
                {isNativeVideo ? (
                  <video
                    key={`native-${retryNonce}`}
                    ref={nativeVideoRef}
                    id="zverev-native-video"
                    className="watch-demo-iframe"
                    src={clip.nativeVideoUrl}
                    controls
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  <div
                    key={`yt-${retryNonce}`}
                    ref={ytContainerRef}
                    id="zverev-youtube-host"
                    className="watch-demo-iframe"
                  />
                )}

                {playerState === 'loading' && (
                  <div id="watch-demo-loading-overlay" className="watch-demo-overlay" role="status">
                    <Loader2 size={22} className="spin-icon" />
                    <span>Loading player...</span>
                  </div>
                )}

                {playerState === 'needs_tap' && (
                  <div id="watch-demo-needs-tap-overlay" className="watch-demo-overlay">
                    <p className="watch-demo-overlay-copy">
                      Your browser requires a tap to start video playback.
                    </p>
                    <button
                      id="btn-demo-tap-play"
                      type="button"
                      className="btn btn-primary"
                      onClick={handleTapPlay}
                    >
                      <Play size={15} />
                      <span>
                        {verifiedSegment ? 'Play first serve' : 'Play video'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="watch-demo-controls-bar">
            <div className="watch-demo-controls-left">
              <button
                id="btn-demo-replay"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                disabled={!isPlayerReady}
                onClick={handleReplay}
              >
                <RotateCcw size={13} />
                <span>
                  {verifiedSegment ? 'Replay first serve' : 'Restart video'}
                </span>
              </button>

              <a
                id="link-watch-on-youtube"
                href={externalWatchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                <ExternalLink size={13} />
                <span>Watch on YouTube</span>
              </a>
            </div>

            {verifiedSegment && (
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Segment: {formatClock(verifiedSegment.startSec)} – {formatClock(verifiedSegment.endSec)}
              </span>
            )}
          </div>

          <div className="watch-demo-credit-bar">
            <span>
              <strong>Source:</strong>{' '}
              <a
                href={clip.creatorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="watch-demo-credit-link"
              >
                {clip.creatorName}
              </a>{' '}
              — {clip.title}
              {!isNativeVideo ? ' · Plays via official YouTube player' : ''} · Not an endorsement.
            </span>
          </div>
        </section>

        {/* Concise guide panel */}
        <aside className="watch-demo-aside" aria-label="Serve viewing notes">
          <section className="finding-card">
            <div className="finding-card-top">
              <span className="section-label" style={{ margin: 0 }}>
                {clip.eventLabel}
              </span>
              <span className="badge">Viewing only</span>
            </div>

            <h1 className="finding-headline">
              {verifiedSegment
                ? `${clip.playerName} — First serve`
                : `${clip.playerName} — Serve footage`}
            </h1>

            {verifiedSegment ? (
              <>
                <p className="finding-sub">
                  Watch one complete slow-motion first serve from preparation through landing, then
                  tap either moment below to jump straight to it. Because this clip is slow motion,
                  the video clock does not reflect real-time serve duration.
                </p>

                <div className="watch-demo-prompts">
                  <div className="section-label">What’s visible in this serve</div>
                  <div className="watch-demo-prompt-list">
                    {verifiedSegment.prompts.map((prompt) => (
                      <button
                        key={prompt.id}
                        id={`btn-demo-prompt-${prompt.id}`}
                        type="button"
                        className="btn btn-sm watch-demo-prompt-btn"
                        data-active={activePromptId === prompt.id}
                        disabled={!isPlayerReady}
                        onClick={() => handleSelectPrompt(prompt)}
                      >
                        <Play size={12} />
                        <span>{prompt.label}</span>
                        <span className="mono watch-demo-prompt-time">
                          {formatClock(prompt.timestampSec)}
                        </span>
                      </button>
                    ))}
                  </div>
                  {activePrompt && (
                    <p id="watch-demo-prompt-explanation" className="watch-demo-prompt-copy">
                      {activePrompt.explanation}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p id="watch-demo-multistroke-note" className="finding-sub">
                This slow-motion TennisUnleashed video includes several strokes—Zverev’s first
                serve, kick serve, and groundstrokes. Use the player controls to watch his first
                serve. Because the footage is slow motion and plays through YouTube, Replay 360 does
                not measure real-time timing or run pose tracking on it.
              </p>
            )}

            <div className="watch-demo-privacy-box">
              <Lock size={14} style={{ color: 'var(--status-ok)', flexShrink: 0, marginTop: 1 }} />
              <span>
                {isNativeVideo
                  ? 'Viewing clip only—your own serve recordings are analyzed separately on your device.'
                  : 'This clip streams through YouTube only when you open Watch. Your own recordings stay completely separate and private on your device.'}
              </span>
            </div>

            <button
              id="btn-demo-analyze-own-cta"
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => ownFileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>Analyze my serve</span>
            </button>
          </section>
        </aside>
      </div>
    </main>
  );
}

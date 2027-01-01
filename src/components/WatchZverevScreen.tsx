import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Film,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  buildYouTubeWatchUrl,
  DEMO_CARRYOVER_QUESTION,
  getVerifiedSegmentForSource,
  resolveDemoSourceOrder,
  type DemoPlaybackSource,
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
  /** Optional source order override used by automated tests (e.g. ['youtube', 'native']) */
  preferSourceOrder?: DemoPlaybackSource[];
  /** Optional YouTube player factory override used by automated tests */
  playerFactory?: YouTubePlayerFactory;
  /** Optional startup/metadata timeout in ms (defaults to 10000) */
  initTimeoutMs?: number;
  /** Optional playback confirmation watchdog in ms (defaults to 4500) */
  playbackWatchdogMs?: number;
  /** Optional clock polling interval in ms (defaults to 100) */
  pollIntervalMs?: number;
  onSelectOwnFile: (file: File, carryoverQuestion?: string) => void;
  onOpenLocalReference?: () => void;
  onBackHome: () => void;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function describeNativeMediaError(code?: number): string {
  switch (code) {
    case 1:
      return 'Video loading was interrupted before playback could finish.';
    case 2:
      return 'A network error interrupted loading the video file.';
    case 3:
      return 'This browser could not decode the video stream.';
    case 4:
      return 'The video URL is unreachable, unsupported, or not a valid playable video file.';
    default:
      return 'Could not load the video file in this browser.';
  }
}

export function WatchZverevScreen({
  clip,
  simulateUnavailable = false,
  preferSourceOrder,
  playerFactory,
  initTimeoutMs = 10_000,
  playbackWatchdogMs = 4_500,
  pollIntervalMs = 100,
  onSelectOwnFile,
  onOpenLocalReference,
  onBackHome,
}: WatchZverevScreenProps) {
  const sourceOrder = useMemo<DemoPlaybackSource[]>(() => {
    if (preferSourceOrder && preferSourceOrder.length > 0) {
      return preferSourceOrder;
    }
    return resolveDemoSourceOrder(clip);
  }, [preferSourceOrder, clip]);

  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const ownFileInputRef = useRef<HTMLInputElement | null>(null);

  const attemptIdRef = useRef<number>(0);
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

  const [sourceIndex, setSourceIndex] = useState<number>(0);
  const activeSource: DemoPlaybackSource = sourceOrder[sourceIndex] ?? sourceOrder[0] ?? 'youtube';
  const isNativeVideo = activeSource === 'native';

  const [mediaDurationSec, setMediaDurationSec] = useState<number | null>(null);
  const [nativePlaybackRate, setNativePlaybackRate] = useState<number>(1);
  const [unverifiedBackupIdx, setUnverifiedBackupIdx] = useState<number | null>(null);

  const verifiedSegment = useMemo(
    () => getVerifiedSegmentForSource(clip, activeSource, mediaDurationSec),
    [clip, activeSource, mediaDurationSec],
  );
  const verifiedSegmentRef = useRef(verifiedSegment);
  useEffect(() => {
    verifiedSegmentRef.current = verifiedSegment;
  }, [verifiedSegment]);

  const [playerState, setPlayerState] = useState<DemoPlayerState>(
    simulateUnavailable || queryUnavailable ? 'unavailable' : 'loading',
  );
  const [errorReason, setErrorReason] = useState<string | null>(
    simulateUnavailable || queryUnavailable
      ? 'Embedded playback is unavailable in this preview session.'
      : null,
  );
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(verifiedSegment?.startSec ?? 0);
  const [playbackConfirmed, setPlaybackConfirmed] = useState<boolean>(false);
  const [activePromptId, setActivePromptId] = useState<string | null>(null);
  const [externalTargetSec, setExternalTargetSec] = useState<number | null>(
    verifiedSegment?.startSec ?? null,
  );
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);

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

  const failOrSwitchSource = useCallback(
    (reason: string, myAttemptId: number) => {
      if (attemptIdRef.current !== myAttemptId) return;
      clearTimers();
      userRequestedPlaybackRef.current = false;
      playbackConfirmedRef.current = false;
      setPlaybackConfirmed(false);

      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.stopVideo?.();
          ytPlayerRef.current.pauseVideo();
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore teardown errors
        }
        ytPlayerRef.current = null;
      }
      if (ytContainerRef.current) {
        ytContainerRef.current.innerHTML = '';
      }

      const nextIdx = sourceIndex + 1;
      if (nextIdx < sourceOrder.length) {
        const nextSource = sourceOrder[nextIdx];
        const currentHadVerified = Boolean(getVerifiedSegmentForSource(clip, activeSource));
        const nextHasVerified = Boolean(getVerifiedSegmentForSource(clip, nextSource));

        // Never silently downgrade a verified first-serve native clip into an unverified YouTube compilation!
        if (currentHadVerified && !nextHasVerified) {
          setUnverifiedBackupIdx(nextIdx);
          setErrorReason(
            `${reason} The backup YouTube source is an unverified multi-stroke compilation, so Replay 360 did not switch automatically.`,
          );
          setPlayerState('unavailable');
          return;
        }

        setFallbackNotice(
          nextSource === 'native'
            ? 'YouTube playback was unavailable here, so Replay 360 switched to the approved native video player.'
            : 'The native video stream was unavailable, so Replay 360 switched to the official YouTube player.',
        );
        setErrorReason(null);
        setUnverifiedBackupIdx(null);
        setMediaDurationSec(null);
        setPlayerState('loading');
        setSourceIndex(nextIdx);
        return;
      }

      setErrorReason(reason);
      setPlayerState('unavailable');
    },
    [clearTimers, sourceIndex, sourceOrder, clip, activeSource],
  );

  const stopBoundedPlaybackIfReached = useCallback(
    (timeSec: number): boolean => {
      const seg = verifiedSegmentRef.current;
      if (!seg) return false;
      if (awaitingSeekResetRef.current) {
        if (timeSec < seg.endSec - 0.25) {
          awaitingSeekResetRef.current = false;
        } else {
          // Ignore stale end-of-segment timestamp momentarily reported before seek/loadVideoById settles
          return false;
        }
      }
      if (timeSec >= seg.endSec - 0.05) {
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
        setCurrentTimeSec(seg.endSec);
        setPlayerState('ended');
        return true;
      }
      return false;
    },
    [isNativeVideo],
  );

  const armPlaybackWatchdog = useCallback(
    (baselineSec: number, myAttemptId: number) => {
      if (watchdogTimerRef.current !== null) {
        window.clearTimeout(watchdogTimerRef.current);
      }
      playbackBaselineRef.current = baselineSec;
      playbackConfirmedRef.current = false;
      setPlaybackConfirmed(false);
      userRequestedPlaybackRef.current = true;

      watchdogTimerRef.current = window.setTimeout(() => {
        watchdogTimerRef.current = null;
        if (attemptIdRef.current !== myAttemptId) return;
        if (!userRequestedPlaybackRef.current || playbackConfirmedRef.current) return;

        if (isNativeVideo) {
          const v = nativeVideoRef.current;
          const liveTime = v ? v.currentTime : baselineSec;
          if (v && !v.paused && liveTime > baselineSec + 0.05) {
            playbackConfirmedRef.current = true;
            setPlaybackConfirmed(true);
            setPlayerState('playing');
            return;
          }
          failOrSwitchSource(
            'Playback stalled and the video clock did not advance.',
            myAttemptId,
          );
          return;
        }

        let liveTime = baselineSec;
        let rawState = ytRawStateRef.current;
        try {
          if (ytPlayerRef.current) {
            liveTime = ytPlayerRef.current.getCurrentTime();
            rawState = ytPlayerRef.current.getPlayerState();
          }
        } catch {
          failOrSwitchSource('The embedded YouTube player stopped responding.', myAttemptId);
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
          setPlayerState('needs_tap');
        } else {
          failOrSwitchSource(
            'Playback did not start and the video clock did not advance in the embedded YouTube player.',
            myAttemptId,
          );
        }
      }, playbackWatchdogMs);
    },
    [isNativeVideo, playbackWatchdogMs, failOrSwitchSource],
  );

  // ==================== OFFICIAL YOUTUBE IFRAME PLAYER API LIFECYCLE ====================
  useEffect(() => {
    if (isNativeVideo) return;
    if (simulateUnavailable || queryUnavailable) return;

    const containerEl = ytContainerRef.current;
    const myAttemptId = ++attemptIdRef.current;
    let readyTimer: number | null = null;
    clearTimers();

    const mountPlayer = async () => {
      if (!containerEl) return;

      containerEl.innerHTML = '';
      const mountNode = document.createElement('div');
      mountNode.id = 'zverev-yt-player-mount';
      mountNode.style.width = '100%';
      mountNode.style.height = '100%';
      containerEl.appendChild(mountNode);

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
      const initialSeg = verifiedSegmentRef.current;
      if (initialSeg) {
        playerVars.start = Math.floor(initialSeg.startSec);
        playerVars.end = Math.ceil(initialSeg.endSec);
      }

      readyTimer = window.setTimeout(() => {
        if (attemptIdRef.current !== myAttemptId) return;
        failOrSwitchSource(
          'The embedded YouTube player did not become ready in time.',
          myAttemptId,
        );
      }, initTimeoutMs);

      const options: YTPlayerCreateOptions = {
        videoId: clip.youtubeVideoId,
        host: 'https://www.youtube-nocookie.com',
        width: '100%',
        height: '100%',
        playerVars,
        events: {
          onReady: ({ target }) => {
            if (attemptIdRef.current !== myAttemptId) return;
            if (readyTimer !== null) {
              window.clearTimeout(readyTimer);
              readyTimer = null;
            }
            ytPlayerRef.current = target;
            ytRawStateRef.current = YT_PLAYER_STATE.CUED;
            try {
              const dur = target.getDuration();
              if (Number.isFinite(dur) && dur > 0) {
                setMediaDurationSec(dur);
              }
            } catch {
              // Ignore duration read error
            }
            setErrorReason(null);
            setPlayerState('ready');

            pollIntervalRef.current = window.setInterval(() => {
              if (attemptIdRef.current !== myAttemptId || !ytPlayerRef.current) return;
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
            if (attemptIdRef.current !== myAttemptId) return;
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

            if (data === YT_PLAYER_STATE.BUFFERING) {
              // If the visitor pressed the embedded player's OWN Play button, apply the exact same non-advancing clock watchdog
              if (!userRequestedPlaybackRef.current && !playbackConfirmedRef.current) {
                armPlaybackWatchdog(t, myAttemptId);
              }
              return;
            }

            if (data === YT_PLAYER_STATE.PLAYING) {
              if (stopBoundedPlaybackIfReached(t)) return;
              if (!userRequestedPlaybackRef.current && !playbackConfirmedRef.current) {
                // Embedded player's own Play button was pressed: confirm actual clock advancement
                armPlaybackWatchdog(t, myAttemptId);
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
                setPlayerState('playing');
              }
            } else if (data === YT_PLAYER_STATE.PAUSED) {
              const seg = verifiedSegmentRef.current;
              if (seg && t >= seg.endSec - 0.08) {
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
            if (attemptIdRef.current !== myAttemptId) return;
            if (readyTimer !== null) {
              window.clearTimeout(readyTimer);
              readyTimer = null;
            }
            failOrSwitchSource(describeYouTubeErrorCode(data), myAttemptId);
          },
        },
      };

      try {
        const instance = playerFactory
          ? playerFactory(mountNode, options)
          : await createOfficialYouTubePlayer(mountNode, options, initTimeoutMs);
        if (attemptIdRef.current !== myAttemptId) {
          try {
            instance.stopVideo?.();
            instance.pauseVideo();
            instance.destroy();
          } catch {
            // Ignore cleanup failure
          }
          return;
        }
        ytPlayerRef.current = instance;
      } catch (err) {
        if (attemptIdRef.current !== myAttemptId) return;
        if (readyTimer !== null) {
          window.clearTimeout(readyTimer);
          readyTimer = null;
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not initialize the embedded YouTube player.';
        failOrSwitchSource(msg, myAttemptId);
      }
    };

    void mountPlayer();

    return () => {
      attemptIdRef.current += 1;
      if (readyTimer !== null) {
        window.clearTimeout(readyTimer);
      }
      clearTimers();
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.stopVideo?.();
          ytPlayerRef.current.pauseVideo();
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore destroy failure
        }
        ytPlayerRef.current = null;
      }
      if (containerEl) {
        containerEl.innerHTML = '';
      }
    };
  }, [
    isNativeVideo,
    simulateUnavailable,
    queryUnavailable,
    clip.youtubeVideoId,
    playerFactory,
    initTimeoutMs,
    pollIntervalMs,
    retryNonce,
    clearTimers,
    stopBoundedPlaybackIfReached,
    armPlaybackWatchdog,
    failOrSwitchSource,
  ]);

  // ==================== APPROVED NATIVE INLINE VIDEO LIFECYCLE ====================
  useEffect(() => {
    if (!isNativeVideo) return;
    if (simulateUnavailable || queryUnavailable) return;

    const myAttemptId = ++attemptIdRef.current;
    clearTimers();

    const el = nativeVideoRef.current;
    if (!el) return;

    // Restore src cleanly if React Strict Mode double-mount cleared it during the first cleanup pass
    if (clip.nativeVideoUrl && el.getAttribute('src') !== clip.nativeVideoUrl) {
      el.setAttribute('src', clip.nativeVideoUrl);
      try {
        el.load();
      } catch {
        // Ignore load error in jsdom
      }
    }

    let metadataLoaded = false;

    // Explicit startup timeout so unreachable URLs / stalled metadata never spin forever
    const startupTimer = window.setTimeout(() => {
      if (attemptIdRef.current !== myAttemptId || metadataLoaded) return;
      failOrSwitchSource(
        'The video timed out before loading. The host may be unreachable or offline.',
        myAttemptId,
      );
    }, initTimeoutMs);

    const onLoadedMetadata = () => {
      if (attemptIdRef.current !== myAttemptId) return;
      metadataLoaded = true;
      window.clearTimeout(startupTimer);

      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
      setMediaDurationSec(dur);

      const validated = getVerifiedSegmentForSource(clip, 'native', dur);
      if (validated) {
        el.currentTime = validated.startSec;
        setCurrentTimeSec(validated.startSec);
      }
      setErrorReason(null);
      setPlayerState('ready');
    };

    const onTimeUpdate = () => {
      if (attemptIdRef.current !== myAttemptId) return;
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
      if (attemptIdRef.current !== myAttemptId) return;
      if (!userRequestedPlaybackRef.current && !playbackConfirmedRef.current) {
        armPlaybackWatchdog(el.currentTime, myAttemptId);
      }
      setPlayerState('playing');
    };

    const onPause = () => {
      if (attemptIdRef.current !== myAttemptId) return;
      const seg = verifiedSegmentRef.current;
      if (seg && el.currentTime >= seg.endSec - 0.08) {
        setPlayerState('ended');
      } else {
        setPlayerState('paused');
      }
    };

    const onEnded = () => {
      if (attemptIdRef.current !== myAttemptId) return;
      userRequestedPlaybackRef.current = false;
      setPlayerState('ended');
    };

    const onError = () => {
      if (attemptIdRef.current !== myAttemptId) return;
      window.clearTimeout(startupTimer);
      failOrSwitchSource(describeNativeMediaError(el.error?.code), myAttemptId);
    };

    const onOffline = () => {
      if (attemptIdRef.current !== myAttemptId || clip.isTemporaryLocalPreview) return;
      if (!metadataLoaded) {
        window.clearTimeout(startupTimer);
        failOrSwitchSource('Network connection lost while loading the video.', myAttemptId);
      }
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);
    window.addEventListener('offline', onOffline);

    if (el.readyState >= 1) {
      onLoadedMetadata();
    }

    return () => {
      attemptIdRef.current += 1;
      window.clearTimeout(startupTimer);
      clearTimers();
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
      window.removeEventListener('offline', onOffline);
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // Ignore cleanup failure in jsdom
      }
    };
  }, [
    isNativeVideo,
    simulateUnavailable,
    queryUnavailable,
    clip,
    initTimeoutMs,
    retryNonce,
    clearTimers,
    stopBoundedPlaybackIfReached,
    armPlaybackWatchdog,
    failOrSwitchSource,
  ]);

  const isPlayerReady = playerState !== 'loading' && playerState !== 'unavailable';

  const playBoundedFrom = useCallback(
    (targetSec: number) => {
      if (!isPlayerReady) return;
      const myAttemptId = attemptIdRef.current;
      setExternalTargetSec(targetSec);
      awaitingSeekResetRef.current = Boolean(
        verifiedSegment && targetSec < verifiedSegment.endSec - 0.25,
      );
      setPlayerState((prev) => (prev === 'needs_tap' || prev === 'ended' ? 'ready' : prev));
      armPlaybackWatchdog(targetSec, myAttemptId);

      if (isNativeVideo) {
        const el = nativeVideoRef.current;
        if (!el) return;
        el.playbackRate = nativePlaybackRate;
        el.currentTime = targetSec;
        if (verifiedSegment && targetSec < verifiedSegment.endSec - 0.25) {
          awaitingSeekResetRef.current = false;
        }
        setCurrentTimeSec(targetSec);
        const p = el.play();
        if (p) {
          p.catch((err: unknown) => {
            if (attemptIdRef.current !== myAttemptId) return;
            userRequestedPlaybackRef.current = false;
            const errName = err instanceof Error ? err.name : '';
            if (errName === 'NotAllowedError') {
              setPlayerState('needs_tap');
            } else if (errName === 'AbortError') {
              setPlayerState('paused');
            } else {
              failOrSwitchSource(
                err instanceof Error && err.message
                  ? err.message
                  : 'This browser could not play the video file.',
                myAttemptId,
              );
            }
          });
        }
        return;
      }

      const player = ytPlayerRef.current;
      if (!player) return;

      try {
        if (verifiedSegment) {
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
            // Keep awaitingSeekResetRef active until clock resets
          }
        } else {
          player.loadVideoById({
            videoId: clip.youtubeVideoId,
            startSeconds: targetSec,
          });
        }
        setCurrentTimeSec(targetSec);
      } catch {
        failOrSwitchSource(
          'Could not start playback in the embedded YouTube player.',
          myAttemptId,
        );
      }
    },
    [
      isPlayerReady,
      armPlaybackWatchdog,
      isNativeVideo,
      nativePlaybackRate,
      verifiedSegment,
      clip.youtubeVideoId,
      failOrSwitchSource,
    ],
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

  const handleStepNativeFrame = (dir: -1 | 1) => {
    const el = nativeVideoRef.current;
    if (!el || !isNativeVideo || !isPlayerReady) return;
    el.pause();
    const maxT = mediaDurationSec ?? (Number.isFinite(el.duration) ? el.duration : 0);
    const next = Math.max(0, Math.min(maxT || Number.MAX_SAFE_INTEGER, el.currentTime + dir * (1 / 30)));
    el.currentTime = next;
    setCurrentTimeSec(next);
  };

  const handleChangeNativeSpeed = (rate: number) => {
    setNativePlaybackRate(rate);
    if (nativeVideoRef.current) {
      nativeVideoRef.current.playbackRate = rate;
    }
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
    setFallbackNotice(null);
    setUnverifiedBackupIdx(null);
    setActivePromptId(null);
    setMediaDurationSec(null);
    setSourceIndex(0);
    setPlayerState('loading');
    setRetryNonce((n) => n + 1);
  };

  const handleOpenUnverifiedBackup = () => {
    if (unverifiedBackupIdx === null) return;
    clearTimers();
    setErrorReason(null);
    setFallbackNotice(
      'Opened general multi-stroke serve footage on YouTube (first-serve timestamps not verified).',
    );
    setMediaDurationSec(null);
    setPlayerState('loading');
    setSourceIndex(unverifiedBackupIdx);
    setUnverifiedBackupIdx(null);
  };

  const handleOwnFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectOwnFile(file, DEMO_CARRYOVER_QUESTION);
    }
    e.target.value = '';
  };

  const externalWatchUrl = buildYouTubeWatchUrl(clip, externalTargetSec);
  const activePrompt = verifiedSegment?.prompts.find((p) => p.id === activePromptId) ?? null;

  const statusText =
    playerState === 'loading'
      ? 'Loading...'
      : playerState === 'ready'
        ? 'Ready'
        : playerState === 'playing'
          ? playbackConfirmed
            ? `Playing · ${formatClock(currentTimeSec)}`
            : 'Starting...'
          : playerState === 'paused'
            ? `Paused · ${formatClock(currentTimeSec)}`
            : playerState === 'ended'
              ? verifiedSegment
                ? 'First serve complete'
                : 'Ended'
              : playerState === 'needs_tap'
                ? 'Tap Play'
                : 'Unavailable';

  return (
    <main className="watch-demo-page">
      {/* Clean minimal header so video appears immediately on phones */}
      <div className="watch-demo-clean-header">
        <button
          id="btn-watch-demo-back"
          type="button"
          className="btn btn-sm"
          onClick={onBackHome}
        >
          <ArrowLeft size={14} />
          <span>Home</span>
        </button>

        <h1 className="watch-demo-clean-title">
          {verifiedSegment
            ? `${clip.playerName} — First serve`
            : `${clip.playerName} — Serve footage`}
        </h1>

        <span
          id="watch-demo-player-status"
          className="badge mono"
          data-state={playerState}
          style={{ marginLeft: 'auto' }}
        >
          {statusText}
        </span>

        <input
          ref={ownFileInputRef}
          id="input-demo-own-video"
          type="file"
          accept="video/*,.mp4,.mov,.webm,.m4v"
          style={{ display: 'none' }}
          onChange={handleOwnFileChange}
        />
      </div>

      {clip.isTemporaryLocalPreview && (
        <div id="watch-demo-temp-banner" className="alert-box" role="status">
          <Lock size={15} style={{ color: 'var(--accent-lime)', flexShrink: 0 }} />
          <span>
            <strong>Temporary local preview:</strong> Playing the authorized file from your own
            device. It is not uploaded or published to the public website or GitHub.
          </span>
        </div>
      )}

      {fallbackNotice && playerState !== 'unavailable' && (
        <div id="watch-demo-source-fallback-notice" className="alert-box" role="status">
          <span>{fallbackNotice}</span>
        </div>
      )}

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
                    'Your browser, network, or video host prevented playback.'}{' '}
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
                  {unverifiedBackupIdx !== null && (
                    <button
                      id="btn-open-unverified-backup"
                      type="button"
                      className="btn"
                      onClick={handleOpenUnverifiedBackup}
                    >
                      <Play size={14} />
                      <span>Open general YouTube footage</span>
                    </button>
                  )}
                  {!clip.isTemporaryLocalPreview && (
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
                  )}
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
              <div key={`player-stage-${activeSource}-${retryNonce}`} className="watch-demo-iframe">
                {isNativeVideo ? (
                  <video
                    key={`native-${retryNonce}`}
                    ref={nativeVideoRef}
                    id="zverev-native-video"
                    className="watch-demo-iframe"
                    src={clip.nativeVideoUrl}
                    poster={clip.posterUrl}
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
                      <span>{verifiedSegment ? 'Play first serve' : 'Play video'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary playback controls directly underneath the video */}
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
                <span>{verifiedSegment ? 'Replay first serve' : 'Restart video'}</span>
              </button>

              {isNativeVideo && (
                <>
                  <button
                    id="btn-demo-step-back"
                    type="button"
                    className="btn btn-sm"
                    disabled={!isPlayerReady}
                    onClick={() => handleStepNativeFrame(-1)}
                    aria-label="Previous frame"
                  >
                    <ChevronLeft size={13} />
                    <span>-1f</span>
                  </button>
                  <button
                    id="btn-demo-step-fwd"
                    type="button"
                    className="btn btn-sm"
                    disabled={!isPlayerReady}
                    onClick={() => handleStepNativeFrame(1)}
                    aria-label="Next frame"
                  >
                    <span>+1f</span>
                    <ChevronRight size={13} />
                  </button>
                  {[0.25, 0.5, 1].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      className="btn btn-sm"
                      disabled={!isPlayerReady}
                      data-active={nativePlaybackRate === rate}
                      onClick={() => handleChangeNativeSpeed(rate)}
                    >
                      {rate}×
                    </button>
                  ))}
                </>
              )}

              {!clip.isTemporaryLocalPreview && (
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
              )}
            </div>

            {verifiedSegment && (
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {formatClock(verifiedSegment.startSec)} – {formatClock(verifiedSegment.endSec)}
              </span>
            )}
          </div>

          {/* Visible creator credit */}
          <div className="watch-demo-credit-bar">
            <span>
              <strong>Source:</strong>{' '}
              {clip.creatorUrl ? (
                <a
                  href={clip.creatorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="watch-demo-credit-link"
                >
                  {clip.creatorName}
                </a>
              ) : (
                clip.creatorName
              )}{' '}
              — {clip.title}
              {!isNativeVideo ? ' · Plays via official YouTube player' : ''} · Not an endorsement.
            </span>
          </div>
        </section>

        {/* Concise observation & handoff panel (single Analyze my serve action) */}
        <aside className="watch-demo-aside" aria-label="Serve viewing notes">
          <section className="finding-card">
            <div className="finding-card-top">
              <span className="section-label" style={{ margin: 0 }}>
                {clip.eventLabel}
              </span>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {clip.isSlowMotion && <span className="badge badge-warn">Slow motion</span>}
                <span className="badge" data-source={activeSource} id="watch-demo-source-badge">
                  {isNativeVideo ? 'Native video player' : 'Viewing only'}
                </span>
              </div>
            </div>

            {verifiedSegment ? (
              <>
                <p className="finding-sub">
                  Watch the full delivery uninterrupted, then tap either moment below to see what
                  the camera captures.
                </p>

                <div className="watch-demo-prompts">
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
                serve.
              </p>
            )}

            <button
              id="btn-demo-analyze-own-cta"
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => ownFileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>Now analyze my serve</span>
            </button>

            {onOpenLocalReference && (
              <button
                id="btn-open-local-reference"
                type="button"
                className="btn btn-sm"
                style={{ width: '100%' }}
                onClick={onOpenLocalReference}
              >
                <Film size={14} />
                <span>Open a reference clip on this device</span>
              </button>
            )}

            {/* Expandable technical & privacy details */}
            <div className="collapsible-panel" style={{ marginTop: 4 }}>
              <button
                id="btn-watch-demo-details"
                type="button"
                className="collapsible-trigger"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((o) => !o)}
              >
                <span>Source &amp; privacy details</span>
                {detailsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {detailsOpen && (
                <div className="collapsible-body">
                  <p className="finding-sub" style={{ margin: 0 }}>
                    {clip.isSlowMotion
                      ? 'This clip is edited in slow motion, so its playback clock does not represent real-world millisecond timing and Replay 360 does not run pose tracking or numerical comparisons on it.'
                      : 'Viewing reference only—Replay 360 analyzes your own uploaded serves separately on your device.'}
                  </p>
                  <div className="watch-demo-privacy-box">
                    <Lock
                      size={14}
                      style={{ color: 'var(--status-ok)', flexShrink: 0, marginTop: 1 }}
                    />
                    <span>
                      {isNativeVideo
                        ? 'Your own serve recordings stay completely separate and private on your device.'
                        : 'This clip streams through YouTube only when you open Watch. Your own recordings stay completely separate and private on your device.'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

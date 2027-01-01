import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  canSwitchLessonSources,
  DEMO_CARRYOVER_QUESTION,
  getGuidedLessonForSource,
  getVerifiedSegmentForSource,
  resolveActiveSourceAttribution,
  resolveDemoSourceOrder,
  resolveYouTubeDestinationUrl,
  type DemoPlaybackSource,
  type LessonReviewedOrder,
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

export interface LessonHandoffPayload {
  question: string;
  focusCheckpoint: 'toss_peak' | 'leg_extension' | null;
  fromGuidedDemo: boolean;
}

interface WatchZverevScreenProps {
  clip: ViewingDemoClip;
  /** Optional initial checkpoint ID when returning from ReviewScreen ("Look back at lesson") */
  initialCheckpointId?: string | null;
  /** Optional label for the back button when returning to an in-progress athlete review */
  returnToReviewLabel?: string | null;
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
  onSelectOwnFile: (file: File, handoff?: LessonHandoffPayload) => void;
  onBackHome: () => void;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatPreciseSec(sec: number): string {
  return `${Math.max(0, sec).toFixed(2)}s`;
}

function mapPromptIdToFocus(promptId: string | null): 'toss_peak' | 'leg_extension' | null {
  if (!promptId) return null;
  if (promptId === 'knees') return 'leg_extension';
  if (promptId === 'tossing_hand') return 'toss_peak';
  return null;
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

const LEAD_IN_SEC = 0.35;

export function WatchZverevScreen({
  clip,
  initialCheckpointId = null,
  returnToReviewLabel = null,
  simulateUnavailable = false,
  preferSourceOrder,
  playerFactory,
  initTimeoutMs = 10_000,
  playbackWatchdogMs = 4_500,
  pollIntervalMs = 100,
  onSelectOwnFile,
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
  /** When non-null, playback stops and pauses cleanly on this verified checkpoint timestamp */
  const checkpointPauseTargetRef = useRef<number | null>(null);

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
  const guidedLesson = useMemo(
    () => getGuidedLessonForSource(clip, activeSource, mediaDurationSec),
    [clip, activeSource, mediaDurationSec],
  );
  const activeAttribution = useMemo(
    () => resolveActiveSourceAttribution(clip, activeSource),
    [clip, activeSource],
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
  const [activePromptId, setActivePromptId] = useState<string | null>(initialCheckpointId);
  const [pausedAtCheckpoint, setPausedAtCheckpoint] = useState<boolean>(false);
  const [inspectedPromptIds, setInspectedPromptIds] = useState<string[]>(
    initialCheckpointId ? [initialCheckpointId] : [],
  );
  const [quizChoice, setQuizChoice] = useState<LessonReviewedOrder | 'skipped' | null>(null);
  const [showOverlayMarker, setShowOverlayMarker] = useState<boolean>(true);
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

  // Pause cleanly if the athlete backgrounds the tab or rotates/switches apps on mobile
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        userRequestedPlaybackRef.current = false;
        if (watchdogTimerRef.current !== null) {
          window.clearTimeout(watchdogTimerRef.current);
          watchdogTimerRef.current = null;
        }
        if (isNativeVideo) {
          nativeVideoRef.current?.pause();
        } else {
          try {
            ytPlayerRef.current?.pauseVideo();
          } catch {
            // Ignore pause failure
          }
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [isNativeVideo]);

  const failOrSwitchSource = useCallback(
    (reason: string, myAttemptId: number) => {
      if (attemptIdRef.current !== myAttemptId) return;
      clearTimers();
      userRequestedPlaybackRef.current = false;
      playbackConfirmedRef.current = false;
      checkpointPauseTargetRef.current = null;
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
        const currentHadGuidedLesson = Boolean(getGuidedLessonForSource(clip, activeSource));
        const nextHasVerified = Boolean(getVerifiedSegmentForSource(clip, nextSource));

        // Never switch during a verified guided lesson unless both sources pass full validation
        // AND share the exact same deliveryId. Prefer returning to personal analysis over opening
        // an unverified multi-stroke compilation inside the guided lesson.
        if (currentHadGuidedLesson || currentHadVerified) {
          const sameDeliveryVerified = canSwitchLessonSources(clip, activeSource, nextSource);
          if (!sameDeliveryVerified) {
            setUnverifiedBackupIdx(null);
            setErrorReason(
              !nextHasVerified
                ? `${reason} Replay 360 will not swap to an unverified compilation inside this guided lesson—you can retry or analyze your own serve directly.`
                : `${reason} The secondary source does not match this verified delivery, so Replay 360 did not switch automatically.`,
            );
            setPlayerState('unavailable');
            return;
          }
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

      // 1. Check guided-checkpoint lead-in pause target first (pauses ON the verified frame!)
      const pauseTarget = checkpointPauseTargetRef.current;
      if (pauseTarget !== null) {
        if (awaitingSeekResetRef.current) {
          if (timeSec < pauseTarget - 0.08) {
            awaitingSeekResetRef.current = false;
          } else {
            return false;
          }
        }
        if (timeSec >= pauseTarget - 0.03) {
          checkpointPauseTargetRef.current = null;
          if (isNativeVideo) {
            const v = nativeVideoRef.current;
            if (v) {
              v.pause();
              v.currentTime = pauseTarget;
            }
          } else {
            try {
              ytPlayerRef.current?.pauseVideo();
            } catch {
              // Ignore pause error
            }
          }
          userRequestedPlaybackRef.current = false;
          if (watchdogTimerRef.current !== null) {
            window.clearTimeout(watchdogTimerRef.current);
            watchdogTimerRef.current = null;
          }
          setCurrentTimeSec(pauseTarget);
          setPausedAtCheckpoint(true);
          setPlayerState('paused');
          return true;
        }
      }

      // 2. Enforce strict serve end boundary so playback NEVER leaks into another stroke
      if (!seg) return false;
      if (awaitingSeekResetRef.current) {
        if (timeSec < seg.endSec - 0.25) {
          awaitingSeekResetRef.current = false;
        } else {
          return false;
        }
      }
      if (timeSec >= seg.endSec - 0.05) {
        if (isNativeVideo) {
          const v = nativeVideoRef.current;
          if (v && !v.paused) {
            v.pause();
          }
          if (v && v.currentTime > seg.endSec) {
            v.currentTime = seg.endSec;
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
              if (!userRequestedPlaybackRef.current && !playbackConfirmedRef.current) {
                armPlaybackWatchdog(t, myAttemptId);
              }
              return;
            }

            if (data === YT_PLAYER_STATE.PLAYING) {
              if (stopBoundedPlaybackIfReached(t)) return;
              if (!userRequestedPlaybackRef.current && !playbackConfirmedRef.current) {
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
              if (seg && t >= seg.endSec - 0.08 && checkpointPauseTargetRef.current === null) {
                setPlayerState('ended');
              } else if (!userRequestedPlaybackRef.current || playbackConfirmedRef.current) {
                setPlayerState('paused');
              }
            } else if (data === YT_PLAYER_STATE.ENDED) {
              userRequestedPlaybackRef.current = false;
              checkpointPauseTargetRef.current = null;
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

    if (clip.nativeVideoUrl && el.getAttribute('src') !== clip.nativeVideoUrl) {
      el.setAttribute('src', clip.nativeVideoUrl);
      try {
        el.load();
      } catch {
        // Ignore load error in jsdom
      }
    }

    let metadataLoaded = false;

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
        const initPrompt = initialCheckpointId
          ? validated.prompts.find((p) => p.id === initialCheckpointId)
          : null;
        const startPos = initPrompt ? initPrompt.timestampSec : validated.startSec;
        el.currentTime = startPos;
        setCurrentTimeSec(startPos);
        if (initPrompt) {
          setPausedAtCheckpoint(true);
        }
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
      if (seg && el.currentTime >= seg.endSec - 0.08 && checkpointPauseTargetRef.current === null) {
        setPlayerState('ended');
      } else {
        setPlayerState('paused');
      }
    };

    const onEnded = () => {
      if (attemptIdRef.current !== myAttemptId) return;
      userRequestedPlaybackRef.current = false;
      checkpointPauseTargetRef.current = null;
      setPlayerState('ended');
    };

    const onError = () => {
      if (attemptIdRef.current !== myAttemptId) return;
      window.clearTimeout(startupTimer);
      failOrSwitchSource(describeNativeMediaError(el.error?.code), myAttemptId);
    };

    const onOffline = () => {
      if (attemptIdRef.current !== myAttemptId || clip.isTemporaryLocalPreview || clip.isDevTestFixture) return;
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
    initialCheckpointId,
    initTimeoutMs,
    retryNonce,
    clearTimers,
    stopBoundedPlaybackIfReached,
    armPlaybackWatchdog,
    failOrSwitchSource,
  ]);

  const isPlayerReady = playerState !== 'loading' && playerState !== 'unavailable';

  const playBoundedFrom = useCallback(
    (targetSec: number, pauseAtCheckpointSec: number | null = null) => {
      if (!isPlayerReady) return;
      const myAttemptId = attemptIdRef.current;
      const seg = verifiedSegment;
      const clampedStart = seg
        ? Math.max(seg.startSec, Math.min(seg.endSec, targetSec))
        : Math.max(0, targetSec);

      checkpointPauseTargetRef.current = pauseAtCheckpointSec;
      setPausedAtCheckpoint(false);
      awaitingSeekResetRef.current = Boolean(
        (pauseAtCheckpointSec !== null && clampedStart < pauseAtCheckpointSec - 0.08) ||
          (seg && clampedStart < seg.endSec - 0.25),
      );
      setPlayerState((prev) => (prev === 'needs_tap' || prev === 'ended' ? 'ready' : prev));
      armPlaybackWatchdog(clampedStart, myAttemptId);

      if (isNativeVideo) {
        const el = nativeVideoRef.current;
        if (!el) return;
        el.playbackRate = nativePlaybackRate;
        el.currentTime = clampedStart;
        if (
          (pauseAtCheckpointSec !== null && clampedStart < pauseAtCheckpointSec - 0.08) ||
          (seg && clampedStart < seg.endSec - 0.25)
        ) {
          awaitingSeekResetRef.current = false;
        }
        setCurrentTimeSec(clampedStart);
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
        if (seg) {
          player.loadVideoById({
            videoId: clip.youtubeVideoId,
            startSeconds: clampedStart,
            endSeconds: seg.endSec,
          });
          try {
            const liveNow = player.getCurrentTime();
            const upperRef = pauseAtCheckpointSec ?? seg.endSec;
            if (Number.isFinite(liveNow) && liveNow < upperRef - 0.08) {
              awaitingSeekResetRef.current = false;
            }
          } catch {
            // Keep awaitingSeekResetRef active until clock resets
          }
        } else {
          player.loadVideoById({
            videoId: clip.youtubeVideoId,
            startSeconds: clampedStart,
          });
        }
        setCurrentTimeSec(clampedStart);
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

  const handleTogglePlayPause = () => {
    if (!isPlayerReady) return;
    if (playerState === 'playing') {
      checkpointPauseTargetRef.current = null;
      userRequestedPlaybackRef.current = false;
      if (isNativeVideo) {
        nativeVideoRef.current?.pause();
      } else {
        try {
          ytPlayerRef.current?.pauseVideo();
        } catch {
          // Ignore pause error
        }
      }
      setPlayerState('paused');
      return;
    }

    const seg = verifiedSegment;
    const atEnd = seg && currentTimeSec >= seg.endSec - 0.08;
    const resumeFrom = atEnd
      ? seg.startSec
      : seg
        ? Math.max(seg.startSec, Math.min(seg.endSec - 0.06, currentTimeSec))
        : currentTimeSec;
    playBoundedFrom(resumeFrom, null);
  };

  const handleReplay = () => {
    if (!isPlayerReady) return;
    setActivePromptId(null);
    setPausedAtCheckpoint(false);
    playBoundedFrom(verifiedSegment ? verifiedSegment.startSec : 0, null);
  };

  /**
   * Guided checkpoint interaction: plays a brief lead-in approaching the moment,
   * then automatically pauses ON the verified checkpoint frame so the athlete can inspect it
   * instead of playing past it immediately.
   */
  const handleSelectPrompt = (prompt: ViewingDemoPrompt) => {
    if (!isPlayerReady) return;
    setActivePromptId(prompt.id);
    setInspectedPromptIds((prev) => (prev.includes(prompt.id) ? prev : [...prev, prompt.id]));

    const seg = verifiedSegment;
    const segStart = seg ? seg.startSec : 0;
    const leadInSec = Math.max(segStart, Number((prompt.timestampSec - LEAD_IN_SEC).toFixed(3)));

    if (prompt.timestampSec - leadInSec >= 0.08) {
      playBoundedFrom(leadInSec, prompt.timestampSec);
    } else {
      // Moment is right at the start of the serve: pause directly on the verified frame
      checkpointPauseTargetRef.current = null;
      if (isNativeVideo && nativeVideoRef.current) {
        nativeVideoRef.current.pause();
        nativeVideoRef.current.currentTime = prompt.timestampSec;
      } else {
        try {
          ytPlayerRef.current?.seekTo(prompt.timestampSec, true);
          ytPlayerRef.current?.pauseVideo();
        } catch {
          // Ignore seek error
        }
      }
      setCurrentTimeSec(prompt.timestampSec);
      setPausedAtCheckpoint(true);
      setPlayerState('paused');
    }
  };

  const handleResumeFullServe = () => {
    if (!isPlayerReady) return;
    const seg = verifiedSegment;
    const startFrom =
      seg && currentTimeSec < seg.endSec - 0.1
        ? Math.max(seg.startSec, currentTimeSec)
        : seg?.startSec ?? 0;
    playBoundedFrom(startFrom, null);
  };

  // Strict serve-window-clamped stepping with honest step labels (only "1f" when media fps is verified)
  const verifiedFps = verifiedSegment?.frameRateFps;
  const hasKnownFrameDuration = Boolean(verifiedFps && Number.isFinite(verifiedFps) && verifiedFps > 0);
  const stepDeltaSec = hasKnownFrameDuration ? 1 / verifiedFps! : 0.033;
  const stepBackLabel = hasKnownFrameDuration ? '−1f' : '−0.03s';
  const stepFwdLabel = hasKnownFrameDuration ? '+1f' : '+0.03s';

  const handleStepNative = (dir: -1 | 1) => {
    const el = nativeVideoRef.current;
    if (!el || !isNativeVideo || !isPlayerReady) return;
    el.pause();
    checkpointPauseTargetRef.current = null;
    const minBound = verifiedSegment ? verifiedSegment.startSec : 0;
    const maxBound = verifiedSegment
      ? verifiedSegment.endSec
      : mediaDurationSec ?? (Number.isFinite(el.duration) ? el.duration : 0);
    const next = Math.max(
      minBound,
      Math.min(maxBound || Number.MAX_SAFE_INTEGER, el.currentTime + dir * stepDeltaSec),
    );
    el.currentTime = next;
    setCurrentTimeSec(next);
    setPlayerState('paused');
  };

  const handleScrubServeTimeline = (nextSec: number) => {
    const el = nativeVideoRef.current;
    if (!el || !isNativeVideo || !isPlayerReady || !verifiedSegment) return;
    el.pause();
    checkpointPauseTargetRef.current = null;
    const clamped = Math.max(verifiedSegment.startSec, Math.min(verifiedSegment.endSec, nextSec));
    el.currentTime = clamped;
    setCurrentTimeSec(clamped);
    setPausedAtCheckpoint(false);
    setPlayerState('paused');
  };

  const handleChangeNativeSpeed = (rate: number) => {
    setNativePlaybackRate(rate);
    if (nativeVideoRef.current) {
      nativeVideoRef.current.playbackRate = rate;
    }
  };

  const handleTapPlay = () => {
    if (!isPlayerReady) return;
    const activeP =
      activePromptId && verifiedSegment
        ? verifiedSegment.prompts.find((p) => p.id === activePromptId) ?? null
        : null;
    if (activeP) {
      handleSelectPrompt(activeP);
      return;
    }
    playBoundedFrom(verifiedSegment?.startSec ?? currentTimeSec, null);
  };

  const handleRetry = () => {
    clearTimers();
    userRequestedPlaybackRef.current = false;
    playbackConfirmedRef.current = false;
    checkpointPauseTargetRef.current = null;
    setPlaybackConfirmed(false);
    setPausedAtCheckpoint(false);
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
    checkpointPauseTargetRef.current = null;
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
      onSelectOwnFile(file, {
        question: clip.lessonQuestion ?? DEMO_CARRYOVER_QUESTION,
        focusCheckpoint: mapPromptIdToFocus(activePromptId),
        fromGuidedDemo: Boolean(guidedLesson),
      });
    }
    e.target.value = '';
  };

  // Source-isolated YouTube destination link: NEVER inherits timestamps from a native MP4!
  const externalDestination = useMemo(
    () => resolveYouTubeDestinationUrl(clip, activePromptId),
    [clip, activePromptId],
  );
  const activePrompt = verifiedSegment?.prompts.find((p) => p.id === activePromptId) ?? null;
  const bothCheckpointsInspected = Boolean(
    guidedLesson && guidedLesson.prompts.every((p) => inspectedPromptIds.includes(p.id)),
  );
  const hasActivePermittedMarker = Boolean(
    isNativeVideo &&
      showOverlayMarker &&
      pausedAtCheckpoint &&
      activePrompt?.marker &&
      Number.isFinite(activePrompt.marker.x) &&
      Number.isFinite(activePrompt.marker.y),
  );

  const statusText =
    playerState === 'loading'
      ? 'Loading...'
      : playerState === 'ready'
        ? 'Ready'
        : playerState === 'playing'
          ? playbackConfirmed
            ? `Playing · ${formatPreciseSec(currentTimeSec)}`
            : 'Starting...'
          : playerState === 'paused'
            ? pausedAtCheckpoint && activePrompt
              ? `Paused at ${activePrompt.label}`
              : `Paused · ${formatPreciseSec(currentTimeSec)}`
            : playerState === 'ended'
              ? verifiedSegment
                ? 'Serve complete'
                : 'Ended'
              : playerState === 'needs_tap'
                ? 'Tap Play'
                : 'Unavailable';

  const serveSpanSec = verifiedSegment
    ? Math.max(0.1, verifiedSegment.endSec - verifiedSegment.startSec)
    : 1;
  const relPct = (t: number) =>
    verifiedSegment
      ? Math.max(0, Math.min(100, ((t - verifiedSegment.startSec) / serveSpanSec) * 100))
      : 0;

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
          <span>{returnToReviewLabel ?? 'Home'}</span>
        </button>

        <h1 className="watch-demo-clean-title">
          {clip.isDevTestFixture
            ? 'Dev Test Fixture — Guided Lesson Harness'
            : guidedLesson
              ? `${clip.playerName} · First serve`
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

      {clip.isDevTestFixture && (
        <div id="watch-demo-dev-fixture-banner" className="alert-box alert-box-warn" role="status">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>
            <strong>DEVELOPMENT TEST FIXTURE ONLY — NOT ALEXANDER ZVEREV:</strong> Exercises the
            guided lesson interaction locally using test footage. Never exposed in public UI or
            counted as Zverev verification.
          </span>
        </div>
      )}

      {clip.isTemporaryLocalPreview && !clip.isDevTestFixture && (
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
                  You can try again or analyze your own serve privately on this device.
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
                  {!clip.isTemporaryLocalPreview && !clip.isDevTestFixture && clip.watchUrl && (
                    <a
                      id="link-fallback-watch-youtube"
                      href={externalDestination.url}
                      data-mapped-to-lesson={externalDestination.mappedToLesson ? 'true' : 'false'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn"
                    >
                      <ExternalLink size={15} />
                      <span>
                        {externalDestination.mappedToLesson
                          ? 'Watch on YouTube'
                          : 'Open original clip on YouTube'}
                      </span>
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
                    className="watch-demo-iframe watch-demo-native-fit"
                    src={clip.nativeVideoUrl}
                    poster={activeAttribution.posterUrl}
                    controls={!guidedLesson}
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

                {/* Restrained verified checkpoint marker (ONLY when verified coordinates are provided & permitted) */}
                {hasActivePermittedMarker && activePrompt?.marker && (
                  <div
                    id="lesson-checkpoint-marker"
                    className={`lesson-checkpoint-marker lesson-marker-${activePrompt.marker.color}`}
                    style={{
                      left: `${activePrompt.marker.x * 100}%`,
                      top: `${activePrompt.marker.y * 100}%`,
                    }}
                    aria-hidden="true"
                  >
                    <span className="lesson-marker-ring" />
                    <span className="lesson-marker-tag">{activePrompt.label}</span>
                  </div>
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
                      <span>{verifiedSegment ? 'Play this serve' : 'Play video'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Short serve timeline highlighting ONLY the selected moment */}
          {verifiedSegment && isNativeVideo && playerState !== 'unavailable' && (
            <div id="lesson-timeline-bar" className="lesson-timeline-bar">
              <div className="lesson-timeline-track-wrap">
                {activePrompt && (
                  <span
                    id="lesson-timeline-selected-marker"
                    className="lesson-timeline-marker"
                    style={{ left: `${relPct(activePrompt.timestampSec)}%` }}
                    title={`${activePrompt.label} (${formatPreciseSec(activePrompt.timestampSec)})`}
                  />
                )}
                <input
                  id="lesson-timeline-scrubber"
                  type="range"
                  className="compare-scrubber"
                  aria-label="Serve lesson timeline"
                  min={verifiedSegment.startSec}
                  max={verifiedSegment.endSec}
                  step={0.01}
                  disabled={!isPlayerReady}
                  value={Math.max(
                    verifiedSegment.startSec,
                    Math.min(verifiedSegment.endSec, currentTimeSec),
                  )}
                  onChange={(e) => handleScrubServeTimeline(Number(e.target.value))}
                />
              </div>
              <span className="mono lesson-timeline-clock">
                {formatPreciseSec(Math.max(0, currentTimeSec - verifiedSegment.startSec))} /{' '}
                {formatPreciseSec(serveSpanSec)}
              </span>
            </div>
          )}

          {/* Primary playback controls directly underneath the video */}
          <div className="watch-demo-controls-bar">
            <div className="watch-demo-controls-left">
              <button
                id="btn-demo-play-pause"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!isPlayerReady}
                onClick={handleTogglePlayPause}
              >
                {playerState === 'playing' ? <Pause size={13} /> : <Play size={13} />}
                <span>{playerState === 'playing' ? 'Pause' : 'Play'}</span>
              </button>

              <button
                id="btn-demo-replay"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                disabled={!isPlayerReady}
                onClick={handleReplay}
              >
                <RotateCcw size={13} />
                <span>{verifiedSegment ? 'Replay this serve' : 'Restart video'}</span>
              </button>

              {isNativeVideo && (
                <>
                  <button
                    id="btn-demo-step-back"
                    type="button"
                    className="btn btn-sm"
                    disabled={!isPlayerReady}
                    onClick={() => handleStepNative(-1)}
                    aria-label={hasKnownFrameDuration ? 'Previous frame' : 'Step back 0.03 seconds'}
                  >
                    <ChevronLeft size={13} />
                    <span>{stepBackLabel}</span>
                  </button>
                  <button
                    id="btn-demo-step-fwd"
                    type="button"
                    className="btn btn-sm"
                    disabled={!isPlayerReady}
                    onClick={() => handleStepNative(1)}
                    aria-label={hasKnownFrameDuration ? 'Next frame' : 'Step forward 0.03 seconds'}
                  >
                    <span>{stepFwdLabel}</span>
                    <ChevronRight size={13} />
                  </button>
                  {[1, 0.5, 0.25].map((rate) => (
                    <button
                      key={rate}
                      id={`btn-demo-speed-${String(rate).replace('.', '_')}`}
                      type="button"
                      className="btn btn-sm"
                      disabled={!isPlayerReady}
                      data-active={nativePlaybackRate === rate}
                      onClick={() => handleChangeNativeSpeed(rate)}
                    >
                      {rate}×
                    </button>
                  ))}
                  {activePrompt?.marker && (
                    <button
                      id="btn-demo-toggle-marks"
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setShowOverlayMarker((v) => !v)}
                    >
                      {showOverlayMarker ? <EyeOff size={13} /> : <Eye size={13} />}
                      <span>{showOverlayMarker ? 'Hide marks' : 'Show marks'}</span>
                    </button>
                  )}
                </>
              )}

              {!clip.isTemporaryLocalPreview && !clip.isDevTestFixture && clip.watchUrl && (
                <a
                  id="link-watch-on-youtube"
                  href={externalDestination.url}
                  data-mapped-to-lesson={externalDestination.mappedToLesson ? 'true' : 'false'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm"
                >
                  <ExternalLink size={13} />
                  <span>
                    {externalDestination.mappedToLesson
                      ? 'Watch on YouTube'
                      : 'Original clip on YouTube'}
                  </span>
                </a>
              )}
            </div>

            {verifiedSegment && (
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {formatClock(verifiedSegment.startSec)} – {formatClock(verifiedSegment.endSec)}
              </span>
            )}
          </div>

          {/* Visible creator credit (strictly derived from active source) */}
          <div className="watch-demo-credit-bar">
            <span>
              <strong>Source:</strong>{' '}
              {activeAttribution.creatorUrl ? (
                <a
                  href={activeAttribution.creatorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="watch-demo-credit-link"
                >
                  {activeAttribution.creatorName}
                </a>
              ) : (
                activeAttribution.creatorName
              )}{' '}
              — {activeAttribution.title}
              {!isNativeVideo ? ' · Plays via official YouTube player' : ''} · Reviewed &amp;
              annotated in advance · Not an endorsement.
            </span>
          </div>
        </section>

        {/* Compact guided coaching panel */}
        <aside className="watch-demo-aside" aria-label="Guided serve checkpoints">
          <section className="finding-card">
            <div className="finding-card-top">
              <span className="section-label" style={{ margin: 0 }}>
                {activeAttribution.eventLabel}
              </span>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {activeAttribution.isSlowMotion && (
                  <span className="badge badge-warn">Slow motion</span>
                )}
                <span className="badge" data-source={activeSource} id="watch-demo-source-badge">
                  {isNativeVideo ? 'Pre-reviewed lesson' : 'Viewing only'}
                </span>
              </div>
            </div>

            {guidedLesson ? (
              <>
                <div id="lesson-quiz-card" className="lesson-quiz-box">
                  <p id="lesson-guiding-question" className="lesson-question-heading">
                    Which happens first in this serve?
                  </p>
                  {quizChoice === null ? (
                    <div className="lesson-quiz-options">
                      <button
                        id="btn-quiz-hand-peaks"
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setQuizChoice('tossing_hand_first')}
                      >
                        Hand peaks
                      </button>
                      <button
                        id="btn-quiz-knees-first"
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setQuizChoice('knees_first')}
                      >
                        Knees start to straighten
                      </button>
                      <button
                        id="btn-quiz-too-close"
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setQuizChoice('too_close')}
                      >
                        Too close to tell
                      </button>
                      <button
                        id="btn-quiz-skip"
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setQuizChoice('skipped')}
                      >
                        Skip to evidence
                      </button>
                    </div>
                  ) : (
                    (() => {
                      const tossP = guidedLesson.prompts.find((p) => p.id === 'tossing_hand');
                      const kneeP = guidedLesson.prompts.find((p) => p.id === 'knees');
                      const resolvedOrder: LessonReviewedOrder =
                        guidedLesson.reviewedOrder ??
                        (tossP && kneeP
                          ? Math.abs(kneeP.timestampSec - tossP.timestampSec) < 0.04
                            ? 'too_close'
                            : tossP.timestampSec < kneeP.timestampSec
                              ? 'tossing_hand_first'
                              : 'knees_first'
                          : 'too_close');
                      const answerCopy =
                        resolvedOrder === 'tossing_hand_first'
                          ? 'In this specific serve, the tossing hand peaks first and the knees begin straightening afterward.'
                          : resolvedOrder === 'knees_first'
                            ? 'In this specific serve, the knees begin straightening before the tossing hand reaches its highest point.'
                            : 'In this specific serve, both checkpoints happen too close together in the footage to resolve a clear order.';
                      const earliestTs =
                        tossP && kneeP
                          ? Math.min(tossP.timestampSec, kneeP.timestampSec)
                          : guidedLesson.startSec;
                      const latestTs =
                        tossP && kneeP
                          ? Math.max(tossP.timestampSec, kneeP.timestampSec)
                          : guidedLesson.endSec;
                      const intervalStart = Math.max(
                        guidedLesson.startSec,
                        Number((earliestTs - 0.25).toFixed(3)),
                      );
                      return (
                        <div id="lesson-quiz-answer" className="lesson-quiz-answer">
                          <p className="watch-demo-prompt-copy" style={{ margin: 0 }}>
                            <strong>Reviewed on this serve:</strong> {answerCopy}
                          </p>
                          <button
                            id="btn-lesson-replay-interval"
                            type="button"
                            className="btn btn-sm btn-secondary-lime"
                            disabled={!isPlayerReady}
                            onClick={() => playBoundedFrom(intervalStart, latestTs)}
                          >
                            <Play size={12} />
                            <span>Replay this sequence</span>
                          </button>
                        </div>
                      );
                    })()
                  )}
                </div>

                <p className="finding-sub" style={{ marginTop: 0 }}>
                  Watch the full motion first, then tap either checkpoint to replay the lead-in and
                  pause right on the verified frame.
                </p>

                <div className="watch-demo-prompts">
                  <div className="watch-demo-prompt-list">
                    {guidedLesson.prompts.map((prompt) => (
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
                          {formatPreciseSec(prompt.timestampSec - guidedLesson.startSec)}
                        </span>
                      </button>
                    ))}
                  </div>

                  {activePrompt && (
                    <div id="watch-demo-checkpoint-card" className="lesson-checkpoint-box">
                      <p id="watch-demo-prompt-explanation" className="watch-demo-prompt-copy">
                        {activePrompt.explanation}
                      </p>
                      <div className="lesson-checkpoint-actions">
                        <button
                          id="btn-demo-replay-moment"
                          type="button"
                          className="btn btn-sm"
                          disabled={!isPlayerReady}
                          onClick={() => handleSelectPrompt(activePrompt)}
                        >
                          <RotateCcw size={12} />
                          <span>Replay moment</span>
                        </button>
                        <button
                          id="btn-demo-resume-serve"
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={!isPlayerReady}
                          onClick={handleResumeFullServe}
                        >
                          <Play size={12} />
                          <span>Resume full serve</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p id="watch-demo-multistroke-note" className="finding-sub">
                A complete two-checkpoint guided lesson is not verified for this media source yet.
                {!clip.isDevTestFixture
                  ? ' You can still analyze your own serve privately on this device.'
                  : ''}
              </p>
            )}

            <button
              id="btn-demo-analyze-own-cta"
              type="button"
              className={`btn ${bothCheckpointsInspected || !guidedLesson ? 'btn-primary' : 'btn-secondary-lime'}`}
              style={{ width: '100%' }}
              onClick={() => ownFileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>
                {guidedLesson ? 'Find these moments in my serve' : 'Analyze my serve'}
              </span>
            </button>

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
                    {activeAttribution.isSlowMotion
                      ? 'This lesson is reviewed and annotated in advance on slow-motion footage. Its playback clock is not compared numerically against your normal-speed serve, and one player’s timing is not a universal target.'
                      : 'This lesson is reviewed and annotated in advance as one example—not a universal target, automated score, or endorsement. Replay 360 analyzes your own uploaded serves separately on your device.'}
                  </p>
                  <div className="watch-demo-privacy-box">
                    <Lock
                      size={14}
                      style={{ color: 'var(--status-ok)', flexShrink: 0, marginTop: 1 }}
                    />
                    <span>
                      Your own serve videos stay strictly on your device and are never uploaded to
                      any server or external video provider.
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

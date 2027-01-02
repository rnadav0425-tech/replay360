import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Film,
  Flag,
  Play,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  APPROVED_ZVEREV_ATHLETE,
  APPROVED_ZVEREV_LESSON_ID,
  getGuidedLessonValidationErrors,
  type LessonReviewedOrder,
  type VerifiedViewingSegment,
  type ViewingDemoClip,
  type ViewingDemoPrompt,
} from '../analysis/viewingDemoConfig';
import {
  createOfficialYouTubePlayer,
  describeYouTubeErrorCode,
  YT_PLAYER_STATE,
  type YouTubePlayerFactory,
  type YTPlayerInstance,
} from '../video/youtubeIframeApi';
import { releaseVideoObjectUrl } from '../privacy/privacyGuard';

export interface MarkedServePreviewPayload {
  mode: 'local_file' | 'youtube';
  segment: VerifiedViewingSegment;
  /** Temporary blob URL when mode === 'local_file' (never exported to JSON or GitHub) */
  localObjectUrl?: string;
  isSlowMotion: boolean;
}

interface MarkServeDevToolProps {
  clip: ViewingDemoClip;
  playerFactory?: YouTubePlayerFactory;
  onApplyForPreview: (payload: MarkedServePreviewPayload) => void;
  onExit: () => void;
}

function formatSec(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(2).padStart(5, '0');
  return `${m}:${s}`;
}

export function MarkServeDevTool({
  clip,
  playerFactory,
  onApplyForPreview,
  onExit,
}: MarkServeDevToolProps) {
  const [sourceMode, setSourceMode] = useState<'local_file' | 'youtube'>('local_file');

  // Local MP4 file state (never uploaded, never persisted to GitHub or exported JSON)
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localUrlRef = useRef<string | null>(null);
  const [localObjectUrl, setLocalObjectUrl] = useState<string | null>(null);
  const [localDurationSec, setLocalDurationSec] = useState<number | null>(null);
  const [localIsSlowMotion, setLocalIsSlowMotion] = useState<boolean>(false);
  const [localFrameStepSec, setLocalFrameStepSec] = useState<number>(1 / 30);

  // YouTube player state
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const previewEndRef = useRef<number | null>(null);

  const [ready, setReady] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const [startSec, setStartSec] = useState<number | null>(null);
  const [endSec, setEndSec] = useState<number | null>(null);

  const [assetId, setAssetId] = useState<string>(clip.nativeAssetId ?? 'zverev-first-serve-mp4');
  const [revision, setRevision] = useState<string>(clip.nativeRevision ?? 'v1');
  const [deliveryId, setDeliveryId] = useState<string>('zverev-first-serve-delivery-1');
  const [creatorName, setCreatorName] = useState<string>(clip.creatorName);
  const [eventLabel, setEventLabel] = useState<string>(clip.eventLabel);
  const [sourceTitle, setSourceTitle] = useState<string>(clip.title);
  const [firstServeEvidence, setFirstServeEvidence] = useState<string>(
    'Creator log & point context confirm 1st serve delivery.',
  );
  const [reviewedOrder, setReviewedOrder] = useState<LessonReviewedOrder>('tossing_hand_first');

  const [includeMoment1, setIncludeMoment1] = useState(true);
  const [moment1Sec, setMoment1Sec] = useState<number | null>(null);
  const [moment1Label, setMoment1Label] = useState('Tossing hand highest');
  const [moment1Note, setMoment1Note] = useState(
    'Notice the tossing arm extending smoothly upward before racket drop.',
  );

  const [includeMoment2, setIncludeMoment2] = useState(true);
  const [moment2Sec, setMoment2Sec] = useState<number | null>(null);
  const [moment2Label, setMoment2Label] = useState('Knees start to straighten');
  const [moment2Note, setMoment2Note] = useState(
    'Notice both knees loading deeply and then driving upward into the swing.',
  );

  const [copied, setCopied] = useState(false);

  const resetMarks = useCallback(() => {
    setStartSec(null);
    setEndSec(null);
    setMoment1Sec(null);
    setMoment2Sec(null);
    setCurrentTimeSec(0);
    setPreviewPlaying(false);
    previewEndRef.current = null;
  }, []);

  // Cleanup blob URL only if tool unmounts without handing it off to preview
  const handedOffUrlRef = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (localUrlRef.current && localUrlRef.current !== handedOffUrlRef.current) {
        releaseVideoObjectUrl(localUrlRef.current);
        localUrlRef.current = null;
      }
    };
  }, []);

  // ==================== LOCAL FILE MODE LIFECYCLE ====================
  useEffect(() => {
    if (sourceMode !== 'local_file') return;
    const video = localVideoRef.current;
    if (!video || !localObjectUrl) return;

    let frameStepMeasured = false;
    let lastMediaTime: number | null = null;
    let rvfcId: number | null = null;

    const onLoadedMetadata = () => {
      setLocalDurationSec(Number.isFinite(video.duration) ? video.duration : null);
      setReady(true);
      setPlayerError(null);
    };

    const onTimeUpdate = () => {
      const t = video.currentTime;
      setCurrentTimeSec(t);
      if (
        previewEndRef.current !== null &&
        !video.paused &&
        t >= previewEndRef.current - 0.04
      ) {
        video.pause();
        previewEndRef.current = null;
        setPreviewPlaying(false);
      }
    };

    const onPause = () => {
      setPreviewPlaying(false);
    };

    const onError = () => {
      setReady(false);
      setPlayerError('Could not decode this local video file. Please choose an MP4 or WebM file.');
    };

    // Estimate actual frame step from requestVideoFrameCallback when supported
    const rvfcVideo = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };
    const trackFrameStep = (_now: number, meta: { mediaTime: number }) => {
      if (!frameStepMeasured && lastMediaTime !== null) {
        const dt = meta.mediaTime - lastMediaTime;
        if (dt > 0.005 && dt < 0.1) {
          setLocalFrameStepSec(dt);
          frameStepMeasured = true;
        }
      }
      lastMediaTime = meta.mediaTime;
      if (!frameStepMeasured && rvfcVideo.requestVideoFrameCallback) {
        rvfcId = rvfcVideo.requestVideoFrameCallback(trackFrameStep);
      }
    };
    if (rvfcVideo.requestVideoFrameCallback) {
      rvfcId = rvfcVideo.requestVideoFrameCallback(trackFrameStep);
    }

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('pause', onPause);
    video.addEventListener('error', onError);
    if (video.readyState >= 1) {
      onLoadedMetadata();
    }

    return () => {
      if (rvfcId !== null && rvfcVideo.cancelVideoFrameCallback) {
        rvfcVideo.cancelVideoFrameCallback(rvfcId);
      }
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('error', onError);
    };
  }, [sourceMode, localObjectUrl]);

  // ==================== YOUTUBE MODE LIFECYCLE ====================
  useEffect(() => {
    if (sourceMode !== 'youtube') return;

    let cancelled = false;
    let pollId: number | null = null;

    const init = async () => {
      const container = hostRef.current;
      if (!container) return;
      container.innerHTML = '';
      const mount = document.createElement('div');
      mount.style.width = '100%';
      mount.style.height = '100%';
      container.appendChild(mount);

      const origin =
        typeof window !== 'undefined' && window.location.origin.startsWith('http')
          ? window.location.origin
          : undefined;

      const options = {
        videoId: clip.youtubeVideoId,
        host: 'https://www.youtube-nocookie.com',
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          enablejsapi: 1,
          ...(origin ? { origin } : {}),
        },
        events: {
          onReady: ({ target }: { target: YTPlayerInstance }) => {
            if (cancelled) return;
            playerRef.current = target;
            setReady(true);
            setPlayerError(null);

            pollId = window.setInterval(() => {
              if (cancelled || !playerRef.current) return;
              try {
                const t = playerRef.current.getCurrentTime();
                const st = playerRef.current.getPlayerState();
                if (Number.isFinite(t)) {
                  setCurrentTimeSec(t);
                  if (
                    previewEndRef.current !== null &&
                    st === YT_PLAYER_STATE.PLAYING &&
                    t >= previewEndRef.current - 0.05
                  ) {
                    playerRef.current.pauseVideo();
                    previewEndRef.current = null;
                    setPreviewPlaying(false);
                  }
                }
              } catch {
                // Ignore transient poll errors
              }
            }, 100);
          },
          onStateChange: ({ data }: { target: YTPlayerInstance; data: number }) => {
            if (cancelled) return;
            if (data === YT_PLAYER_STATE.PAUSED || data === YT_PLAYER_STATE.ENDED) {
              setPreviewPlaying(false);
            }
          },
          onError: ({ data }: { target: YTPlayerInstance; data: number }) => {
            if (cancelled) return;
            setPlayerError(describeYouTubeErrorCode(data));
          },
        },
      };

      try {
        const inst = playerFactory
          ? playerFactory(mount, options)
          : await createOfficialYouTubePlayer(mount, options, 10_000);
        if (cancelled) {
          inst.destroy();
          return;
        }
        playerRef.current = inst;
      } catch (err) {
        if (cancelled) return;
        setPlayerError(err instanceof Error ? err.message : 'Could not load YouTube player.');
      }
    };

    void init();
    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      try {
        playerRef.current?.stopVideo?.();
        playerRef.current?.pauseVideo();
        playerRef.current?.destroy();
      } catch {
        // Ignore destroy failure
      }
      playerRef.current = null;
    };
  }, [sourceMode, clip.youtubeVideoId, playerFactory]);

  const handleSelectLocalFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (localUrlRef.current) {
      releaseVideoObjectUrl(localUrlRef.current);
      localUrlRef.current = null;
    }
    const url = URL.createObjectURL(file);
    localUrlRef.current = url;
    handedOffUrlRef.current = null;
    setLocalObjectUrl(url);
    setLocalDurationSec(null);
    setReady(false);
    setPlayerError(null);
    resetMarks();
  };

  const handleClearLocalFile = () => {
    const video = localVideoRef.current;
    if (video) {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup failure
      }
    }
    if (localUrlRef.current) {
      releaseVideoObjectUrl(localUrlRef.current);
      localUrlRef.current = null;
    }
    handedOffUrlRef.current = null;
    setLocalObjectUrl(null);
    setLocalDurationSec(null);
    setReady(false);
    setPlayerError(null);
    resetMarks();
  };

  const handleSwitchMode = (nextMode: 'local_file' | 'youtube') => {
    if (nextMode === sourceMode) return;
    setReady(false);
    setPlayerError(null);
    resetMarks();
    setSourceMode(nextMode);
  };

  const handleStepFrame = (direction: -1 | 1) => {
    if (sourceMode !== 'local_file') return;
    const video = localVideoRef.current;
    if (!video || !ready) return;
    video.pause();
    const maxDur = Number.isFinite(video.duration) ? video.duration : Number.MAX_SAFE_INTEGER;
    const next = Math.max(0, Math.min(maxDur, video.currentTime + direction * localFrameStepSec));
    video.currentTime = next;
    setCurrentTimeSec(next);
  };

  const readLiveTime = useCallback((): number => {
    if (sourceMode === 'local_file') {
      const t = localVideoRef.current?.currentTime ?? currentTimeSec;
      const rounded = Math.round(t * 100) / 100;
      setCurrentTimeSec(rounded);
      return rounded;
    }
    try {
      const t = playerRef.current?.getCurrentTime();
      if (typeof t === 'number' && Number.isFinite(t)) {
        const rounded = Math.round(t * 10) / 10;
        setCurrentTimeSec(rounded);
        return rounded;
      }
    } catch {
      // Fall back to last known time
    }
    return Math.round(currentTimeSec * 10) / 10;
  }, [sourceMode, currentTimeSec]);

  const validRange =
    startSec !== null &&
    endSec !== null &&
    endSec > startSec + 0.25 &&
    (sourceMode !== 'local_file' || localDurationSec === null || endSec <= localDurationSec + 0.25);

  const activeSourceKey =
    sourceMode === 'local_file' ? 'local:temp-preview' : `youtube:${clip.youtubeVideoId}`;

  const cleanAssetId = assetId.trim();
  const cleanRevision = revision.trim();
  const exportSourceKey =
    sourceMode === 'local_file'
      ? `native:${cleanAssetId || 'zverev-first-serve-mp4'}${cleanRevision ? `@${cleanRevision}` : ''}`
      : `youtube:${clip.youtubeVideoId}`;

  const effectiveSlowMotion = sourceMode === 'local_file' ? localIsSlowMotion : clip.isSlowMotion;
  const effectiveRecordingSpeed: 'normal' | 'slow_motion' = effectiveSlowMotion
    ? 'slow_motion'
    : 'normal';

  const buildSegmentForKey = (sourceKey: string): VerifiedViewingSegment | null => {
    if (!validRange || startSec === null || endSec === null) return null;
    const prompts: ViewingDemoPrompt[] = [];
    if (includeMoment1 && moment1Sec !== null && moment1Sec >= startSec && moment1Sec <= endSec) {
      prompts.push({
        id: 'tossing_hand',
        label: moment1Label.trim() || 'Tossing hand highest',
        timestampSec: moment1Sec,
        explanation: moment1Note.trim(),
      });
    }
    if (includeMoment2 && moment2Sec !== null && moment2Sec >= startSec && moment2Sec <= endSec) {
      prompts.push({
        id: 'knees',
        label: moment2Label.trim() || 'Knees start to straighten',
        timestampSec: moment2Sec,
        explanation: moment2Note.trim(),
      });
    }
    return {
      sourceKey,
      lessonId: clip.lessonId ?? APPROVED_ZVEREV_LESSON_ID,
      athleteName: APPROVED_ZVEREV_ATHLETE,
      serveType: 'first_serve',
      deliveryId: deliveryId.trim(),
      firstServeEvidence: firstServeEvidence.trim(),
      assetId: sourceMode === 'local_file' ? cleanAssetId : `youtube:${clip.youtubeVideoId}`,
      revision: cleanRevision,
      recordingSpeed: effectiveRecordingSpeed,
      reviewedOrder,
      sourceAttribution: {
        creatorName: creatorName.trim() || clip.creatorName,
        creatorUrl: clip.creatorUrl,
        title: sourceTitle.trim() || clip.title,
        eventLabel: eventLabel.trim() || clip.eventLabel,
        isSlowMotion: effectiveSlowMotion,
      },
      startSec,
      endSec,
      prompts,
    };
  };

  const builtSegment = buildSegmentForKey(activeSourceKey);
  const exportSegment = buildSegmentForKey(exportSourceKey);

  const validationErrors = exportSegment
    ? getGuidedLessonValidationErrors(exportSegment, {
        expectedSourceKey: exportSourceKey,
        expectedLessonId: clip.lessonId ?? APPROVED_ZVEREV_LESSON_ID,
        expectedAthleteName: APPROVED_ZVEREV_ATHLETE,
        expectedAssetId:
          sourceMode === 'local_file' ? cleanAssetId || undefined : `youtube:${clip.youtubeVideoId}`,
        expectedRevision: cleanRevision || undefined,
        mediaDurationSec: sourceMode === 'local_file' ? localDurationSec : undefined,
      })
    : ['Mark both start and end timestamps first.'];

  const isProductionExportValid = Boolean(exportSegment && validationErrors.length === 0);

  // Sanitized production-compatible export: NEVER includes local filenames, file paths, credentials, or blob: URLs
  const configJson =
    isProductionExportValid && exportSegment
      ? JSON.stringify(
          {
            lessonId: exportSegment.lessonId,
            athleteName: exportSegment.athleteName,
            serveType: 'first_serve',
            segmentsBySource: {
              [exportSourceKey]: exportSegment,
            },
            verifiedSegment: exportSegment,
          },
          null,
          2,
        )
      : null;

  const handlePreviewSelection = () => {
    if (!ready || !validRange || startSec === null || endSec === null) return;
    previewEndRef.current = endSec;
    setPreviewPlaying(true);

    if (sourceMode === 'local_file') {
      const video = localVideoRef.current;
      if (!video) return;
      video.currentTime = startSec;
      setCurrentTimeSec(startSec);
      const p = video.play();
      if (p) {
        p.catch(() => setPreviewPlaying(false));
      }
      return;
    }

    if (!playerRef.current) return;
    playerRef.current.loadVideoById({
      videoId: clip.youtubeVideoId,
      startSeconds: startSec,
      endSeconds: endSec,
    });
  };

  const handleCopyConfig = async () => {
    if (!configJson) return;
    try {
      await navigator.clipboard.writeText(configJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard fallback: text remains selectable in preview pre
    }
  };

  const handleApplyPreview = () => {
    if (!builtSegment) return;
    if (sourceMode === 'local_file' && localObjectUrl) {
      handedOffUrlRef.current = localObjectUrl;
      onApplyForPreview({
        mode: 'local_file',
        segment: builtSegment,
        localObjectUrl,
        isSlowMotion: localIsSlowMotion,
      });
    } else {
      onApplyForPreview({
        mode: 'youtube',
        segment: builtSegment,
        isSlowMotion: clip.isSlowMotion,
      });
    }
  };

  return (
    <main className="watch-demo-page">
      <div className="watch-demo-topbar">
        <button id="btn-mark-exit" type="button" className="btn btn-sm" onClick={onExit}>
          <ArrowLeft size={14} />
          <span>Exit dev tool</span>
        </button>

        <div className="watch-demo-badges">
          <span className="badge badge-lime">Private Local Dev Tool · Mark this serve</span>
          <span id="mark-serve-clock" className="badge mono">
            Time: {formatSec(currentTimeSec)}
          </span>
        </div>

        <div className="mark-mode-tabs" role="tablist" aria-label="Calibration source">
          <button
            id="btn-mark-source-local"
            type="button"
            role="tab"
            aria-selected={sourceMode === 'local_file'}
            className="btn btn-sm"
            data-active={sourceMode === 'local_file'}
            onClick={() => handleSwitchMode('local_file')}
          >
            <Film size={13} />
            <span>Local MP4</span>
          </button>
          <button
            id="btn-mark-source-youtube"
            type="button"
            role="tab"
            aria-selected={sourceMode === 'youtube'}
            className="btn btn-sm"
            data-active={sourceMode === 'youtube'}
            onClick={() => handleSwitchMode('youtube')}
          >
            <span>YouTube</span>
          </button>
        </div>
      </div>

      {sourceMode === 'local_file' && (
        <div id="mark-local-privacy-notice" className="alert-box" role="status">
          <span>
            <strong>Temporary local preview only:</strong> Files opened here stay in your browser
            memory, are never uploaded, and are never added to GitHub or exported configurations.
          </span>
        </div>
      )}

      <div className="watch-demo-layout">
        <section className="watch-demo-stage">
          <div className="watch-demo-player-frame">
            {sourceMode === 'local_file' ? (
              localObjectUrl ? (
                <video
                  ref={localVideoRef}
                  id="mark-serve-local-video"
                  className="watch-demo-iframe"
                  src={localObjectUrl}
                  controls
                  playsInline
                  preload="metadata"
                />
              ) : (
                <div className="watch-demo-fallback">
                  <Film size={28} style={{ color: 'var(--accent-lime)' }} />
                  <h2 className="watch-demo-fallback-title">Choose an authorized MP4 on this device</h2>
                  <p className="watch-demo-fallback-desc">
                    Play it inline, step frame by frame, mark the first serve and two visible
                    moments, and preview it inside the Replay 360 demo screen without editing code.
                  </p>
                  <button
                    id="btn-mark-choose-local"
                    type="button"
                    className="btn btn-primary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={15} />
                    <span>Choose local MP4</span>
                  </button>
                </div>
              )
            ) : (
              <div ref={hostRef} id="mark-serve-youtube-host" className="watch-demo-iframe" />
            )}
            <input
              ref={fileInputRef}
              id="input-mark-local-file"
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm"
              style={{ display: 'none' }}
              onChange={handleSelectLocalFile}
            />
          </div>

          {playerError && (
            <div className="alert-box alert-box-error" role="alert">
              <AlertCircle size={16} />
              <span>{playerError}</span>
            </div>
          )}

          <div className="watch-demo-controls-bar">
            <div className="watch-demo-controls-left">
              {sourceMode === 'local_file' && localObjectUrl && (
                <>
                  <button
                    id="btn-mark-step-back"
                    type="button"
                    className="btn btn-sm"
                    disabled={!ready}
                    onClick={() => handleStepFrame(-1)}
                    aria-label="Previous frame"
                  >
                    <ChevronLeft size={14} />
                    <span>-1 frame</span>
                  </button>
                  <button
                    id="btn-mark-step-forward"
                    type="button"
                    className="btn btn-sm"
                    disabled={!ready}
                    onClick={() => handleStepFrame(1)}
                    aria-label="Next frame"
                  >
                    <span>+1 frame</span>
                    <ChevronRight size={14} />
                  </button>
                </>
              )}

              <button
                id="btn-mark-start"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!ready}
                onClick={() => setStartSec(readLiveTime())}
              >
                <Flag size={13} />
                <span>Mark start ({formatSec(startSec)})</span>
              </button>
              <button
                id="btn-mark-end"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                disabled={!ready}
                onClick={() => setEndSec(readLiveTime())}
              >
                <Flag size={13} />
                <span>Mark end ({formatSec(endSec)})</span>
              </button>
            </div>

            <div className="watch-demo-controls-left">
              <button
                id="btn-preview-marked"
                type="button"
                className="btn btn-sm"
                disabled={!ready || !validRange}
                onClick={handlePreviewSelection}
              >
                {previewPlaying ? <RotateCcw size={13} /> : <Play size={13} />}
                <span>{previewPlaying ? 'Replay selection' : 'Preview selection'}</span>
              </button>

              {sourceMode === 'local_file' && localObjectUrl && (
                <button
                  id="btn-mark-clear-file"
                  type="button"
                  className="btn btn-sm"
                  onClick={handleClearLocalFile}
                >
                  <Trash2 size={13} />
                  <span>Clear file</span>
                </button>
              )}
            </div>
          </div>
        </section>

        <aside className="watch-demo-aside">
          <section className="finding-card">
            <h1 className="finding-headline" style={{ fontSize: 18 }}>
              Mark Alexander Zverev’s 1st serve
            </h1>
            <p className="finding-sub">
              Pause just before preparation → tap <strong>Mark start</strong>. Pause after landing
              → tap <strong>Mark end</strong>. Optionally mark two visible moments, preview the
              selection, then test it inside the Replay 360 demo screen or copy verified settings.
            </p>

            {sourceMode === 'local_file' && (
              <label className="mark-moment-toggle" style={{ fontSize: 12.5 }}>
                <input
                  id="checkbox-mark-slowmo"
                  type="checkbox"
                  checked={localIsSlowMotion}
                  onChange={(e) => setLocalIsSlowMotion(e.target.checked)}
                />
                <span>Clip is already slowed down (label as Slow motion)</span>
              </label>
            )}

            {/* Production source & verification metadata */}
            <div className="mark-moment-box">
              <div className="mark-moment-head">
                <strong style={{ fontSize: 12.5 }}>Production identity &amp; attribution</strong>
              </div>
              {sourceMode === 'local_file' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 6 }}>
                  <input
                    id="input-mark-asset-id"
                    type="text"
                    className="mark-text-input"
                    value={assetId}
                    onChange={(e) => setAssetId(e.target.value)}
                    placeholder="Asset ID (e.g. zverev-first-serve-mp4)"
                    aria-label="Asset ID"
                  />
                  <input
                    id="input-mark-revision"
                    type="text"
                    className="mark-text-input"
                    value={revision}
                    onChange={(e) => setRevision(e.target.value)}
                    placeholder="Rev (v1)"
                    aria-label="Revision"
                  />
                </div>
              )}
              <input
                id="input-mark-delivery-id"
                type="text"
                className="mark-text-input"
                value={deliveryId}
                onChange={(e) => setDeliveryId(e.target.value)}
                placeholder="Delivery ID (unique serve ID)"
                aria-label="Delivery ID"
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <input
                  id="input-mark-creator"
                  type="text"
                  className="mark-text-input"
                  value={creatorName}
                  onChange={(e) => setCreatorName(e.target.value)}
                  placeholder="Source creator"
                  aria-label="Source creator"
                />
                <input
                  id="input-mark-event"
                  type="text"
                  className="mark-text-input"
                  value={eventLabel}
                  onChange={(e) => setEventLabel(e.target.value)}
                  placeholder="Event / speed label"
                  aria-label="Event label"
                />
              </div>
              <input
                id="input-mark-title"
                type="text"
                className="mark-text-input"
                value={sourceTitle}
                onChange={(e) => setSourceTitle(e.target.value)}
                placeholder="Clip title"
                aria-label="Clip title"
              />
              <textarea
                id="input-mark-evidence"
                className="mark-text-input"
                rows={2}
                value={firstServeEvidence}
                onChange={(e) => setFirstServeEvidence(e.target.value)}
                placeholder="Documented first-serve evidence (source/scoreboard proof)"
                aria-label="First-serve evidence"
              />
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Reviewed order on this serve</span>
                <select
                  id="select-mark-reviewed-order"
                  className="mark-text-input"
                  value={reviewedOrder}
                  onChange={(e) => setReviewedOrder(e.target.value as LessonReviewedOrder)}
                >
                  <option value="tossing_hand_first">Hand peaks first</option>
                  <option value="knees_first">Knees start to straighten first</option>
                  <option value="too_close">Too close to tell</option>
                </select>
              </label>
            </div>

            {/* Required Moment 1: tossing_hand */}
            <div className="mark-moment-box">
              <div className="mark-moment-head">
                <label className="mark-moment-toggle">
                  <input
                    type="checkbox"
                    checked={includeMoment1}
                    onChange={(e) => setIncludeMoment1(e.target.checked)}
                  />
                  <span>Moment 1 (Tossing hand)</span>
                </label>
                <button
                  id="btn-mark-moment-1"
                  type="button"
                  className="btn btn-sm"
                  disabled={!ready || !includeMoment1}
                  onClick={() => setMoment1Sec(readLiveTime())}
                >
                  Mark here ({formatSec(moment1Sec)})
                </button>
              </div>
              {includeMoment1 && (
                <>
                  <input
                    id="input-moment-1-label"
                    type="text"
                    className="mark-text-input"
                    value={moment1Label}
                    onChange={(e) => setMoment1Label(e.target.value)}
                    placeholder="Short label (Tossing hand highest)"
                  />
                  <textarea
                    id="input-moment-1-note"
                    className="mark-text-input"
                    rows={2}
                    value={moment1Note}
                    onChange={(e) => setMoment1Note(e.target.value)}
                    placeholder="One plain-English visible detail"
                  />
                </>
              )}
            </div>

            {/* Required Moment 2: knees */}
            <div className="mark-moment-box">
              <div className="mark-moment-head">
                <label className="mark-moment-toggle">
                  <input
                    type="checkbox"
                    checked={includeMoment2}
                    onChange={(e) => setIncludeMoment2(e.target.checked)}
                  />
                  <span>Moment 2 (Knees)</span>
                </label>
                <button
                  id="btn-mark-moment-2"
                  type="button"
                  className="btn btn-sm"
                  disabled={!ready || !includeMoment2}
                  onClick={() => setMoment2Sec(readLiveTime())}
                >
                  Mark here ({formatSec(moment2Sec)})
                </button>
              </div>
              {includeMoment2 && (
                <>
                  <input
                    id="input-moment-2-label"
                    type="text"
                    className="mark-text-input"
                    value={moment2Label}
                    onChange={(e) => setMoment2Label(e.target.value)}
                    placeholder="Short label (Knees start to straighten)"
                  />
                  <textarea
                    id="input-moment-2-note"
                    className="mark-text-input"
                    rows={2}
                    value={moment2Note}
                    onChange={(e) => setMoment2Note(e.target.value)}
                    placeholder="One plain-English visible detail"
                  />
                </>
              )}
            </div>

            {validationErrors.length > 0 && (
              <div
                id="mark-serve-validation-errors"
                className="alert-box alert-box-warn"
                role="status"
                style={{ flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}
              >
                <strong>Required before production export:</strong>
                <ul style={{ margin: '2px 0 0 16px', padding: 0, fontSize: 12 }}>
                  {validationErrors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {configJson && (
              <pre id="mark-serve-config-output" className="mark-config-pre mono">
                {configJson}
              </pre>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                id="btn-apply-marked-session"
                type="button"
                className="btn btn-primary"
                disabled={!builtSegment}
                onClick={handleApplyPreview}
              >
                <Eye size={15} />
                <span>Use for this preview</span>
              </button>

              <button
                id="btn-copy-marked-config"
                type="button"
                className="btn btn-secondary-lime"
                disabled={!configJson}
                onClick={handleCopyConfig}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? 'Verified settings copied!' : 'Copy verified settings'}</span>
              </button>
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

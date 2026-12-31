import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Maximize2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { findNearestFrameIndex } from '../analysis/serveTimingDetector';
import { renderAnalysisOverlay } from '../visualization/overlayRenderer';
import type {
  ObservationFocus,
  OverlayVisibility,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../types/analysis';

interface VideoStageProps {
  video: VideoMetadata;
  analysis: ServeTimingAnalysis;
  focus: ObservationFocus;
  currentTimeSec: number;
  overlayVisibility: OverlayVisibility;
  hideAutomaticMarkers?: boolean;
  seekRequest: {
    timestampSec: number;
    nonce: number;
    pause?: boolean;
    playLoopWindow?: boolean;
  } | null;
  onTimeChange: (timestampSec: number) => void;
  onSelectFocus: (focus: ObservationFocus) => void;
  onToggleMasterOverlay: () => void;
}

const SPEED_OPTIONS = [0.1, 0.25, 0.5, 1] as const;

export function VideoStage({
  video,
  analysis,
  focus,
  currentTimeSec,
  overlayVisibility,
  hideAutomaticMarkers = false,
  seekRequest,
  onTimeChange,
  onSelectFocus,
  onToggleMasterOverlay,
}: VideoStageProps) {
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(0.25);
  const [loopEvents, setLoopEvents] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  // Compute loop window spanning both detected moments with generous lead-in/out (~0.35s)
  const loopBounds = useMemo(() => {
    const tToss = analysis.tossWristPeak.timestampSec;
    const tLeg = analysis.legExtensionOnset.timestampSec;
    if (tToss !== null && tLeg !== null) {
      const lo = Math.max(analysis.trimWindow.startSec, Math.min(tToss, tLeg) - 0.35);
      const hi = Math.min(analysis.trimWindow.endSec, Math.max(tToss, tLeg) + 0.38);
      if (hi - lo >= 0.25) {
        return { startSec: lo, endSec: hi };
      }
    }
    return analysis.trimWindow;
  }, [
    analysis.tossWristPeak.timestampSec,
    analysis.legExtensionOnset.timestampSec,
    analysis.trimWindow,
  ]);

  const loopBoundsRef = useRef(loopBounds);
  const loopEventsRef = useRef(loopEvents);
  const trimWindowRef = useRef(analysis.trimWindow);
  useEffect(() => {
    loopBoundsRef.current = loopBounds;
    loopEventsRef.current = loopEvents;
    trimWindowRef.current = analysis.trimWindow;
  }, [loopBounds, loopEvents, analysis.trimWindow]);

  const currentFrameIdx = useMemo(
    () => findNearestFrameIndex(analysis.frames, currentTimeSec),
    [analysis.frames, currentTimeSec],
  );
  const currentFrame =
    currentFrameIdx !== null ? analysis.frames[currentFrameIdx] ?? null : null;

  // Observe viewport size changes (desktop resize, mobile rotate, fullscreen)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-render high-DPI aligned Canvas overlay whenever frame, focus, toggle, or size changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewportSize.width === 0 || viewportSize.height === 0) return;

    const effectiveVisibility: OverlayVisibility = hideAutomaticMarkers
      ? { ...overlayVisibility, masterVisible: false }
      : overlayVisibility;

    renderAnalysisOverlay({
      canvas,
      containerWidth: viewportSize.width,
      containerHeight: viewportSize.height,
      videoWidth: video.width,
      videoHeight: video.height,
      analysis,
      currentFrame,
      focus,
      visibility: effectiveVisibility,
    });
  }, [
    viewportSize,
    video.width,
    video.height,
    analysis,
    currentFrame,
    focus,
    overlayVisibility,
    hideAutomaticMarkers,
  ]);

  // Apply playback rate live
  useEffect(() => {
    const el = videoRef.current;
    if (el) {
      el.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Handle imperative seek or "Replay both" slow-mo loop requests cleanly
  useEffect(() => {
    if (!seekRequest) return;
    const el = videoRef.current;
    if (!el) return;

    if (seekRequest.playLoopWindow) {
      loopEventsRef.current = true;
      el.playbackRate = 0.25;
      const start = loopBoundsRef.current.startSec;
      el.currentTime = start;
      onTimeChange(start);
      void el.play().catch(() => {
        // Autoplay restriction fallback if triggered without user gesture
      });
      return;
    }

    const clamped = Math.max(0, Math.min(video.durationSec, seekRequest.timestampSec));
    if (seekRequest.pause && !el.paused) {
      el.pause();
    }
    el.currentTime = clamped;
    onTimeChange(clamped);
  }, [seekRequest, video.durationSec, onTimeChange]);

  // Smooth rAF playhead sync that cleanly honors loop toggling EVEN WHILE ALREADY PLAYING
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    let rafId = 0;
    const tick = () => {
      if (!el.paused) {
        const bounds = loopEventsRef.current ? loopBoundsRef.current : trimWindowRef.current;
        if (el.currentTime >= bounds.endSec - 0.01) {
          if (loopEventsRef.current) {
            el.currentTime = bounds.startSec;
          } else {
            el.pause();
            return;
          }
        }
        onTimeChange(el.currentTime);
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPlay = () => {
      setIsPlaying(true);
      rafId = window.requestAnimationFrame(tick);
    };
    const onPause = () => {
      setIsPlaying(false);
      window.cancelAnimationFrame(rafId);
      onTimeChange(el.currentTime);
    };
    const onSeeked = () => {
      onTimeChange(el.currentTime);
    };

    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('seeked', onSeeked);
    return () => {
      window.cancelAnimationFrame(rafId);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('seeked', onSeeked);
    };
  }, [onTimeChange]);

  const seekTo = useCallback(
    (t: number, pauseFirst: boolean = false) => {
      const el = videoRef.current;
      const clamped = Math.max(0, Math.min(video.durationSec, t));
      if (el) {
        if (pauseFirst && !el.paused) {
          el.pause();
        }
        el.currentTime = clamped;
      }
      onTimeChange(clamped);
    },
    [video.durationSec, onTimeChange],
  );

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      const bounds = loopEventsRef.current ? loopBoundsRef.current : trimWindowRef.current;
      if (el.currentTime < bounds.startSec || el.currentTime >= bounds.endSec - 0.03) {
        el.currentTime = bounds.startSec;
      }
      el.playbackRate = playbackRate;
      void el.play().catch(() => {
        // Ignore browser play rejection
      });
    } else {
      el.pause();
    }
  }, [playbackRate]);

  const stepAnalyzedSample = useCallback(
    (delta: -1 | 1) => {
      if (analysis.frames.length === 0) return;
      const idx = currentFrameIdx ?? 0;
      const nextIdx = Math.max(0, Math.min(analysis.frames.length - 1, idx + delta));
      seekTo(analysis.frames[nextIdx].timestampSec, true);
    },
    [analysis.frames, currentFrameIdx, seekTo],
  );

  const replayFromStart = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    const bounds = loopEventsRef.current ? loopBoundsRef.current : trimWindowRef.current;
    el.currentTime = bounds.startSec;
    el.playbackRate = playbackRate;
    void el.play().catch(() => {});
  }, [playbackRate]);

  const toggleFullscreen = useCallback(() => {
    const el = stageWrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (el.requestFullscreen) {
      void el.requestFullscreen();
    }
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepAnalyzedSample(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepAnalyzedSample(1);
      } else if (e.key.toLowerCase() === 'h') {
        onToggleMasterOverlay();
      } else if (e.key.toLowerCase() === 'l') {
        setLoopEvents((prev) => !prev);
      } else if (e.key.toLowerCase() === 'r') {
        replayFromStart();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key === '1') {
        setPlaybackRate(0.1);
      } else if (e.key === '2') {
        setPlaybackRate(0.25);
      } else if (e.key === '3') {
        setPlaybackRate(0.5);
      } else if (e.key === '4') {
        setPlaybackRate(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay, stepAnalyzedSample, onToggleMasterOverlay, replayFromStart, toggleFullscreen]);

  // Timeline pointer scrubbing
  const scrubFromClientX = (clientX: number) => {
    const rail = timelineRef.current;
    if (!rail) return;
    const rect = rail.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const span = Math.max(0.05, analysis.trimWindow.endSec - analysis.trimWindow.startSec);
    seekTo(analysis.trimWindow.startSec + frac * span, true);
  };

  const handleTimelinePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  };

  const handleTimelinePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    scrubFromClientX(e.clientX);
  };

  // Zoom & Pan
  const adjustZoom = (nextZoom: number) => {
    const clamped = Math.max(1, Math.min(3, Number(nextZoom.toFixed(2))));
    setZoom(clamped);
    if (clamped === 1) {
      setPan({ x: 0, y: 0 });
    }
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = { x: e.clientX, y: e.clientY, origX: pan.x, origY: pan.y };
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    const maxOffset = (zoom - 1) * 260;
    setPan({
      x: Math.max(-maxOffset, Math.min(maxOffset, panStartRef.current.origX + dx)),
      y: Math.max(-maxOffset, Math.min(maxOffset, panStartRef.current.origY + dy)),
    });
  };

  const handleStagePointerUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const trimSpan = Math.max(0.05, analysis.trimWindow.endSec - analysis.trimWindow.startSec);
  const pctInTrim = (t: number) =>
    Math.max(0, Math.min(100, ((t - analysis.trimWindow.startSec) / trimSpan) * 100));

  const playheadPct = pctInTrim(currentTimeSec);
  const tossPct =
    !hideAutomaticMarkers &&
    analysis.tossWristPeak.detected &&
    analysis.tossWristPeak.timestampSec !== null
      ? pctInTrim(analysis.tossWristPeak.timestampSec)
      : null;
  const legPct =
    !hideAutomaticMarkers &&
    analysis.legExtensionOnset.detected &&
    analysis.legExtensionOnset.timestampSec !== null
      ? pctInTrim(analysis.legExtensionOnset.timestampSec)
      : null;

  const approxTag = analysis.cadence.timestampPrecision === 'approximate_seek' ? '~' : '';

  return (
    <div ref={stageWrapperRef} className="video-workspace">
      {/* Main video + aligned canvas viewport */}
      <div
        ref={viewportRef}
        className="stage-viewport"
        data-zoomed={zoom > 1}
        data-panning={isPanning}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
      >
        <div
          className="stage-transform-layer"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          }}
        >
          <video
            ref={videoRef}
            id="review-video"
            className="stage-video"
            src={video.objectUrl}
            playsInline
            muted
            preload="auto"
          />
          <canvas ref={canvasRef} id="review-overlay-canvas" className="stage-canvas" />
        </div>

        {/* Clean minimal timestamp HUD (distinguishes analyzed samples from source frames) */}
        <div className="stage-hud-readout" aria-live="off">
          <span>
            {approxTag}
            {currentTimeSec.toFixed(2)}s
          </span>
          <span style={{ color: 'var(--text-muted)' }}>·</span>
          <span style={{ color: 'var(--text-secondary)' }}>
            Sample {currentFrameIdx !== null ? currentFrameIdx + 1 : 0}/{analysis.frames.length}
          </span>
        </div>

        {/* Clean right corner controls: Hide markings + Zoom + Fullscreen */}
        <div className="stage-zoom-controls">
          {!hideAutomaticMarkers && (
            <button
              id="btn-toggle-all-overlays"
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
              onClick={onToggleMasterOverlay}
              title="Show or hide diagram markings (H)"
            >
              {overlayVisibility.masterVisible ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>{overlayVisibility.masterVisible ? 'Hide' : 'Show'}</span>
            </button>
          )}
          <button
            id="btn-zoom-out"
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={() => adjustZoom(zoom - 0.5)}
            disabled={zoom <= 1}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <span
            className="mono"
            style={{ fontSize: 11, padding: '0 3px', color: 'var(--text-secondary)' }}
          >
            {zoom.toFixed(1)}x
          </span>
          <button
            id="btn-zoom-in"
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={() => adjustZoom(zoom + 0.5)}
            disabled={zoom >= 3}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
          <button
            id="btn-fullscreen"
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={toggleFullscreen}
            title="Fullscreen (F)"
            aria-label="Toggle fullscreen"
          >
            <Maximize2 size={14} />
          </button>
        </div>
      </div>

      {/* Precision timeline + transport controls */}
      <div className="transport-deck">
        <div
          ref={timelineRef}
          id="review-timeline"
          className="timeline-bar"
          onPointerDown={handleTimelinePointerDown}
          onPointerMove={handleTimelinePointerMove}
          role="slider"
          aria-label="Serve timeline scrubber"
          aria-valuemin={analysis.trimWindow.startSec}
          aria-valuemax={analysis.trimWindow.endSec}
          aria-valuenow={currentTimeSec}
        >
          <div className="timeline-rail">
            <div className="timeline-trim-range" style={{ left: '0%', right: '0%' }} />

            {tossPct !== null && legPct !== null && (
              <div
                className="timeline-delta-bridge"
                style={{
                  left: `${Math.min(tossPct, legPct)}%`,
                  width: `${Math.max(0.6, Math.abs(legPct - tossPct))}%`,
                }}
              />
            )}

            <div className="timeline-progress" style={{ width: `${playheadPct}%` }} />

            {tossPct !== null && (
              <button
                id="marker-toss-peak"
                type="button"
                className="timeline-marker timeline-marker-toss"
                style={{ left: `${tossPct}%` }}
                title={`Tossing hand highest (${analysis.tossWristPeak.timestampSec?.toFixed(2)}s)`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectFocus('toss_peak');
                  if (analysis.tossWristPeak.timestampSec !== null) {
                    seekTo(analysis.tossWristPeak.timestampSec, true);
                  }
                }}
              >
                T
              </button>
            )}

            {legPct !== null && (
              <button
                id="marker-leg-extension"
                type="button"
                className="timeline-marker timeline-marker-leg"
                style={{ left: `${legPct}%` }}
                title={`Knees begin to straighten (${analysis.legExtensionOnset.timestampSec?.toFixed(2)}s)`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectFocus('leg_extension');
                  if (analysis.legExtensionOnset.timestampSec !== null) {
                    seekTo(analysis.legExtensionOnset.timestampSec, true);
                  }
                }}
              >
                K
              </button>
            )}

            <div className="timeline-playhead" style={{ left: `${playheadPct}%` }} />
          </div>
        </div>

        <div className="transport-controls-row">
          <div className="transport-group">
            <button
              id="btn-play-pause"
              type="button"
              className="btn btn-sm btn-primary"
              onClick={togglePlay}
              title="Play or Pause (Space)"
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              id="btn-step-prev"
              type="button"
              className="btn btn-sm"
              onClick={() => stepAnalyzedSample(-1)}
              title="Previous analyzed sample (←)"
              aria-label="Previous analyzed sample"
            >
              <ChevronLeft size={14} />
              <span>Prev</span>
            </button>

            <button
              id="btn-step-next"
              type="button"
              className="btn btn-sm"
              onClick={() => stepAnalyzedSample(1)}
              title="Next analyzed sample (→)"
              aria-label="Next analyzed sample"
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>

            <button
              id="btn-replay-segment"
              type="button"
              className="btn btn-sm"
              onClick={replayFromStart}
              title="Replay serve (R)"
            >
              <RotateCcw size={13} />
              <span>Replay</span>
            </button>

            {!hideAutomaticMarkers && (
              <button
                id="btn-loop-events"
                type="button"
                className="btn btn-sm"
                style={
                  loopEvents
                    ? {
                        borderColor: 'var(--accent-lime-border)',
                        color: 'var(--accent-lime)',
                        background: 'var(--accent-lime-dim)',
                      }
                    : undefined
                }
                onClick={() => setLoopEvents((prev) => !prev)}
                title="Loop around both moments (L)"
              >
                <Repeat size={13} />
                <span>{loopEvents ? 'Looping' : 'Loop'}</span>
              </button>
            )}
          </div>

          <div className="transport-group">
            <div className="speed-pills" role="group" aria-label="Playback speed">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  id={`btn-speed-${spd}`}
                  type="button"
                  className="speed-pill"
                  data-active={playbackRate === spd}
                  onClick={() => setPlaybackRate(spd)}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

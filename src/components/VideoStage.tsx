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
  seekRequest: { timestampSec: number; nonce: number; pause?: boolean } | null;
  onTimeChange: (timestampSec: number) => void;
  onSelectFocus: (focus: ObservationFocus) => void;
}

const SPEED_OPTIONS = [0.1, 0.25, 0.5, 1] as const;

export function VideoStage({
  video,
  analysis,
  focus,
  currentTimeSec,
  seekRequest,
  onTimeChange,
  onSelectFocus,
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

  const [overlay, setOverlay] = useState<OverlayVisibility>({
    masterVisible: true,
    showTossingArm: true,
    showWristTrajectory: true,
    showLegAngles: true,
    showReferenceLines: true,
    showFullPoseDebug: false,
  });

  // Compute loop boundaries around the detected events (or full trim window)
  const loopBounds = useMemo(() => {
    const tToss = analysis.tossWristPeak.timestampSec;
    const tLeg = analysis.legExtensionOnset.timestampSec;
    if (tToss !== null && tLeg !== null) {
      const lo = Math.max(analysis.trimWindow.startSec, Math.min(tToss, tLeg) - 0.3);
      const hi = Math.min(analysis.trimWindow.endSec, Math.max(tToss, tLeg) + 0.35);
      if (hi - lo >= 0.2) {
        return { startSec: lo, endSec: hi };
      }
    }
    return analysis.trimWindow;
  }, [analysis.tossWristPeak.timestampSec, analysis.legExtensionOnset.timestampSec, analysis.trimWindow]);

  const currentFrameIdx = useMemo(
    () => findNearestFrameIndex(analysis.frames, currentTimeSec),
    [analysis.frames, currentTimeSec],
  );
  const currentFrame = currentFrameIdx !== null ? analysis.frames[currentFrameIdx] ?? null : null;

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

    renderAnalysisOverlay({
      canvas,
      containerWidth: viewportSize.width,
      containerHeight: viewportSize.height,
      videoWidth: video.width,
      videoHeight: video.height,
      analysis,
      currentFrame,
      focus,
      visibility: overlay,
    });
  }, [viewportSize, video.width, video.height, analysis, currentFrame, focus, overlay]);

  // Apply playback rate
  useEffect(() => {
    const el = videoRef.current;
    if (el) {
      el.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Handle imperative seek requests from right panel cards or telemetry charts
  useEffect(() => {
    if (!seekRequest) return;
    const el = videoRef.current;
    const clamped = Math.max(0, Math.min(video.durationSec, seekRequest.timestampSec));
    if (el) {
      if (seekRequest.pause && !el.paused) {
        el.pause();
      }
      el.currentTime = clamped;
    }
    onTimeChange(clamped);
  }, [seekRequest, video.durationSec, onTimeChange]);

  // Sync playhead smoothly via rAF while playing, enforcing trim or event loop bounds
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    let rafId = 0;
    const tick = () => {
      if (!el.paused) {
        const bounds = loopEvents ? loopBounds : analysis.trimWindow;
        if (el.currentTime >= bounds.endSec - 0.008) {
          if (loopEvents) {
            el.currentTime = bounds.startSec;
          } else {
            el.pause();
            setIsPlaying(false);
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
  }, [loopEvents, loopBounds, analysis.trimWindow, onTimeChange]);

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
      const bounds = loopEvents ? loopBounds : analysis.trimWindow;
      if (el.currentTime < bounds.startSec || el.currentTime >= bounds.endSec - 0.03) {
        el.currentTime = bounds.startSec;
      }
      el.playbackRate = playbackRate;
      void el.play();
    } else {
      el.pause();
    }
  }, [loopEvents, loopBounds, analysis.trimWindow, playbackRate]);

  const stepAnalyzedFrame = useCallback(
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
    const bounds = loopEvents ? loopBounds : analysis.trimWindow;
    if (!el) return;
    el.currentTime = bounds.startSec;
    el.playbackRate = playbackRate;
    void el.play();
  }, [loopEvents, loopBounds, analysis.trimWindow, playbackRate]);

  const toggleFullscreen = useCallback(() => {
    const el = stageWrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (el.requestFullscreen) {
      void el.requestFullscreen();
    }
  }, []);

  // Keyboard shortcuts (ignored when typing in inputs/textareas)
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
        stepAnalyzedFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepAnalyzedFrame(1);
      } else if (e.key.toLowerCase() === 'h') {
        setOverlay((prev) => ({ ...prev, masterVisible: !prev.masterVisible }));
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
  }, [togglePlay, stepAnalyzedFrame, replayFromStart, toggleFullscreen]);

  // Timeline pointer scrubbing
  const scrubFromClientX = (clientX: number) => {
    const rail = timelineRef.current;
    if (!rail) return;
    const rect = rail.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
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

  // Zoom & Pan interactions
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
    analysis.tossWristPeak.detected && analysis.tossWristPeak.timestampSec !== null
      ? pctInTrim(analysis.tossWristPeak.timestampSec)
      : null;
  const legPct =
    analysis.legExtensionOnset.detected && analysis.legExtensionOnset.timestampSec !== null
      ? pctInTrim(analysis.legExtensionOnset.timestampSec)
      : null;

  return (
    <div ref={stageWrapperRef} className="video-workspace">
      {/* Top overlay toggle bar */}
      <div className="stage-toolbar">
        <div className="overlay-toggles" role="group" aria-label="Diagram overlay controls">
          <button
            id="btn-toggle-all-overlays"
            type="button"
            className="toggle-chip"
            data-active={!overlay.masterVisible}
            onClick={() =>
              setOverlay((prev) => ({ ...prev, masterVisible: !prev.masterVisible }))
            }
            title="Hide or show all annotations (Shortcut: H)"
          >
            {overlay.masterVisible ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{overlay.masterVisible ? 'Hide All (H)' : 'Overlays Hidden (H)'}</span>
          </button>

          <button
            id="btn-toggle-toss-arm"
            type="button"
            className="toggle-chip"
            data-active={overlay.masterVisible && overlay.showTossingArm}
            disabled={!overlay.masterVisible}
            onClick={() => setOverlay((p) => ({ ...p, showTossingArm: !p.showTossingArm }))}
          >
            <span className="toggle-chip-dot" style={{ background: 'var(--accent-lime)' }} />
            <span>Tossing Arm</span>
          </button>

          <button
            id="btn-toggle-wrist-path"
            type="button"
            className="toggle-chip"
            data-active={overlay.masterVisible && overlay.showWristTrajectory}
            disabled={!overlay.masterVisible}
            onClick={() =>
              setOverlay((p) => ({ ...p, showWristTrajectory: !p.showWristTrajectory }))
            }
          >
            <span>Wrist Path</span>
          </button>

          <button
            id="btn-toggle-leg-angles"
            type="button"
            className="toggle-chip"
            data-active={overlay.masterVisible && overlay.showLegAngles}
            disabled={!overlay.masterVisible}
            onClick={() => setOverlay((p) => ({ ...p, showLegAngles: !p.showLegAngles }))}
          >
            <span className="toggle-chip-dot" style={{ background: 'var(--accent-cyan)' }} />
            <span>Knee Angles</span>
          </button>

          <button
            id="btn-toggle-ref-lines"
            type="button"
            className="toggle-chip"
            data-active={overlay.masterVisible && overlay.showReferenceLines}
            disabled={!overlay.masterVisible}
            onClick={() =>
              setOverlay((p) => ({ ...p, showReferenceLines: !p.showReferenceLines }))
            }
          >
            <span>Ref Lines</span>
          </button>

          <button
            id="btn-toggle-full-pose"
            type="button"
            className="toggle-chip"
            data-active={overlay.masterVisible && overlay.showFullPoseDebug}
            disabled={!overlay.masterVisible}
            onClick={() =>
              setOverlay((p) => ({ ...p, showFullPoseDebug: !p.showFullPoseDebug }))
            }
            title="Optional verification layer showing full MediaPipe skeleton"
          >
            <span>Full Pose</span>
          </button>
        </div>

        <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          Focus:{' '}
          <strong style={{ color: 'var(--text-primary)' }}>
            {focus === 'timing'
              ? 'Synchronized Timing'
              : focus === 'toss_peak'
                ? 'Toss Wrist Peak'
                : 'Leg Extension'}
          </strong>
        </span>
      </div>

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

        {/* Crisp minimal live telemetry HUD */}
        <div className="stage-hud-readout" aria-live="off">
          <span>{currentTimeSec.toFixed(3)}s</span>
          <span style={{ color: 'var(--text-muted)' }}>·</span>
          <span style={{ color: 'var(--text-secondary)' }}>
            Frame {currentFrameIdx !== null ? currentFrameIdx + 1 : 0}/{analysis.frames.length}
          </span>
          {currentFrame?.compositeKneeAngleDeg !== null &&
            currentFrame?.compositeKneeAngleDeg !== undefined && (
              <>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span style={{ color: 'var(--accent-cyan)' }}>
                  Knee {Math.round(currentFrame.compositeKneeAngleDeg)}°
                </span>
              </>
            )}
        </div>

        {/* Zoom & fullscreen controls */}
        <div className="stage-zoom-controls">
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
          <span className="mono" style={{ fontSize: 11, padding: '0 4px', color: 'var(--text-secondary)' }}>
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
            title="Toggle fullscreen (Shortcut: F)"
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
                title={`Tossing Wrist Peak (${analysis.tossWristPeak.timestampSec?.toFixed(3)}s)`}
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
                title={`Leg Extension Onset (${analysis.legExtensionOnset.timestampSec?.toFixed(3)}s)`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectFocus('leg_extension');
                  if (analysis.legExtensionOnset.timestampSec !== null) {
                    seekTo(analysis.legExtensionOnset.timestampSec, true);
                  }
                }}
              >
                L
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
              onClick={() => stepAnalyzedFrame(-1)}
              title="Previous analyzed frame (←)"
              aria-label="Previous analyzed frame"
            >
              <ChevronLeft size={14} />
              <span>Prev</span>
            </button>

            <button
              id="btn-step-next"
              type="button"
              className="btn btn-sm"
              onClick={() => stepAnalyzedFrame(1)}
              title="Next analyzed frame (→)"
              aria-label="Next analyzed frame"
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>

            <button
              id="btn-replay-segment"
              type="button"
              className="btn btn-sm"
              onClick={replayFromStart}
              title="Replay serve segment (R)"
            >
              <RotateCcw size={13} />
              <span>Replay</span>
            </button>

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
              title="Loop timing window between events (L)"
            >
              <Repeat size={13} />
              <span>{loopEvents ? 'Looping Window' : 'Loop Window'}</span>
            </button>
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

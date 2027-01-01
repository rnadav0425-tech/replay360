import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  shouldOfferMultiServeSelection,
  type MarkedServeWindow,
} from '../analysis/multiServeSelection';
import { UNIFIED_FRAMING_INSTRUCTION } from '../coaching/evidenceInterpreter';
import { MultiServeSelector } from './MultiServeSelector';
import type {
  AnalysisProgress,
  AthleteContext,
  TrimWindow,
  VideoMetadata,
} from '../types/analysis';

interface SetupScreenProps {
  mode?: 'primary' | 'serve_b' | 'consistency_slot';
  /** Optional label for consistency mode (e.g. "Serve 2 of 3") */
  slotLabel?: string;
  /** Previously selected serve windows on this same video, shaded to prevent picking the same serve twice */
  existingUsedWindows?: Array<{ label: string; startSec: number; endSec: number }>;
  video: VideoMetadata;
  trimWindow: TrimWindow;
  athleteContext: AthleteContext;
  isAnalyzing: boolean;
  progress: AnalysisProgress | null;
  batchStatusLabel?: string | null;
  analysisError: string | null;
  onChangeTrim: (next: TrimWindow) => void;
  onChangeContext: (next: AthleteContext) => void;
  onStartAnalysis: () => void;
  onStartMultiServeAnalysis?: (windows: TrimWindow[]) => void;
  onCancelAnalysis: () => void;
  onRemoveVideo: () => void;
}

type DragTarget = 'start' | 'end' | 'playhead' | null;

const MIN_TRIM_GAP_SEC = 0.25;

export function SetupScreen({
  mode = 'primary',
  slotLabel,
  existingUsedWindows = [],
  video,
  trimWindow,
  athleteContext,
  isAnalyzing,
  progress,
  batchStatusLabel = null,
  analysisError,
  onChangeTrim,
  onChangeContext,
  onStartAnalysis,
  onStartMultiServeAnalysis,
  onCancelAnalysis,
  onRemoveVideo,
}: SetupScreenProps) {
  const isServeB = mode === 'serve_b';
  const isConsistencySlot = mode === 'consistency_slot';
  const isSecondarySetup = isServeB || isConsistencySlot;
  const activeSlotLabel = slotLabel ?? (isServeB ? 'Serve B' : 'Serve');
  const currentRecordingSpeed = athleteContext.recordingSpeed ?? 'unknown';
  const canOfferMultiServe =
    mode === 'primary' &&
    Boolean(onStartMultiServeAnalysis) &&
    shouldOfferMultiServeSelection(video.durationSec);

  const [selectionMode, setSelectionMode] = useState<'single' | 'multi'>('single');
  const [markedServes, setMarkedServes] = useState<MarkedServeWindow[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const [currentTime, setCurrentTime] = useState(trimWindow.startSec);
  const [isPlaying, setIsPlaying] = useState(false);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    let rafId = 0;
    const syncFrame = () => {
      if (!el.paused) {
        if (el.currentTime >= trimWindow.endSec - 0.01) {
          el.pause();
          el.currentTime = trimWindow.startSec;
          setCurrentTime(trimWindow.startSec);
          setIsPlaying(false);
          return;
        }
        setCurrentTime(el.currentTime);
        rafId = window.requestAnimationFrame(syncFrame);
      }
    };

    const onPlay = () => {
      setIsPlaying(true);
      rafId = window.requestAnimationFrame(syncFrame);
    };
    const onPause = () => {
      setIsPlaying(false);
      window.cancelAnimationFrame(rafId);
      setCurrentTime(el.currentTime);
    };
    const onSeeked = () => {
      setCurrentTime(el.currentTime);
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
  }, [trimWindow.startSec, trimWindow.endSec]);

  const seekPreview = (t: number) => {
    const el = videoRef.current;
    const clamped = Math.max(0, Math.min(video.durationSec, t));
    setCurrentTime(clamped);
    if (el) {
      el.pause();
      el.currentTime = clamped;
    }
  };

  const togglePlaySelected = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.currentTime < trimWindow.startSec || el.currentTime >= trimWindow.endSec - 0.04) {
        el.currentTime = trimWindow.startSec;
      }
      void el.play();
    } else {
      el.pause();
    }
  };

  const replaySelectedServe = () => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = trimWindow.startSec;
    setCurrentTime(trimWindow.startSec);
    void el.play();
  };

  const updateStart = (rawSec: number) => {
    const maxStart = Math.max(0, trimWindow.endSec - MIN_TRIM_GAP_SEC);
    const nextStart = Math.max(0, Math.min(rawSec, maxStart));
    onChangeTrim({ startSec: Number(nextStart.toFixed(3)), endSec: trimWindow.endSec });
    seekPreview(nextStart);
  };

  const updateEnd = (rawSec: number) => {
    const minEnd = Math.min(video.durationSec, trimWindow.startSec + MIN_TRIM_GAP_SEC);
    const nextEnd = Math.min(video.durationSec, Math.max(rawSec, minEnd));
    onChangeTrim({ startSec: trimWindow.startSec, endSec: Number(nextEnd.toFixed(3)) });
    seekPreview(nextEnd);
  };

  const timeFromClientX = (clientX: number): number => {
    const rail = trackRef.current;
    if (!rail) return 0;
    const rect = rail.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return frac * video.durationSec;
  };

  const beginDrag = (target: DragTarget, e: ReactPointerEvent<HTMLElement>) => {
    if (isAnalyzing) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragTarget(target);
    const t = timeFromClientX(e.clientX);
    if (target === 'start') updateStart(t);
    else if (target === 'end') updateEnd(t);
    else if (target === 'playhead') seekPreview(t);
  };

  const handleTrackPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragTarget || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const t = timeFromClientX(e.clientX);
    if (dragTarget === 'start') updateStart(t);
    else if (dragTarget === 'end') updateEnd(t);
    else if (dragTarget === 'playhead') seekPreview(t);
  };

  const endDrag = () => {
    setDragTarget(null);
  };

  const handleHandleKeyDown = (
    which: 'start' | 'end',
    e: ReactKeyboardEvent<HTMLButtonElement>,
  ) => {
    if (isAnalyzing) return;
    const step = e.shiftKey ? 0.25 : 0.05;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (which === 'start') updateStart(trimWindow.startSec - step);
      else updateEnd(trimWindow.endSec - step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (which === 'start') updateStart(trimWindow.startSec + step);
      else updateEnd(trimWindow.endSec + step);
    }
  };

  const trimmedDuration = Math.max(0, trimWindow.endSec - trimWindow.startSec);
  const pct = (t: number) =>
    video.durationSec > 0 ? Math.max(0, Math.min(100, (t / video.durationSec) * 100)) : 0;

  const startPct = pct(trimWindow.startSec);
  const endPct = pct(trimWindow.endSec);
  const playheadPct = pct(currentTime);

  return (
    <main className="page-container">
      <div className="setup-grid">
        {/* Left: Video preview + single unified draggable trim timeline */}
        <section className="panel" aria-labelledby="setup-preview-heading">
          <div className="panel-header">
            <h1 id="setup-preview-heading" className="panel-title">
              {isConsistencySlot
                ? `Prepare ${activeSlotLabel}`
                : isServeB
                  ? 'Prepare Serve B for comparison'
                  : 'Select one serve'}
            </h1>
            <button
              id={isSecondarySetup ? 'btn-cancel-serve-b-setup' : 'btn-remove-video'}
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={isAnalyzing}
              onClick={onRemoveVideo}
              title={
                isSecondarySetup
                  ? 'Cancel without losing your completed serves'
                  : 'Choose a different video'
              }
            >
              {isSecondarySetup ? <XCircle size={14} /> : <Trash2 size={14} />}
              <span>{isSecondarySetup ? 'Cancel' : 'Change video'}</span>
            </button>
          </div>

          {canOfferMultiServe && (
            <div className="setup-mode-bar" role="tablist" aria-label="Serve selection mode">
              <button
                id="btn-mode-single-serve"
                type="button"
                role="tab"
                aria-selected={selectionMode === 'single'}
                className="setup-mode-tab"
                data-active={selectionMode === 'single'}
                disabled={isAnalyzing}
                onClick={() => setSelectionMode('single')}
              >
                Single serve
              </button>
              <button
                id="btn-mode-multi-serve"
                type="button"
                role="tab"
                aria-selected={selectionMode === 'multi'}
                className="setup-mode-tab"
                data-active={selectionMode === 'multi'}
                disabled={isAnalyzing}
                onClick={() => setSelectionMode('multi')}
              >
                Review up to 3 serves from this video
              </button>
            </div>
          )}

          {canOfferMultiServe && selectionMode === 'multi' ? (
            <MultiServeSelector
              video={video}
              serves={markedServes}
              disabled={isAnalyzing}
              onChangeServes={setMarkedServes}
            />
          ) : (
            <>
              <div className="preview-stage">
                <video
                  ref={videoRef}
                  id="setup-preview-video"
                  className="preview-video"
                  src={video.objectUrl}
                  playsInline
                  muted
                  preload="auto"
                />
              </div>

          <div className="trim-bar-section">
            <div className="trim-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  id="btn-setup-play"
                  type="button"
                  className="btn btn-sm"
                  onClick={togglePlaySelected}
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  id="btn-setup-replay-selected"
                  type="button"
                  className="btn btn-sm"
                  onClick={replaySelectedServe}
                >
                  <RotateCcw size={13} />
                  <span>Replay selected serve</span>
                </button>
              </div>

              <span className="badge badge-lime mono">
                Clip: {trimWindow.startSec.toFixed(2)}s – {trimWindow.endSec.toFixed(2)}s ({trimmedDuration.toFixed(2)}s)
              </span>
            </div>

            {/* Single unified draggable trim timeline */}
            <div
              ref={trackRef}
              id="unified-trim-timeline"
              className="unified-trim-track"
              onPointerDown={(e) => beginDrag('playhead', e)}
              onPointerMove={handleTrackPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <div className="unified-trim-rail">
                {/* Dimmed outside regions */}
                <div className="unified-trim-dim" style={{ left: 0, width: `${startPct}%` }} />
                <div
                  className="unified-trim-dim"
                  style={{ left: `${endPct}%`, width: `${100 - endPct}%` }}
                />

                {/* Previously selected serve windows on this same recording */}
                {existingUsedWindows.map((win) => {
                  const leftPct = Math.max(
                    0,
                    Math.min(100, (win.startSec / Math.max(0.01, video.durationSec)) * 100),
                  );
                  const rightPct = Math.max(
                    leftPct,
                    Math.min(100, (win.endSec / Math.max(0.01, video.durationSec)) * 100),
                  );
                  return (
                    <div
                      key={`${win.label}-${win.startSec}-${win.endSec}`}
                      className="unified-trim-used"
                      style={{ left: `${leftPct}%`, width: `${Math.max(1, rightPct - leftPct)}%` }}
                      title={`${win.label} already selected (${win.startSec.toFixed(2)}s – ${win.endSec.toFixed(2)}s)`}
                    >
                      <span className="unified-trim-used-label">{win.label}</span>
                    </div>
                  );
                })}

                {/* Active selected serve window */}
                <div
                  className="unified-trim-active"
                  style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
                />

                {/* Live playhead */}
                <div
                  className="unified-trim-playhead"
                  style={{ left: `${playheadPct}%` }}
                  aria-hidden="true"
                />
              </div>

              {/* Draggable & keyboard-accessible Start handle */}
              <button
                id="trim-handle-start"
                type="button"
                role="slider"
                aria-label="Trim start handle"
                aria-valuemin={0}
                aria-valuemax={Number((trimWindow.endSec - MIN_TRIM_GAP_SEC).toFixed(2))}
                aria-valuenow={Number(trimWindow.startSec.toFixed(2))}
                className="trim-handle trim-handle-start"
                style={{ left: `${startPct}%` }}
                disabled={isAnalyzing}
                onPointerDown={(e) => beginDrag('start', e)}
                onPointerMove={handleTrackPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={(e) => handleHandleKeyDown('start', e)}
                title="Drag or use Left/Right arrows to adjust start"
              >
                <span className="trim-handle-grip" />
              </button>

              {/* Draggable & keyboard-accessible End handle */}
              <button
                id="trim-handle-end"
                type="button"
                role="slider"
                aria-label="Trim end handle"
                aria-valuemin={Number((trimWindow.startSec + MIN_TRIM_GAP_SEC).toFixed(2))}
                aria-valuemax={Number(video.durationSec.toFixed(2))}
                aria-valuenow={Number(trimWindow.endSec.toFixed(2))}
                className="trim-handle trim-handle-end"
                style={{ left: `${endPct}%` }}
                disabled={isAnalyzing}
                onPointerDown={(e) => beginDrag('end', e)}
                onPointerMove={handleTrackPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={(e) => handleHandleKeyDown('end', e)}
                title="Drag or use Left/Right arrows to adjust end"
              >
                <span className="trim-handle-grip" />
              </button>
            </div>

            {/* Accessible touch & fine-tune nudge controls */}
            <div className="trim-nudge-row">
              <div className="trim-nudge-group">
                <span className="trim-nudge-label">Start</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost mono"
                  disabled={isAnalyzing || trimWindow.startSec <= 0}
                  onClick={() => updateStart(trimWindow.startSec - 0.1)}
                >
                  −0.1s
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost mono"
                  disabled={isAnalyzing}
                  onClick={() => updateStart(currentTime)}
                >
                  Use playhead
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost mono"
                  disabled={isAnalyzing || trimWindow.startSec >= trimWindow.endSec - MIN_TRIM_GAP_SEC}
                  onClick={() => updateStart(trimWindow.startSec + 0.1)}
                >
                  +0.1s
                </button>
              </div>

              <div className="trim-nudge-group">
                <span className="trim-nudge-label">End</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost mono"
                  disabled={isAnalyzing || trimWindow.endSec <= trimWindow.startSec + MIN_TRIM_GAP_SEC}
                  onClick={() => updateEnd(trimWindow.endSec - 0.1)}
                >
                  −0.1s
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost mono"
                  disabled={isAnalyzing}
                  onClick={() => updateEnd(currentTime)}
                >
                  Use playhead
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost mono"
                  disabled={isAnalyzing || trimWindow.endSec >= video.durationSec}
                  onClick={() => updateEnd(trimWindow.endSec + 0.1)}
                >
                  +0.1s
                </button>
              </div>
            </div>

            {trimmedDuration > 7 && (
              <div className="alert-box alert-box-warn">
                <AlertCircle size={15} />
                <span>
                  Your selection is {trimmedDuration.toFixed(1)}s long. Narrowing to one serve
                  (about 2–4 seconds) gives cleaner tracking
                  {canOfferMultiServe ? '—or switch to Review up to 3 serves from this video above.' : '.'}
                </span>
              </div>
            )}
          </div>
            </>
          )}
        </section>

        {/* Right: Simple racket-hand selection & run button */}
        <aside className="panel" aria-labelledby="setup-params-heading">
          <div className="panel-header">
            <h2 id="setup-params-heading" className="panel-title">
              {isConsistencySlot
                ? `${activeSlotLabel} settings`
                : isServeB
                  ? 'Serve B settings'
                  : 'Ready to analyze'}
            </h2>
            <span className="badge mono">
              {video.width}×{video.height}
            </span>
          </div>

          <div className="panel-body">
            {isSecondarySetup && (
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {isConsistencySlot
                  ? `Trim ${activeSlotLabel} and set its racket hand and recording speed—your completed serves stay saved even if you cancel.`
                  : 'Trim Serve B and pick its racket hand independently—your first serve stays saved even if you cancel.'}
              </p>
            )}

            <div className="field-group">
              <span className="field-label">
                {isSecondarySetup ? `${activeSlotLabel} racket hand` : 'Racket hand'}
              </span>
              <div
                className="segmented-control"
                role="radiogroup"
                aria-label={isSecondarySetup ? `${activeSlotLabel} racket hand` : 'Racket hand'}
              >
                <button
                  id="btn-hand-right"
                  type="button"
                  role="radio"
                  aria-checked={athleteContext.dominantHand === 'right'}
                  className="segment-btn"
                  data-selected={athleteContext.dominantHand === 'right'}
                  disabled={isAnalyzing}
                  onClick={() => onChangeContext({ ...athleteContext, dominantHand: 'right' })}
                >
                  <span className="segment-btn-title">Right-handed</span>
                  <span className="segment-btn-sub">Left hand tosses</span>
                </button>

                <button
                  id="btn-hand-left"
                  type="button"
                  role="radio"
                  aria-checked={athleteContext.dominantHand === 'left'}
                  className="segment-btn"
                  data-selected={athleteContext.dominantHand === 'left'}
                  disabled={isAnalyzing}
                  onClick={() => onChangeContext({ ...athleteContext, dominantHand: 'left' })}
                >
                  <span className="segment-btn-title">Left-handed</span>
                  <span className="segment-btn-sub">Right hand tosses</span>
                </button>
              </div>
            </div>

            {/* Original recording speed check (separate from replay playback speed) */}
            <div className="field-group">
              <span className="field-label">Original recording speed</span>
              <div
                className="speed-scale-control"
                role="radiogroup"
                aria-label="Original recording speed"
              >
                {(
                  [
                    { id: 'normal', label: 'Normal speed' },
                    { id: 'slow_motion', label: 'Already slowed' },
                    { id: 'unknown', label: 'Not sure' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    id={`btn-recording-speed-${opt.id}`}
                    type="button"
                    role="radio"
                    aria-checked={currentRecordingSpeed === opt.id}
                    className="speed-scale-btn"
                    data-selected={currentRecordingSpeed === opt.id}
                    disabled={isAnalyzing}
                    onClick={() =>
                      onChangeContext({
                        ...athleteContext,
                        recordingSpeed: opt.id,
                      })
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {currentRecordingSpeed !== 'normal' && (
                <p
                  id="setup-speed-warning"
                  style={{ margin: '4px 0 0', fontSize: 11.5, color: 'var(--status-warn)', lineHeight: 1.45 }}
                >
                  {currentRecordingSpeed === 'unknown'
                    ? 'Tap Normal speed if recorded in real time to unlock exact seconds—or keep Not sure for visual checkpoints and replay only.'
                    : 'Visual checkpoints and replay still work, while real-world millisecond numbers are withheld.'}
                </p>
              )}
            </div>

            {!isSecondarySetup && (
              <label className="blind-toggle-row" htmlFor="checkbox-blind-validation">
                <input
                  id="checkbox-blind-validation"
                  type="checkbox"
                  checked={Boolean(athleteContext.blindValidationMode)}
                  disabled={isAnalyzing}
                  onChange={(e) =>
                    onChangeContext({
                      ...athleteContext,
                      blindValidationMode: e.target.checked,
                    })
                  }
                />
                <div>
                  <div className="blind-toggle-title">
                    <EyeOff size={13} />
                    <span>Mark moments first (blind test)</span>
                  </div>
                  <div className="blind-toggle-sub">
                    Hide estimates until you mark both moments visually, then compare side by side.
                  </div>
                </div>
              </label>
            )}

            <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Framing check: {UNIFIED_FRAMING_INSTRUCTION}
            </p>

            {isAnalyzing && progress && (
              <div
                id="analysis-progress-card"
                className="progress-card"
                role="status"
                aria-live="polite"
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                    {batchStatusLabel
                      ? batchStatusLabel
                      : isConsistencySlot
                        ? `Reviewing ${activeSlotLabel.toLowerCase()} on your device`
                        : isServeB
                          ? 'Analyzing Serve B on your device'
                          : 'Analyzing on your device'}
                  </span>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--accent-lime)' }}>
                    {Math.round(progress.fraction * 100)}%
                  </span>
                </div>
                <div className="progress-bar-track">
                  <div
                    className="progress-bar-fill"
                    style={{ width: `${Math.max(4, Math.round(progress.fraction * 100))}%` }}
                  />
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {progress.message}
                </div>
                <button
                  id="btn-cancel-analysis"
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={onCancelAnalysis}
                >
                  <XCircle size={14} />
                  <span>{batchStatusLabel ? 'Cancel (keep completed serves)' : 'Cancel'}</span>
                </button>
              </div>
            )}

            {analysisError && !isAnalyzing && (
              <div id="analysis-error-alert" className="alert-box alert-box-error" role="alert">
                <AlertCircle size={16} />
                <div>
                  <strong style={{ display: 'block', marginBottom: 2 }}>
                    Analysis could not complete
                  </strong>
                  <span>{analysisError}</span>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                    If a phone video uses HEVC or runs low on memory, trim to a shorter window or
                    export as standard H.264 MP4 and try again.
                  </div>
                </div>
              </div>
            )}

            {!isAnalyzing &&
              (canOfferMultiServe && selectionMode === 'multi' ? (
                <button
                  id="btn-run-multi-analysis"
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', height: 46, fontSize: 14.5 }}
                  disabled={markedServes.length === 0}
                  onClick={() =>
                    onStartMultiServeAnalysis?.(
                      markedServes.map((s) => ({ startSec: s.startSec, endSec: s.endSec })),
                    )
                  }
                >
                  <span>
                    {markedServes.length === 0
                      ? 'Mark at least 1 serve above'
                      : markedServes.length === 1
                        ? 'Review 1 serve'
                        : `Review ${markedServes.length} serves`}
                  </span>
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  id="btn-run-analysis"
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', height: 46, fontSize: 14.5 }}
                  onClick={onStartAnalysis}
                >
                  <span>
                    {isConsistencySlot
                      ? `Analyze ${activeSlotLabel}`
                      : isServeB
                        ? 'Analyze Serve B & compare'
                        : 'Analyze serve'}
                  </span>
                  <ArrowRight size={16} />
                </button>
              ))}
          </div>
        </aside>
      </div>
    </main>
  );
}

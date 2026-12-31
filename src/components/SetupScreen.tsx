import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Pause,
  Play,
  Scissors,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AnalysisProgress,
  AthleteContext,
  TrimWindow,
  VideoMetadata,
} from '../types/analysis';

interface SetupScreenProps {
  video: VideoMetadata;
  trimWindow: TrimWindow;
  athleteContext: AthleteContext;
  isAnalyzing: boolean;
  progress: AnalysisProgress | null;
  analysisError: string | null;
  onChangeTrim: (next: TrimWindow) => void;
  onChangeContext: (next: AthleteContext) => void;
  onStartAnalysis: () => void;
  onCancelAnalysis: () => void;
  onRemoveVideo: () => void;
}

export function SetupScreen({
  video,
  trimWindow,
  athleteContext,
  isAnalyzing,
  progress,
  analysisError,
  onChangeTrim,
  onChangeContext,
  onStartAnalysis,
  onCancelAnalysis,
  onRemoveVideo,
}: SetupScreenProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [currentTime, setCurrentTime] = useState(trimWindow.startSec);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onTimeUpdate = () => {
      setCurrentTime(el.currentTime);
      if (el.currentTime >= trimWindow.endSec) {
        el.pause();
        el.currentTime = trimWindow.startSec;
        setIsPlaying(false);
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    return () => {
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
    };
  }, [trimWindow.startSec, trimWindow.endSec]);

  const seekPreview = (t: number) => {
    const el = videoRef.current;
    const clamped = Math.max(0, Math.min(video.durationSec, t));
    setCurrentTime(clamped);
    if (el) {
      el.currentTime = clamped;
    }
  };

  const togglePreviewPlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.currentTime < trimWindow.startSec || el.currentTime >= trimWindow.endSec - 0.05) {
        el.currentTime = trimWindow.startSec;
      }
      void el.play();
    } else {
      el.pause();
    }
  };

  const handleStartChange = (val: number) => {
    const maxStart = Math.max(0, trimWindow.endSec - 0.25);
    const nextStart = Math.min(val, maxStart);
    onChangeTrim({ startSec: nextStart, endSec: trimWindow.endSec });
    seekPreview(nextStart);
  };

  const handleEndChange = (val: number) => {
    const minEnd = Math.min(video.durationSec, trimWindow.startSec + 0.25);
    const nextEnd = Math.max(val, minEnd);
    onChangeTrim({ startSec: trimWindow.startSec, endSec: nextEnd });
    seekPreview(nextEnd);
  };

  const trimmedDuration = Math.max(0, trimWindow.endSec - trimWindow.startSec);
  const startPct = (trimWindow.startSec / video.durationSec) * 100;
  const widthPct = (trimmedDuration / video.durationSec) * 100;
  const playheadPct = (currentTime / video.durationSec) * 100;

  return (
    <main className="page-container">
      <div className="setup-grid">
        {/* Left: Video preview & frame-accurate trim */}
        <section className="panel" aria-labelledby="setup-preview-heading">
          <div className="panel-header">
            <div style={{ minWidth: 0 }}>
              <h1 id="setup-preview-heading" className="panel-title">
                Isolate One Tennis Serve
              </h1>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="badge mono">
                {video.width}×{video.height} · {video.orientation}
              </span>
              <button
                id="btn-remove-video"
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={isAnalyzing}
                onClick={onRemoveVideo}
                title="Remove video and release local browser memory"
              >
                <Trash2 size={14} />
                <span>Replace</span>
              </button>
            </div>
          </div>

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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  id="btn-setup-play"
                  type="button"
                  className="btn btn-sm"
                  onClick={togglePreviewPlay}
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  <span>{isPlaying ? 'Pause' : 'Play Segment'}</span>
                </button>
                <span className="mono" style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Playhead: <strong style={{ color: 'var(--text-primary)' }}>{currentTime.toFixed(2)}s</strong> /{' '}
                  {video.durationSec.toFixed(2)}s
                </span>
              </div>

              <span className="badge badge-lime mono">
                <Scissors size={11} />
                Selected: {trimmedDuration.toFixed(2)}s
              </span>
            </div>

            <div className="trim-track-wrap" aria-hidden="true">
              <div className="trim-track-bg" />
              <div
                className="trim-track-selection"
                style={{ left: `${startPct}%`, width: `${widthPct}%` }}
              />
              <div className="trim-track-playhead" style={{ left: `${playheadPct}%` }} />
            </div>

            <div className="trim-inputs-grid">
              <div className="trim-control-box">
                <div className="trim-control-header">
                  <span>Serve Start</span>
                  <span className="mono">{trimWindow.startSec.toFixed(2)}s</span>
                </div>
                <input
                  id="slider-trim-start"
                  className="range-slider"
                  type="range"
                  min={0}
                  max={video.durationSec}
                  step={0.02}
                  value={trimWindow.startSec}
                  disabled={isAnalyzing}
                  onChange={(e) => handleStartChange(parseFloat(e.target.value))}
                  aria-label="Trim start time in seconds"
                />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={isAnalyzing}
                  onClick={() => handleStartChange(currentTime)}
                >
                  Set Start to Playhead
                </button>
              </div>

              <div className="trim-control-box">
                <div className="trim-control-header">
                  <span>Serve End</span>
                  <span className="mono">{trimWindow.endSec.toFixed(2)}s</span>
                </div>
                <input
                  id="slider-trim-end"
                  className="range-slider"
                  type="range"
                  min={0}
                  max={video.durationSec}
                  step={0.02}
                  value={trimWindow.endSec}
                  disabled={isAnalyzing}
                  onChange={(e) => handleEndChange(parseFloat(e.target.value))}
                  aria-label="Trim end time in seconds"
                />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={isAnalyzing}
                  onClick={() => handleEndChange(currentTime)}
                >
                  Set End to Playhead
                </button>
              </div>
            </div>

            {trimmedDuration > 8 && (
              <div className="alert-box alert-box-warn">
                <AlertCircle size={15} />
                <span>
                  Your selection is {trimmedDuration.toFixed(1)}s long. Trimming to a single serve
                  (roughly 2–4 seconds from toss start through ball contact) increases temporal
                  precision and keeps analysis fast.
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Right: Athlete parameters & local analysis runner */}
        <aside className="panel" aria-labelledby="setup-params-heading">
          <div className="panel-header">
            <h2 id="setup-params-heading" className="panel-title">
              Serve Parameters
            </h2>
            <span className="badge mono">{(video.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
          </div>

          <div className="panel-body">
            <div className="field-group">
              <span className="field-label">1. Which hand holds the racket?</span>
              <div className="segmented-control" role="radiogroup" aria-label="Dominant racket hand">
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
                  <span className="segment-btn-title">Right-Handed</span>
                  <span className="segment-btn-sub">Tracks left tossing wrist</span>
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
                  <span className="segment-btn-title">Left-Handed</span>
                  <span className="segment-btn-sub">Tracks right tossing wrist</span>
                </button>
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">2. Movement</span>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--accent-lime-border)',
                  background: 'var(--accent-lime-dim)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Tennis Serve</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    Tossing wrist peak vs. leg extension onset
                  </div>
                </div>
                <span className="badge badge-lime">Milestone 1</span>
              </div>
              <p className="field-hint">
                Forehand, backhand, and other sports are intentionally disabled until serve tracking
                is validated on real player footage.
              </p>
            </div>

            <div className="field-group">
              <label htmlFor="input-athlete-note" className="field-label">
                3. Optional context note
              </label>
              <textarea
                id="input-athlete-note"
                className="textarea-input"
                placeholder='Example: "Serves are catching the tape" or "Working on loading my legs earlier"'
                value={athleteContext.userNote}
                disabled={isAnalyzing}
                onChange={(e) => onChangeContext({ ...athleteContext, userNote: e.target.value })}
              />
              <p className="field-hint">
                Stored locally in this session only. Milestone 1 will never invent coaching advice
                by echoing your note.
              </p>
            </div>

            {isAnalyzing && progress && (
              <div id="analysis-progress-card" className="progress-card" role="status" aria-live="polite">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>Running Local Pose Tracking</span>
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
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{progress.message}</div>
                <button
                  id="btn-cancel-analysis"
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={onCancelAnalysis}
                >
                  <XCircle size={14} />
                  <span>Cancel Analysis</span>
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
                </div>
              </div>
            )}

            {!isAnalyzing && (
              <button
                id="btn-run-analysis"
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', height: 44 }}
                onClick={onStartAnalysis}
              >
                <span>Analyze Serve Locally</span>
                <ArrowRight size={16} />
              </button>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Edit3,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  findOverlappingWindowIndex,
  MAX_MARKED_SERVES,
  MIN_MARKED_SERVE_WIDTH_SEC,
  proposeServeWindowAroundPlayhead,
  type MarkedServeWindow,
} from '../analysis/multiServeSelection';
import {
  captureLocalFrameThumbnail,
  sampleVideoFilmstrip,
  type FilmstripThumb,
} from '../video/frameExtractor';
import type { TrimWindow, VideoMetadata } from '../types/analysis';

interface MultiServeSelectorProps {
  video: VideoMetadata;
  serves: MarkedServeWindow[];
  disabled?: boolean;
  onChangeServes: (next: MarkedServeWindow[]) => void;
}

interface DraftWindowState {
  editingId: string | null;
  window: TrimWindow;
  overlapsIndex: number;
}

interface RemovedServeBackup {
  item: MarkedServeWindow;
  index: number;
}

export function MultiServeSelector({
  video,
  serves,
  disabled = false,
  onChangeServes,
}: MultiServeSelectorProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);

  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [filmstrip, setFilmstrip] = useState<FilmstripThumb[]>([]);
  const [samplingProgress, setSamplingProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [draft, setDraft] = useState<DraftWindowState | null>(null);
  const [removedBackup, setRemovedBackup] = useState<RemovedServeBackup | null>(null);

  const duration = Math.max(0.5, video.durationSec);

  // Sample a lightweight capped filmstrip (<= 10 frames) once per recording
  useEffect(() => {
    const controller = new AbortController();
    const targetCount = duration >= 20 ? 12 : duration >= 10 ? 10 : 8;
    setFilmstrip([]);
    setSamplingProgress({ done: 0, total: targetCount });

    void sampleVideoFilmstrip({
      objectUrl: video.objectUrl,
      durationSec: duration,
      count: targetCount,
      maxWidth: 144,
      signal: controller.signal,
      onProgress: (done, total, latest) => {
        if (controller.signal.aborted) return;
        setSamplingProgress({ done, total });
        setFilmstrip((prev) => [...prev, latest]);
      },
    }).finally(() => {
      if (!controller.signal.aborted) {
        setSamplingProgress(null);
      }
    });

    return () => {
      controller.abort();
    };
  }, [video.objectUrl, duration]);

  // Keep playhead synced and loop immediately inside draft window when previewing a proposed serve
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    let rafId = 0;
    const tick = () => {
      if (!el.paused) {
        if (draft && el.currentTime >= draft.window.endSec - 0.02) {
          el.currentTime = draft.window.startSec;
          setPlayheadSec(draft.window.startSec);
        } else if (!draft && el.currentTime >= duration - 0.02) {
          el.pause();
          setIsPlaying(false);
          setPlayheadSec(duration);
          return;
        } else {
          setPlayheadSec(el.currentTime);
        }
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
      setPlayheadSec(el.currentTime);
    };
    const onSeeked = () => {
      setPlayheadSec(el.currentTime);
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
  }, [draft, duration]);

  const seekTo = (t: number, autoPlay = false) => {
    const clamped = Math.max(0, Math.min(duration, t));
    setPlayheadSec(clamped);
    const el = videoRef.current;
    if (el) {
      el.currentTime = clamped;
      if (autoPlay) {
        const p = el.play();
        if (p && typeof p.catch === 'function') void p.catch(() => {});
      } else {
        el.pause();
      }
    }
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      if (draft) {
        if (el.currentTime < draft.window.startSec || el.currentTime >= draft.window.endSec - 0.03) {
          el.currentTime = draft.window.startSec;
        }
      } else if (el.currentTime >= duration - 0.05) {
        el.currentTime = 0;
      }
      const p = el.play();
      if (p && typeof p.catch === 'function') void p.catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleStripPointer = (clientX: number) => {
    const track = stripRef.current;
    if (!track || disabled) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    seekTo(Number((ratio * duration).toFixed(2)), false);
  };

  const handleMarkThisServe = () => {
    if (disabled || serves.length >= MAX_MARKED_SERVES) return;
    const { window: proposed, overlapsExistingIndex } = proposeServeWindowAroundPlayhead({
      anchorSec: playheadSec,
      durationSec: duration,
      existing: serves,
    });
    setDraft({
      editingId: null,
      window: proposed,
      overlapsIndex: overlapsExistingIndex,
    });
    // Immediate looping preview of the proposed serve
    seekTo(proposed.startSec, true);
  };

  const updateDraftBounds = (nextStart: number, nextEnd: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const startSec = Number(
        Math.max(0, Math.min(nextStart, duration - MIN_MARKED_SERVE_WIDTH_SEC)).toFixed(2),
      );
      const endSec = Number(
        Math.max(startSec + MIN_MARKED_SERVE_WIDTH_SEC, Math.min(duration, nextEnd)).toFixed(2),
      );
      const nextWin: TrimWindow = { startSec, endSec };
      const overlapsIndex = findOverlappingWindowIndex(nextWin, serves, prev.editingId);
      return { ...prev, window: nextWin, overlapsIndex };
    });
  };

  const handleConfirmDraft = () => {
    if (!draft || draft.overlapsIndex >= 0) return;
    const id = draft.editingId ?? `serve-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const midSec = (draft.window.startSec + draft.window.endSec) / 2;

    // Pick closest existing filmstrip thumb immediately, then upgrade asynchronously with exact midpoint capture
    const fallbackThumb =
      filmstrip.length > 0
        ? filmstrip.reduce((best, cur) =>
            Math.abs(cur.timestampSec - midSec) < Math.abs(best.timestampSec - midSec) ? cur : best,
          ).dataUrl
        : null;

    const newItem: MarkedServeWindow = {
      id,
      startSec: draft.window.startSec,
      endSec: draft.window.endSec,
      thumbnailDataUrl: fallbackThumb,
    };

    const nextList = draft.editingId
      ? serves.map((s) => (s.id === draft.editingId ? newItem : s))
      : [...serves, newItem].slice(0, MAX_MARKED_SERVES);

    // Keep chronological order so Serve 1, 2, 3 match the session timeline naturally
    nextList.sort((a, b) => a.startSec - b.startSec);
    onChangeServes(nextList);
    setDraft(null);
    setRemovedBackup(null);
    videoRef.current?.pause();

    void captureLocalFrameThumbnail(video.objectUrl, midSec, 200).then((exactThumb) => {
      if (!exactThumb) return;
      onChangeServes(
        nextList.map((s) => (s.id === id ? { ...s, thumbnailDataUrl: exactThumb } : s)),
      );
    });
  };

  const handleEditServe = (item: MarkedServeWindow) => {
    if (disabled) return;
    setDraft({
      editingId: item.id,
      window: { startSec: item.startSec, endSec: item.endSec },
      overlapsIndex: -1,
    });
    seekTo(item.startSec, true);
  };

  const handleRemoveServe = (index: number) => {
    if (disabled) return;
    const target = serves[index];
    if (!target) return;
    setRemovedBackup({ item: target, index });
    onChangeServes(serves.filter((_, i) => i !== index));
    if (draft?.editingId === target.id) {
      setDraft(null);
    }
  };

  const handleUndoRemove = () => {
    if (!removedBackup || serves.length >= MAX_MARKED_SERVES) return;
    const restored = [...serves];
    restored.splice(Math.min(removedBackup.index, restored.length), 0, removedBackup.item);
    restored.sort((a, b) => a.startSec - b.startSec);
    onChangeServes(restored);
    setRemovedBackup(null);
  };

  const playheadPct = Math.max(0, Math.min(100, (playheadSec / duration) * 100));

  return (
    <div id="multi-serve-selector" className="multi-serve-selector">
      {/* Main video preview */}
      <div className="setup-video-wrap">
        <video
          ref={videoRef}
          id="multi-serve-preview-video"
          src={video.objectUrl}
          playsInline
          muted
          preload="auto"
          onClick={togglePlay}
        />
        <span className="multi-serve-time-pill mono">
          {playheadSec.toFixed(2)}s / {duration.toFixed(2)}s
        </span>
      </div>

      {/* Compact frame filmstrip with shaded confirmed serves + playhead */}
      <div className="multi-filmstrip-section">
        <div className="multi-filmstrip-header">
          <span className="field-label" style={{ margin: 0 }}>
            Tap or scrub to a serve, then press Mark this serve
          </span>
          {samplingProgress && (
            <span id="multi-filmstrip-progress" className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Sampling frames {samplingProgress.done}/{samplingProgress.total}…
            </span>
          )}
        </div>

        <div
          ref={stripRef}
          id="multi-serve-filmstrip"
          className="multi-filmstrip-track"
          role="slider"
          aria-label="Session timeline playhead"
          aria-valuemin={0}
          aria-valuemax={Number(duration.toFixed(2))}
          aria-valuenow={Number(playheadSec.toFixed(2))}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            handleStripPointer(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) handleStripPointer(e.clientX);
          }}
        >
          <div className="multi-filmstrip-thumbs" aria-hidden="true">
            {filmstrip.length > 0 ? (
              filmstrip.map((frame, i) => (
                <img
                  key={`${frame.timestampSec}-${i}`}
                  src={frame.dataUrl}
                  alt=""
                  className="multi-filmstrip-thumb-img"
                />
              ))
            ) : (
              <div className="multi-filmstrip-placeholder" />
            )}
          </div>

          {/* Shaded confirmed serves with numbered badges */}
          {serves.map((s, idx) => {
            const leftPct = (s.startSec / duration) * 100;
            const widthPct = Math.max(2, ((s.endSec - s.startSec) / duration) * 100);
            const isEditing = draft?.editingId === s.id;
            return (
              <div
                key={s.id}
                className={`multi-confirmed-window ${isEditing ? 'is-editing' : ''}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                title={`Serve ${idx + 1}: ${s.startSec.toFixed(2)}s – ${s.endSec.toFixed(2)}s`}
              >
                <span className="multi-window-num">{idx + 1}</span>
              </div>
            );
          })}

          {/* Proposed / editing draft window */}
          {draft && (
            <div
              className={`multi-draft-window ${draft.overlapsIndex >= 0 ? 'has-overlap' : ''}`}
              style={{
                left: `${(draft.window.startSec / duration) * 100}%`,
                width: `${Math.max(2, ((draft.window.endSec - draft.window.startSec) / duration) * 100)}%`,
              }}
            />
          )}

          {/* Crisp vertical playhead */}
          <div className="multi-filmstrip-playhead" style={{ left: `${playheadPct}%` }} />
        </div>

        {/* Play / Mark controls */}
        <div className="multi-transport-row">
          <button
            id="btn-multi-play"
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={togglePlay}
            disabled={disabled}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            <span>{isPlaying ? 'Pause' : draft ? 'Loop proposed serve' : 'Play session'}</span>
          </button>

          {!draft && serves.length < MAX_MARKED_SERVES && (
            <button
              id="btn-mark-serve-moment"
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleMarkThisServe}
              disabled={disabled}
            >
              <Flag size={14} />
              <span>Mark this serve ({serves.length + 1} of {MAX_MARKED_SERVES})</span>
            </button>
          )}
        </div>
      </div>

      {/* Proposed / editing serve confirmation bar */}
      {draft && (
        <div id="multi-draft-editor" className="multi-draft-card">
          <div className="multi-draft-header">
            <strong style={{ fontSize: 13 }}>
              {draft.editingId ? 'Adjust serve window' : `Proposed Serve ${serves.length + 1}`}
            </strong>
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-lime)' }}>
              {draft.window.startSec.toFixed(2)}s – {draft.window.endSec.toFixed(2)}s (
              {(draft.window.endSec - draft.window.startSec).toFixed(2)}s)
            </span>
          </div>

          <div className="multi-draft-sliders">
            <label className="multi-slider-label">
              <span>Start ({draft.window.startSec.toFixed(2)}s)</span>
              <input
                id="draft-trim-start"
                type="range"
                min={0}
                max={Math.max(0, Number((draft.window.endSec - MIN_MARKED_SERVE_WIDTH_SEC).toFixed(2)))}
                step={0.05}
                value={draft.window.startSec}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  updateDraftBounds(val, draft.window.endSec);
                  seekTo(val, false);
                }}
              />
            </label>
            <label className="multi-slider-label">
              <span>End ({draft.window.endSec.toFixed(2)}s)</span>
              <input
                id="draft-trim-end"
                type="range"
                min={Number((draft.window.startSec + MIN_MARKED_SERVE_WIDTH_SEC).toFixed(2))}
                max={Number(duration.toFixed(2))}
                step={0.05}
                value={draft.window.endSec}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  updateDraftBounds(draft.window.startSec, val);
                  seekTo(val, false);
                }}
              />
            </label>
          </div>

          {draft.overlapsIndex >= 0 && (
            <div id="multi-draft-overlap-warning" className="multi-overlap-warn" role="alert">
              <AlertCircle size={14} />
              <span>
                This window overlaps Serve {draft.overlapsIndex + 1}. Slide Start or End to pick a
                different serve.
              </span>
            </div>
          )}

          <div className="multi-draft-actions">
            <button
              id="btn-confirm-marked-serve"
              type="button"
              className="btn btn-sm btn-primary"
              disabled={disabled || draft.overlapsIndex >= 0}
              onClick={handleConfirmDraft}
            >
              <Check size={14} />
              <span>{draft.editingId ? 'Save changes' : `Confirm Serve ${serves.length + 1}`}</span>
            </button>
            <button
              id="btn-replay-draft-serve"
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => seekTo(draft.window.startSec, true)}
            >
              <RotateCcw size={13} />
              <span>Replay window</span>
            </button>
            <button
              id="btn-cancel-draft-serve"
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setDraft(null);
                videoRef.current?.pause();
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Undo remove banner */}
      {removedBackup && (
        <div id="multi-undo-remove-bar" className="multi-undo-bar">
          <span>Removed serve ({removedBackup.item.startSec.toFixed(2)}s–{removedBackup.item.endSec.toFixed(2)}s).</span>
          <button
            id="btn-undo-remove-serve"
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={handleUndoRemove}
          >
            <Undo2 size={13} />
            <span>Undo</span>
          </button>
        </div>
      )}

      {/* Confirmed serve chips (1–3) with representative thumbnails */}
      <div className="multi-confirmed-grid" aria-label="Selected serves">
        {[0, 1, 2].map((slotIdx) => {
          const item = serves[slotIdx];
          if (!item) {
            return (
              <div key={slotIdx} className="multi-serve-slot is-empty">
                <span className="multi-slot-badge">{slotIdx + 1}</span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {slotIdx === 0 ? 'Mark Serve 1 above' : `Optional Serve ${slotIdx + 1}`}
                </span>
              </div>
            );
          }
          return (
            <div key={item.id} id={`marked-serve-card-${slotIdx + 1}`} className="multi-serve-slot">
              <div className="multi-slot-thumb-wrap">
                {item.thumbnailDataUrl ? (
                  <img
                    src={item.thumbnailDataUrl}
                    alt={`Serve ${slotIdx + 1} preview`}
                    className="multi-slot-thumb"
                  />
                ) : (
                  <div className="multi-slot-thumb-placeholder" />
                )}
                <span className="multi-slot-badge is-filled">{slotIdx + 1}</span>
              </div>
              <div className="multi-slot-meta">
                <strong style={{ fontSize: 12.5 }}>Serve {slotIdx + 1}</strong>
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {item.startSec.toFixed(2)}s – {item.endSec.toFixed(2)}s
                </span>
                <div className="multi-slot-actions">
                  <button
                    id={`btn-edit-marked-serve-${slotIdx + 1}`}
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                    disabled={disabled}
                    onClick={() => handleEditServe(item)}
                  >
                    <Edit3 size={11} />
                    <span>Move</span>
                  </button>
                  <button
                    id={`btn-remove-marked-serve-${slotIdx + 1}`}
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ height: 24, padding: '0 6px', fontSize: 11, color: 'var(--status-danger)' }}
                    disabled={disabled}
                    onClick={() => handleRemoveServe(slotIdx)}
                  >
                    <Trash2 size={11} />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

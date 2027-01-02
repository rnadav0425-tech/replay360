import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  Film,
  ListFilter,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  resolveRallyForehandSelection,
  toggleRallyForehandSelection,
} from '../analysis/rallyForehandBridge';
import {
  addRallyMark,
  buildRallyFilterOptions,
  clampRallyTimestamp,
  computeRallyReplayWindow,
  filterRallyMarks,
  findNearbyRallyMark,
  moveRallyMarkTime,
  removeRallyMark,
  sortRallyMarks,
  updateRallyMarkLabel,
} from '../analysis/rallyTimeline';
import {
  formatRallyTimestamp,
  getShotDefinitionById,
  RALLY_QUICK_SHOTS,
} from '../data/shotLibrary';
import type { RallySession, RallyShotMark, TennisShotDefinition } from '../types/rally';
import { AllShotsPanel } from './AllShotsPanel';

interface RallyReviewScreenProps {
  session: RallySession;
  onUpdateMarks: (marks: RallyShotMark[]) => void;
  onUpdateSessionState?: (
    patch: Partial<
      Pick<RallySession, 'activeFilterId' | 'savedTimeSec' | 'selectedForehandIds' | 'lastShotId'>
    >,
  ) => void;
  onStartForehandCompare?: (
    markA: RallyShotMark,
    markB: RallyShotMark,
    snapshot: {
      savedTimeSec: number;
      activeFilterId: string;
      selectedForehandIds: string[];
    },
  ) => void;
  onReplaceVideo: (file: File) => void;
  onBackToStart: () => void;
}

const SPEED_OPTIONS = [0.25, 0.5, 1] as const;

interface ActiveReplayState {
  markId: string;
  startSec: number;
  endSec: number;
  /** True when stepping automatically through a filtered sequence */
  sequenceMode: boolean;
}

function captureCompactVideoStill(v: HTMLVideoElement | null): string | null {
  if (!v || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
    return null;
  }
  try {
    const cw = 160;
    const ch = Math.max(72, Math.round((v.videoHeight / v.videoWidth) * cw));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, cw, ch);
    return canvas.toDataURL('image/jpeg', 0.65);
  } catch {
    return null;
  }
}

export function RallyReviewScreen({
  session,
  onUpdateMarks,
  onUpdateSessionState,
  onStartForehandCompare,
  onReplaceVideo,
  onBackToStart,
}: RallyReviewScreenProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const wasPlayingBeforeMarkRef = useRef(false);
  const pendingThumbRef = useRef<string | null>(null);

  const durationSec = Math.max(0.2, session.video.durationSec);
  const initialSavedSec = clampRallyTimestamp(session.savedTimeSec ?? 0, durationSec);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(initialSavedSec);

  // Pending new-shot mark flow: pauses immediately and locks the exact tapped timestamp
  const [pendingMarkSec, setPendingMarkSec] = useState<number | null>(null);
  const [pendingDuplicate, setPendingDuplicate] = useState<RallyShotMark | null>(null);
  const [morePickerOpen, setMorePickerOpen] = useState(false);

  // Editing an existing mark (change label or move time)
  const [editingMarkId, setEditingMarkId] = useState<string | null>(null);
  const [editingMoreOpen, setEditingMoreOpen] = useState(false);

  // Dynamic filtering, 3+ forehand selection & bounded replay
  const [activeFilterId, setActiveFilterId] = useState<string>(session.activeFilterId ?? 'all');
  const [selectedForehandIds, setSelectedForehandIds] = useState<string[]>(
    session.selectedForehandIds ?? [],
  );
  const [lastShotId, setLastShotId] = useState<string | null>(session.lastShotId ?? null);
  const [activeReplay, setActiveReplay] = useState<ActiveReplayState | null>(null);
  const [replayNotice, setReplayNotice] = useState<string | null>(null);

  const orderedMarks = useMemo(() => sortRallyMarks(session.marks), [session.marks]);
  const filterOptions = useMemo(() => buildRallyFilterOptions(orderedMarks), [orderedMarks]);

  // Reset activeFilterId safely if user deletes all shots of that type
  const effectiveFilterId = useMemo(() => {
    if (activeFilterId === 'all') return 'all';
    return filterOptions.some((f) => f.id === activeFilterId) ? activeFilterId : 'all';
  }, [activeFilterId, filterOptions]);

  const visibleMarks = useMemo(
    () => filterRallyMarks(orderedMarks, effectiveFilterId),
    [orderedMarks, effectiveFilterId],
  );

  // Live eligibility for Rally -> Guided Forehand comparison (canonical 'forehand' only)
  const forehandSelection = useMemo(
    () => resolveRallyForehandSelection(orderedMarks, selectedForehandIds),
    [orderedMarks, selectedForehandIds],
  );

  // Restore saved paused position & filter cleanly whenever the rally session initializes or video is replaced
  useEffect(() => {
    const restoreSec = clampRallyTimestamp(session.savedTimeSec ?? 0, Math.max(0.2, session.video.durationSec));
    setIsPlaying(false);
    setCurrentTimeSec(restoreSec);
    setPendingMarkSec(null);
    setPendingDuplicate(null);
    setMorePickerOpen(false);
    setEditingMarkId(null);
    setEditingMoreOpen(false);
    setActiveFilterId(session.activeFilterId ?? 'all');
    setSelectedForehandIds(session.selectedForehandIds ?? []);
    setLastShotId(session.lastShotId ?? null);
    setActiveReplay(null);
    setReplayNotice(null);
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.currentTime = restoreSec;
      } catch {
        // ignore jsdom
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, session.video.objectUrl]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = playbackRate;
  }, [playbackRate]);

  // Pause automatically if tab is backgrounded
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const startMarkReplay = useCallback(
    (mark: RallyShotMark, sequenceMode: boolean) => {
      const v = videoRef.current;
      const win = computeRallyReplayWindow(mark.timestampSec, durationSec, 1.0, 1.0);
      setPendingMarkSec(null);
      setPendingDuplicate(null);
      setMorePickerOpen(false);
      setEditingMarkId(null);
      setEditingMoreOpen(false);
      setReplayNotice(null);
      setActiveReplay({
        markId: mark.id,
        startSec: win.startSec,
        endSec: win.endSec,
        sequenceMode,
      });
      setCurrentTimeSec(win.startSec);

      if (v) {
        try {
          v.currentTime = win.startSec;
          v.playbackRate = playbackRate;
        } catch {
          // ignore jsdom
        }
        const p = v.play();
        if (p && typeof p.catch === 'function') {
          void p.catch(() => {
            setIsPlaying(false);
            setReplayNotice('Tap Play to watch this shot, or use Prev / Next shot.');
          });
        }
      }
    },
    [durationSec, playbackRate],
  );

  // Enforce bounded replay window [t-1s, t+1s] and auto-advance during filtered sequence playback
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const handleTimeUpdate = () => {
      const t = Number.isFinite(v.currentTime) ? v.currentTime : 0;
      setCurrentTimeSec(t);

      if (activeReplay && t >= activeReplay.endSec - 0.02) {
        if (activeReplay.sequenceMode) {
          const idx = visibleMarks.findIndex((m) => m.id === activeReplay.markId);
          if (idx >= 0 && idx + 1 < visibleMarks.length) {
            const nextMark = visibleMarks[idx + 1];
            startMarkReplay(nextMark, true);
            return;
          }
        }
        v.pause();
        setIsPlaying(false);
        setActiveReplay((prev) => (prev ? { ...prev, sequenceMode: false } : null));
      }
    };

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => {
      setIsPlaying(false);
      if (Number.isFinite(v.currentTime)) setCurrentTimeSec(v.currentTime);
    };
    const handleEnded = () => {
      setIsPlaying(false);
      if (activeReplay?.sequenceMode) {
        const idx = visibleMarks.findIndex((m) => m.id === activeReplay.markId);
        if (idx >= 0 && idx + 1 < visibleMarks.length) {
          startMarkReplay(visibleMarks[idx + 1], true);
          return;
        }
      }
      setActiveReplay((prev) => (prev ? { ...prev, sequenceMode: false } : null));
    };

    v.addEventListener('timeupdate', handleTimeUpdate);
    v.addEventListener('play', handlePlay);
    v.addEventListener('pause', handlePause);
    v.addEventListener('ended', handleEnded);
    return () => {
      v.removeEventListener('timeupdate', handleTimeUpdate);
      v.removeEventListener('play', handlePlay);
      v.removeEventListener('pause', handlePause);
      v.removeEventListener('ended', handleEnded);
    };
  }, [activeReplay, visibleMarks, startMarkReplay]);

  const seekTo = useCallback(
    (targetSec: number, clearReplay = true) => {
      const clamped = clampRallyTimestamp(targetSec, durationSec);
      setCurrentTimeSec(clamped);
      if (clearReplay) {
        setActiveReplay(null);
        setReplayNotice(null);
      }
      const v = videoRef.current;
      if (v) {
        if (!v.paused) v.pause();
        try {
          v.currentTime = clamped;
        } catch {
          // ignore jsdom
        }
      }
    },
    [durationSec],
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    setReplayNotice(null);
    if (v.paused) {
      if (activeReplay && v.currentTime >= activeReplay.endSec - 0.03) {
        try {
          v.currentTime = activeReplay.startSec;
        } catch {
          // ignore jsdom
        }
      } else if (!activeReplay && v.currentTime >= durationSec - 0.05) {
        try {
          v.currentTime = 0;
        } catch {
          // ignore jsdom
        }
      }
      v.playbackRate = playbackRate;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => setIsPlaying(false));
      }
    } else {
      v.pause();
    }
  }, [activeReplay, durationSec, playbackRate]);

  const stepSmallFrame = useCallback(
    (dir: -1 | 1) => {
      const v = videoRef.current;
      const base = v && Number.isFinite(v.currentTime) ? v.currentTime : currentTimeSec;
      seekTo(base + dir * (1 / 30), true);
    },
    [currentTimeSec, seekTo],
  );

  // Tap "Mark shot": pause immediately & lock exact tapped timestamp
  const handleStartMarkShot = () => {
    const v = videoRef.current;
    const wasPlaying = Boolean(v && !v.paused);
    wasPlayingBeforeMarkRef.current = wasPlaying;
    const tappedSec = clampRallyTimestamp(
      v && Number.isFinite(v.currentTime) && (wasPlaying || v.readyState >= 2)
        ? v.currentTime
        : currentTimeSec,
      durationSec,
    );
    if (v && !v.paused) v.pause();
    pendingThumbRef.current = captureCompactVideoStill(v);
    setIsPlaying(false);
    setActiveReplay(null);
    setReplayNotice(null);
    setEditingMarkId(null);
    setEditingMoreOpen(false);
    setMorePickerOpen(false);
    setCurrentTimeSec(tappedSec);
    setPendingMarkSec(tappedSec);
    setPendingDuplicate(findNearbyRallyMark(orderedMarks, tappedSec));
  };

  const finishPendingAndMaybeResume = () => {
    pendingThumbRef.current = null;
    setPendingMarkSec(null);
    setPendingDuplicate(null);
    setMorePickerOpen(false);
    const v = videoRef.current;
    if (wasPlayingBeforeMarkRef.current && v) {
      wasPlayingBeforeMarkRef.current = false;
      v.playbackRate = playbackRate;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => setIsPlaying(false));
      }
    }
  };

  const handleSaveMarkWithShot = (shotId: string, forceAddNearDuplicate = false) => {
    if (pendingMarkSec === null) return;
    setLastShotId(shotId);
    onUpdateSessionState?.({ lastShotId: shotId });

    if (pendingDuplicate && !forceAddNearDuplicate) {
      // Update existing nearby mark cleanly instead of creating an accidental double-tap duplicate
      const next = updateRallyMarkLabel(orderedMarks, pendingDuplicate.id, shotId);
      onUpdateMarks(next);
      finishPendingAndMaybeResume();
      return;
    }

    const res = addRallyMark(orderedMarks, {
      timestampSec: pendingMarkSec,
      shotId,
      durationSec,
      allowNearDuplicate: forceAddNearDuplicate,
      thumbnailDataUrl: pendingThumbRef.current,
    });
    if (res.duplicateOf) {
      setPendingDuplicate(res.duplicateOf);
      return;
    }
    onUpdateMarks(res.marks);
    finishPendingAndMaybeResume();
  };

  const handleCancelPendingMark = () => {
    wasPlayingBeforeMarkRef.current = false;
    pendingThumbRef.current = null;
    setPendingMarkSec(null);
    setPendingDuplicate(null);
    setMorePickerOpen(false);
  };

  const handleReturnToNormalPlayback = () => {
    setActiveReplay(null);
    setReplayNotice(null);
  };

  const handleStepVisibleShot = (dir: -1 | 1) => {
    if (visibleMarks.length === 0) return;
    const currentIdx = activeReplay
      ? visibleMarks.findIndex((m) => m.id === activeReplay.markId)
      : -1;
    let nextIdx: number;
    if (currentIdx === -1) {
      nextIdx = dir === 1 ? 0 : visibleMarks.length - 1;
    } else {
      nextIdx = Math.max(0, Math.min(visibleMarks.length - 1, currentIdx + dir));
    }
    startMarkReplay(visibleMarks[nextIdx], false);
  };

  const handleWatchFilteredInOrder = () => {
    if (visibleMarks.length === 0) return;
    startMarkReplay(visibleMarks[0], true);
  };

  const handleReplaceFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onReplaceVideo(file);
  };

  const handleToggleForehandPick = (markId: string) => {
    const nextIds = toggleRallyForehandSelection(
      forehandSelection.selectedIds,
      markId,
      forehandSelection.eligible,
    );
    setSelectedForehandIds(nextIds);
    onUpdateSessionState?.({ selectedForehandIds: nextIds });
  };

  const handleLaunchForehandCompare = () => {
    if (!onStartForehandCompare || !forehandSelection.canCompare || !forehandSelection.selectedPair) {
      return;
    }
    const v = videoRef.current;
    if (v && !v.paused) v.pause();
    setIsPlaying(false);
    setActiveReplay(null);
    const savedSec = clampRallyTimestamp(
      v && Number.isFinite(v.currentTime) && v.readyState >= 2 ? v.currentTime : currentTimeSec,
      durationSec,
    );
    const [markA, markB] = forehandSelection.selectedPair;
    onStartForehandCompare(markA, markB, {
      savedTimeSec: savedSec,
      activeFilterId: effectiveFilterId,
      selectedForehandIds: forehandSelection.selectedIds,
    });
  };

  // If the player opened Rally from the homepage "All shots" panel with a specific shot (e.g., Backhand slice),
  // keep it one tap away at the front of the quick bar!
  const preferredShotDef = useMemo(() => {
    if (!session.preferredShotId) return null;
    if (RALLY_QUICK_SHOTS.some((s) => s.id === session.preferredShotId)) return null;
    return getShotDefinitionById(session.preferredShotId);
  }, [session.preferredShotId]);

  // One-tap reuse of the player's last chosen label (strictly labeled as last choice, never a prediction)
  const lastShotDef = useMemo(() => {
    if (!lastShotId) return null;
    if (preferredShotDef && lastShotId === preferredShotDef.id) return null;
    return getShotDefinitionById(lastShotId);
  }, [lastShotId, preferredShotDef]);

  const activeReplayIdx = activeReplay
    ? visibleMarks.findIndex((m) => m.id === activeReplay.markId)
    : -1;
  const activeFilterObj = filterOptions.find((f) => f.id === effectiveFilterId) ?? null;
  const isPortrait = session.video.orientation === 'portrait';

  return (
    <main className="page-container rally-review-page">
      {/* Compact Header */}
      <div className="forehand-compact-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="section-label" style={{ margin: 0 }}>
              Rally review
            </span>
            {orderedMarks.length > 0 && (
              <span className="badge badge-lime">
                {orderedMarks.length} {orderedMarks.length === 1 ? 'shot' : 'shots'} marked
              </span>
            )}
            {activeReplay && (
              <span className="badge badge-ok">
                Replaying {formatRallyTimestamp(activeReplay.startSec)}–
                {formatRallyTimestamp(activeReplay.endSec)}
              </span>
            )}
          </div>
          <h1 id="rally-main-headline" className="forehand-headline">
            {orderedMarks.length === 0
              ? 'Play your rally and tap Mark shot as you swing.'
              : effectiveFilterId === 'all'
                ? 'Tap any shot below to replay it.'
                : `Showing ${visibleMarks.length} ${activeFilterObj?.label ?? 'filtered'} ${visibleMarks.length === 1 ? 'shot' : 'shots'}.`}
          </h1>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            id="btn-rally-replace-video"
            type="button"
            className="btn btn-sm"
            onClick={() => replaceInputRef.current?.click()}
          >
            <Upload size={14} />
            <span>Replace video</span>
          </button>
          <button
            id="btn-rally-back-start"
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onBackToStart}
          >
            <Film size={14} />
            <span>All modes</span>
          </button>
          <input
            ref={replaceInputRef}
            id="input-rally-replace-file"
            type="file"
            accept="video/*,.mp4,.mov,.webm,.m4v"
            style={{ display: 'none' }}
            onChange={handleReplaceFileChange}
          />
        </div>
      </div>

      {/* Main layout: Video + Timeline + Fast Marking on left/top, My Shots & Filtered Replay alongside/below */}
      <div className="rally-workspace-grid">
        <div className="rally-video-col">
          {/* Large Clean Player (never covered by shot menus!) */}
          <div
            id="rally-video-stage"
            className={`forehand-stage${isPortrait ? ' forehand-stage-portrait' : ''}`}
          >
            <video
              ref={videoRef}
              id="rally-video"
              src={session.video.objectUrl}
              playsInline
              muted
              preload="auto"
              className="forehand-stage-video"
              onLoadedMetadata={() => {
                if (videoRef.current && initialSavedSec > 0) {
                  try {
                    videoRef.current.pause();
                    videoRef.current.currentTime = initialSavedSec;
                  } catch {
                    // ignore jsdom
                  }
                }
              }}
            />
            <div className="forehand-hud-chip mono">
              {formatRallyTimestamp(currentTimeSec, true)} / {formatRallyTimestamp(durationSec)} ·{' '}
              {playbackRate}×
            </div>
          </div>

          {/* Full-Video Timeline + Markers + Primary "Mark shot" Action */}
          <section className="panel forehand-controls-bar" aria-label="Rally timeline and controls">
            <div className="rally-timeline-wrap">
              <input
                id="rally-scrubber"
                type="range"
                aria-label="Scrub rally video"
                min={0}
                max={durationSec}
                step={0.02}
                value={Math.max(0, Math.min(durationSec, currentTimeSec))}
                onChange={(e) => seekTo(Number(e.target.value), true)}
                className="forehand-scrubber"
              />
              {orderedMarks.length > 0 && (
                <div className="rally-timeline-markers" aria-label="Marked shots on timeline">
                  {orderedMarks.map((mark) => {
                    const pct = Math.max(1.5, Math.min(98.5, (mark.timestampSec / durationSec) * 100));
                    const isHighlighted = activeReplay?.markId === mark.id;
                    const isFilteredOut =
                      effectiveFilterId !== 'all' && mark.shotId !== effectiveFilterId;
                    return (
                      <button
                        key={mark.id}
                        type="button"
                        className="rally-timeline-dot"
                        data-active={isHighlighted}
                        data-dimmed={isFilteredOut}
                        style={{ left: `${pct}%` }}
                        title={`${formatRallyTimestamp(mark.timestampSec)} ${mark.shotLabel}`}
                        aria-label={`Jump to ${mark.shotLabel} at ${formatRallyTimestamp(mark.timestampSec)}`}
                        onClick={() => startMarkReplay(mark, false)}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rally-primary-controls-row">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  id="btn-rally-mark-shot"
                  type="button"
                  className="btn btn-primary"
                  onClick={handleStartMarkShot}
                >
                  <Plus size={16} />
                  <span>Mark shot</span>
                </button>

                <button
                  id="btn-rally-play"
                  type="button"
                  className="btn btn-sm"
                  onClick={togglePlay}
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>

                <div style={{ display: 'inline-flex', gap: 6, flexShrink: 0 }}>
                  <button
                    id="btn-rally-prev-frame"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => stepSmallFrame(-1)}
                    aria-label="Step backward"
                  >
                    <ChevronLeft size={14} />
                    <span>Prev</span>
                  </button>

                  <button
                    id="btn-rally-next-frame"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => stepSmallFrame(1)}
                    aria-label="Step forward"
                  >
                    <span>Next</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                {SPEED_OPTIONS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    className="speed-pill"
                    data-active={playbackRate === rate}
                    onClick={() => setPlaybackRate(rate)}
                  >
                    {rate}×
                  </button>
                ))}
                {activeReplay && (
                  <button
                    id="btn-rally-normal-playback"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={handleReturnToNormalPlayback}
                  >
                    <RotateCcw size={13} />
                    <span>Normal playback</span>
                  </button>
                )}
              </div>
            </div>

            {replayNotice && (
              <p className="finding-sub" style={{ margin: 0, fontSize: 12.5 }}>
                {replayNotice}
              </p>
            )}
          </section>

          {/* Fast Inline Shot-Label Picker (NEVER covers the video!) */}
          {pendingMarkSec !== null && (
            <section
              id="rally-quick-label-picker"
              className="panel rally-quick-picker"
              aria-label="Choose label for marked shot"
            >
              <div className="finding-card-top" style={{ gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="badge badge-lime mono">
                    {formatRallyTimestamp(pendingMarkSec, true)}
                  </span>
                  <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                    {pendingDuplicate
                      ? `Update ${pendingDuplicate.shotLabel} at ${formatRallyTimestamp(pendingDuplicate.timestampSec)}?`
                      : 'Which shot did you hit?'}
                  </span>
                </div>
                <button
                  id="btn-rally-cancel-mark"
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={handleCancelPendingMark}
                >
                  <X size={14} />
                  <span>Cancel</span>
                </button>
              </div>

              {pendingDuplicate && (
                <div className="alert-box alert-box-info" style={{ padding: '8px 10px', fontSize: 12.5 }}>
                  <AlertCircle size={14} style={{ flexShrink: 0 }} />
                  <span>
                    You already have a <strong>{pendingDuplicate.shotLabel}</strong> mark right here
                    ({formatRallyTimestamp(pendingDuplicate.timestampSec, true)}). Pick a shot below
                    to update it, or{' '}
                    <button
                      id="btn-rally-force-separate-mark"
                      type="button"
                      className="rally-inline-link"
                      onClick={() => setPendingDuplicate(null)}
                    >
                      keep both marks
                    </button>
                    .
                  </span>
                </div>
              )}

              <div className="rally-quick-choices" role="group" aria-label="Common tennis shots">
                {preferredShotDef && (
                  <button
                    id={`btn-quick-shot-${preferredShotDef.id}`}
                    type="button"
                    className="btn btn-sm btn-secondary-lime"
                    onClick={() =>
                      handleSaveMarkWithShot(preferredShotDef.id, pendingDuplicate === null)
                    }
                  >
                    ★ {preferredShotDef.label}
                  </button>
                )}
                {lastShotDef && (
                  <button
                    id="btn-quick-repeat-last"
                    type="button"
                    className="btn btn-sm btn-secondary-lime"
                    title="Reuse the last shot label you chose"
                    onClick={() =>
                      handleSaveMarkWithShot(lastShotDef.id, pendingDuplicate === null)
                    }
                  >
                    Last: {lastShotDef.shortLabel}
                  </button>
                )}
                {RALLY_QUICK_SHOTS.map((shot) => (
                  <button
                    key={shot.id}
                    id={`btn-quick-shot-${shot.id}`}
                    type="button"
                    className="btn btn-sm rally-quick-pill"
                    onClick={() => handleSaveMarkWithShot(shot.id, pendingDuplicate === null)}
                  >
                    {shot.shortLabel}
                  </button>
                ))}
                <button
                  id="btn-quick-shot-more"
                  type="button"
                  className={`btn btn-sm ${morePickerOpen ? 'btn-secondary-lime' : ''}`}
                  aria-expanded={morePickerOpen}
                  onClick={() => setMorePickerOpen((v) => !v)}
                >
                  <MoreHorizontal size={14} />
                  <span>More</span>
                </button>
              </div>

              {morePickerOpen && (
                <AllShotsPanel
                  mode="rally"
                  title="Choose shot label"
                  onSelectShot={(shot: TennisShotDefinition) =>
                    handleSaveMarkWithShot(shot.id, pendingDuplicate === null)
                  }
                  onClose={() => setMorePickerOpen(false)}
                />
              )}
            </section>
          )}
        </div>

        {/* Right / Below Column: My Shots List + Compact Dynamic Filters + Filtered Replay */}
        <aside className="rally-list-col" aria-label="My shots list">
          <section id="rally-shots-panel" className="panel rally-shots-panel">
            <div className="finding-card-top" style={{ gap: 8, flexWrap: 'wrap' }}>
              <div>
                <h2 className="panel-title" style={{ margin: 0, fontSize: 16 }}>
                  My shots {orderedMarks.length > 0 ? `(${orderedMarks.length})` : ''}
                </h2>
                <p className="finding-sub" style={{ margin: '2px 0 0', fontSize: 12 }}>
                  Moments you chose · Tap any row to replay ~1s before &amp; after.
                </p>
              </div>
            </div>

            {/* Quiet, progressive Rally -> Guided Forehand Comparison entry (standard 'forehand' marks only) */}
            {onStartForehandCompare && forehandSelection.mode === 'need_one_more' && (
              <p id="rally-forehand-hint" className="rally-forehand-hint">
                Mark one more forehand to compare.
              </p>
            )}

            {onStartForehandCompare && forehandSelection.mode === 'ready_pair' && (
              <div id="rally-forehand-compare-bar" className="rally-forehand-compare-bar">
                {forehandSelection.canCompare && forehandSelection.selectedPair ? (
                  <button
                    id="btn-rally-compare-forehands"
                    type="button"
                    className="btn btn-primary rally-compare-cta"
                    onClick={handleLaunchForehandCompare}
                  >
                    <Columns2 size={15} />
                    <span>
                      Compare forehands ·{' '}
                      {formatRallyTimestamp(forehandSelection.selectedPair[0].timestampSec)} &amp;{' '}
                      {formatRallyTimestamp(forehandSelection.selectedPair[1].timestampSec)}
                    </span>
                  </button>
                ) : (
                  forehandSelection.tooCloseReason && (
                    <p id="rally-compare-too-close" className="rally-forehand-hint">
                      {forehandSelection.tooCloseReason}
                    </p>
                  )
                )}
              </div>
            )}

            {onStartForehandCompare && forehandSelection.mode === 'choose_two' && (
              <div
                id="rally-forehand-picker"
                className="rally-forehand-picker"
                aria-label="Choose two forehands to compare"
              >
                <div className="rally-forehand-picker-top">
                  <span className="rally-forehand-picker-title">
                    Compare two forehands ({forehandSelection.eligible.length} marked)
                  </span>
                  <span className="rally-forehand-picker-sub">
                    {forehandSelection.selectedPair
                      ? `${formatRallyTimestamp(forehandSelection.selectedPair[0].timestampSec)} & ${formatRallyTimestamp(forehandSelection.selectedPair[1].timestampSec)} selected`
                      : `Choose ${2 - forehandSelection.selectedIds.length} more`}
                  </span>
                </div>

                <div className="rally-forehand-choice-grid" role="group" aria-label="Forehand shots">
                  {forehandSelection.eligible.map((fh, idx) => {
                    const selIdx = forehandSelection.selectedIds.indexOf(fh.id);
                    const isSelected = selIdx >= 0;
                    const badgeLabel =
                      selIdx === 0 ? '1st' : selIdx === 1 ? '2nd' : null;
                    return (
                      <button
                        key={fh.id}
                        id={`btn-rally-pick-fh-${fh.id}`}
                        type="button"
                        className="rally-forehand-choice"
                        data-selected={isSelected}
                        aria-pressed={isSelected}
                        onClick={() => handleToggleForehandPick(fh.id)}
                      >
                        {fh.thumbnailDataUrl && (
                          <img
                            src={fh.thumbnailDataUrl}
                            alt={`Forehand at ${formatRallyTimestamp(fh.timestampSec)}`}
                            className="rally-forehand-choice-thumb"
                          />
                        )}
                        <span className="rally-forehand-choice-meta">
                          <span className="mono rally-forehand-choice-time">
                            {formatRallyTimestamp(fh.timestampSec)}
                          </span>
                          <span className="rally-forehand-choice-label">FH {idx + 1}</span>
                        </span>
                        {badgeLabel && (
                          <span className="rally-forehand-choice-badge">
                            <Check size={10} />
                            {badgeLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {forehandSelection.tooCloseReason && (
                  <p id="rally-compare-too-close" className="rally-forehand-hint">
                    {forehandSelection.tooCloseReason}
                  </p>
                )}

                <button
                  id="btn-rally-compare-forehands"
                  type="button"
                  className="btn btn-primary rally-compare-cta"
                  disabled={!forehandSelection.canCompare}
                  onClick={handleLaunchForehandCompare}
                >
                  <Columns2 size={15} />
                  <span>
                    {forehandSelection.canCompare && forehandSelection.selectedPair
                      ? `Compare forehands · ${formatRallyTimestamp(forehandSelection.selectedPair[0].timestampSec)} & ${formatRallyTimestamp(forehandSelection.selectedPair[1].timestampSec)}`
                      : 'Choose 2 forehands to compare'}
                  </span>
                </button>
              </div>
            )}

            {/* Compact Dynamic Filters — shown ONLY once > 1 shot type is marked */}
            {filterOptions.length > 0 && (
              <div id="rally-filter-bar" className="rally-filter-bar" role="group" aria-label="Filter shots by type">
                <ListFilter size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                {filterOptions.map((opt) => (
                  <button
                    key={opt.id}
                    id={`btn-rally-filter-${opt.id}`}
                    type="button"
                    className="speed-pill"
                    data-active={effectiveFilterId === opt.id}
                    onClick={() => {
                      setActiveFilterId(opt.id);
                      onUpdateSessionState?.({ activeFilterId: opt.id });
                      setActiveReplay(null);
                      setReplayNotice(null);
                    }}
                  >
                    {opt.label} {opt.count}
                  </button>
                ))}
              </div>
            )}

            {/* Filtered Replay Sequence + Reliable Prev / Next Shot Controls */}
            {visibleMarks.length > 0 && (
              <div className="rally-sequence-bar">
                <button
                  id="btn-rally-watch-filtered"
                  type="button"
                  className="btn btn-sm btn-secondary-lime"
                  onClick={handleWatchFilteredInOrder}
                >
                  <Play size={13} />
                  <span>
                    {effectiveFilterId === 'all'
                      ? `Watch all ${visibleMarks.length} in order`
                      : `Watch ${visibleMarks.length} ${activeFilterObj?.label ?? ''} in order`}
                  </span>
                </button>

                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    id="btn-rally-prev-shot"
                    type="button"
                    className="btn btn-sm"
                    disabled={visibleMarks.length <= 1 && activeReplayIdx === 0}
                    onClick={() => handleStepVisibleShot(-1)}
                    aria-label="Previous marked shot"
                  >
                    <SkipBack size={13} />
                    <span>Prev</span>
                  </button>
                  <button
                    id="btn-rally-next-shot"
                    type="button"
                    className="btn btn-sm"
                    disabled={
                      activeReplayIdx >= 0 && activeReplayIdx >= visibleMarks.length - 1
                    }
                    onClick={() => handleStepVisibleShot(1)}
                    aria-label="Next marked shot"
                  >
                    <span>Next</span>
                    <SkipForward size={13} />
                  </button>
                </div>
              </div>
            )}

            {/* Shot List */}
            {visibleMarks.length === 0 ? (
              <div className="rally-empty-list">
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
                  No shots marked yet. Press <strong>Play</strong> and tap{' '}
                  <strong>Mark shot</strong> each time you swing—or scrub to any moment and mark it.
                </p>
              </div>
            ) : (
              <ul id="rally-shots-list" className="rally-shots-list">
                {visibleMarks.map((mark) => {
                  const isActive = activeReplay?.markId === mark.id;
                  const isEditing = editingMarkId === mark.id;
                  return (
                    <li
                      key={mark.id}
                      id={`rally-row-${mark.id}`}
                      className="rally-shot-row"
                      data-active={isActive}
                    >
                      <div className="rally-shot-row-main">
                        <button
                          type="button"
                          className="rally-shot-play-btn"
                          onClick={() => startMarkReplay(mark, false)}
                        >
                          <span className="rally-shot-time mono">
                            {formatRallyTimestamp(mark.timestampSec)}
                          </span>
                          <span className="rally-shot-label">{mark.shotLabel}</span>
                        </button>

                        <div className="rally-shot-row-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost rally-icon-btn"
                            aria-label={`Edit ${mark.shotLabel} at ${formatRallyTimestamp(mark.timestampSec)}`}
                            title="Edit label or move time"
                            onClick={() => {
                              setEditingMarkId((prev) => (prev === mark.id ? null : mark.id));
                              setEditingMoreOpen(false);
                            }}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost rally-icon-btn"
                            aria-label={`Remove ${mark.shotLabel} at ${formatRallyTimestamp(mark.timestampSec)}`}
                            title="Remove mark"
                            onClick={() => {
                              const next = removeRallyMark(orderedMarks, mark.id);
                              onUpdateMarks(next);
                              if (activeReplay?.markId === mark.id) setActiveReplay(null);
                              if (editingMarkId === mark.id) setEditingMarkId(null);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {/* Clean Inline Row Editor: change label, move to current time, or cancel */}
                      {isEditing && (
                        <div className="rally-row-editor">
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary-lime"
                              onClick={() => {
                                const v = videoRef.current;
                                const nowSec =
                                  v && Number.isFinite(v.currentTime) && v.readyState >= 2
                                    ? v.currentTime
                                    : currentTimeSec;
                                const movedStill = captureCompactVideoStill(v);
                                const next = moveRallyMarkTime(
                                  orderedMarks,
                                  mark.id,
                                  nowSec,
                                  durationSec,
                                ).map((m) =>
                                  m.id === mark.id ? { ...m, thumbnailDataUrl: movedStill } : m,
                                );
                                onUpdateMarks(next);
                                setEditingMarkId(null);
                                setEditingMoreOpen(false);
                              }}
                            >
                              <Clock size={12} />
                              <span>
                                Move to {formatRallyTimestamp(currentTimeSec, true)}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setEditingMarkId(null);
                                setEditingMoreOpen(false);
                              }}
                            >
                              Done
                            </button>
                          </div>

                          <div className="rally-quick-choices">
                            {RALLY_QUICK_SHOTS.map((shot) => (
                              <button
                                key={shot.id}
                                type="button"
                                className="speed-pill"
                                data-active={mark.shotId === shot.id}
                                onClick={() => {
                                  const next = updateRallyMarkLabel(orderedMarks, mark.id, shot.id);
                                  onUpdateMarks(next);
                                  setEditingMarkId(null);
                                  setEditingMoreOpen(false);
                                }}
                              >
                                {shot.shortLabel}
                              </button>
                            ))}
                            <button
                              type="button"
                              className="speed-pill"
                              data-active={editingMoreOpen}
                              onClick={() => setEditingMoreOpen((v) => !v)}
                            >
                              More…
                            </button>
                          </div>

                          {editingMoreOpen && (
                            <AllShotsPanel
                              mode="rally"
                              selectedShotId={mark.shotId}
                              title={`Change label for ${formatRallyTimestamp(mark.timestampSec)}`}
                              onSelectShot={(shot) => {
                                const next = updateRallyMarkLabel(orderedMarks, mark.id, shot.id);
                                onUpdateMarks(next);
                                setEditingMarkId(null);
                                setEditingMoreOpen(false);
                              }}
                              onClose={() => setEditingMoreOpen(false)}
                            />
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}

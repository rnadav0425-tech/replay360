import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  FlipHorizontal2,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Star,
  Target,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  evaluateForehandPosition,
  mapClientPointToVideoNorm,
  mapVideoNormToContainerPct,
  setForehandBallPoint,
  updateForehandContactMark,
  updateForehandOrientation,
} from '../analysis/forehandAnalyzer';
import {
  detectForehandPoseAtMark,
  extractForehandAdjacentFrames,
} from '../analysis/forehandPoseHelper';
import type {
  ForehandAdjacentFrame,
  ForehandPoseSnapshot,
  ForehandSwingAttempt,
  HittingDirection,
} from '../types/forehand';
import type { DominantHand, RecordingSpeedScale, ServeResultTag } from '../types/analysis';

interface ForehandReviewScreenProps {
  swing: ForehandSwingAttempt;
  hasSecondSwing: boolean;
  /** Optional caption when marking Swing B for comparison */
  isMarkingSecondSwing?: boolean;
  onUpdateSwing: (updated: ForehandSwingAttempt) => void;
  onCompareAnotherFromFile: (file: File) => void;
  onCompareAnotherFromSameVideo: () => void;
  onOpenCompare: () => void;
  onCancelSecondSwing?: () => void;
  onNewVideo: () => void;
}

const SPEED_OPTIONS = [0.25, 0.5, 1] as const;
const RESULT_TAG_OPTIONS: Array<{ id: ServeResultTag; label: string }> = [
  { id: 'in', label: 'In' },
  { id: 'net', label: 'Net' },
  { id: 'long', label: 'Long' },
  { id: 'wide', label: 'Wide' },
  { id: 'not_sure', label: 'Not sure' },
];

const EMPTY_POSE_SNAPSHOT: ForehandPoseSnapshot = {
  available: false,
  status: 'skipped_manual_only',
  poseTimestampSec: null,
  timeDeltaFromMarkMs: null,
  hipMidpointNormX: null,
  hipMidpointNormY: null,
  torsoHeightNorm: null,
  hipVisibility: 0,
  hittingWristBefore: null,
  hittingWristAtMark: null,
  hittingWristAfter: null,
  reasonIfUnavailable: 'Mark your near-contact frame to run optional on-device hip guidance.',
};

export function ForehandReviewScreen({
  swing,
  hasSecondSwing,
  isMarkingSecondSwing = false,
  onUpdateSwing,
  onCompareAnotherFromFile,
  onCompareAnotherFromSameVideo,
  onOpenCompare,
  onCancelSecondSwing,
  onNewVideo,
}: ForehandReviewScreenProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const secondFileInputRef = useRef<HTMLInputElement | null>(null);
  const poseRunIdRef = useRef(0);
  const poseAbortRef = useRef<AbortController | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(0.5);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(
    swing.contactMark.timestampSec || swing.trimWindow.startSec,
  );
  const [hasConfirmedMark, setHasConfirmedMark] = useState<boolean>(
    Boolean(swing.contactMark.thumbnailDataUrl || swing.contactMark.kind === 'cannot_see'),
  );
  const [adjacentFrames, setAdjacentFrames] = useState<ForehandAdjacentFrame[]>([]);
  const [isExtractingStrip, setIsExtractingStrip] = useState(false);
  const [isCheckingPose, setIsCheckingPose] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [ballTapMode, setBallTapMode] = useState(false);
  const [ballInvalidatedNotice, setBallInvalidatedNotice] = useState(false);
  const [loupeState, setLoupeState] = useState<{
    active: boolean;
    normX: number;
    normY: number;
    placeRight: boolean;
  }>({ active: false, normX: 0.5, normY: 0.5, placeRight: true });
  const [whyOpen, setWhyOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [swingWindowOpen, setSwingWindowOpen] = useState(swing.video.durationSec >= 4.5);
  const [containerAspect, setContainerAspect] = useState(16 / 9);
  const [stepFeedback, setStepFeedback] = useState<string | null>(null);

  const swingRef = useRef(swing);
  useEffect(() => {
    swingRef.current = swing;
  }, [swing]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerAspect(rect.width / rect.height);
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
  }, [playbackRate]);

  // Pause background video on tab hide
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      poseAbortRef.current?.abort();
    };
  }, []);

  // Keep playhead within trim window during playback
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTimeUpdate = () => {
      const t = v.currentTime;
      setCurrentTimeSec(t);
      if (t >= swingRef.current.trimWindow.endSec - 0.015) {
        v.currentTime = swingRef.current.trimWindow.startSec;
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    v.addEventListener('timeupdate', onTimeUpdate);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => {
      v.removeEventListener('timeupdate', onTimeUpdate);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, []);

  const seekTo = useCallback((targetSec: number) => {
    const v = videoRef.current;
    const clamped = Math.max(
      swingRef.current.trimWindow.startSec,
      Math.min(swingRef.current.trimWindow.endSec, targetSec),
    );
    setCurrentTimeSec(clamped);
    if (v) {
      if (!v.paused) v.pause();
      try {
        v.currentTime = clamped;
      } catch {
        // ignore jsdom
      }
    }
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime >= swingRef.current.trimWindow.endSec - 0.03) {
        v.currentTime = swingRef.current.trimWindow.startSec;
      }
      v.playbackRate = playbackRate;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => setIsPlaying(false));
      }
    } else {
      v.pause();
    }
  }, [playbackRate]);

  const handleStepFrame = useCallback(
    (dir: -1 | 1) => {
      const v = videoRef.current;
      const stepSec = 1 / 30;
      const prevTime = v ? v.currentTime : currentTimeSec;
      const target = Math.max(
        swingRef.current.trimWindow.startSec,
        Math.min(swingRef.current.trimWindow.endSec, prevTime + dir * stepSec),
      );
      if (v) {
        if (!v.paused) v.pause();
        const checkAfter = () => {
          const landed = v.currentTime;
          setCurrentTimeSec(landed);
          if (Math.abs(landed - prevTime) < 0.002 && Math.abs(target - prevTime) > 0.005) {
            setStepFeedback('Decoder stayed on the same frame—scrub slightly further or use Between these frames.');
          } else {
            setStepFeedback(null);
          }
        };
        v.addEventListener('seeked', checkAfter, { once: true });
        try {
          v.currentTime = target;
        } catch {
          setCurrentTimeSec(target);
        }
      } else {
        setCurrentTimeSec(target);
      }
    },
    [currentTimeSec],
  );

  const captureCurrentThumb = useCallback((): string | null => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || v.videoWidth === 0) return null;
    try {
      const cw = 320;
      const ch = Math.max(120, Math.round((v.videoHeight / v.videoWidth) * cw));
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(v, 0, 0, cw, ch);
      return c.toDataURL('image/jpeg', 0.78);
    } catch {
      return null;
    }
  }, []);

  const runPoseAndStripForMark = useCallback(
    async (nextSwing: ForehandSwingAttempt, centerTimeSec: number) => {
      poseAbortRef.current?.abort();
      const ctrl = new AbortController();
      poseAbortRef.current = ctrl;
      const runId = ++poseRunIdRef.current;

      setIsExtractingStrip(true);
      setIsCheckingPose(true);

      // 1. Extract compact strip of 5 adjacent real frames
      try {
        const strip = await extractForehandAdjacentFrames({
          videoUrl: nextSwing.video.objectUrl,
          centerTimeSec,
          startSec: nextSwing.trimWindow.startSec,
          endSec: nextSwing.trimWindow.endSec,
          signal: ctrl.signal,
        });
        if (poseRunIdRef.current === runId) {
          setAdjacentFrames(strip);
          setIsExtractingStrip(false);
        }
      } catch {
        if (poseRunIdRef.current === runId) {
          setIsExtractingStrip(false);
        }
      }

      // 2. Run optional on-device hip-midpoint pose check (gracefully degrades on error!)
      if (nextSwing.contactMark.kind === 'cannot_see') {
        if (poseRunIdRef.current === runId) {
          setIsCheckingPose(false);
        }
        return;
      }

      try {
        const snapshot = await detectForehandPoseAtMark({
          videoUrl: nextSwing.video.objectUrl,
          markTimeSec: centerTimeSec,
          startSec: nextSwing.trimWindow.startSec,
          endSec: nextSwing.trimWindow.endSec,
          dominantHand: nextSwing.dominantHand,
          signal: ctrl.signal,
        });
        if (poseRunIdRef.current === runId && !ctrl.signal.aborted) {
          onUpdateSwing({
            ...swingRef.current,
            poseSnapshot: snapshot,
          });
        }
      } catch {
        // Aborted or failed cleanly
      } finally {
        if (poseRunIdRef.current === runId) {
          setIsCheckingPose(false);
        }
      }
    },
    [onUpdateSwing],
  );

  const handleConfirmMark = useCallback(
    (kind: 'single_frame' | 'between_frames' | 'cannot_see', overrideTimeSec?: number) => {
      const v = videoRef.current;
      const wasPlaying = Boolean(v && !v.paused);
      if (v && wasPlaying) v.pause();
      const t =
        overrideTimeSec ?? (wasPlaying && v && v.readyState >= 2 ? v.currentTime : currentTimeSec);
      const thumb = captureCurrentThumb();
      const intervalEnd =
        kind === 'between_frames'
          ? Math.min(swingRef.current.trimWindow.endSec, Number((t + 1 / 30).toFixed(4)))
          : null;

      const { mark, ballPointInvalidated } = updateForehandContactMark(
        swingRef.current.contactMark,
        {
          kind,
          timestampSec: Number(t.toFixed(4)),
          intervalEndSec: intervalEnd,
          isApproximate: kind === 'between_frames',
          thumbnailDataUrl: thumb ?? swingRef.current.contactMark.thumbnailDataUrl,
        },
      );

      setCurrentTimeSec(mark.timestampSec);
      setHasConfirmedMark(true);
      setBallInvalidatedNotice(ballPointInvalidated);
      if (kind === 'cannot_see') {
        setBallTapMode(false);
      }

      const updated: ForehandSwingAttempt = {
        ...swingRef.current,
        contactMark: mark,
        poseSnapshot:
          kind === 'cannot_see' ? EMPTY_POSE_SNAPSHOT : swingRef.current.poseSnapshot,
      };
      onUpdateSwing(updated);
      void runPoseAndStripForMark(updated, mark.timestampSec);
    },
    [captureCurrentThumb, currentTimeSec, onUpdateSwing, runPoseAndStripForMark],
  );

  const handleMarkSwingWindowAtPlayhead = useCallback(() => {
    const dur = swingRef.current.video.durationSec;
    const center = currentTimeSec;
    const startSec = Math.max(0, Number((center - 1.5).toFixed(2)));
    const endSec = Math.min(dur, Number((center + 1.5).toFixed(2)));
    onUpdateSwing({
      ...swingRef.current,
      trimWindow: { startSec, endSec },
    });
    seekTo(center);
  }, [currentTimeSec, onUpdateSwing, seekTo]);

  // Draw magnified loupe inset AWAY from pointer/fingertip
  const drawLoupeAt = useCallback((normX: number, normY: number) => {
    const v = videoRef.current;
    const loupe = loupeCanvasRef.current;
    if (!v || !loupe || v.readyState < 2 || v.videoWidth === 0) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;

    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const cropSize = Math.max(40, Math.min(vw, vh) * 0.22);
    const sx = Math.max(0, Math.min(vw - cropSize, normX * vw - cropSize / 2));
    const sy = Math.max(0, Math.min(vh - cropSize, normY * vh - cropSize / 2));

    ctx.clearRect(0, 0, loupe.width, loupe.height);
    ctx.save();
    if (swingRef.current.isMirrored) {
      ctx.translate(loupe.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, sx, sy, cropSize, cropSize, 0, 0, loupe.width, loupe.height);
    ctx.restore();

    // Subtle crosshair at exact center
    const cx = loupe.width / 2;
    const cy = loupe.height / 2;
    ctx.strokeStyle = '#d4ff2a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.moveTo(cx - 14, cy);
    ctx.lineTo(cx - 5, cy);
    ctx.moveTo(cx + 5, cy);
    ctx.lineTo(cx + 14, cy);
    ctx.moveTo(cx, cy - 14);
    ctx.lineTo(cx, cy - 5);
    ctx.moveTo(cx, cy + 5);
    ctx.lineTo(cx, cy + 14);
    ctx.stroke();
  }, []);

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!ballTapMode || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const mapped = mapClientPointToVideoNorm({
      clientX: e.clientX,
      clientY: e.clientY,
      containerRect: rect,
      videoAspect: swing.video.aspectRatio || 16 / 9,
      isMirrored: swing.isMirrored,
    });
    if (!mapped.insideVideo) {
      setLoupeState((prev) => (prev.active ? { ...prev, active: false } : prev));
      return;
    }
    // Keep loupe in opposite top corner away from pointer/fingertip
    const pointerOnLeft = e.clientX - rect.left < rect.width / 2;
    setLoupeState({
      active: true,
      normX: mapped.normX,
      normY: mapped.normY,
      placeRight: pointerOnLeft,
    });
    drawLoupeAt(mapped.normX, mapped.normY);
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!ballTapMode || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const mapped = mapClientPointToVideoNorm({
      clientX: e.clientX,
      clientY: e.clientY,
      containerRect: rect,
      videoAspect: swing.video.aspectRatio || 16 / 9,
      isMirrored: swing.isMirrored,
    });
    setLoupeState((prev) => ({ ...prev, active: false }));
    if (!mapped.insideVideo) return;

    // Ensure video is paused right on the marked frame when placing ball dot
    seekTo(swing.contactMark.timestampSec);
    const updatedMark = setForehandBallPoint(swing.contactMark, {
      normX: mapped.normX,
      normY: mapped.normY,
    });
    setBallInvalidatedNotice(false);
    setBallTapMode(false);
    onUpdateSwing({ ...swing, contactMark: updatedMark });
  };

  const assessment = useMemo(() => evaluateForehandPosition(swing), [swing]);
  const videoAspect = swing.video.aspectRatio || 16 / 9;

  const isNearMarkedFrame =
    hasConfirmedMark && Math.abs(currentTimeSec - swing.contactMark.timestampSec) <= 0.06;

  const hipGuidePct =
    showGuides &&
    isNearMarkedFrame &&
    assessment.canShowHipGuide &&
    swing.poseSnapshot.hipMidpointNormX !== null
      ? mapVideoNormToContainerPct({
          normX: swing.poseSnapshot.hipMidpointNormX,
          normY: swing.poseSnapshot.hipMidpointNormY ?? 0.55,
          videoAspect,
          containerAspect,
          isMirrored: swing.isMirrored,
        })
      : null;

  const ballDotPct =
    showGuides &&
    isNearMarkedFrame &&
    assessment.canShowBallDot &&
    swing.contactMark.ballPoint !== null
      ? mapVideoNormToContainerPct({
          normX: swing.contactMark.ballPoint.normX,
          normY: swing.contactMark.ballPoint.normY,
          videoAspect,
          containerAspect,
          isMirrored: swing.isMirrored,
        })
      : null;

  const handleSecondFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onCompareAnotherFromFile(file);
  };

  const trimSpan = Math.max(0.05, swing.trimWindow.endSec - swing.trimWindow.startSec);

  return (
    <main className="page-container forehand-review-page">
      {/* Compact single-line header */}
      <div className="forehand-compact-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="section-label" style={{ margin: 0 }}>
              {isMarkingSecondSwing
                ? 'Forehand · Swing B (for comparison)'
                : `Forehand · Swing ${swing.label}`}
            </span>
            {hasConfirmedMark && (
              <span className="badge badge-lime">
                {swing.contactMark.kind === 'cannot_see'
                  ? 'Contact not visible'
                  : swing.contactMark.isApproximate
                    ? 'Marked by you · Approximate'
                    : 'Marked by you'}
              </span>
            )}
            {swing.isMyReference && <span className="badge badge-ok">My reference</span>}
          </div>
          <h1 id="forehand-main-headline" className="forehand-headline">
            {hasConfirmedMark
              ? assessment.headline
              : 'Pause near contact and mark your frame.'}
          </h1>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {isMarkingSecondSwing && onCancelSecondSwing && (
            <button
              id="btn-cancel-forehand-b"
              type="button"
              className="btn btn-sm"
              onClick={onCancelSecondSwing}
            >
              Cancel Swing B
            </button>
          )}
          {hasSecondSwing && !isMarkingSecondSwing && (
            <button
              id="btn-open-forehand-compare"
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onOpenCompare}
            >
              <Columns2 size={14} />
              <span>See A vs B</span>
            </button>
          )}
        </div>
      </div>

      {/* Main two-column layout on desktop; Video directly below headline on mobile */}
      <div className="forehand-workspace-grid">
        <div className="forehand-video-col">
          {/* Large video viewport with optional subtle hip guide, player ball dot, and offset magnifier */}
          <div
            ref={stageRef}
            id="forehand-video-stage"
            className={`forehand-stage${ballTapMode ? ' ball-tap-active' : ''}`}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerLeave={() => setLoupeState((prev) => ({ ...prev, active: false }))}
          >
            <video
              ref={videoRef}
              id="forehand-video"
              src={swing.video.objectUrl}
              playsInline
              muted
              preload="auto"
              className="forehand-stage-video"
              style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
              onLoadedMetadata={() => {
                if (videoRef.current) {
                  videoRef.current.currentTime = currentTimeSec;
                }
              }}
            />

            {/* Subtle vertical hip-midpoint guide (Pose model) */}
            {hipGuidePct && (
              <div
                id="forehand-hip-guide"
                className="forehand-hip-line"
                style={{ left: `${hipGuidePct.leftPct}%` }}
                aria-label="Vertical hip midpoint guide (Pose model)"
              >
                <span className="forehand-guide-tag">Hip line</span>
              </div>
            )}

            {/* Player-marked ball point */}
            {ballDotPct && (
              <div
                id="forehand-ball-dot"
                className="forehand-ball-marker"
                style={{ left: `${ballDotPct.leftPct}%`, top: `${ballDotPct.topPct}%` }}
                aria-label="Ball point marked by you"
              />
            )}

            {/* Magnified loupe positioned AWAY from fingertip/cursor */}
            <canvas
              ref={loupeCanvasRef}
              id="forehand-ball-loupe"
              width={116}
              height={116}
              className={`forehand-loupe ${loupeState.placeRight ? 'loupe-right' : 'loupe-left'}`}
              style={{ display: loupeState.active && ballTapMode ? 'block' : 'none' }}
            />

            {ballTapMode && (
              <div className="forehand-tap-banner">
                Tap the ball on this frame (magnifier stays clear of your finger)
              </div>
            )}

            {/* Clean minimal bottom-left time readout when paused */}
            {!isPlaying && (
              <div className="forehand-hud-chip mono">
                {currentTimeSec.toFixed(2)}s · {playbackRate}×
              </div>
            )}
          </div>

          {/* Scrubber & Playback Bar */}
          <div className="forehand-controls-bar panel">
            <input
              id="forehand-scrubber"
              type="range"
              aria-label="Scrub forehand video"
              min={swing.trimWindow.startSec}
              max={swing.trimWindow.endSec}
              step={0.01}
              value={Math.max(
                swing.trimWindow.startSec,
                Math.min(swing.trimWindow.endSec, currentTimeSec),
              )}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="forehand-scrubber"
            />

            <div className="forehand-playback-row">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  id="btn-forehand-play"
                  type="button"
                  className="btn btn-sm"
                  onClick={togglePlay}
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  id="btn-forehand-prev-frame"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleStepFrame(-1)}
                  aria-label="Previous frame"
                >
                  <ChevronLeft size={14} />
                  <span>Prev</span>
                </button>
                <button
                  id="btn-forehand-next-frame"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleStepFrame(1)}
                  aria-label="Next frame"
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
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
                <button
                  id="btn-forehand-toggle-guides"
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setShowGuides((v) => !v)}
                >
                  {showGuides ? <EyeOff size={13} /> : <Eye size={13} />}
                  <span>{showGuides ? 'Hide guides' : 'Show guides'}</span>
                </button>
              </div>
            </div>

            {stepFeedback && (
              <p className="finding-sub" style={{ margin: '4px 0 0', fontSize: 12 }}>
                {stepFeedback}
              </p>
            )}
          </div>

          {/* Primary Contact-Marking Bar */}
          <section className="panel forehand-mark-bar" aria-label="Mark near contact">
            <div className="finding-card-top" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 13.5, color: 'var(--text-primary)', fontWeight: 500 }}>
                Choose the frame where the ball looks closest to the strings.
              </span>
              {hasConfirmedMark && (
                <button
                  id="btn-forehand-jump-mark"
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => seekTo(swing.contactMark.timestampSec)}
                >
                  <RotateCcw size={13} />
                  <span>Jump to my mark ({swing.contactMark.timestampSec.toFixed(2)}s)</span>
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                id="btn-mark-near-contact"
                type="button"
                className="btn btn-primary"
                onClick={() => handleConfirmMark('single_frame')}
              >
                <Target size={15} />
                <span>
                  {hasConfirmedMark
                    ? `Update mark (${currentTimeSec.toFixed(2)}s)`
                    : `Mark near contact (${currentTimeSec.toFixed(2)}s)`}
                </span>
              </button>

              <button
                id="btn-mark-between-frames"
                type="button"
                className="btn btn-sm"
                onClick={() => handleConfirmMark('between_frames')}
              >
                Between these frames
              </button>

              <button
                id="btn-mark-cannot-see"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => handleConfirmMark('cannot_see')}
              >
                Can’t see contact
              </button>
            </div>

            {/* Optional Ball Tap Control once a contact frame is confirmed */}
            {hasConfirmedMark && swing.contactMark.kind !== 'cannot_see' && (
              <div className="forehand-ball-row">
                <button
                  id="btn-tap-ball-toggle"
                  type="button"
                  className={`btn btn-sm ${ballTapMode ? 'btn-primary' : 'btn-secondary-lime'}`}
                  onClick={() => {
                    seekTo(swing.contactMark.timestampSec);
                    setBallTapMode((v) => !v);
                  }}
                >
                  <Crosshair size={14} />
                  <span>
                    {ballTapMode
                      ? 'Tap the ball on the video above…'
                      : swing.contactMark.ballPoint
                        ? 'Reposition ball point'
                        : 'Tap ball on this frame (optional)'}
                  </span>
                </button>
                {swing.contactMark.ballPoint && (
                  <button
                    id="btn-clear-ball-point"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      onUpdateSwing({
                        ...swing,
                        contactMark: setForehandBallPoint(swing.contactMark, null),
                      })
                    }
                  >
                    <Undo2 size={13} />
                    <span>Clear ball point</span>
                  </button>
                )}
              </div>
            )}

            {ballInvalidatedNotice && (
              <div className="alert-box alert-box-info" style={{ padding: '8px 10px', fontSize: 12 }}>
                <AlertCircle size={14} style={{ flexShrink: 0 }} />
                <span>
                  Contact frame changed—your previous ball point was cleared so Replay 360 never
                  carries an old ball dot onto a different frame. Tap the ball again if you can see
                  it clearly.
                </span>
              </div>
            )}

            {/* Compact strip of real adjacent decoded frames */}
            {(isExtractingStrip || adjacentFrames.length > 0) && (
              <div id="forehand-adjacent-strip" className="forehand-adjacent-strip">
                <span className="section-label" style={{ margin: 0 }}>
                  {isExtractingStrip
                    ? 'Extracting nearby frames…'
                    : 'Nearby decoded frames (tap any frame to refine your mark)'}
                </span>
                <div className="forehand-strip-grid">
                  {adjacentFrames.map((frame, i) => {
                    const isSelected =
                      Math.abs(frame.timestampSec - swing.contactMark.timestampSec) <= 0.012;
                    return (
                      <button
                        key={`${frame.timestampSec}-${i}`}
                        type="button"
                        className="forehand-strip-tile"
                        data-active={isSelected}
                        onClick={() => {
                          seekTo(frame.timestampSec);
                          handleConfirmMark('single_frame', frame.timestampSec);
                        }}
                      >
                        <img
                          src={frame.dataUrl}
                          alt={`Frame at ${frame.timestampSec.toFixed(2)}s`}
                          className="forehand-strip-img"
                          style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                        />
                        <span className="mono forehand-strip-time">
                          {frame.timestampSec.toFixed(2)}s
                          {!frame.isUniqueDecodedFrame ? ' · same' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Optional Swing Window Trim for longer recordings */}
          {swing.video.durationSec >= 4.5 && (
            <section className="collapsible-panel">
              <button
                id="btn-toggle-forehand-window"
                type="button"
                className="collapsible-trigger"
                aria-expanded={swingWindowOpen}
                onClick={() => setSwingWindowOpen((v) => !v)}
              >
                <span className="collapsible-trigger-left">
                  <Scissors size={14} />
                  <span>
                    Swing window ({swing.trimWindow.startSec.toFixed(1)}s–
                    {swing.trimWindow.endSec.toFixed(1)}s · {trimSpan.toFixed(1)}s)
                  </span>
                </span>
                {swingWindowOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              {swingWindowOpen && (
                <div className="collapsible-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      id="btn-mark-this-swing-window"
                      type="button"
                      className="btn btn-sm btn-secondary-lime"
                      onClick={handleMarkSwingWindowAtPlayhead}
                    >
                      Mark this swing around {currentTimeSec.toFixed(1)}s
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() =>
                        onUpdateSwing({
                          ...swing,
                          trimWindow: { startSec: 0, endSec: swing.video.durationSec },
                        })
                      }
                    >
                      Use full video
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Start ({swing.trimWindow.startSec.toFixed(2)}s)
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0.2, swing.trimWindow.endSec - 0.3)}
                        step={0.05}
                        value={swing.trimWindow.startSec}
                        onChange={(e) =>
                          onUpdateSwing({
                            ...swing,
                            trimWindow: {
                              ...swing.trimWindow,
                              startSec: Number(e.target.value),
                            },
                          })
                        }
                        style={{ width: '100%' }}
                      />
                    </label>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      End ({swing.trimWindow.endSec.toFixed(2)}s)
                      <input
                        type="range"
                        min={Math.min(swing.video.durationSec, swing.trimWindow.startSec + 0.3)}
                        max={swing.video.durationSec}
                        step={0.05}
                        value={swing.trimWindow.endSec}
                        onChange={(e) =>
                          onUpdateSwing({
                            ...swing,
                            trimWindow: {
                              ...swing.trimWindow,
                              endSec: Number(e.target.value),
                            },
                          })
                        }
                        style={{ width: '100%' }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right Insight & Setup Column */}
        <aside className="forehand-side-col" aria-label="Forehand review details">
          {/* Finding + Primary Comparison CTA */}
          <section id="forehand-finding-card" className="finding-card">
            <p className="finding-sub" style={{ margin: 0 }}>
              {hasConfirmedMark
                ? assessment.observation
                : 'Step to the frame where the ball looks closest to your strings, then tap Mark near contact. You can also compare two swings right away.'}
            </p>

            {hasConfirmedMark && assessment.handPathObservation && (
              <p id="forehand-hand-path" className="finding-sub" style={{ margin: 0, fontSize: 13 }}>
                {assessment.handPathObservation}
              </p>
            )}

            {isCheckingPose && (
              <p className="finding-sub" style={{ margin: 0, fontSize: 12, color: 'var(--accent-lime)' }}>
                Checking vertical hip guide on your device…
              </p>
            )}

            <div className="forehand-next-box">
              <span className="section-label" style={{ margin: 0 }}>
                Next practice check
              </span>
              <p className="finding-sub" style={{ margin: 0 }}>
                {assessment.nextPracticeQuestion}
              </p>
            </div>

            {/* Primary Compare CTA */}
            {!isMarkingSecondSwing ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {hasSecondSwing && (
                  <button
                    id="btn-side-see-a-vs-b"
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={onOpenCompare}
                  >
                    <Columns2 size={15} />
                    <span>See A vs B</span>
                  </button>
                )}
                <button
                  id="btn-compare-another-forehand"
                  type="button"
                  className={hasSecondSwing ? 'btn btn-secondary-lime' : 'btn btn-primary'}
                  style={{ width: '100%' }}
                  onClick={() => secondFileInputRef.current?.click()}
                >
                  <Upload size={15} />
                  <span>
                    {hasSecondSwing ? 'Replace Swing B with another video' : 'Compare another forehand'}
                  </span>
                </button>
                {swing.video.durationSec >= 4.0 && (
                  <button
                    id="btn-compare-same-video-forehand"
                    type="button"
                    className="btn btn-sm"
                    style={{ width: '100%' }}
                    onClick={onCompareAnotherFromSameVideo}
                  >
                    <Scissors size={14} />
                    <span>Pick a second swing from this video</span>
                  </button>
                )}
                <input
                  ref={secondFileInputRef}
                  id="input-forehand-b-file"
                  type="file"
                  accept="video/*,.mp4,.mov,.webm,.m4v"
                  style={{ display: 'none' }}
                  onChange={handleSecondFileChange}
                />
              </div>
            ) : (
              <button
                id="btn-finish-swing-b-compare"
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={!hasConfirmedMark}
                onClick={onOpenCompare}
              >
                <Columns2 size={15} />
                <span>
                  {hasConfirmedMark
                    ? 'Compare Swing A vs Swing B'
                    : 'Mark near contact on Swing B to compare'}
                </span>
              </button>
            )}
          </section>

          {/* Compact Direction, Handedness & Speed Controls (instant, zero re-decode) */}
          <section className="panel forehand-settings-card" aria-label="Camera and swing orientation">
            <div className="forehand-setting-row">
              <span className="forehand-setting-label">Hitting direction on screen</span>
              <div className="consistency-phase-pills" role="group" aria-label="Hitting direction">
                {(
                  [
                    { id: 'left_to_right', label: 'Left → Right' },
                    { id: 'right_to_left', label: 'Right → Left' },
                  ] as Array<{ id: HittingDirection; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    id={`btn-dir-${opt.id}`}
                    type="button"
                    className="speed-pill"
                    data-active={swing.hittingDirection === opt.id && swing.directionConfirmed}
                    onClick={() =>
                      onUpdateSwing(
                        updateForehandOrientation(swing, {
                          hittingDirection: opt.id,
                          directionConfirmed: true,
                        }),
                      )
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="forehand-setting-row">
              <span className="forehand-setting-label">Hitting hand &amp; mirroring</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['right', 'left'] as DominantHand[]).map((hand) => (
                  <button
                    key={hand}
                    type="button"
                    className="speed-pill"
                    data-active={swing.dominantHand === hand}
                    onClick={() => onUpdateSwing({ ...swing, dominantHand: hand })}
                  >
                    {hand === 'right' ? 'Right-handed' : 'Left-handed'}
                  </button>
                ))}
                <button
                  id="btn-forehand-mirror"
                  type="button"
                  className="speed-pill"
                  data-active={swing.isMirrored}
                  onClick={() =>
                    onUpdateSwing(
                      updateForehandOrientation(swing, { isMirrored: !swing.isMirrored }),
                    )
                  }
                >
                  <FlipHorizontal2 size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                  Mirrored
                </button>
              </div>
            </div>

            <div className="forehand-setting-row">
              <span className="forehand-setting-label">Original recording speed</span>
              <div className="consistency-phase-pills">
                {(
                  [
                    { id: 'unknown', label: 'Not sure' },
                    { id: 'normal', label: 'Normal' },
                    { id: 'slow_motion', label: 'Slow-mo' },
                  ] as Array<{ id: RecordingSpeedScale; label: string }>
                ).map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    className="speed-pill"
                    data-active={swing.recordingSpeed === sp.id}
                    onClick={() => onUpdateSwing({ ...swing, recordingSpeed: sp.id })}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional My reference + expandable Add result */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
              <button
                id="btn-forehand-my-reference"
                type="button"
                className={`btn btn-sm ${swing.isMyReference ? 'btn-secondary-lime' : ''}`}
                onClick={() => onUpdateSwing({ ...swing, isMyReference: !swing.isMyReference })}
              >
                <Star size={13} />
                <span>{swing.isMyReference ? 'My reference ✓' : 'Set as My reference'}</span>
              </button>
              <button
                id="btn-forehand-add-result"
                type="button"
                className="btn btn-sm btn-ghost"
                aria-expanded={resultOpen}
                onClick={() => setResultOpen((v) => !v)}
              >
                <span>
                  {swing.resultTag
                    ? `Result: ${swing.resultTag.replace('_', ' ')}`
                    : 'Add result (optional)'}
                </span>
              </button>
            </div>

            {resultOpen && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {RESULT_TAG_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="speed-pill"
                    data-active={swing.resultTag === opt.id}
                    onClick={() =>
                      onUpdateSwing({
                        ...swing,
                        resultTag: swing.resultTag === opt.id ? null : opt.id,
                      })
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* On-demand "Why this result?" provenance disclosure */}
          <section className="collapsible-panel">
            <button
              id="btn-forehand-why"
              type="button"
              className="collapsible-trigger"
              aria-expanded={whyOpen}
              onClick={() => setWhyOpen((v) => !v)}
            >
              <span className="collapsible-trigger-left">
                <HelpCircle size={14} />
                <span>Why this result?</span>
              </span>
              {whyOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {whyOpen && (
              <div className="collapsible-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <ul className="limitation-list" style={{ margin: 0 }}>
                  {assessment.provenanceItems.map((item, i) => (
                    <li key={i}>
                      <strong>{item.source}:</strong> {item.label}
                    </li>
                  ))}
                  {assessment.whyDetails.map((line, i) => (
                    <li key={`w-${i}`}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              id="btn-forehand-new-video"
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={onNewVideo}
            >
              <Film size={13} />
              <span>New video</span>
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}

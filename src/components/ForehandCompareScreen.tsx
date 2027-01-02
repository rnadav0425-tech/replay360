import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  Hand,
  HelpCircle,
  Layers,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Share2,
  Star,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  compareForehandSwings,
  evaluateForehandPosition,
  getUprightVideoAspect,
  isBallPointBoundToMark,
  mapVideoNormToContainerPct,
} from '../analysis/forehandAnalyzer';
import { summarizeForehandPracticeSet } from '../analysis/forehandPracticeSet';
import {
  buildForehandRecapText,
  renderPracticeRecapCard,
  type RecapRenderOutcome,
} from '../visualization/practiceRecap';
import type { CameraViewRelation, ForehandSwingAttempt } from '../types/forehand';

interface ForehandCompareScreenProps {
  swingA: ForehandSwingAttempt;
  swingB: ForehandSwingAttempt;
  /** Optional full multi-swing session (1 Reference + up to 3 follow-ups) */
  allSwings?: ForehandSwingAttempt[];
  onUpdateSwing?: (updated: ForehandSwingAttempt) => void;
  onUpdateSwingA: (updated: ForehandSwingAttempt) => void;
  onUpdateSwingB: (updated: ForehandSwingAttempt) => void;
  onSelectCompareTarget?: (swingId: string) => void;
  onSelectReference?: (swingId: string) => void;
  onEditSwing?: (swingId: string) => void;
  onEditSwingA: () => void;
  onEditSwingB: () => void;
  onAddSwingFromSameVideo?: () => void;
  onAddSwingFromFile?: (file: File) => void;
  onReplaceSwingBFromFile: (file: File) => void;
  onUndoLastSwing?: () => void;
  onTryAnotherSet?: () => void;
  onNewVideo: () => void;
  /** Optional return context when comparing two forehands launched directly from Rally Review */
  rallyCompareReturn?: {
    onBackToRally: () => void;
  };
}

type SyncPhase = 'before' | 'at_mark' | 'after';
type CompareLayoutMode = 'hold_flip' | 'side_by_side';

export function ForehandCompareScreen({
  swingA,
  swingB,
  allSwings,
  onUpdateSwing,
  onUpdateSwingA,
  onUpdateSwingB,
  onSelectCompareTarget,
  onSelectReference,
  onEditSwing,
  onEditSwingA,
  onEditSwingB,
  onAddSwingFromSameVideo,
  onAddSwingFromFile,
  onReplaceSwingBFromFile,
  onUndoLastSwing,
  onTryAnotherSet,
  onNewVideo,
  rallyCompareReturn,
}: ForehandCompareScreenProps) {
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const videoBRef = useRef<HTMLVideoElement | null>(null);
  const stageARef = useRef<HTMLDivElement | null>(null);
  const stageBRef = useRef<HTMLDivElement | null>(null);
  const holdStageRef = useRef<HTMLDivElement | null>(null);
  const replaceBInputRef = useRef<HTMLInputElement | null>(null);
  const addFileInputRef = useRef<HTMLInputElement | null>(null);

  const sessionSwings = useMemo(
    () => (allSwings && allSwings.length >= 2 ? allSwings : [swingA, swingB]),
    [allSwings, swingA, swingB],
  );
  const practiceSummary = useMemo(
    () => summarizeForehandPracticeSet(sessionSwings, swingA.isMyReference ? swingA.id : null),
    [sessionSwings, swingA.id, swingA.isMyReference],
  );

  // Default to Side-by-side on wide screens and Hold-to-Compare on narrow screens (both toggleable anytime!)
  const [layoutMode, setLayoutMode] = useState<CompareLayoutMode>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 900 ? 'hold_flip' : 'side_by_side',
  );
  const [isHoldingRef, setIsHoldingRef] = useState(false);
  const [tapShowRef, setTapShowRef] = useState(false);
  const [activePhase, setActivePhase] = useState<SyncPhase>('at_mark');
  const [mobilePanel, setMobilePanel] = useState<'A' | 'B'>('B');
  const [showGuides, setShowGuides] = useState(true);
  const [isPlayingBoth, setIsPlayingBoth] = useState(false);
  const [videoATimeSec, setVideoATimeSec] = useState<number>(swingA.contactMark.timestampSec);
  const [videoBTimeSec, setVideoBTimeSec] = useState<number>(swingB.contactMark.timestampSec);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [stageAAspect, setStageAAspect] = useState(16 / 9);
  const [stageBAspect, setStageBAspect] = useState(16 / 9);
  const [holdStageAspect, setHoldStageAspect] = useState(16 / 9);
  const [whyOpen, setWhyOpen] = useState(false);

  // Local-only Coach Recap modal state (images OFF by default!)
  const [recapOpen, setRecapOpen] = useState(false);
  const [recapIncludeImages, setRecapIncludeImages] = useState(false);
  const [recapOutcome, setRecapOutcome] = useState<RecapRenderOutcome | null>(null);
  const [recapRendering, setRecapRendering] = useState(false);
  const [copiedRecapText, setCopiedRecapText] = useState(false);

  const showingReferenceInHold = isHoldingRef || tapShowRef;

  const comparison = useMemo(() => compareForehandSwings(swingA, swingB), [swingA, swingB]);
  const evalA = useMemo(() => evaluateForehandPosition(swingA), [swingA]);
  const evalB = useMemo(() => evaluateForehandPosition(swingB), [swingB]);

  const activeCheckpoint = useMemo(
    () => comparison.checkpoints.find((c) => c.phase === activePhase) ?? comparison.checkpoints[1],
    [comparison.checkpoints, activePhase],
  );

  // Measure real stage container aspect ratios so portrait & landscape guides align pixel-accurately
  useEffect(() => {
    const measure = () => {
      if (stageARef.current) {
        const r = stageARef.current.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) setStageAAspect(r.width / r.height);
      }
      if (stageBRef.current) {
        const r = stageBRef.current.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) setStageBAspect(r.width / r.height);
      }
      if (holdStageRef.current) {
        const r = holdStageRef.current.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) setHoldStageAspect(r.width / r.height);
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      if (stageARef.current) ro.observe(stageARef.current);
      if (stageBRef.current) ro.observe(stageBRef.current);
      if (holdStageRef.current) ro.observe(holdStageRef.current);
      return () => ro.disconnect();
    }
    return undefined;
  }, [mobilePanel, layoutMode]);

  // Bulletproof Hold-to-Compare release handling: pointerup anywhere, blur, visibilitychange, and desktop R key!
  useEffect(() => {
    const releaseHold = () => setIsHoldingRef(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        recapOpen
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'r' && layoutMode === 'hold_flip') {
        setIsHoldingRef(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'r') {
        setIsHoldingRef(false);
      }
    };
    const onVis = () => {
      if (document.hidden) {
        setIsHoldingRef(false);
        videoARef.current?.pause();
        videoBRef.current?.pause();
        setIsPlayingBoth(false);
      }
    };

    window.addEventListener('pointerup', releaseHold);
    window.addEventListener('pointercancel', releaseHold);
    window.addEventListener('blur', releaseHold);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pointerup', releaseHold);
      window.removeEventListener('pointercancel', releaseHold);
      window.removeEventListener('blur', releaseHold);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [layoutMode, recapOpen]);

  const seekBothToPhase = useCallback(
    (phase: SyncPhase) => {
      const target = comparison.checkpoints.find((c) => c.phase === phase);
      if (!target) return;
      setActivePhase(phase);
      setIsPlayingBoth(false);
      setPlaybackError(null);

      const vA = videoARef.current;
      const vB = videoBRef.current;
      if (vA) {
        vA.pause();
        if (target.availableA && target.timeASec !== null) {
          setVideoATimeSec(target.timeASec);
          try {
            vA.currentTime = target.timeASec;
          } catch {
            // ignore jsdom
          }
        }
      }
      if (vB) {
        vB.pause();
        if (target.availableB && target.timeBSec !== null) {
          setVideoBTimeSec(target.timeBSec);
          try {
            vB.currentTime = target.timeBSec;
          } catch {
            // ignore jsdom
          }
        }
      }
    },
    [comparison.checkpoints],
  );

  // Sync initial playheads cleanly when active pair changes
  useEffect(() => {
    setActivePhase('at_mark');
    setIsPlayingBoth(false);
    setPlaybackError(null);
    setIsHoldingRef(false);
    setTapShowRef(false);
    setVideoATimeSec(swingA.contactMark.timestampSec);
    setVideoBTimeSec(swingB.contactMark.timestampSec);

    const vA = videoARef.current;
    const vB = videoBRef.current;
    if (vA) {
      try {
        vA.pause();
        vA.currentTime = swingA.contactMark.timestampSec;
      } catch {
        // ignore jsdom
      }
    }
    if (vB) {
      try {
        vB.pause();
        vB.currentTime = swingB.contactMark.timestampSec;
      } catch {
        // ignore jsdom
      }
    }
  }, [swingA.id, swingB.id, swingA.contactMark.timestampSec, swingB.contactMark.timestampSec, layoutMode]);

  // Keep videoATimeSec / videoBTimeSec faithfully synchronized to the actual displayed frame
  useEffect(() => {
    const vA = videoARef.current;
    const vB = videoBRef.current;
    const syncA = () => {
      if (vA && Number.isFinite(vA.currentTime)) setVideoATimeSec(vA.currentTime);
    };
    const syncB = () => {
      if (vB && Number.isFinite(vB.currentTime)) setVideoBTimeSec(vB.currentTime);
    };
    const onError = () => {
      videoARef.current?.pause();
      videoBRef.current?.pause();
      setIsPlayingBoth(false);
      setPlaybackError(
        'One video decoder paused unexpectedly. Still-frame comparison at your marks remains available.',
      );
    };

    vA?.addEventListener('timeupdate', syncA);
    vA?.addEventListener('seeked', syncA);
    vA?.addEventListener('error', onError);
    vB?.addEventListener('timeupdate', syncB);
    vB?.addEventListener('seeked', syncB);
    vB?.addEventListener('error', onError);
    return () => {
      vA?.removeEventListener('timeupdate', syncA);
      vA?.removeEventListener('seeked', syncA);
      vA?.removeEventListener('error', onError);
      vB?.removeEventListener('timeupdate', syncB);
      vB?.removeEventListener('seeked', syncB);
      vB?.removeEventListener('error', onError);
    };
  }, [swingA.id, swingB.id, layoutMode]);

  const togglePlaySynced = () => {
    const vA = videoARef.current;
    const vB = videoBRef.current;
    if (!vA || !vB) return;

    if (isPlayingBoth) {
      vA.pause();
      vB.pause();
      setIsPlayingBoth(false);
      if (Number.isFinite(vA.currentTime)) setVideoATimeSec(vA.currentTime);
      if (Number.isFinite(vB.currentTime)) setVideoBTimeSec(vB.currentTime);
      return;
    }

    setPlaybackError(null);
    const leadInA = Math.min(0.35, Math.max(0, swingA.contactMark.timestampSec - swingA.trimWindow.startSec));
    const leadInB = Math.min(0.35, Math.max(0, swingB.contactMark.timestampSec - swingB.trimWindow.startSec));
    const sharedLeadIn = comparison.sharedRealTimeAllowed ? Math.min(leadInA, leadInB) : 0.35;
    const startA = Math.max(
      swingA.trimWindow.startSec,
      swingA.contactMark.timestampSec - (comparison.sharedRealTimeAllowed ? sharedLeadIn : leadInA),
    );
    const startB = Math.max(
      swingB.trimWindow.startSec,
      swingB.contactMark.timestampSec - (comparison.sharedRealTimeAllowed ? sharedLeadIn : leadInB),
    );

    vA.playbackRate = 0.25;
    vB.playbackRate = 0.25;
    setVideoATimeSec(startA);
    setVideoBTimeSec(startB);
    try {
      vA.currentTime = startA;
      vB.currentTime = startB;
    } catch {
      // ignore jsdom
    }
    setIsPlayingBoth(true);
    void Promise.allSettled([vA.play(), vB.play()]).then((results) => {
      if (results.every((r) => r.status === 'rejected')) {
        setIsPlayingBoth(false);
      }
    });
  };

  useEffect(() => {
    if (!isPlayingBoth) return;
    const endA = Math.min(swingA.trimWindow.endSec, swingA.contactMark.timestampSec + 0.35);
    const endB = Math.min(swingB.trimWindow.endSec, swingB.contactMark.timestampSec + 0.35);
    const id = window.setInterval(() => {
      const vA = videoARef.current;
      const vB = videoBRef.current;
      if (!vA || !vB) return;
      if (Number.isFinite(vA.currentTime)) setVideoATimeSec(vA.currentTime);
      if (Number.isFinite(vB.currentTime)) setVideoBTimeSec(vB.currentTime);
      if (vA.currentTime >= endA || vB.currentTime >= endB) {
        vA.pause();
        vB.pause();
        setIsPlayingBoth(false);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [isPlayingBoth, swingA, swingB]);

  // Render local Coach Recap preview whenever opened or image toggle changes
  useEffect(() => {
    if (!recapOpen || !practiceSummary) return;
    let cancelled = false;
    setRecapRendering(true);
    const textModel = buildForehandRecapText({
      summary: practiceSummary,
      includeImages: recapIncludeImages,
    });
    const imgs = [swingA, swingB]
      .filter((s) => Boolean(s.contactMark.thumbnailDataUrl))
      .map((s) => ({
        label: s.isMyReference ? `My reference (${s.label})` : s.label,
        timestampText: `${s.contactMark.timestampSec.toFixed(2)}s`,
        provenanceText: s.contactMark.kind === 'between_frames' ? 'Marked between frames' : 'Marked by you',
        dataUrl: s.contactMark.thumbnailDataUrl!,
      }));

    void renderPracticeRecapCard({
      textModel,
      images: imgs,
      includeImages: recapIncludeImages,
    }).then((res) => {
      if (!cancelled) {
        setRecapOutcome(res);
        setRecapRendering(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [recapOpen, recapIncludeImages, practiceSummary, swingA, swingB]);

  const tolA = Math.max(0.015, Math.min(0.025, (swingA.estimatedFrameStepSec ?? 1 / 30) * 0.6));
  const tolB = Math.max(0.015, Math.min(0.025, (swingB.estimatedFrameStepSec ?? 1 / 30) * 0.6));
  const isVideoAOnMark =
    !isPlayingBoth && Math.abs(videoATimeSec - swingA.contactMark.timestampSec) <= tolA;
  const isVideoBOnMark =
    !isPlayingBoth && Math.abs(videoBTimeSec - swingB.contactMark.timestampSec) <= tolB;
  const isAwayFromMarks = !isPlayingBoth && (!isVideoAOnMark || !isVideoBOnMark);

  const handleSetCameraViewRelation = (relation: CameraViewRelation) => {
    const next = { ...swingB, sameCameraViewAsReference: relation };
    if (onUpdateSwing) {
      onUpdateSwing(next);
    } else {
      onUpdateSwingB(next);
    }
  };

  const canAddMoreSwings = sessionSwings.length < 4;
  const canPickFromSameVideo =
    Boolean(onAddSwingFromSameVideo) && canAddMoreSwings && swingA.video.durationSec >= 4.0;

  const computeGuidesForSwing = (
    swing: ForehandSwingAttempt,
    evalRes: ReturnType<typeof evaluateForehandPosition>,
    stageAspect: number,
    isOnMark: boolean,
  ) => {
    const aspect = getUprightVideoAspect(swing.video);
    const hipPct =
      showGuides &&
      isOnMark &&
      evalRes.canShowHipGuide &&
      swing.poseSnapshot.hipMidpointNormX !== null
        ? mapVideoNormToContainerPct({
            normX: swing.poseSnapshot.hipMidpointNormX,
            normY: swing.poseSnapshot.hipMidpointNormY ?? 0.55,
            videoAspect: aspect,
            containerAspect: stageAspect,
            isMirrored: swing.isMirrored,
          })
        : null;
    const ballBound = isBallPointBoundToMark(swing.contactMark.ballPoint, swing.contactMark);
    const ballPct =
      showGuides &&
      isOnMark &&
      evalRes.canShowBallDot &&
      ballBound &&
      swing.contactMark.ballPoint !== null
        ? mapVideoNormToContainerPct({
            normX: swing.contactMark.ballPoint.normX,
            normY: swing.contactMark.ballPoint.normY,
            videoAspect: aspect,
            containerAspect: stageAspect,
            isMirrored: swing.isMirrored,
          })
        : null;
    return { hipPct, ballPct };
  };

  const renderSideBySidePanel = (
    panelKey: 'A' | 'B',
    swing: ForehandSwingAttempt,
    evalRes: ReturnType<typeof evaluateForehandPosition>,
    videoRef: React.RefObject<HTMLVideoElement | null>,
    stageRef: React.RefObject<HTMLDivElement | null>,
    stageAspect: number,
    displayedTimeSec: number,
    isOnMark: boolean,
    onToggleRef: () => void,
    onEdit: () => void,
    availableAtPhase: boolean,
    targetTimeSec: number | null,
  ) => {
    const { hipPct, ballPct } = computeGuidesForSwing(swing, evalRes, stageAspect, isOnMark);

    return (
      <article
        id={`forehand-compare-panel-${panelKey}`}
        className="forehand-compare-card"
        data-mobile-visible={mobilePanel === panelKey}
      >
        <div className="forehand-compare-card-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="badge badge-lime" style={{ fontWeight: 700 }}>
              {swing.label}
            </span>
            {swing.isMyReference && <span className="badge badge-ok">My reference</span>}
            {swing.resultTag && swing.resultTag !== 'not_sure' && (
              <span className="badge">
                {swing.resultTag.charAt(0).toUpperCase() + swing.resultTag.slice(1)}
              </span>
            )}
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {displayedTimeSec.toFixed(2)}s
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onToggleRef}
              title="Designate as the swing you want to repeat"
            >
              <Star size={12} />
              <span>{swing.isMyReference ? 'Reference ✓' : 'Use as reference'}</span>
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onEdit}>
              Edit mark
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          className={`forehand-compare-stage${swing.video.orientation === 'portrait' ? ' forehand-stage-portrait' : ''}`}
        >
          <video
            ref={videoRef}
            src={swing.video.objectUrl}
            playsInline
            muted
            preload="auto"
            className="forehand-stage-video"
            style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
            onLoadedMetadata={() => {
              if (videoRef.current && targetTimeSec !== null) {
                videoRef.current.currentTime = targetTimeSec;
              }
            }}
          />
          {hipPct && (
            <div
              className="forehand-hip-line"
              style={{ left: `${hipPct.leftPct}%` }}
              aria-label={`${swing.label} hip line`}
            />
          )}
          {ballPct && (
            <div
              className="forehand-ball-marker"
              style={{ left: `${ballPct.leftPct}%`, top: `${ballPct.topPct}%` }}
              aria-label={`${swing.label} marked ball`}
            />
          )}
          {!availableAtPhase && activePhase !== 'at_mark' && !isPlayingBoth && (
            <div className="forehand-unavailable-pill">
              Requested {activePhase} offset falls outside {swing.label}’s clip
            </div>
          )}
          {!isPlayingBoth && !isOnMark && activePhase === 'at_mark' && (
            <div className="forehand-unavailable-pill">
              Paused off mark ({displayedTimeSec.toFixed(2)}s) · guides hidden
            </div>
          )}
        </div>

        {swing.contactMark.kind === 'between_frames' && swing.contactMark.thumbnailDataUrl && (
          <div className="forehand-between-compact">
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Between frames: {swing.contactMark.timestampSec.toFixed(3)}s –{' '}
              {(swing.contactMark.intervalEndSec ?? swing.contactMark.timestampSec).toFixed(3)}s
            </span>
            <div className="forehand-between-mini-row">
              <img
                src={swing.contactMark.thumbnailDataUrl}
                alt={`${swing.label} frame before contact`}
                className="forehand-between-mini-img"
                style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
              />
              {swing.contactMark.intervalEndThumbnailDataUrl && (
                <img
                  src={swing.contactMark.intervalEndThumbnailDataUrl}
                  alt={`${swing.label} frame after contact`}
                  className="forehand-between-mini-img"
                  style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                />
              )}
            </div>
          </div>
        )}
      </article>
    );
  };

  // Single-player Hold-to-Compare guides (instantly flips with zero layout shift!)
  const activeHoldSwing = showingReferenceInHold ? swingA : swingB;
  const activeHoldEval = showingReferenceInHold ? evalA : evalB;
  const activeHoldGuides = computeGuidesForSwing(
    activeHoldSwing,
    activeHoldEval,
    holdStageAspect,
    activePhase === 'at_mark' && !isPlayingBoth,
  );

  const showSeparateObservation =
    comparison.observation.trim().toLowerCase() !== comparison.headline.trim().toLowerCase();

  return (
    <main className="page-container forehand-compare-page">
      {/* Multi-Swing Practice Takeaway Banner (concise, evidence-backed, directly above player!) */}
      {practiceSummary && practiceSummary.isMultiAttemptSet && (
        <section id="forehand-practice-takeaway" className="panel forehand-takeaway-banner">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="section-label" style={{ margin: 0 }}>
              Practice set · {practiceSummary.distinctFollowUpCount} swings vs {practiceSummary.reference.label}
            </span>
            <p id="forehand-takeaway-headline" style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
              {practiceSummary.headline}
            </p>
            <p className="finding-sub" style={{ margin: 0, fontSize: 13 }}>
              {practiceSummary.detail}
            </p>
          </div>
          {practiceSummary.highlightSwingId &&
            practiceSummary.highlightButtonLabel &&
            onSelectCompareTarget && (
              <button
                id="btn-forehand-show-highlight"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                onClick={() => onSelectCompareTarget(practiceSummary.highlightSwingId!)}
              >
                {practiceSummary.highlightButtonLabel}
              </button>
            )}
        </section>
      )}

      {/* Compact Top Finding Header */}
      <div className="forehand-compact-header">
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="section-label" style={{ margin: 0 }}>
              {swingA.isMyReference ? `My reference (${swingA.label})` : swingA.label} vs {swingB.label}
            </span>
            {!comparison.sharedRealTimeAllowed && (
              <span className="badge badge-warn">Visual alignment · Speed not confirmed</span>
            )}
          </div>
          <h1 id="forehand-compare-headline" className="forehand-headline">
            {comparison.headline}
          </h1>
          {showSeparateObservation && (
            <p className="finding-sub" style={{ margin: '4px 0 0' }}>
              {comparison.observation}
            </p>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {rallyCompareReturn && (
            <button
              id="btn-compare-back-to-rally"
              type="button"
              className="btn btn-sm btn-secondary-lime"
              onClick={rallyCompareReturn.onBackToRally}
            >
              <ArrowLeft size={14} />
              <span>Back to rally</span>
            </button>
          )}

          {/* Layout Mode Switch: Single-Player Hold/Flip vs Side-by-Side */}
          <div className="consistency-phase-pills" role="group" aria-label="Comparison view layout">
            <button
              id="btn-layout-hold-flip"
              type="button"
              className="speed-pill"
              data-active={layoutMode === 'hold_flip'}
              onClick={() => setLayoutMode('hold_flip')}
            >
              <Layers size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
              Hold / Flip
            </button>
            <button
              id="btn-layout-side-by-side"
              type="button"
              className="speed-pill"
              data-active={layoutMode === 'side_by_side'}
              onClick={() => setLayoutMode('side_by_side')}
            >
              <Columns2 size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
              Side by side
            </button>
          </div>

          {layoutMode === 'side_by_side' && (
            <button
              id="btn-forehand-compare-back"
              type="button"
              className="btn btn-sm"
              onClick={() => (onEditSwing ? onEditSwing(swingB.id) : onEditSwingA())}
            >
              <ArrowLeft size={14} />
              <span>Edit mark</span>
            </button>
          )}

          <button
            id="btn-forehand-coach-recap"
            type="button"
            className="btn btn-sm"
            onClick={() => setRecapOpen(true)}
          >
            <Share2 size={13} />
            <span>Coach recap</span>
          </button>
        </div>
      </div>

      {/* Compact camera-view confirmation when comparing independent files */}
      {comparison.needsCameraViewConfirmation && (
        <div id="forehand-camera-view-prompt" className="forehand-inline-direction">
          <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
            Same side view as reference?
          </span>
          <div className="consistency-phase-pills" role="group" aria-label="Same side view as reference">
            {(
              [
                { id: 'same_confirmed', label: 'Yes' },
                { id: 'different', label: 'Different view' },
                { id: 'not_sure', label: 'Not sure' },
              ] as Array<{ id: CameraViewRelation; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                id={`btn-cam-view-${opt.id}`}
                type="button"
                className="speed-pill"
                data-active={swingB.sameCameraViewAsReference === opt.id}
                onClick={() => handleSetCameraViewRelation(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {playbackError && (
        <div className="alert-box alert-box-warn" role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{playbackError}</span>
        </div>
      )}

      {comparison.isSameDeliveryWarning && comparison.sameDeliveryMessage && (
        <div className="alert-box alert-box-warn" role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{comparison.sameDeliveryMessage}</span>
        </div>
      )}

      {comparison.outcomeNote && (
        <div id="forehand-outcome-note" className="alert-box alert-box-info">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{comparison.outcomeNote}</span>
        </div>
      )}

      {/* === MODE 1: SIGNATURE SINGLE-PLAYER "HOLD TO COMPARE" (zero flash, zero resize!) === */}
      {layoutMode === 'hold_flip' ? (
        <section id="forehand-hold-compare-card" className="forehand-compare-card">
          <div className="forehand-compare-card-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                id="hold-compare-active-badge"
                className={`badge ${showingReferenceInHold ? 'badge-ok' : 'badge-lime'}`}
                style={{ fontWeight: 700 }}
              >
                {showingReferenceInHold
                  ? `Showing: My reference (${swingA.label})`
                  : `Showing: ${swingB.label}`}
              </span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {activeHoldSwing.contactMark.timestampSec.toFixed(2)}s
              </span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                id="btn-fh-compare-toggle-guides"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setShowGuides((v) => !v)}
              >
                {showGuides ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showGuides ? 'Hide guides' : 'Show guides'}</span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => (onEditSwing ? onEditSwing(activeHoldSwing.id) : onEditSwingB())}
              >
                Edit mark
              </button>
            </div>
          </div>

          {/* Preloaded dual-layer frame stage: instant opacity switch with ZERO layout jump or blank flash! */}
          <div
            ref={holdStageRef}
            id="forehand-hold-stage"
            className={`forehand-hold-stage${swingB.video.orientation === 'portrait' ? ' forehand-stage-portrait' : ''}`}
          >
            {/* Layer 1: Active follow-up swing (live video + preloaded still) */}
            <div
              className="forehand-hold-layer"
              style={{ opacity: showingReferenceInHold ? 0 : 1 }}
              aria-hidden={showingReferenceInHold}
            >
              {swingB.contactMark.thumbnailDataUrl && activePhase === 'at_mark' ? (
                <img
                  src={swingB.contactMark.thumbnailDataUrl}
                  alt={`${swingB.label} marked frame`}
                  className="forehand-stage-video"
                  style={swingB.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                />
              ) : (
                <video
                  ref={videoBRef}
                  src={swingB.video.objectUrl}
                  playsInline
                  muted
                  preload="auto"
                  className="forehand-stage-video"
                  style={swingB.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                  onLoadedMetadata={() => {
                    if (videoBRef.current) {
                      videoBRef.current.currentTime =
                        activeCheckpoint.timeBSec ?? swingB.contactMark.timestampSec;
                    }
                  }}
                />
              )}
            </div>

            {/* Layer 2: Preloaded Reference swing (ready in DOM for 0ms flip!) */}
            <div
              className="forehand-hold-layer"
              style={{ opacity: showingReferenceInHold ? 1 : 0 }}
              aria-hidden={!showingReferenceInHold}
            >
              {swingA.contactMark.thumbnailDataUrl && activePhase === 'at_mark' ? (
                <img
                  src={swingA.contactMark.thumbnailDataUrl}
                  alt={`My reference (${swingA.label}) marked frame`}
                  className="forehand-stage-video"
                  style={swingA.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                />
              ) : (
                <video
                  ref={videoARef}
                  src={swingA.video.objectUrl}
                  playsInline
                  muted
                  preload="auto"
                  className="forehand-stage-video"
                  style={swingA.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                  onLoadedMetadata={() => {
                    if (videoARef.current) {
                      videoARef.current.currentTime =
                        activeCheckpoint.timeASec ?? swingA.contactMark.timestampSec;
                    }
                  }}
                />
              )}
            </div>

            {/* Guides bound strictly to whichever swing is currently visible */}
            {activeHoldGuides.hipPct && (
              <div
                id="hold-compare-hip-guide"
                className="forehand-hip-line"
                style={{ left: `${activeHoldGuides.hipPct.leftPct}%` }}
                aria-label={`${activeHoldSwing.label} hip line`}
              />
            )}
            {activeHoldGuides.ballPct && (
              <div
                id="hold-compare-ball-dot"
                className="forehand-ball-marker"
                style={{
                  left: `${activeHoldGuides.ballPct.leftPct}%`,
                  top: `${activeHoldGuides.ballPct.topPct}%`,
                }}
                aria-label={`${activeHoldSwing.label} marked ball`}
              />
            )}
          </div>

          {/* Signature Hold-to-Compare + Accessible Tap Toggle Bar */}
          <div className="forehand-hold-controls">
            <button
              id="btn-hold-to-compare"
              type="button"
              className={`btn forehand-hold-btn ${isHoldingRef ? 'btn-primary' : 'btn-secondary-lime'}`}
              onPointerDown={(e) => {
                e.preventDefault();
                setTapShowRef(false);
                setIsHoldingRef(true);
              }}
              onMouseDown={() => {
                setTapShowRef(false);
                setIsHoldingRef(true);
              }}
              onPointerUp={() => setIsHoldingRef(false)}
              onMouseUp={() => setIsHoldingRef(false)}
              onPointerCancel={() => setIsHoldingRef(false)}
              onLostPointerCapture={() => setIsHoldingRef(false)}
            >
              <Hand size={16} />
              <span>
                {isHoldingRef
                  ? `Showing Reference (${swingA.label}) — release to return`
                  : `Hold to see Reference (${swingA.label})`}
              </span>
            </button>

            <button
              id="btn-tap-flip-compare"
              type="button"
              className="btn btn-sm"
              aria-pressed={tapShowRef}
              onClick={() => {
                setIsHoldingRef(false);
                setTapShowRef((v) => !v);
              }}
            >
              <ArrowLeftRight size={14} />
              <span>{tapShowRef ? `Show ${swingB.label}` : `Switch to ${swingA.label}`}</span>
            </button>

            <span className="finding-sub" style={{ margin: 0, fontSize: 11.5 }}>
              Hold button (or press R on keyboard) to flip instantly without moving the frame.
            </span>
          </div>
        </section>
      ) : (
        <>
          {/* === MODE 2: SYNCHRONIZED SIDE-BY-SIDE VIEW === */}
          <section className="panel forehand-sync-bar" aria-label="Synchronized forehand checkpoints">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <div className="consistency-phase-pills" role="group" aria-label="Swing checkpoint">
                {comparison.checkpoints.map((cp) => (
                  <button
                    key={cp.phase}
                    id={`btn-fh-sync-${cp.phase}`}
                    type="button"
                    className="speed-pill"
                    data-active={
                      activePhase === cp.phase &&
                      !isPlayingBoth &&
                      (cp.phase !== 'at_mark' || !isAwayFromMarks)
                    }
                    onClick={() => seekBothToPhase(cp.phase)}
                  >
                    {cp.label}
                  </button>
                ))}
              </div>

              <button
                id="btn-fh-replay-both"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={togglePlaySynced}
              >
                {isPlayingBoth ? <Pause size={14} /> : <Play size={14} />}
                <span>
                  {isPlayingBoth
                    ? 'Pause'
                    : comparison.sharedRealTimeAllowed
                      ? 'Replay both (0.25×)'
                      : 'Preview both around marks'}
                </span>
              </button>

              {isAwayFromMarks && (
                <button
                  id="btn-fh-return-to-marks"
                  type="button"
                  className="btn btn-sm btn-secondary-lime"
                  onClick={() => seekBothToPhase('at_mark')}
                >
                  <RotateCcw size={13} />
                  <span>Return to my marks</span>
                </button>
              )}

              <button
                id="btn-fh-compare-toggle-guides"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setShowGuides((v) => !v)}
              >
                {showGuides ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showGuides ? 'Hide guides' : 'Show guides'}</span>
              </button>
            </div>

            <span className="finding-sub" style={{ margin: 0, fontSize: 12 }}>
              {activeCheckpoint.offsetNote}
            </span>
          </section>

          <div className="forehand-mobile-ab-switch" role="tablist" aria-label="Switch swings on mobile">
            <button
              id="btn-mobile-fh-a"
              type="button"
              role="tab"
              aria-selected={mobilePanel === 'A'}
              className="speed-pill"
              data-active={mobilePanel === 'A'}
              onClick={() => setMobilePanel('A')}
            >
              {swingA.label}
              {swingA.isMyReference ? ' · Ref' : ''}
            </button>
            <button
              id="btn-mobile-fh-b"
              type="button"
              role="tab"
              aria-selected={mobilePanel === 'B'}
              className="speed-pill"
              data-active={mobilePanel === 'B'}
              onClick={() => setMobilePanel('B')}
            >
              {swingB.label}
              {swingB.isMyReference ? ' · Ref' : ''}
            </button>
          </div>

          <section className="forehand-compare-grid" aria-label="Forehand comparison frames">
            {renderSideBySidePanel(
              'A',
              swingA,
              evalA,
              videoARef,
              stageARef,
              stageAAspect,
              videoATimeSec,
              isVideoAOnMark,
              () =>
                onSelectReference
                  ? onSelectReference(swingA.id)
                  : onUpdateSwingA({ ...swingA, isMyReference: !swingA.isMyReference }),
              () => (onEditSwing ? onEditSwing(swingA.id) : onEditSwingA()),
              activeCheckpoint.availableA,
              activeCheckpoint.timeASec,
            )}
            {renderSideBySidePanel(
              'B',
              swingB,
              evalB,
              videoBRef,
              stageBRef,
              stageBAspect,
              videoBTimeSec,
              isVideoBOnMark,
              () =>
                onSelectReference
                  ? onSelectReference(swingB.id)
                  : onUpdateSwingB({ ...swingB, isMyReference: !swingB.isMyReference }),
              () => (onEditSwing ? onEditSwing(swingB.id) : onEditSwingB()),
              activeCheckpoint.availableB,
              activeCheckpoint.timeBSec,
            )}
          </section>
        </>
      )}

      {/* Horizontal Attempt Strip (1 Reference + up to 3 follow-ups — standalone Forehand mode only) */}
      {!rallyCompareReturn && (
        <section id="forehand-attempt-strip" className="panel forehand-attempt-strip" aria-label="Forehand session swings">
          <div className="finding-card-top" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="section-label" style={{ margin: 0 }}>
              Your swings ({sessionSwings.length} of 4 max)
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {canPickFromSameVideo && (
                <button
                  id="btn-strip-add-same-video"
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={onAddSwingFromSameVideo}
                >
                  <Scissors size={13} />
                  <span>Mark next swing</span>
                </button>
              )}
              {canAddMoreSwings && onAddSwingFromFile && (
                <button
                  id="btn-strip-add-file"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => addFileInputRef.current?.click()}
                >
                  <Plus size={13} />
                  <span>Add video</span>
                </button>
              )}
              <button
                id="btn-forehand-replace-b"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => replaceBInputRef.current?.click()}
              >
                <Upload size={13} />
                <span>Replace {swingB.label}</span>
              </button>
              {onUndoLastSwing && sessionSwings.length > 2 && (
                <button
                  id="btn-strip-undo-last"
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={onUndoLastSwing}
                >
                  <Undo2 size={13} />
                  <span>Remove last</span>
                </button>
              )}
            </div>
          </div>

          <div className="forehand-attempt-row">
            {sessionSwings.map((s) => {
              const isRef = s.id === swingA.id;
              const isActiveTarget = s.id === swingB.id;
              const followUpInfo = practiceSummary?.followUps.find((f) => f.swing.id === s.id);
              return (
                <div
                  key={s.id}
                  className="forehand-attempt-chip"
                  data-active={isActiveTarget}
                  data-reference={isRef}
                >
                  <button
                    id={`btn-attempt-select-${s.id}`}
                    type="button"
                    className="forehand-attempt-main-btn"
                    onClick={() => {
                      if (!isRef && onSelectCompareTarget) {
                        onSelectCompareTarget(s.id);
                      } else if (onEditSwing) {
                        onEditSwing(s.id);
                      }
                    }}
                  >
                    {s.contactMark.thumbnailDataUrl ? (
                      <img
                        src={s.contactMark.thumbnailDataUrl}
                        alt={s.label}
                        className="forehand-attempt-thumb"
                        style={s.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                      />
                    ) : (
                      <div className="forehand-attempt-thumb forehand-attempt-thumb-empty mono">
                        {s.contactMark.timestampSec.toFixed(1)}s
                      </div>
                    )}
                    <div className="forehand-attempt-meta">
                      <span className="forehand-attempt-title">
                        {isRef ? `★ ${s.label}` : s.label}
                      </span>
                      <span className="forehand-attempt-tag">
                        {isRef ? 'My reference' : followUpInfo?.shortTag ?? `${s.contactMark.timestampSec.toFixed(1)}s`}
                      </span>
                    </div>
                  </button>
                  {!isRef && onSelectReference && (
                    <button
                      type="button"
                      className="forehand-attempt-ref-btn"
                      title={`Make ${s.label} my reference`}
                      onClick={() => onSelectReference(s.id)}
                    >
                      Use as ref
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <input
            ref={addFileInputRef}
            id="input-forehand-add-file"
            type="file"
            accept="video/*,.mp4,.mov,.webm,.m4v"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f && onAddSwingFromFile) onAddSwingFromFile(f);
            }}
          />
          <input
            ref={replaceBInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.webm,.m4v"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onReplaceSwingBFromFile(f);
            }}
          />
        </section>
      )}

      {/* Next practice question + Return / Try another set + Why this result */}
      <section className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="finding-card-top" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ flex: '1 1 260px' }}>
            <span className="section-label" style={{ margin: 0 }}>
              Next practice question
            </span>
            <p className="finding-sub" style={{ margin: '4px 0 0' }}>
              {practiceSummary ? practiceSummary.nextPracticeQuestion : comparison.nextPracticeQuestion}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {rallyCompareReturn ? (
              <button
                id="btn-compare-back-to-rally-footer"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={rallyCompareReturn.onBackToRally}
              >
                <ArrowLeft size={13} />
                <span>Back to rally</span>
              </button>
            ) : (
              <>
                {onTryAnotherSet && (
                  <button
                    id="btn-forehand-try-another-set"
                    type="button"
                    className="btn btn-sm btn-secondary-lime"
                    onClick={onTryAnotherSet}
                  >
                    <RotateCcw size={13} />
                    <span>Try another set (keep reference)</span>
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={onNewVideo}>
                  <Film size={13} />
                  <span>New video</span>
                </button>
              </>
            )}
          </div>
        </div>

        <section className="collapsible-panel" style={{ marginTop: 4 }}>
          <button
            id="btn-fh-compare-why"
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
            <div className="collapsible-body">
              <ul className="limitation-list" style={{ margin: 0 }}>
                {comparison.whyDetails.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
                <li>
                  Contact frames and ball dots are marked by you; hip lines come from the on-device
                  pose model. Replay 360 never stretches or warps two swings to match.
                </li>
              </ul>
            </div>
          )}
        </section>
      </section>

      {/* Local-Only Coach Recap Modal (images OFF by default, preview before save, zero uploads) */}
      {recapOpen && practiceSummary && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Forehand Coach Recap">
          <div className="modal-card panel" style={{ maxWidth: 640, width: '94vw', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="finding-card-top" style={{ marginBottom: 10 }}>
              <div>
                <span className="section-label" style={{ margin: 0 }}>
                  On-device export · Nothing uploaded
                </span>
                <h2 style={{ margin: '2px 0 0', fontSize: 18 }}>Forehand Coach Recap</h2>
              </div>
              <button
                id="btn-close-fh-recap"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setRecapOpen(false)}
                aria-label="Close recap"
              >
                <X size={16} />
              </button>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                color: 'var(--text-primary)',
                marginBottom: 12,
                cursor: 'pointer',
              }}
            >
              <input
                id="chk-fh-recap-images"
                type="checkbox"
                checked={recapIncludeImages}
                onChange={(e) => setRecapIncludeImages(e.target.checked)}
              />
              <span>Include marked frame stills in PNG recap (off by default for privacy)</span>
            </label>

            {recapRendering && (
              <p className="finding-sub" style={{ fontSize: 13 }}>
                Generating local recap preview…
              </p>
            )}

            {recapOutcome && recapOutcome.ok && (
              <div style={{ marginBottom: 12 }}>
                <img
                  id="fh-recap-preview-img"
                  src={recapOutcome.dataUrl}
                  alt="Forehand practice recap preview"
                  style={{ width: '100%', borderRadius: 8, border: '1px solid var(--border-subtle)' }}
                />
              </div>
            )}

            {recapOutcome && !recapOutcome.ok && (
              <div className="alert-box alert-box-warn" style={{ marginBottom: 12 }}>
                <AlertCircle size={15} />
                <span>{recapOutcome.errorMessage}</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                id="btn-copy-fh-recap-text"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  const text =
                    recapOutcome?.textSummary ??
                    buildForehandRecapText({
                      summary: practiceSummary,
                      includeImages: recapIncludeImages,
                    }).plainTextSummary;
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(text);
                  }
                  setCopiedRecapText(true);
                  window.setTimeout(() => setCopiedRecapText(false), 1800);
                }}
              >
                {copiedRecapText ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedRecapText ? 'Copied text' : 'Copy text recap'}</span>
              </button>

              {recapOutcome?.ok && (
                <a
                  id="btn-download-fh-recap-png"
                  href={recapOutcome.dataUrl}
                  download="replay360-forehand-recap.png"
                  className="btn btn-sm btn-secondary-lime"
                >
                  <Download size={14} />
                  <span>Save PNG</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

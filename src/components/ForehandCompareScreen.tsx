import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Film,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Star,
  Upload,
} from 'lucide-react';
import {
  compareForehandSwings,
  evaluateForehandPosition,
  getUprightVideoAspect,
  isBallPointBoundToMark,
  mapVideoNormToContainerPct,
} from '../analysis/forehandAnalyzer';
import type { CameraViewRelation, ForehandSwingAttempt } from '../types/forehand';

interface ForehandCompareScreenProps {
  swingA: ForehandSwingAttempt;
  swingB: ForehandSwingAttempt;
  onUpdateSwingA: (updated: ForehandSwingAttempt) => void;
  onUpdateSwingB: (updated: ForehandSwingAttempt) => void;
  onEditSwingA: () => void;
  onEditSwingB: () => void;
  onReplaceSwingBFromFile: (file: File) => void;
  onNewVideo: () => void;
  /** Optional single-reference setter (ensures only ONE swing is My reference at a time) */
  onSelectReference?: (swingId: string) => void;
}

type SyncPhase = 'before' | 'at_mark' | 'after';

export function ForehandCompareScreen({
  swingA,
  swingB,
  onUpdateSwingA,
  onUpdateSwingB,
  onEditSwingA,
  onEditSwingB,
  onReplaceSwingBFromFile,
  onNewVideo,
  onSelectReference,
}: ForehandCompareScreenProps) {
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const videoBRef = useRef<HTMLVideoElement | null>(null);
  const stageARef = useRef<HTMLDivElement | null>(null);
  const stageBRef = useRef<HTMLDivElement | null>(null);
  const replaceBInputRef = useRef<HTMLInputElement | null>(null);

  const [activePhase, setActivePhase] = useState<SyncPhase>('at_mark');
  const [mobilePanel, setMobilePanel] = useState<'A' | 'B'>('A');
  const [showGuides, setShowGuides] = useState(true);
  const [isPlayingBoth, setIsPlayingBoth] = useState(false);
  const [videoATimeSec, setVideoATimeSec] = useState<number>(swingA.contactMark.timestampSec);
  const [videoBTimeSec, setVideoBTimeSec] = useState<number>(swingB.contactMark.timestampSec);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [stageAAspect, setStageAAspect] = useState(16 / 9);
  const [stageBAspect, setStageBAspect] = useState(16 / 9);
  const [whyOpen, setWhyOpen] = useState(false);

  const comparison = useMemo(() => compareForehandSwings(swingA, swingB), [swingA, swingB]);
  const evalA = useMemo(() => evaluateForehandPosition(swingA), [swingA]);
  const evalB = useMemo(() => evaluateForehandPosition(swingB), [swingB]);

  const activeCheckpoint = useMemo(
    () => comparison.checkpoints.find((c) => c.phase === activePhase) ?? comparison.checkpoints[1],
    [comparison.checkpoints, activePhase],
  );

  // Measure actual stage container aspect ratios so portrait & landscape guides align pixel-accurately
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
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      if (stageARef.current) ro.observe(stageARef.current);
      if (stageBRef.current) ro.observe(stageBRef.current);
      return () => ro.disconnect();
    }
    return undefined;
  }, [mobilePanel]);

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

  // Sync initial playheads to marks when swing pair changes
  useEffect(() => {
    setActivePhase('at_mark');
    setIsPlayingBoth(false);
    setPlaybackError(null);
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
  }, [swingA.id, swingB.id, swingA.contactMark.timestampSec, swingB.contactMark.timestampSec]);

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
  }, [swingA.id, swingB.id]);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        videoARef.current?.pause();
        videoBRef.current?.pause();
        setIsPlayingBoth(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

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
    // Align lead-in cleanly to the shorter available lead-in before each mark
    const leadInA = Math.min(0.35, Math.max(0, swingA.contactMark.timestampSec - swingA.trimWindow.startSec));
    const leadInB = Math.min(0.35, Math.max(0, swingB.contactMark.timestampSec - swingB.trimWindow.startSec));
    const sharedLeadIn = comparison.sharedRealTimeAllowed ? Math.min(leadInA, leadInB) : 0.35;
    const startA = Math.max(swingA.trimWindow.startSec, swingA.contactMark.timestampSec - (comparison.sharedRealTimeAllowed ? sharedLeadIn : leadInA));
    const startB = Math.max(swingB.trimWindow.startSec, swingB.contactMark.timestampSec - (comparison.sharedRealTimeAllowed ? sharedLeadIn : leadInB));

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
      const bothFailed = results.every((r) => r.status === 'rejected');
      if (bothFailed) {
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
        // Intentionally do NOT snap guides back on at end of replay — displayed frame is post-contact!
        // Player can tap "Return to my marks" to jump back to their marked frames.
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [isPlayingBoth, swingA, swingB]);

  const tolA = Math.max(0.015, Math.min(0.025, (swingA.estimatedFrameStepSec ?? 1 / 30) * 0.6));
  const tolB = Math.max(0.015, Math.min(0.025, (swingB.estimatedFrameStepSec ?? 1 / 30) * 0.6));
  const isVideoAOnMark =
    !isPlayingBoth && Math.abs(videoATimeSec - swingA.contactMark.timestampSec) <= tolA;
  const isVideoBOnMark =
    !isPlayingBoth && Math.abs(videoBTimeSec - swingB.contactMark.timestampSec) <= tolB;
  const isAwayFromMarks = !isPlayingBoth && (!isVideoAOnMark || !isVideoBOnMark);

  const handleSetCameraViewRelation = (relation: CameraViewRelation) => {
    onUpdateSwingB({ ...swingB, sameCameraViewAsReference: relation });
  };

  const renderPanel = (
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

        {/* Honest dual-frame bounding pair when this swing was marked "Between these frames" */}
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

  const showSeparateObservation =
    comparison.observation.trim().toLowerCase() !== comparison.headline.trim().toLowerCase();

  return (
    <main className="page-container forehand-compare-page">
      {/* Compact Top Finding Header (no repeated headline/observation copy!) */}
      <div className="forehand-compact-header">
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="section-label" style={{ margin: 0 }}>
              Forehand Compare · {swingA.label} vs {swingB.label}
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

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            id="btn-forehand-compare-back"
            type="button"
            className="btn btn-sm"
            onClick={onEditSwingA}
          >
            <ArrowLeft size={14} />
            <span>Back to {swingA.label}</span>
          </button>
          <button
            id="btn-forehand-replace-b"
            type="button"
            className="btn btn-sm"
            onClick={() => replaceBInputRef.current?.click()}
          >
            <Upload size={14} />
            <span>Replace {swingB.label}</span>
          </button>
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
        </div>
      </div>

      {/* Compact camera-view confirmation when comparing two separate recordings */}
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

      {/* Synchronized Before / At my mark / After Control Bar */}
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

      {/* Instant A / B switch on narrow phones */}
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

      {/* Equal-size side-by-side desktop players / clean instant switch on phones */}
      <section className="forehand-compare-grid" aria-label="Forehand comparison frames">
        {renderPanel(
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
          onEditSwingA,
          activeCheckpoint.availableA,
          activeCheckpoint.timeASec,
        )}
        {renderPanel(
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
          onEditSwingB,
          activeCheckpoint.availableB,
          activeCheckpoint.timeBSec,
        )}
      </section>

      {/* Next practice check + Why this result */}
      <section className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="finding-card-top" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div>
            <span className="section-label" style={{ margin: 0 }}>
              Next practice question
            </span>
            <p className="finding-sub" style={{ margin: '4px 0 0' }}>
              {comparison.nextPracticeQuestion}
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onNewVideo}>
            <Film size={13} />
            <span>New video</span>
          </button>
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
    </main>
  );
}

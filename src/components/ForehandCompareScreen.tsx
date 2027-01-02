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
  Star,
  Upload,
} from 'lucide-react';
import {
  compareForehandSwings,
  evaluateForehandPosition,
  mapVideoNormToContainerPct,
} from '../analysis/forehandAnalyzer';
import type { ForehandSwingAttempt } from '../types/forehand';

interface ForehandCompareScreenProps {
  swingA: ForehandSwingAttempt;
  swingB: ForehandSwingAttempt;
  onUpdateSwingA: (updated: ForehandSwingAttempt) => void;
  onUpdateSwingB: (updated: ForehandSwingAttempt) => void;
  onEditSwingA: () => void;
  onEditSwingB: () => void;
  onReplaceSwingBFromFile: (file: File) => void;
  onNewVideo: () => void;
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
}: ForehandCompareScreenProps) {
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const videoBRef = useRef<HTMLVideoElement | null>(null);
  const replaceBInputRef = useRef<HTMLInputElement | null>(null);

  const [activePhase, setActivePhase] = useState<SyncPhase>('at_mark');
  const [mobilePanel, setMobilePanel] = useState<'A' | 'B'>('A');
  const [showGuides, setShowGuides] = useState(true);
  const [isPlayingBoth, setIsPlayingBoth] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);

  const comparison = useMemo(() => compareForehandSwings(swingA, swingB), [swingA, swingB]);
  const evalA = useMemo(() => evaluateForehandPosition(swingA), [swingA]);
  const evalB = useMemo(() => evaluateForehandPosition(swingB), [swingB]);

  const activeCheckpoint = useMemo(
    () => comparison.checkpoints.find((c) => c.phase === activePhase) ?? comparison.checkpoints[1],
    [comparison.checkpoints, activePhase],
  );

  const seekBothToPhase = useCallback(
    (phase: SyncPhase) => {
      const target = comparison.checkpoints.find((c) => c.phase === phase);
      if (!target) return;
      setActivePhase(phase);
      setIsPlayingBoth(false);

      const vA = videoARef.current;
      const vB = videoBRef.current;
      if (vA) {
        vA.pause();
        if (target.availableA && target.timeASec !== null) {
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

  useEffect(() => {
    const vA = videoARef.current;
    const vB = videoBRef.current;
    if (vA) {
      try {
        vA.currentTime = swingA.contactMark.timestampSec;
      } catch {
        // ignore jsdom
      }
    }
    if (vB) {
      try {
        vB.currentTime = swingB.contactMark.timestampSec;
      } catch {
        // ignore jsdom
      }
    }
  }, [swingA.id, swingB.id, swingA.contactMark.timestampSec, swingB.contactMark.timestampSec]);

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
      return;
    }

    const startA = Math.max(swingA.trimWindow.startSec, swingA.contactMark.timestampSec - 0.35);
    const startB = Math.max(swingB.trimWindow.startSec, swingB.contactMark.timestampSec - 0.35);
    vA.playbackRate = 0.25;
    vB.playbackRate = 0.25;
    try {
      vA.currentTime = startA;
      vB.currentTime = startB;
    } catch {
      // ignore jsdom
    }
    setIsPlayingBoth(true);
    void Promise.allSettled([vA.play(), vB.play()]);
  };

  useEffect(() => {
    if (!isPlayingBoth) return;
    const endA = Math.min(swingA.trimWindow.endSec, swingA.contactMark.timestampSec + 0.35);
    const endB = Math.min(swingB.trimWindow.endSec, swingB.contactMark.timestampSec + 0.35);
    const id = window.setInterval(() => {
      const vA = videoARef.current;
      const vB = videoBRef.current;
      if (!vA || !vB) return;
      if (vA.currentTime >= endA || vB.currentTime >= endB) {
        vA.pause();
        vB.pause();
        setIsPlayingBoth(false);
      }
    }, 60);
    return () => window.clearInterval(id);
  }, [isPlayingBoth, swingA, swingB]);

  const renderPanel = (
    swing: ForehandSwingAttempt,
    evalRes: ReturnType<typeof evaluateForehandPosition>,
    videoRef: React.RefObject<HTMLVideoElement | null>,
    onToggleRef: () => void,
    onEdit: () => void,
    availableAtPhase: boolean,
    targetTimeSec: number | null,
  ) => {
    const isAtMark = activePhase === 'at_mark' && !isPlayingBoth;
    const aspect = swing.video.aspectRatio || 16 / 9;
    const hipPct =
      showGuides &&
      isAtMark &&
      evalRes.canShowHipGuide &&
      swing.poseSnapshot.hipMidpointNormX !== null
        ? mapVideoNormToContainerPct({
            normX: swing.poseSnapshot.hipMidpointNormX,
            normY: swing.poseSnapshot.hipMidpointNormY ?? 0.55,
            videoAspect: aspect,
            containerAspect: 16 / 9,
            isMirrored: swing.isMirrored,
          })
        : null;
    const ballPct =
      showGuides && isAtMark && evalRes.canShowBallDot && swing.contactMark.ballPoint !== null
        ? mapVideoNormToContainerPct({
            normX: swing.contactMark.ballPoint.normX,
            normY: swing.contactMark.ballPoint.normY,
            videoAspect: aspect,
            containerAspect: 16 / 9,
            isMirrored: swing.isMirrored,
          })
        : null;

    return (
      <article
        id={`forehand-compare-panel-${swing.label}`}
        className="forehand-compare-card"
        data-mobile-visible={mobilePanel === swing.label}
      >
        <div className="forehand-compare-card-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
              {targetTimeSec !== null ? `${targetTimeSec.toFixed(2)}s` : 'Outside clip'}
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
              <span>{swing.isMyReference ? 'Reference ✓' : 'My reference'}</span>
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onEdit}>
              Edit mark
            </button>
          </div>
        </div>

        <div className="forehand-compare-stage">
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
              aria-label={`Swing ${swing.label} hip line`}
            />
          )}
          {ballPct && (
            <div
              className="forehand-ball-marker"
              style={{ left: `${ballPct.leftPct}%`, top: `${ballPct.topPct}%` }}
              aria-label={`Swing ${swing.label} marked ball`}
            />
          )}
          {!availableAtPhase && (
            <div className="forehand-unavailable-pill">
              Requested {activePhase} offset falls outside Swing {swing.label}’s clip
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <main className="page-container forehand-compare-page">
      {/* Compact Top Finding Header */}
      <div className="forehand-compact-header">
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="section-label" style={{ margin: 0 }}>
              Forehand Compare · A vs B
            </span>
            {!comparison.sharedRealTimeAllowed && (
              <span className="badge badge-warn">Visual alignment · Speed not confirmed</span>
            )}
          </div>
          <h1 id="forehand-compare-headline" className="forehand-headline">
            {comparison.headline}
          </h1>
          <p className="finding-sub" style={{ margin: '4px 0 0' }}>
            {comparison.observation}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            id="btn-forehand-compare-back"
            type="button"
            className="btn btn-sm"
            onClick={onEditSwingA}
          >
            <ArrowLeft size={14} />
            <span>Back to Swing A</span>
          </button>
          <button
            id="btn-forehand-replace-b"
            type="button"
            className="btn btn-sm"
            onClick={() => replaceBInputRef.current?.click()}
          >
            <Upload size={14} />
            <span>Replace B</span>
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
                data-active={activePhase === cp.phase && !isPlayingBoth}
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
                  ? 'Replay A & B (0.25×)'
                  : 'Preview A & B around marks'}
            </span>
          </button>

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
      <div className="forehand-mobile-ab-switch" role="tablist" aria-label="Switch A or B on mobile">
        <button
          id="btn-mobile-fh-a"
          type="button"
          role="tab"
          aria-selected={mobilePanel === 'A'}
          className="speed-pill"
          data-active={mobilePanel === 'A'}
          onClick={() => setMobilePanel('A')}
        >
          Swing A{swingA.isMyReference ? ' · Ref' : ''}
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
          Swing B{swingB.isMyReference ? ' · Ref' : ''}
        </button>
      </div>

      {/* Equal-size side-by-side desktop players / clean instant A-B switch on phones */}
      <section className="forehand-compare-grid" aria-label="Forehand A and B frames">
        {renderPanel(
          swingA,
          evalA,
          videoARef,
          () => onUpdateSwingA({ ...swingA, isMyReference: !swingA.isMyReference }),
          onEditSwingA,
          activeCheckpoint.availableA,
          activeCheckpoint.timeASec,
        )}
        {renderPanel(
          swingB,
          evalB,
          videoBRef,
          () => onUpdateSwingB({ ...swingB, isMyReference: !swingB.isMyReference }),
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

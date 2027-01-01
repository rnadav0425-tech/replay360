import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  EyeOff,
  Pause,
  Play,
  Repeat,
  RotateCcw,
} from 'lucide-react';
import {
  buildComparisonInsight,
  computeComparisonSyncPlan,
  mapRelativeToClipTimes,
} from '../analysis/comparisonSync';
import { renderAnalysisOverlay, selectSynchronizedFrame } from '../visualization/overlayRenderer';
import type {
  ComparisonSyncAnchor,
  ObservationFocus,
  OverlayVisibility,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../types/analysis';

interface CompareScreenProps {
  userVideo: VideoMetadata;
  userAnalysis: ServeTimingAnalysis;
  referenceVideo: VideoMetadata;
  referenceAnalysis: ServeTimingAnalysis;
  referencePlayerName?: string;
  onOverrideUserEvent: (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => void;
  onBackToReview: () => void;
}

const COMPARE_SPEEDS = [1, 0.5, 0.25] as const;

function formatRelativeTime(relSec: number): string {
  if (Math.abs(relSec) < 0.005) return '0.00s';
  return `${relSec > 0 ? '+' : ''}${relSec.toFixed(2)}s`;
}

export function CompareScreen({
  userVideo,
  userAnalysis,
  referenceVideo,
  referenceAnalysis,
  referencePlayerName = 'Zarina Diyas',
  onOverrideUserEvent,
  onBackToReview,
}: CompareScreenProps) {
  const userVideoRef = useRef<HTMLVideoElement | null>(null);
  const refVideoRef = useRef<HTMLVideoElement | null>(null);
  const userCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const refCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const userBoxRef = useRef<HTMLDivElement | null>(null);
  const refBoxRef = useRef<HTMLDivElement | null>(null);

  const [syncAnchor, setSyncAnchor] = useState<ComparisonSyncAnchor>('toss_peak');
  const [playbackRate, setPlaybackRate] = useState<number>(0.5);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [showHighlights, setShowHighlights] = useState<boolean>(true);
  const [highlightFocus, setHighlightFocus] = useState<ObservationFocus>('timing');
  const [relTimeSec, setRelTimeSec] = useState<number>(0);
  const [userDisplayTimeSec, setUserDisplayTimeSec] = useState<number>(
    userAnalysis.trimWindow.startSec,
  );
  const [refDisplayTimeSec, setRefDisplayTimeSec] = useState<number>(
    referenceAnalysis.trimWindow.startSec,
  );
  const [activeSubLoop, setActiveSubLoop] = useState<{
    startRelSec: number;
    endRelSec: number;
  } | null>(null);
  const [manualDrawerOpen, setManualDrawerOpen] = useState<boolean>(false);
  const [resizeNonce, setResizeNonce] = useState<number>(0);

  const syncPlan = useMemo(
    () => computeComparisonSyncPlan(userAnalysis, referenceAnalysis, syncAnchor),
    [userAnalysis, referenceAnalysis, syncAnchor],
  );

  const insight = useMemo(
    () => buildComparisonInsight(userAnalysis, referenceAnalysis, syncPlan, referencePlayerName),
    [userAnalysis, referenceAnalysis, syncPlan, referencePlayerName],
  );

  const canSyncToss =
    userAnalysis.tossWristPeak.detected &&
    userAnalysis.tossWristPeak.timestampSec !== null &&
    referenceAnalysis.tossWristPeak.detected &&
    referenceAnalysis.tossWristPeak.timestampSec !== null;

  const canSyncKnees =
    userAnalysis.legExtensionOnset.detected &&
    userAnalysis.legExtensionOnset.timestampSec !== null &&
    referenceAnalysis.legExtensionOnset.detected &&
    referenceAnalysis.legExtensionOnset.timestampSec !== null;

  const overlayVisibility: OverlayVisibility = useMemo(
    () => ({
      masterVisible: showHighlights,
      showTossingArm: showHighlights,
      showWristTrajectory: showHighlights,
      showLegAngles: showHighlights,
      showReferenceLines: false,
      showFullPoseDebug: false,
    }),
    [showHighlights],
  );

  // Track video box resizes so overlays stay tightly aligned on desktop, mobile, and rotation
  useEffect(() => {
    const boxes = [userBoxRef.current, refBoxRef.current].filter(Boolean) as HTMLDivElement[];
    if (boxes.length === 0 || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setResizeNonce((n) => n + 1);
    });
    boxes.forEach((b) => observer.observe(b));
    return () => observer.disconnect();
  }, []);

  const renderDualOverlays = useCallback(
    (uTime: number, rTime: number) => {
      const renderOne = (
        canvas: HTMLCanvasElement | null,
        box: HTMLDivElement | null,
        videoMeta: VideoMetadata,
        analysis: ServeTimingAnalysis,
        timeSec: number,
      ) => {
        if (!canvas || !box) return;
        const rect = box.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const { synchronizedFrame } = selectSynchronizedFrame(
          analysis.frames,
          timeSec,
          analysis.cadence.medianIntervalMs,
        );
        renderAnalysisOverlay({
          canvas,
          containerWidth: rect.width,
          containerHeight: rect.height,
          videoWidth: videoMeta.width,
          videoHeight: videoMeta.height,
          analysis,
          currentFrame: synchronizedFrame,
          focus: highlightFocus,
          visibility: overlayVisibility,
        });
      };

      renderOne(userCanvasRef.current, userBoxRef.current, userVideo, userAnalysis, uTime);
      renderOne(refCanvasRef.current, refBoxRef.current, referenceVideo, referenceAnalysis, rTime);
    },
    [userVideo, userAnalysis, referenceVideo, referenceAnalysis, highlightFocus, overlayVisibility],
  );

  useEffect(() => {
    renderDualOverlays(userDisplayTimeSec, refDisplayTimeSec);
  }, [renderDualOverlays, userDisplayTimeSec, refDisplayTimeSec, resizeNonce]);

  const seekBothToRelative = useCallback(
    (targetRelSec: number) => {
      if (!syncPlan.canSync) return;
      const mapped = mapRelativeToClipTimes(
        syncPlan,
        targetRelSec,
        userAnalysis.trimWindow,
        referenceAnalysis.trimWindow,
      );
      const uEl = userVideoRef.current;
      const rEl = refVideoRef.current;
      if (uEl) uEl.currentTime = mapped.userTimeSec;
      if (rEl) rEl.currentTime = mapped.refTimeSec;
      setRelTimeSec(mapped.relSec);
      setUserDisplayTimeSec(mapped.userTimeSec);
      setRefDisplayTimeSec(mapped.refTimeSec);
      renderDualOverlays(mapped.userTimeSec, mapped.refTimeSec);
    },
    [syncPlan, userAnalysis.trimWindow, referenceAnalysis.trimWindow, renderDualOverlays],
  );

  const pauseBoth = useCallback(() => {
    userVideoRef.current?.pause();
    refVideoRef.current?.pause();
    setIsPlaying(false);
  }, []);

  const playBoth = useCallback(
    (startRelOverride?: number, rateOverride?: number) => {
      if (!syncPlan.canSync) return;
      const uEl = userVideoRef.current;
      const rEl = refVideoRef.current;
      if (!uEl || !rEl) return;

      const rate = rateOverride ?? playbackRate;
      if (rateOverride !== undefined) {
        setPlaybackRate(rateOverride);
      }

      const startRel =
        startRelOverride !== undefined
          ? startRelOverride
          : relTimeSec >= syncPlan.sharedMaxRelSec - 0.03
            ? syncPlan.sharedMinRelSec
            : relTimeSec;

      const mapped = mapRelativeToClipTimes(
        syncPlan,
        startRel,
        userAnalysis.trimWindow,
        referenceAnalysis.trimWindow,
      );

      uEl.playbackRate = rate;
      rEl.playbackRate = rate;
      uEl.currentTime = mapped.userTimeSec;
      rEl.currentTime = mapped.refTimeSec;
      setRelTimeSec(mapped.relSec);
      setUserDisplayTimeSec(mapped.userTimeSec);
      setRefDisplayTimeSec(mapped.refTimeSec);

      const p1 = uEl.play();
      const p2 = rEl.play();
      Promise.all([
        p1 ? p1.catch(() => 'blocked') : Promise.resolve('ok'),
        p2 ? p2.catch(() => 'blocked') : Promise.resolve('ok'),
      ]).then((outcomes) => {
        if (outcomes.includes('blocked')) {
          uEl.pause();
          rEl.pause();
          setIsPlaying(false);
          setAutoplayBlocked(true);
        } else {
          setAutoplayBlocked(false);
          setIsPlaying(true);
        }
      });
    },
    [syncPlan, playbackRate, relTimeSec, userAnalysis.trimWindow, referenceAnalysis.trimWindow],
  );

  // Sync playbackRate live whenever speed changes while playing
  const handleSelectSpeed = useCallback((nextRate: number) => {
    setPlaybackRate(nextRate);
    if (userVideoRef.current) userVideoRef.current.playbackRate = nextRate;
    if (refVideoRef.current) refVideoRef.current.playbackRate = nextRate;
  }, []);

  // Initialize synchronized starting position whenever anchor or syncPlan changes
  useEffect(() => {
    let cancelled = false;
    const uEl = userVideoRef.current;
    const rEl = refVideoRef.current;

    if (!syncPlan.canSync) {
      uEl?.pause();
      rEl?.pause();
      const raf = window.requestAnimationFrame(() => {
        if (cancelled) return;
        setIsPlaying(false);
        setActiveSubLoop(null);
        setUserDisplayTimeSec(userAnalysis.trimWindow.startSec);
        setRefDisplayTimeSec(referenceAnalysis.trimWindow.startSec);
      });
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf);
      };
    }

    const startRel = syncPlan.sharedMinRelSec;
    const mapped = mapRelativeToClipTimes(
      syncPlan,
      startRel,
      userAnalysis.trimWindow,
      referenceAnalysis.trimWindow,
    );
    if (uEl) {
      uEl.playbackRate = playbackRate;
      uEl.currentTime = mapped.userTimeSec;
    }
    if (rEl) {
      rEl.playbackRate = playbackRate;
      rEl.currentTime = mapped.refTimeSec;
    }

    // Start moving continuously right away so the athlete sees both serves in motion
    if (uEl && rEl) {
      const p1 = uEl.play();
      const p2 = rEl.play();
      Promise.all([
        p1 ? p1.catch(() => 'blocked') : Promise.resolve('ok'),
        p2 ? p2.catch(() => 'blocked') : Promise.resolve('ok'),
      ]).then((outcomes) => {
        if (cancelled) return;
        setActiveSubLoop(null);
        setRelTimeSec(mapped.relSec);
        setUserDisplayTimeSec(mapped.userTimeSec);
        setRefDisplayTimeSec(mapped.refTimeSec);
        if (outcomes.includes('blocked')) {
          uEl.pause();
          rEl.pause();
          setIsPlaying(false);
          setAutoplayBlocked(true);
        } else {
          setAutoplayBlocked(false);
          setIsPlaying(true);
        }
      });
    }

    return () => {
      cancelled = true;
    };
    // Intentionally re-run only when syncPlan anchor/bounds change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    syncPlan.canSync,
    syncPlan.anchor,
    syncPlan.userAnchorSec,
    syncPlan.refAnchorSec,
    syncPlan.sharedMinRelSec,
    syncPlan.sharedMaxRelSec,
  ]);

  // Continuous dual-video rAF synchronization loop (pure time-shift, gentle drift lock)
  useEffect(() => {
    if (!isPlaying || !syncPlan.canSync || syncPlan.userAnchorSec === null || syncPlan.refAnchorSec === null) {
      return;
    }

    let rafId = 0;
    const loopStart = activeSubLoop?.startRelSec ?? syncPlan.sharedMinRelSec;
    const loopEnd = activeSubLoop?.endRelSec ?? syncPlan.sharedMaxRelSec;

    const tick = () => {
      const uEl = userVideoRef.current;
      const rEl = refVideoRef.current;
      if (!uEl || !rEl) return;

      const currentRel = uEl.currentTime - syncPlan.userAnchorSec!;
      if (currentRel >= loopEnd - 0.015 || uEl.ended || rEl.ended) {
        const mapped = mapRelativeToClipTimes(
          syncPlan,
          loopStart,
          userAnalysis.trimWindow,
          referenceAnalysis.trimWindow,
        );
        uEl.currentTime = mapped.userTimeSec;
        rEl.currentTime = mapped.refTimeSec;
        setRelTimeSec(mapped.relSec);
        setUserDisplayTimeSec(mapped.userTimeSec);
        setRefDisplayTimeSec(mapped.refTimeSec);
        renderDualOverlays(mapped.userTimeSec, mapped.refTimeSec);
        if (uEl.paused) void uEl.play().catch(() => {});
        if (rEl.paused) void rEl.play().catch(() => {});
      } else {
        const expectedRefTime = syncPlan.refAnchorSec! + currentRel;
        const clampedRefTime = Math.max(
          referenceAnalysis.trimWindow.startSec,
          Math.min(referenceAnalysis.trimWindow.endSec, expectedRefTime),
        );
        // Gentle drift guard so both serves stay tightly synchronized without stutter
        if (Math.abs(rEl.currentTime - clampedRefTime) > 0.055) {
          rEl.currentTime = clampedRefTime;
        }
        const clampedRel = Math.max(
          syncPlan.sharedMinRelSec,
          Math.min(syncPlan.sharedMaxRelSec, currentRel),
        );
        setRelTimeSec(clampedRel);
        setUserDisplayTimeSec(uEl.currentTime);
        setRefDisplayTimeSec(rEl.currentTime);
        renderDualOverlays(uEl.currentTime, rEl.currentTime);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    syncPlan,
    activeSubLoop,
    userAnalysis.trimWindow,
    referenceAnalysis.trimWindow,
    renderDualOverlays,
  ]);

  // Keyboard shortcuts: Space for Play/Pause, H for Highlights
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (isPlaying) pauseBoth();
        else playBoth();
      } else if (e.key === 'h' || e.key === 'H') {
        setShowHighlights((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPlaying, pauseBoth, playBoth]);

  const handleTogglePlay = () => {
    if (isPlaying) {
      pauseBoth();
    } else {
      playBoth();
    }
  };

  const handleSwitchAnchor = (nextAnchor: ComparisonSyncAnchor) => {
    setActiveSubLoop(null);
    setSyncAnchor(nextAnchor);
    setHighlightFocus(nextAnchor);
  };

  const handleReplayEvidenceSequence = () => {
    if (!insight.clickable || !insight.evidenceWindowRel) return;
    setActiveSubLoop(insight.evidenceWindowRel);
    setHighlightFocus('timing');
    setShowHighlights(true);
    playBoth(insight.evidenceWindowRel.startRelSec, 0.25);
  };

  const handleScrubRelative = (nextRel: number) => {
    pauseBoth();
    setActiveSubLoop(null);
    seekBothToRelative(nextRel);
  };

  const handleManualScrubUserOnly = (nextUserSec: number) => {
    pauseBoth();
    const uEl = userVideoRef.current;
    if (uEl) uEl.currentTime = nextUserSec;
    setUserDisplayTimeSec(nextUserSec);
    renderDualOverlays(nextUserSec, refDisplayTimeSec);
  };

  const relToPct = (rel: number): number => {
    if (syncPlan.sharedDurationSec <= 0) return 0;
    const raw = ((rel - syncPlan.sharedMinRelSec) / syncPlan.sharedDurationSec) * 100;
    return Math.max(0, Math.min(100, raw));
  };

  const userHasManualMarker =
    userAnalysis.tossWristPeak.origin === 'user_adjusted' ||
    userAnalysis.legExtensionOnset.origin === 'user_adjusted';

  const secondaryName = syncAnchor === 'toss_peak' ? 'Knees' : 'Toss';
  const showManualMarkingControls =
    !syncPlan.canSync || insight.missingUserMoments.length > 0 || manualDrawerOpen;

  return (
    <main className="compare-page">
      {/* Top compact toolbar: Back, Sync mode toggle, Highlights toggle */}
      <div className="compare-topbar">
        <button
          id="btn-compare-back"
          type="button"
          className="btn btn-sm"
          onClick={onBackToReview}
        >
          <ArrowLeft size={14} />
          <span>Back to review</span>
        </button>

        <div className="compare-sync-group" role="group" aria-label="Synchronize videos at">
          <button
            id="btn-sync-toss"
            type="button"
            className="compare-sync-btn"
            data-active={syncAnchor === 'toss_peak'}
            disabled={!canSyncToss}
            onClick={() => handleSwitchAnchor('toss_peak')}
            title={
              canSyncToss
                ? 'Line up both videos when each player’s tossing hand reaches its highest point'
                : 'Mark your tossing hand first to sync at tossing hand'
            }
          >
            Sync at tossing hand
          </button>
          <button
            id="btn-sync-knees"
            type="button"
            className="compare-sync-btn"
            data-active={syncAnchor === 'leg_extension'}
            disabled={!canSyncKnees}
            onClick={() => handleSwitchAnchor('leg_extension')}
            title={
              canSyncKnees
                ? 'Line up both videos when each player’s knees begin to straighten'
                : 'Mark your knees first to sync at knees'
            }
          >
            Sync at knees
          </button>
        </div>

        <button
          id="btn-compare-highlights"
          type="button"
          className="btn btn-sm"
          onClick={() => setShowHighlights((prev) => !prev)}
          aria-pressed={showHighlights}
        >
          {showHighlights ? <Eye size={14} /> : <EyeOff size={14} />}
          <span>{showHighlights ? 'Hide highlights' : 'Show highlights'}</span>
        </button>
      </div>

      {/* Side-by-side (desktop) / Stacked (mobile) Dual Video Stage */}
      <section className="compare-stage-grid" aria-label="Synchronized serve comparison">
        {/* Athlete's own serve */}
        <div className="compare-video-pane" id="compare-pane-user">
          <div className="compare-pane-header">
            <div className="compare-pane-label-group">
              <span className="compare-pane-title">Your serve</span>
              {userHasManualMarker && (
                <span className="badge badge-lime">Manually marked</span>
              )}
            </div>
            <span className="compare-pane-time mono">{userDisplayTimeSec.toFixed(2)}s</span>
          </div>

          <div ref={userBoxRef} className="compare-video-box">
            <video
              ref={userVideoRef}
              id="compare-video-user"
              className="compare-video-el"
              src={userVideo.objectUrl}
              playsInline
              muted
              preload="auto"
              onLoadedMetadata={() => {
                if (syncPlan.canSync) seekBothToRelative(relTimeSec);
              }}
            />
            <canvas
              ref={userCanvasRef}
              id="compare-canvas-user"
              className="compare-overlay-canvas"
            />
          </div>
        </div>

        {/* Zarina Diyas reference serve */}
        <div className="compare-video-pane" id="compare-pane-ref">
          <div className="compare-pane-header">
            <div className="compare-pane-label-group">
              <span className="compare-pane-title">{referencePlayerName}</span>
              <span className="compare-pane-sub">Wimbledon 2017</span>
            </div>
            <span className="compare-pane-time mono">{refDisplayTimeSec.toFixed(2)}s</span>
          </div>

          <div ref={refBoxRef} className="compare-video-box">
            <video
              ref={refVideoRef}
              id="compare-video-ref"
              className="compare-video-el"
              src={referenceVideo.objectUrl}
              playsInline
              muted
              preload="auto"
              onLoadedMetadata={() => {
                if (syncPlan.canSync) seekBothToRelative(relTimeSec);
              }}
            />
            <canvas
              ref={refCanvasRef}
              id="compare-canvas-ref"
              className="compare-overlay-canvas"
            />
            {autoplayBlocked && !isPlaying && syncPlan.canSync && (
              <button
                id="btn-compare-autoplay-fallback"
                type="button"
                className="stage-autoplay-btn"
                onClick={() => playBoth()}
              >
                <Play size={18} />
                <span>Play comparison</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Shared playback controls right below both videos (within reach on mobile & desktop) */}
      <section className="compare-controls-deck" aria-label="Shared playback controls">
        {syncPlan.canSync ? (
          <>
            <div className="compare-scrubber-wrap">
              <div className="compare-scrubber-track-markers" aria-hidden="true">
                <div
                  className="compare-tick compare-tick-sync"
                  style={{ left: `${relToPct(0)}%` }}
                  title="Synchronized moment (0.00s)"
                >
                  <span>Sync</span>
                </div>
                {syncPlan.userSecondaryRelSec !== null &&
                  syncPlan.userSecondaryRelSec >= syncPlan.sharedMinRelSec &&
                  syncPlan.userSecondaryRelSec <= syncPlan.sharedMaxRelSec && (
                    <div
                      className="compare-tick compare-tick-user"
                      style={{ left: `${relToPct(syncPlan.userSecondaryRelSec)}%` }}
                      title={`Your ${secondaryName.toLowerCase()} (${formatRelativeTime(syncPlan.userSecondaryRelSec)})`}
                    >
                      <span>You</span>
                    </div>
                  )}
                {syncPlan.refSecondaryRelSec !== null &&
                  syncPlan.refSecondaryRelSec >= syncPlan.sharedMinRelSec &&
                  syncPlan.refSecondaryRelSec <= syncPlan.sharedMaxRelSec && (
                    <div
                      className="compare-tick compare-tick-ref"
                      style={{ left: `${relToPct(syncPlan.refSecondaryRelSec)}%` }}
                      title={`${referencePlayerName} ${secondaryName.toLowerCase()} (${formatRelativeTime(syncPlan.refSecondaryRelSec)})`}
                    >
                      <span>Pro</span>
                    </div>
                  )}
              </div>

              <input
                id="compare-scrubber"
                type="range"
                className="compare-scrubber"
                aria-label="Shared comparison timeline"
                min={syncPlan.sharedMinRelSec}
                max={syncPlan.sharedMaxRelSec}
                step={0.01}
                value={Math.max(
                  syncPlan.sharedMinRelSec,
                  Math.min(syncPlan.sharedMaxRelSec, relTimeSec),
                )}
                onChange={(e) => handleScrubRelative(Number(e.target.value))}
              />
            </div>

            <div className="compare-transport-row">
              <div className="compare-transport-left">
                <button
                  id="btn-compare-play"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleTogglePlay}
                >
                  {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>

                <span className="compare-rel-readout mono">
                  {formatRelativeTime(relTimeSec)}
                  <span className="compare-rel-sub">
                    {' '}
                    / {syncPlan.sharedDurationSec.toFixed(2)}s shared
                  </span>
                </span>

                {activeSubLoop && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setActiveSubLoop(null);
                      seekBothToRelative(syncPlan.sharedMinRelSec);
                    }}
                  >
                    Full overlap
                  </button>
                )}
              </div>

              <div className="compare-speed-group" role="group" aria-label="Playback speed">
                {COMPARE_SPEEDS.map((rate) => (
                  <button
                    key={rate}
                    id={`btn-compare-speed-${String(rate).replace('.', '_')}`}
                    type="button"
                    className="speed-pill"
                    data-active={playbackRate === rate}
                    onClick={() => handleSelectSpeed(rate)}
                  >
                    {rate === 1 ? '1x' : rate === 0.5 ? '0.5x' : '0.25x'}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="alert-box alert-box-warn" role="status">
            <AlertCircle size={16} />
            <span>
              {syncAnchor === 'toss_peak'
                ? 'Your tossing-hand peak couldn’t be verified automatically. Scrub your clip below and mark it manually, or switch to Sync at knees if available.'
                : 'Your knee straightening couldn’t be verified automatically. Scrub your clip below and mark it manually, or switch to Sync at tossing hand.'}
            </span>
          </div>
        )}
      </section>

      {/* Measurable difference (1 clickable sentence) + 1 grounded next step */}
      <section className="compare-insight-section" aria-label="Observed timing comparison">
        {insight.clickable ? (
          <button
            id="btn-compare-insight"
            type="button"
            className="compare-insight-card compare-insight-clickable"
            onClick={handleReplayEvidenceSequence}
          >
            <div className="compare-insight-body">
              <div className="compare-insight-kicker">
                <span>Observed timing difference</span>
                {insight.usesUserCorrection && (
                  <span className="badge badge-lime">Includes your manual marker</span>
                )}
              </div>
              <p className="compare-insight-sentence">{insight.sentence}</p>
            </div>
            <span className="compare-insight-cta">
              <Repeat size={14} />
              <span>Replay sequence</span>
            </span>
          </button>
        ) : (
          <div id="compare-insight-unavailable" className="compare-insight-card">
            <div className="compare-insight-body">
              <div className="compare-insight-kicker">
                <span>Comparison incomplete</span>
              </div>
              <p className="compare-insight-sentence">{insight.sentence}</p>
            </div>
          </div>
        )}

        <div className="compare-next-step-card">
          <div className="compare-next-step-label">Next step</div>
          <p className="compare-next-step-text">{insight.nextStep}</p>
          <p className="compare-neutral-note">
            {insight.neutralReminder} · Featured clip: {referencePlayerName} (Wimbledon 2017) ·
            Filmed by John Lees Edmondson (CC BY-SA 4.0) · Not an endorsement.
          </p>
        </div>

        {/* Manual correction controls for your serve (open automatically when a moment is missing) */}
        <section className="collapsible-panel">
          <button
            id="btn-compare-manual-toggle"
            type="button"
            className="collapsible-trigger"
            aria-expanded={showManualMarkingControls}
            onClick={() => setManualDrawerOpen((prev) => !prev)}
          >
            <span className="collapsible-trigger-left">
              <Crosshair size={15} />
              <span>Mark or adjust moments on your serve</span>
            </span>
            {showManualMarkingControls ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {showManualMarkingControls && (
            <div className="collapsible-body compare-manual-body">
              <p className="compare-manual-hint">
                Scrub your clip to the exact frame you see, then tap a button below. Any manual
                correction is labeled clearly as your marker.
              </p>

              <div className="compare-manual-scrubber-row">
                <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Your serve: {userDisplayTimeSec.toFixed(2)}s
                </span>
                <input
                  id="compare-manual-user-scrubber"
                  type="range"
                  className="compare-scrubber"
                  aria-label="Scrub your serve to mark a moment manually"
                  min={userAnalysis.trimWindow.startSec}
                  max={userAnalysis.trimWindow.endSec}
                  step={0.01}
                  value={userDisplayTimeSec}
                  onChange={(e) => handleManualScrubUserOnly(Number(e.target.value))}
                />
              </div>

              <div className="compare-manual-actions">
                <button
                  id="btn-compare-mark-toss"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOverrideUserEvent('toss_peak', userDisplayTimeSec)}
                >
                  Mark tossing hand at {userDisplayTimeSec.toFixed(2)}s
                </button>
                <button
                  id="btn-compare-mark-knees"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOverrideUserEvent('leg_extension', userDisplayTimeSec)}
                >
                  Mark knees at {userDisplayTimeSec.toFixed(2)}s
                </button>
                {userHasManualMarker && (
                  <button
                    id="btn-compare-reset-manual"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      onOverrideUserEvent('toss_peak', null);
                      onOverrideUserEvent('leg_extension', null);
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>Reset to automatic</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

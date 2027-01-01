import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Scissors,
  Sliders,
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
  /** True ONLY when pairing the bundled Sample player clip with the pro reference clip. */
  isDemoComparison?: boolean;
  /** True ONLY when demo results came from validated precomputed-demo.json. */
  isPrecomputedDemo?: boolean;
  isRerunningDemo?: boolean;
  rerunDemoProgressText?: string | null;
  onRerunDemoLive?: () => void;
  onOverrideUserEvent: (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => void;
  onAdjustTrim?: () => void;
  onInspectSeparately?: () => void;
  onBackToReview: () => void;
  onAnalyzeOwnServe?: () => void;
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
  isDemoComparison = false,
  isPrecomputedDemo = false,
  isRerunningDemo = false,
  rerunDemoProgressText = null,
  onRerunDemoLive,
  onOverrideUserEvent,
  onAdjustTrim,
  onInspectSeparately,
  onBackToReview,
  onAnalyzeOwnServe,
}: CompareScreenProps) {
  const userVideoRef = useRef<HTMLVideoElement | null>(null);
  const refVideoRef = useRef<HTMLVideoElement | null>(null);
  const userCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const refCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const userBoxRef = useRef<HTMLDivElement | null>(null);
  const refBoxRef = useRef<HTMLDivElement | null>(null);

  const [syncAnchor, setSyncAnchor] = useState<ComparisonSyncAnchor>('toss_peak');
  // Start playing both serves continuously at normal speed (1x) first
  const [playbackRate, setPlaybackRate] = useState<number>(1);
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
  const [techDetailsOpen, setTechDetailsOpen] = useState<boolean>(false);
  const [resizeNonce, setResizeNonce] = useState<number>(0);

  const subjectLabel = isDemoComparison ? 'Sample player' : 'Your serve';
  const subjectShort = isDemoComparison ? 'Sample' : 'You';
  const refShortName = referencePlayerName.split(' ')[0] || referencePlayerName;

  const syncPlan = useMemo(
    () => computeComparisonSyncPlan(userAnalysis, referenceAnalysis, syncAnchor),
    [userAnalysis, referenceAnalysis, syncAnchor],
  );

  const insight = useMemo(
    () =>
      buildComparisonInsight(userAnalysis, referenceAnalysis, syncPlan, {
        referenceName: referencePlayerName,
        isDemoComparison,
      }),
    [userAnalysis, referenceAnalysis, syncPlan, referencePlayerName, isDemoComparison],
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
    if (
      !isPlaying ||
      !syncPlan.canSync ||
      syncPlan.userAnchorSec === null ||
      syncPlan.refAnchorSec === null
    ) {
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

  const handleShowMeTheDifference = () => {
    if (!insight.clickable || !insight.evidenceWindowRel) return;
    setActiveSubLoop(insight.evidenceWindowRel);
    setHighlightFocus('timing');
    setShowHighlights(true);
    playBoth(insight.evidenceWindowRel.startRelSec, 0.25);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePauseOnEvent = (targetRelSec: number, focusMode: ObservationFocus) => {
    pauseBoth();
    setActiveSubLoop(null);
    setHighlightFocus(focusMode);
    setShowHighlights(true);
    seekBothToRelative(targetRelSec);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const isRelInShared = (rel: number | null): rel is number =>
    rel !== null &&
    syncPlan.canSync &&
    rel >= syncPlan.sharedMinRelSec - 0.015 &&
    rel <= syncPlan.sharedMaxRelSec + 0.015;

  const userHasManualMarker =
    userAnalysis.tossWristPeak.origin === 'user_adjusted' ||
    userAnalysis.legExtensionOnset.origin === 'user_adjusted';

  const secondaryFocus: ObservationFocus = syncAnchor === 'toss_peak' ? 'leg_extension' : 'toss_peak';
  const secondaryShortLabel =
    syncAnchor === 'toss_peak' ? 'knees' : 'highest tossing hand';
  const showManualMarkingControls =
    !isDemoComparison &&
    (!syncPlan.canSync || insight.missingUserMoments.length > 0 || manualDrawerOpen);

  return (
    <main className="compare-page">
      {/* Pre-analyzed example banner (demo only) */}
      {isDemoComparison && (
        <div id="compare-demo-banner" className="compare-demo-banner">
          <div className="compare-demo-banner-left">
            <span
              id="badge-demo-source"
              className={isPrecomputedDemo ? 'badge badge-lime' : 'badge badge-ok'}
            >
              {isPrecomputedDemo ? 'Pre-analyzed example' : 'Analyzed live on your device'}
            </span>
            <span className="compare-demo-banner-note">
              {isPrecomputedDemo
                ? 'Generated locally with the same pose detector used for uploads.'
                : 'Re-analyzed fresh in your browser.'}
            </span>
          </div>

          <div className="compare-demo-banner-actions">
            {onRerunDemoLive && (
              <button
                id="btn-rerun-demo-live"
                type="button"
                className="btn btn-sm"
                disabled={isRerunningDemo}
                onClick={onRerunDemoLive}
              >
                <RefreshCw size={13} />
                <span>
                  {isRerunningDemo
                    ? rerunDemoProgressText ?? 'Re-analyzing...'
                    : 'Run analysis again'}
                </span>
              </button>
            )}
            {onAnalyzeOwnServe && (
              <button
                id="btn-compare-analyze-own"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                onClick={onAnalyzeOwnServe}
              >
                <Film size={13} />
                <span>Analyze my serve</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top compact toolbar: Back, Sync mode toggle, Highlights toggle */}
      <div className="compare-topbar">
        <button
          id="btn-compare-back"
          type="button"
          className="btn btn-sm"
          onClick={onBackToReview}
        >
          <ArrowLeft size={14} />
          <span>{isDemoComparison ? 'Home' : 'Back to review'}</span>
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
                ? 'Line up both serves at the highest point of the tossing hand (wrist, not ball)'
                : 'Mark the highest point of the tossing hand first to sync here'
            }
          >
            Highest point of the tossing hand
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
                ? 'Line up both serves when the knees begin to straighten'
                : 'Mark knee straightening first to sync here'
            }
          >
            Knees begin to straighten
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
        {/* Left/Top: Sample player OR Your serve (NEVER calls sample "Your serve") */}
        <div className="compare-video-pane" id="compare-pane-user">
          <div className="compare-pane-header">
            <div className="compare-pane-label-group">
              <span id="compare-subject-label" className="compare-pane-title">
                {subjectLabel}
              </span>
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

        {/* Right/Bottom: Professional reference (Zarina Diyas, accurately labeled temporary ref) */}
        <div className="compare-video-pane" id="compare-pane-ref">
          <div className="compare-pane-header">
            <div className="compare-pane-label-group">
              <span id="compare-ref-label" className="compare-pane-title">
                {referencePlayerName}
              </span>
              <span className="compare-pane-sub">Temporary reference · Wimbledon 2017</span>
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
                {isRelInShared(0) && (
                  <div
                    className="compare-tick compare-tick-sync"
                    style={{ left: `${relToPct(0)}%` }}
                    title="Synchronized moment (0.00s)"
                  >
                    <span>Sync</span>
                  </div>
                )}
                {isRelInShared(syncPlan.userSecondaryRelSec) && (
                  <div
                    className="compare-tick compare-tick-user"
                    style={{ left: `${relToPct(syncPlan.userSecondaryRelSec)}%` }}
                    title={`${subjectLabel} ${secondaryShortLabel}`}
                  >
                    <span>{subjectShort}</span>
                  </div>
                )}
                {isRelInShared(syncPlan.refSecondaryRelSec) && (
                  <div
                    className="compare-tick compare-tick-ref"
                    style={{ left: `${relToPct(syncPlan.refSecondaryRelSec)}%` }}
                    title={`${referencePlayerName} ${secondaryShortLabel}`}
                  >
                    <span>{refShortName}</span>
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
                    id="btn-compare-full-overlap"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setActiveSubLoop(null);
                      playBoth(syncPlan.sharedMinRelSec, 1);
                    }}
                  >
                    Full overlap (1x)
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

            {/* Quick pause-on-event chips with accurate single-event highlights */}
            <div className="compare-event-pause-row" aria-label="Pause on key moments">
              {isRelInShared(0) && (
                <button
                  id="btn-pause-sync-anchor"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handlePauseOnEvent(0, syncAnchor)}
                >
                  <Pause size={12} />
                  <span>
                    {syncAnchor === 'toss_peak'
                      ? 'Pause: highest tossing hand'
                      : 'Pause: knees straighten'}
                  </span>
                </button>
              )}
              {isRelInShared(syncPlan.userSecondaryRelSec) && (
                <button
                  id="btn-pause-subject-secondary"
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    handlePauseOnEvent(syncPlan.userSecondaryRelSec!, secondaryFocus)
                  }
                >
                  <Pause size={12} />
                  <span>
                    Pause: {subjectShort} {secondaryShortLabel}
                  </span>
                </button>
              )}
              {isRelInShared(syncPlan.refSecondaryRelSec) && (
                <button
                  id="btn-pause-ref-secondary"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handlePauseOnEvent(syncPlan.refSecondaryRelSec!, secondaryFocus)}
                >
                  <Pause size={12} />
                  <span>
                    Pause: {refShortName} {secondaryShortLabel}
                  </span>
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="alert-box alert-box-warn" role="status">
            <AlertCircle size={16} />
            <span>
              {syncAnchor === 'toss_peak'
                ? 'The highest point of the tossing hand couldn’t be verified automatically. Scrub your clip below to mark it manually, or switch sync points if available.'
                : 'Knee straightening couldn’t be verified automatically. Scrub your clip below to mark it manually, or sync at the highest point of the tossing hand.'}
            </span>
          </div>
        )}
      </section>

      {/* One prominent "Show me the difference" CTA + plain-English observation + What to look for + 3-serve check */}
      <section className="compare-insight-section" aria-label="Observed timing comparison">
        {insight.status === 'trimmed_out_of_shared_window' ? (
          <div id="compare-trimmed-out-card" className="compare-insight-card compare-insight-warn" role="alert">
            <div className="compare-insight-body">
              <div className="compare-insight-kicker" style={{ color: 'var(--status-warn)' }}>
                <AlertCircle size={13} />
                <span>Moment outside shared playback window</span>
              </div>
              <p className="compare-insight-sentence">{insight.sentence}</p>
              <p className="compare-lookfor-text">{insight.whatToLookFor}</p>
              <div className="compare-recovery-actions">
                {onAdjustTrim && !isDemoComparison && (
                  <button
                    id="btn-compare-adjust-trim"
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={onAdjustTrim}
                  >
                    <Scissors size={14} />
                    <span>Adjust trim</span>
                  </button>
                )}
                <button
                  id="btn-compare-inspect-separately"
                  type="button"
                  className="btn btn-sm"
                  onClick={onInspectSeparately ?? onBackToReview}
                >
                  <Film size={14} />
                  <span>Inspect clips separately</span>
                </button>
              </div>
            </div>
          </div>
        ) : insight.clickable ? (
          <div id="compare-observation-card" className="compare-insight-card compare-insight-highlight">
            <div className="compare-insight-body">
              <div className="compare-insight-kicker">
                <span>Observed timing</span>
                {insight.usesUserCorrection && (
                  <span className="badge badge-lime">Includes your manual marker</span>
                )}
              </div>
              <p className="compare-insight-sentence">{insight.sentence}</p>
              <p className="compare-lookfor-text">
                <strong>What to look for:</strong> {insight.whatToLookFor}
              </p>
            </div>

            <button
              id="btn-show-difference"
              type="button"
              className="btn btn-primary compare-show-diff-btn"
              onClick={handleShowMeTheDifference}
            >
              <Repeat size={16} />
              <span>Show me the difference</span>
            </button>
          </div>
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

        {/* Practical 3-serve repeatability check + non-fault reminder */}
        <div className="compare-next-step-card">
          <div className="compare-next-step-label">Check if this pattern repeats</div>
          <p className="compare-next-step-text">{insight.nextStep}</p>
          <p className="compare-neutral-note">
            {insight.neutralReminder} · Temporary pro reference: {referencePlayerName} (Wimbledon
            2017) · Filmed by John Lees Edmondson (CC BY-SA 4.0) · Not an endorsement.
          </p>
        </div>

        {/* Manual correction controls (only for athlete's own uploaded serve) */}
        {!isDemoComparison && (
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
                    Mark highest tossing hand at {userDisplayTimeSec.toFixed(2)}s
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
        )}

        {/* Technical details hidden until requested */}
        <section className="collapsible-panel">
          <button
            id="btn-compare-tech-toggle"
            type="button"
            className="collapsible-trigger"
            aria-expanded={techDetailsOpen}
            onClick={() => setTechDetailsOpen((prev) => !prev)}
          >
            <span className="collapsible-trigger-left">
              <Sliders size={15} />
              <span>Technical timing &amp; frame details</span>
            </span>
            {techDetailsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {techDetailsOpen && (
            <div className="collapsible-body">
              <div className="kv-grid">
                <div className="kv-cell">
                  <div className="kv-label">{subjectLabel} frames</div>
                  <div className="kv-value">
                    {userAnalysis.cadence.uniqueDecodedFrameCount} ({userAnalysis.cadence.medianIntervalMs ? `${Math.round(userAnalysis.cadence.medianIntervalMs)} ms` : '—'})
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">{referencePlayerName} frames</div>
                  <div className="kv-value">
                    {referenceAnalysis.cadence.uniqueDecodedFrameCount} ({referenceAnalysis.cadence.medianIntervalMs ? `${Math.round(referenceAnalysis.cadence.medianIntervalMs)} ms` : '—'})
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">{subjectLabel} gap</div>
                  <div className="kv-value">
                    {insight.userDeltaMs !== null ? `${(insight.userDeltaMs / 1000).toFixed(2)}s` : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">{referencePlayerName} gap</div>
                  <div className="kv-value">
                    {insight.refDeltaMs !== null ? `${(insight.refDeltaMs / 1000).toFixed(2)}s` : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Shared overlap</div>
                  <div className="kv-value">
                    {syncPlan.canSync ? `${syncPlan.sharedDurationSec.toFixed(2)}s` : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Resolution floor</div>
                  <div className="kv-value">{insight.distinguishableThresholdMs} ms</div>
                </div>
              </div>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

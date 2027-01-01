import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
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
  Repeat,
  RotateCcw,
  Scissors,
  Sliders,
  Upload,
} from 'lucide-react';
import {
  buildComparisonInsight,
  computeComparisonSyncPlan,
  mapRelativeToClipTimes,
} from '../analysis/comparisonSync';
import { isRealTimeTimingAllowed } from '../analysis/recordingSpeedPolicy';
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
  onOverrideUserEvent: (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => void;
  onSelectComparisonFile?: (file: File) => void;
  isPreparingComparison?: boolean;
  onAdjustTrim?: () => void;
  onInspectSeparately?: () => void;
  onBackToReview: () => void;
}

interface TimelineTickItem {
  id: 'sync' | 'subject' | 'ref';
  className: string;
  label: string;
  title: string;
  rawPct: number;
  labelPct: number;
  lane: 0 | 1;
}

const COMPARE_SPEEDS = [1, 0.5, 0.25] as const;

function formatRelativeTime(relSec: number): string {
  if (Math.abs(relSec) < 0.005) return '0.00s';
  return `${relSec > 0 ? '+' : ''}${relSec.toFixed(2)}s`;
}

function getShortLabel(fullLabel: string, fallback: string): string {
  const trimmed = fullLabel.trim();
  if (!trimmed) return fallback;
  if (trimmed.toLowerCase() === 'your serve') return 'You';
  if (trimmed.toLowerCase() === 'serve b') return 'B';
  return trimmed.split(/\s+/)[0] || fallback;
}

/**
 * Places timeline marker pills across two staggered horizontal lanes whenever two ticks fall
 * close together so marker labels never collide on 375px / 390px phone screens or desktop.
 */
function buildStaggeredTicks(
  items: Array<{
    id: 'sync' | 'subject' | 'ref';
    className: string;
    label: string;
    title: string;
    rawPct: number;
  }>,
): TimelineTickItem[] {
  const sorted = [...items].sort((a, b) => a.rawPct - b.rawPct);
  const lastPctByLane: [number, number] = [-100, -100];
  const MIN_SEPARATION_PCT = 20;

  return sorted.map((item) => {
    const labelPct = Math.max(7, Math.min(93, item.rawPct));
    const distLane0 = labelPct - lastPctByLane[0];
    const distLane1 = labelPct - lastPctByLane[1];

    let lane: 0 | 1 = 0;
    if (distLane0 >= MIN_SEPARATION_PCT) {
      lane = 0;
    } else if (distLane1 >= MIN_SEPARATION_PCT) {
      lane = 1;
    } else {
      lane = distLane1 > distLane0 ? 1 : 0;
    }
    lastPctByLane[lane] = labelPct;

    return {
      ...item,
      labelPct,
      lane,
    };
  });
}

export function CompareScreen({
  userVideo,
  userAnalysis,
  referenceVideo,
  referenceAnalysis,
  onOverrideUserEvent,
  onSelectComparisonFile,
  isPreparingComparison = false,
  onAdjustTrim,
  onInspectSeparately,
  onBackToReview,
}: CompareScreenProps) {
  const userVideoRef = useRef<HTMLVideoElement | null>(null);
  const refVideoRef = useRef<HTMLVideoElement | null>(null);
  const userCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const refCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const userBoxRef = useRef<HTMLDivElement | null>(null);
  const refBoxRef = useRef<HTMLDivElement | null>(null);
  const swapFileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Derive ALL player titles, subtitles, and optional credits strictly from selected clips
  const subjectLabel = userVideo.displayLabel ?? 'Your serve';
  const referenceLabel = referenceVideo.displayLabel ?? 'Serve B';
  const subjectShort = getShortLabel(subjectLabel, 'You');
  const refShortName = getShortLabel(referenceLabel, 'B');

  const syncPlan = useMemo(
    () => computeComparisonSyncPlan(userAnalysis, referenceAnalysis, syncAnchor),
    [userAnalysis, referenceAnalysis, syncAnchor],
  );

  const insight = useMemo(
    () =>
      buildComparisonInsight(userAnalysis, referenceAnalysis, syncPlan, {
        subjectLabel,
        referenceName: referenceLabel,
        isReferencePro: Boolean(referenceVideo.isReferenceClip),
      }),
    [userAnalysis, referenceAnalysis, syncPlan, subjectLabel, referenceLabel, referenceVideo.isReferenceClip],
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

  const handleSwapFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onSelectComparisonFile) {
      onSelectComparisonFile(file);
    }
    e.target.value = '';
  };

  const relToPct = useCallback(
    (rel: number): number => {
      if (syncPlan.sharedDurationSec <= 0) return 0;
      const raw = ((rel - syncPlan.sharedMinRelSec) / syncPlan.sharedDurationSec) * 100;
      return Math.max(0, Math.min(100, raw));
    },
    [syncPlan.sharedDurationSec, syncPlan.sharedMinRelSec],
  );

  const isRelInShared = useCallback(
    (rel: number | null): rel is number =>
      rel !== null &&
      syncPlan.canSync &&
      rel >= syncPlan.sharedMinRelSec - 0.015 &&
      rel <= syncPlan.sharedMaxRelSec + 0.015,
    [syncPlan.canSync, syncPlan.sharedMinRelSec, syncPlan.sharedMaxRelSec],
  );

  const userHasManualMarker =
    userAnalysis.tossWristPeak.origin === 'user_adjusted' ||
    userAnalysis.legExtensionOnset.origin === 'user_adjusted';

  const secondaryFocus: ObservationFocus = syncAnchor === 'toss_peak' ? 'leg_extension' : 'toss_peak';
  const secondaryShortLabel =
    syncAnchor === 'toss_peak' ? 'knees' : 'tossing hand';
  const anchorShortLabel =
    syncAnchor === 'toss_peak' ? 'highest tossing hand' : 'knees straighten';

  const staggeredTicks = useMemo(() => {
    const raw: Array<{
      id: 'sync' | 'subject' | 'ref';
      className: string;
      label: string;
      title: string;
      rawPct: number;
    }> = [];
    if (isRelInShared(0)) {
      raw.push({
        id: 'sync',
        className: 'compare-tick-sync',
        label: insight.realTimeWithheld ? 'Aligned' : 'Sync 0s',
        title: insight.realTimeWithheld
          ? `Visually aligned at ${anchorShortLabel}`
          : `Aligned at ${anchorShortLabel} (0.00s)`,
        rawPct: relToPct(0),
      });
    }
    if (isRelInShared(syncPlan.userSecondaryRelSec)) {
      raw.push({
        id: 'subject',
        className: 'compare-tick-user',
        label: `${subjectShort} ${secondaryShortLabel === 'knees' ? 'knees' : 'hand'}`,
        title: insight.realTimeWithheld
          ? `${subjectLabel}: ${secondaryShortLabel} (visual marker only)`
          : `${subjectLabel}: ${secondaryShortLabel} (${formatRelativeTime(syncPlan.userSecondaryRelSec)})`,
        rawPct: relToPct(syncPlan.userSecondaryRelSec),
      });
    }
    if (isRelInShared(syncPlan.refSecondaryRelSec)) {
      raw.push({
        id: 'ref',
        className: 'compare-tick-ref',
        label: `${refShortName} ${secondaryShortLabel === 'knees' ? 'knees' : 'hand'}`,
        title: insight.realTimeWithheld
          ? `${referenceLabel}: ${secondaryShortLabel} (visual marker only)`
          : `${referenceLabel}: ${secondaryShortLabel} (${formatRelativeTime(syncPlan.refSecondaryRelSec)})`,
        rawPct: relToPct(syncPlan.refSecondaryRelSec),
      });
    }
    return buildStaggeredTicks(raw);
  }, [
    isRelInShared,
    relToPct,
    syncPlan.userSecondaryRelSec,
    syncPlan.refSecondaryRelSec,
    anchorShortLabel,
    subjectShort,
    subjectLabel,
    refShortName,
    referenceLabel,
    secondaryShortLabel,
    insight.realTimeWithheld,
  ]);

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

        <div className="compare-topbar-right">
          {onSelectComparisonFile && (
            <>
              <button
                id="btn-compare-replace-video"
                type="button"
                className="btn btn-sm"
                disabled={isPreparingComparison}
                onClick={() => swapFileInputRef.current?.click()}
              >
                <Upload size={13} />
                <span>{isPreparingComparison ? 'Loading...' : 'Replace video'}</span>
              </button>
              <input
                ref={swapFileInputRef}
                id="input-compare-swap-file"
                type="file"
                accept="video/*,.mp4,.mov,.webm,.m4v"
                style={{ display: 'none' }}
                onChange={handleSwapFileChange}
              />
            </>
          )}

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
      </div>

      {/* Side-by-side (desktop) / Stacked (mobile) Dual Video Stage */}
      <section className="compare-stage-grid" aria-label="Synchronized serve comparison">
        {/* Left/Top: Subject clip */}
        <div className="compare-video-pane" id="compare-pane-user">
          <div className="compare-pane-header">
            <div className="compare-pane-label-group">
              <span id="compare-subject-label" className="compare-pane-title">
                {subjectLabel}
              </span>
              {userVideo.subtitle && (
                <span className="compare-pane-sub">{userVideo.subtitle}</span>
              )}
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

        {/* Right/Bottom: Comparison clip (derived strictly from referenceVideo metadata) */}
        <div className="compare-video-pane" id="compare-pane-ref">
          <div className="compare-pane-header">
            <div className="compare-pane-label-group">
              <span id="compare-ref-label" className="compare-pane-title">
                {referenceLabel}
              </span>
              {referenceVideo.subtitle && (
                <span className="compare-pane-sub">{referenceVideo.subtitle}</span>
              )}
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
                {staggeredTicks.map((tick) => (
                  <div key={tick.id}>
                    <div
                      className={`compare-tick-stem compare-tick-stem-lane-${tick.lane} ${tick.className}`}
                      style={{ left: `${tick.rawPct}%` }}
                    />
                    <div
                      className={`compare-tick ${tick.className} compare-tick-lane-${tick.lane}`}
                      style={{ left: `${tick.labelPct}%` }}
                      title={tick.title}
                    >
                      <span>{tick.label}</span>
                    </div>
                  </div>
                ))}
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

            {/* Quick pause-on-event chips dynamically generated from the active sync anchor */}
            <div className="compare-event-pause-row" aria-label="Pause on key moments">
              {isRelInShared(0) && (
                <button
                  id="btn-pause-sync-anchor"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handlePauseOnEvent(0, syncAnchor)}
                >
                  <Pause size={12} />
                  <span>Pause: {anchorShortLabel}</span>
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

      {/* One prominent "Show me the difference" CTA + sync-aware What to look for + 3-serve check */}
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
                {onAdjustTrim && (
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
                <span>
                  {insight.realTimeWithheld ? 'Visual alignment only' : 'Observed timing'}
                </span>
                {insight.realTimeWithheld && (
                  <span id="compare-speed-withheld-badge" className="badge badge-warn">
                    Real-time comparison withheld
                  </span>
                )}
                {insight.usesUserCorrection && (
                  <span className="badge badge-lime">Includes your manual marker</span>
                )}
              </div>
              <p className="compare-insight-sentence">{insight.sentence}</p>
              <p id="compare-what-to-look-for" className="compare-lookfor-text">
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
              <span>
                {insight.realTimeWithheld ? 'Replay aligned motion' : 'Show me the difference'}
              </span>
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

        {/* Practical 3-serve repeatability check + non-fault reminder (credits derived only from clip metadata) */}
        <div className="compare-next-step-card">
          <div className="compare-next-step-label">Check if this pattern repeats</div>
          <p className="compare-next-step-text">{insight.nextStep}</p>
          <p className="compare-neutral-note">
            {insight.neutralReminder}
            {referenceVideo.creditLine ? ` · ${referenceVideo.creditLine}` : ''}
          </p>
        </div>

        {/* Manual correction controls for your serve */}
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
                  {subjectLabel}: {userDisplayTimeSec.toFixed(2)}s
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
                  <div className="kv-label">{referenceLabel} frames</div>
                  <div className="kv-value">
                    {referenceAnalysis.cadence.uniqueDecodedFrameCount} ({referenceAnalysis.cadence.medianIntervalMs ? `${Math.round(referenceAnalysis.cadence.medianIntervalMs)} ms` : '—'})
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">{subjectLabel} gap</div>
                  <div className="kv-value">
                    {insight.userDeltaMs !== null
                      ? `${(insight.userDeltaMs / 1000).toFixed(2)}s`
                      : !isRealTimeTimingAllowed(userAnalysis)
                        ? 'Withheld (non-normal speed)'
                        : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">{referenceLabel} gap</div>
                  <div className="kv-value">
                    {insight.refDeltaMs !== null
                      ? `${(insight.refDeltaMs / 1000).toFixed(2)}s`
                      : !isRealTimeTimingAllowed(referenceAnalysis)
                        ? 'Withheld (non-normal speed)'
                        : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">{subjectLabel} hand &amp; trim</div>
                  <div className="kv-value" style={{ fontSize: 12 }}>
                    {userAnalysis.dominantHand === 'left' ? 'Left' : 'Right'} ·{' '}
                    {userAnalysis.trimWindow.startSec.toFixed(2)}–{userAnalysis.trimWindow.endSec.toFixed(2)}s
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">{referenceLabel} hand &amp; trim</div>
                  <div className="kv-value" style={{ fontSize: 12 }}>
                    {referenceAnalysis.dominantHand === 'left' ? 'Left' : 'Right'} ·{' '}
                    {referenceAnalysis.trimWindow.startSec.toFixed(2)}–{referenceAnalysis.trimWindow.endSec.toFixed(2)}s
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
                  <div className="kv-value">
                    {insight.realTimeWithheld ? 'Withheld' : `${insight.distinguishableThresholdMs} ms`}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

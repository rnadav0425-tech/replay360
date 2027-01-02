import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  analyzeConsistencySet,
  formatServeResultTag,
  type ExcludedServeNote,
} from '../analysis/consistencyAnalyzer';
import {
  comparePracticeSets,
  type BaselinePracticeSet,
} from '../analysis/practiceSetComparison';
import { getRecordingSpeed, isRealTimeTimingAllowed } from '../analysis/recordingSpeedPolicy';
import {
  mapNormPointIntoContainedBox,
  resolveFreezeCheckpointMarker,
} from '../visualization/freezeCheckpointMarker';
import {
  buildPracticeSetRecapText,
  renderPracticeRecapCard,
} from '../visualization/practiceRecap';
import type {
  ComparisonSyncAnchor,
  PracticeServeSlot,
  RecordingSpeedScale,
  ServeResultTag,
} from '../types/analysis';

interface ConsistencyScreenProps {
  slots: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null];
  /** Saved First Set baseline whenever a second set exists in this private session */
  baselineSet?: BaselinePracticeSet | null;
  /** Optional Next Set slots so the athlete can switch between First set and Next set non-destructively */
  nextSetSlots?: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null] | null;
  activeSetKey?: 'first' | 'next';
  errorMessage?: string | null;
  /** Allows picking another serve window from Serve 1's video (same longer practice clip) */
  canReuseServe1Video: boolean;
  onAddSlotFromFile: (slotIndex: 0 | 1 | 2, file: File) => void;
  onAddSlotFromExistingVideo: (slotIndex: 0 | 1 | 2) => void;
  onInspectSlot: (slotIndex: 0 | 1 | 2) => void;
  onUpdateResultTag: (slotIndex: 0 | 1 | 2, tag: ServeResultTag | null) => void;
  onCompareSlots: (slotIndexA: 0 | 1 | 2, slotIndexB: 0 | 1 | 2) => void;
  onConfirmSourceSpeed?: (sourceFingerprint: string, nextSpeed: RecordingSpeedScale) => void;
  onStartNextSetFromFile?: (file: File) => void;
  onCompareBaselineVsNext?: (baselineSlot: PracticeServeSlot, nextSlot: PracticeServeSlot) => void;
  onSwitchPracticeSet?: (target: 'first' | 'next') => void;
  onRemoveNextSet?: () => void;
  onBackToReview: () => void;
}

const RESULT_TAG_OPTIONS: Array<{ id: ServeResultTag; label: string }> = [
  { id: 'in', label: 'In' },
  { id: 'net', label: 'Net' },
  { id: 'long', label: 'Long' },
  { id: 'wide', label: 'Wide' },
  { id: 'not_sure', label: 'Not sure' },
];

function formatDeltaCompact(ms: number, resolutionMs = 40): string {
  if (Math.abs(ms) <= resolutionMs) return '~0.00s';
  const abs = (Math.abs(ms) / 1000).toFixed(2);
  return ms > 0 ? `+${abs}s` : `-${abs}s`;
}

function buildShortActionableSlotMessage(
  slot: PracticeServeSlot,
  excluded: ExcludedServeNote | undefined,
): string | null {
  if (!excluded) return null;
  if (excluded.reasonKind === 'duplicate_serve') {
    return `Same serve as ${excluded.duplicateOfLabel ?? 'another slot'} — replace this serve`;
  }
  if (excluded.reasonKind === 'possible_duplicate') {
    return `Overlaps ${excluded.duplicateOfLabel ?? 'another slot'} — preview or re-trim`;
  }
  if (excluded.reasonKind === 'non_normal_speed') {
    // Serves with verified visible order show their order verdict directly instead of an error message
    return excluded.hasVisibleOrder ? null : 'Replay only — real-time timing withheld';
  }
  if (excluded.reasonKind === 'no_person') {
    return 'No clear player detected — refilm from side view';
  }
  if (excluded.reasonKind === 'non_forward_sequence') {
    return 'Skipped or non-continuous frames — retry or replace';
  }
  if (excluded.missingLeg && !excluded.missingToss) {
    return 'Knees out of frame — replace this serve';
  }
  if (excluded.missingToss && !excluded.missingLeg) {
    return 'Tossing hand unclear — replace this serve';
  }
  if (excluded.missingToss && excluded.missingLeg) {
    return `${slot.label} couldn’t be verified — replace or mark manually`;
  }
  return null;
}

export function ConsistencyScreen({
  slots,
  baselineSet = null,
  nextSetSlots = null,
  activeSetKey = 'first',
  errorMessage = null,
  canReuseServe1Video,
  onAddSlotFromFile,
  onAddSlotFromExistingVideo,
  onInspectSlot,
  onUpdateResultTag,
  onCompareSlots,
  onConfirmSourceSpeed,
  onStartNextSetFromFile,
  onCompareBaselineVsNext,
  onSwitchPracticeSet,
  onRemoveNextSet,
  onBackToReview,
}: ConsistencyScreenProps) {
  const followUpComparison = useMemo(() => {
    if (!baselineSet || !nextSetSlots) return null;
    return comparePracticeSets(baselineSet, nextSetSlots);
  }, [baselineSet, nextSetSlots]);

  const rawReport = useMemo(() => analyzeConsistencySet(slots), [slots]);
  // When viewing Next set, exclude cross-set duplicates from the displayed summary so reused deliveries never silently count as fresh practice!
  const report =
    activeSetKey === 'next' && followUpComparison
      ? followUpComparison.cleanNextReport
      : rawReport;

  const nextSetFileInputRef = useRef<HTMLInputElement | null>(null);
  const [thumbPhase, setThumbPhase] = useState<ComparisonSyncAnchor>('toss_peak');
  const [timelineAnchor, setTimelineAnchor] = useState<ComparisonSyncAnchor>('toss_peak');
  const [mobileActiveSlot, setMobileActiveSlot] = useState<0 | 1 | 2>(0);
  const [selectedPair, setSelectedPair] = useState<Array<0 | 1 | 2>>(() => {
    const filledIndices = slots
      .map((s, idx) => (s ? (idx as 0 | 1 | 2) : null))
      .filter((v): v is 0 | 1 | 2 => v !== null);
    return filledIndices.slice(0, 2);
  });
  const [customSet1SlotIdx, setCustomSet1SlotIdx] = useState<0 | 1 | 2>(0);
  const [customSet2SlotIdx, setCustomSet2SlotIdx] = useState<0 | 1 | 2>(0);
  const [pairPickerOpen, setPairPickerOpen] = useState(false);
  const [confirmRemoveNextOpen, setConfirmRemoveNextOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [showFreezeMarks, setShowFreezeMarks] = useState(true);
  const [replayingSlotIndex, setReplayingSlotIndex] = useState<0 | 1 | 2 | null>(null);
  const [setRecapOpen, setSetRecapOpen] = useState(false);
  const [setRecapIncludeImages, setSetRecapIncludeImages] = useState(false);
  const [setRecapPreviewUrl, setSetRecapPreviewUrl] = useState<string | null>(null);
  const [setRecapRendering, setSetRecapRendering] = useState(false);
  const [setRecapError, setSetRecapError] = useState<string | null>(null);
  const [setRecapStatus, setSetRecapStatus] = useState<string | null>(null);

  const fileInputRefs = useRef<Array<HTMLInputElement | null>>([null, null, null]);
  const inlineReplayVideoRef = useRef<HTMLVideoElement | null>(null);

  // Keep single inline checkpoint replay looping cleanly around [ts - 0.35s, ts + 0.35s]
  // and pause automatically when the tab hides.
  useEffect(() => {
    if (replayingSlotIndex === null) return;
    const activeSlot = slots[replayingSlotIndex];
    const videoEl = inlineReplayVideoRef.current;
    if (!activeSlot || !videoEl) return;

    const ev =
      thumbPhase === 'toss_peak'
        ? activeSlot.analysis.tossWristPeak
        : activeSlot.analysis.legExtensionOnset;
    if (!ev.detected || ev.timestampSec === null) return;

    const winStart = Math.max(activeSlot.trimWindow.startSec, ev.timestampSec - 0.35);
    const winEnd = Math.min(activeSlot.trimWindow.endSec, ev.timestampSec + 0.35);

    const startPlayback = () => {
      try {
        videoEl.playbackRate = 0.35;
        videoEl.currentTime = winStart;
        const p = videoEl.play();
        if (p && typeof p.catch === 'function') void p.catch(() => {});
      } catch {
        // Ignore jsdom or browser autoplay refusal
      }
    };

    const handleTimeUpdate = () => {
      if (videoEl.currentTime >= winEnd - 0.01 || videoEl.currentTime < winStart - 0.05) {
        videoEl.currentTime = winStart;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        videoEl.pause();
      }
    };

    if (videoEl.readyState >= 1) {
      startPlayback();
    } else {
      videoEl.addEventListener('loadedmetadata', startPlayback, { once: true });
    }
    videoEl.addEventListener('timeupdate', handleTimeUpdate);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      videoEl.removeEventListener('loadedmetadata', startPlayback);
      videoEl.removeEventListener('timeupdate', handleTimeUpdate);
      document.removeEventListener('visibilitychange', handleVisibility);
      try {
        videoEl.pause();
      } catch {
        // Ignore
      }
    };
  }, [replayingSlotIndex, thumbPhase, slots]);

  const setRecapTextModel = useMemo(
    () =>
      buildPracticeSetRecapText({
        slots,
        report,
        includeImages: setRecapIncludeImages,
        followUpComparison: activeSetKey === 'next' ? followUpComparison : null,
      }),
    [slots, report, setRecapIncludeImages, activeSetKey, followUpComparison],
  );

  const setRecapCandidateImages = useMemo(
    () =>
      slots
        .filter((s): s is PracticeServeSlot => s !== null)
        .map((s) => {
          const ev =
            thumbPhase === 'toss_peak' ? s.analysis.tossWristPeak : s.analysis.legExtensionOnset;
          if (!ev.detected || !ev.thumbnailDataUrl) return null;
          return {
            label: `${s.label} · ${thumbPhase === 'toss_peak' ? 'Hand highest' : 'Knees straighten'}`,
            timestampText: ev.timestampSec !== null ? `${ev.timestampSec.toFixed(2)}s` : '—',
            provenanceText: ev.origin === 'user_adjusted' ? 'Manual' : 'Estimated',
            dataUrl: ev.thumbnailDataUrl,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .slice(0, 2),
    [slots, thumbPhase],
  );

  useEffect(() => {
    if (!setRecapOpen) return;
    let cancelled = false;
    void renderPracticeRecapCard({
      textModel: setRecapTextModel,
      images: setRecapCandidateImages,
      includeImages: setRecapIncludeImages,
      isReferenceClip: false,
    }).then((outcome) => {
      if (cancelled) return;
      setSetRecapRendering(false);
      if (outcome.ok) {
        setSetRecapPreviewUrl(outcome.dataUrl);
        setSetRecapError(null);
      } else {
        setSetRecapPreviewUrl(null);
        setSetRecapError(outcome.errorMessage);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [setRecapOpen, setRecapTextModel, setRecapCandidateImages, setRecapIncludeImages]);

  const handleDownloadSetRecap = async () => {
    setSetRecapError(null);
    const outcome = await renderPracticeRecapCard({
      textModel: setRecapTextModel,
      images: setRecapCandidateImages,
      includeImages: setRecapIncludeImages,
      isReferenceClip: false,
    });
    if (!outcome.ok) {
      setSetRecapError(outcome.errorMessage);
      return;
    }
    setSetRecapPreviewUrl(outcome.dataUrl);
    try {
      const link = document.createElement('a');
      link.href = outcome.dataUrl;
      link.download = 'replay360-practice-set-recap.png';
      link.click();
      setSetRecapStatus('Download requested — check your device downloads.');
      window.setTimeout(() => setSetRecapStatus(null), 3500);
    } catch {
      setSetRecapError('Automatic download did not start. Tap Open image or Copy text recap.');
    }
  };

  const handleCopySetRecapText = async () => {
    try {
      await navigator.clipboard.writeText(setRecapTextModel.plainTextSummary);
      setSetRecapStatus('Text recap copied.');
      window.setTimeout(() => setSetRecapStatus(null), 2500);
    } catch {
      setSetRecapError('Could not access clipboard on this browser.');
    }
  };

  const handleFileChange = (slotIndex: 0 | 1 | 2) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onAddSlotFromFile(slotIndex, file);
    }
  };

  const toggleSlotSelection = (slotIndex: 0 | 1 | 2) => {
    if (!slots[slotIndex]) return;
    setSelectedPair((prev) => {
      if (prev.includes(slotIndex)) {
        return prev.filter((i) => i !== slotIndex);
      }
      if (prev.length >= 2) {
        return [prev[1], slotIndex];
      }
      return [...prev, slotIndex];
    });
  };

  const validPair =
    selectedPair.length === 2 &&
    slots[selectedPair[0]] !== null &&
    slots[selectedPair[1]] !== null
      ? ([selectedPair[0], selectedPair[1]] as [0 | 1 | 2, 0 | 1 | 2])
      : null;

  // Movement-anchored shared timeline (0s = chosen movement, NEVER arbitrary trim start!)
  // For each usable serve:
  //   - When anchored at tossing hand (0s): tossing hand is at 0s, knees are at +deltaSec
  //   - When anchored at knees (0s): knees are at 0s, tossing hand is at -deltaSec
  const anchoredOffsetsSec = report.usableIntervals.map((item) => {
    const deltaSec = item.deltaMs / 1000;
    return timelineAnchor === 'toss_peak' ? deltaSec : -deltaSec;
  });
  const minOffsetSec = Math.min(-0.15, ...anchoredOffsetsSec.map((v) => v - 0.08));
  const maxOffsetSec = Math.max(0.15, ...anchoredOffsetsSec.map((v) => v + 0.08));
  const spanSec = Math.max(0.3, maxOffsetSec - minOffsetSec);
  const offsetToPct = (sec: number) =>
    Math.min(96, Math.max(4, ((sec - minOffsetSec) / spanSec) * 100));
  const zeroLinePct = offsetToPct(0);

  return (
    <main className="page-container consistency-page">
      <div className="consistency-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
            <span className="section-label" style={{ margin: 0 }}>
              <Layers size={12} style={{ marginRight: 5, verticalAlign: '-1px' }} />
              Does my serve start the same way each time? ({report.totalFilledCount} of 3)
            </span>
            {report.totalFilledCount >= 1 && (
              <span
                id="consistency-usable-badge"
                className={`badge ${report.orderVisibleCount < report.totalFilledCount ? 'badge-warn' : 'badge-ok'}`}
              >
                {report.orderBadgeLabel}
              </span>
            )}
            {report.timingBadgeLabel && (
              <span id="consistency-timing-badge" className="badge">
                {report.timingBadgeLabel}
              </span>
            )}
          </div>
          <h1 id="consistency-summary-headline" className="consistency-title">
            {report.summaryHeadline}
          </h1>
          <p id="consistency-summary-sentence" className="consistency-subtitle">
            {report.summarySentence}
          </p>
          {report.recommendedComparePair && (
            <p id="consistency-recommended-pair-reason" className="finding-sub" style={{ margin: '6px 0 0', fontSize: 12.5 }}>
              {report.recommendedComparePair.reason}
            </p>
          )}
        </div>

        <div className="consistency-header-actions">
          {report.recommendedComparePair ? (
            <button
              id="btn-consistency-compare-difference"
              type="button"
              className="btn btn-primary"
              onClick={() =>
                onCompareSlots(
                  report.recommendedComparePair!.slotIndexA,
                  report.recommendedComparePair!.slotIndexB,
                )
              }
            >
              <Columns2 size={15} />
              <span>{report.recommendedComparePair.ctaLabel}</span>
            </button>
          ) : null}
          {validPair &&
            (!report.recommendedComparePair ||
              validPair[0] !== report.recommendedComparePair.slotIndexA ||
              validPair[1] !== report.recommendedComparePair.slotIndexB) && (
              <button
                id="btn-consistency-compare-pair"
                type="button"
                className={report.recommendedComparePair ? 'btn btn-sm' : 'btn btn-primary'}
                onClick={() => onCompareSlots(validPair[0], validPair[1])}
              >
                <Columns2 size={15} />
                <span>
                  Compare Serve {validPair[0] + 1} &amp; Serve {validPair[1] + 1}
                </span>
              </button>
            )}
          <button
            id="btn-save-set-recap"
            type="button"
            className="btn btn-sm"
            onClick={() => setSetRecapOpen((o) => !o)}
          >
            <Download size={14} />
            <span>Save set recap</span>
          </button>
          <button
            id="btn-consistency-back-review"
            type="button"
            className="btn btn-sm"
            onClick={onBackToReview}
          >
            Back to Review
          </button>
        </div>
      </div>

      {errorMessage && (
        <div id="consistency-error-banner" className="alert-box alert-box-warn" role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Prominent Set 1 vs Set 2 comparison banner with non-destructive First set / Next set switcher */}
      {followUpComparison && baselineSet && nextSetSlots && (
        <section
          id="practice-followup-card"
          className="practice-followup-box"
          aria-label="First set vs Next set practice check"
        >
          <div className="finding-card-top" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="section-label" style={{ margin: 0, color: 'var(--accent-lime)' }}>
                First set vs Next set
              </span>
              {onSwitchPracticeSet && (
                <div
                  id="practice-set-switcher"
                  className="consistency-phase-pills"
                  role="tablist"
                  aria-label="Switch practice set"
                >
                  <button
                    id="btn-switch-first-set"
                    type="button"
                    role="tab"
                    aria-selected={activeSetKey === 'first'}
                    className="speed-pill"
                    data-active={activeSetKey === 'first'}
                    onClick={() => onSwitchPracticeSet('first')}
                  >
                    First set ({followUpComparison.firstSetCounts.distinctAttemptCount})
                  </button>
                  <button
                    id="btn-switch-next-set"
                    type="button"
                    role="tab"
                    aria-selected={activeSetKey === 'next'}
                    className="speed-pill"
                    data-active={activeSetKey === 'next'}
                    onClick={() => onSwitchPracticeSet('next')}
                  >
                    Next set ({followUpComparison.nextSetCounts.distinctAttemptCount})
                  </button>
                </div>
              )}
            </div>

            {onRemoveNextSet && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {!confirmRemoveNextOpen ? (
                  <button
                    id="btn-ask-remove-next-set"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setConfirmRemoveNextOpen(true)}
                  >
                    Remove Next set
                  </button>
                ) : (
                  <>
                    <button
                      id="btn-confirm-remove-next-set"
                      type="button"
                      className="btn btn-sm"
                      style={{ borderColor: 'var(--status-warn)', color: 'var(--status-warn)' }}
                      onClick={() => {
                        setConfirmRemoveNextOpen(false);
                        onRemoveNextSet();
                      }}
                    >
                      Confirm remove Next set
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setConfirmRemoveNextOpen(false)}
                    >
                      Keep both
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <strong id="practice-followup-headline" style={{ fontSize: 16, color: 'var(--text-primary)' }}>
            {followUpComparison.combinedHeadline}
          </strong>

          <p id="practice-followup-reason" className="finding-sub" style={{ margin: 0, fontSize: 13 }}>
            {followUpComparison.pairSelectionReason}
          </p>

          {followUpComparison.timingNote && (
            <p id="practice-followup-timing" className="finding-sub" style={{ margin: 0, fontSize: 12.5 }}>
              {followUpComparison.timingNote}
            </p>
          )}

          {followUpComparison.crossSetDuplicates.length > 0 && (
            <div className="alert-box alert-box-warn" role="alert" style={{ padding: '8px 10px', fontSize: 12 }}>
              <AlertCircle size={14} style={{ flexShrink: 0 }} />
              <span>
                {followUpComparison.crossSetDuplicates.map((d) => d.reason).join(' ')}
              </span>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {followUpComparison.representativePair && onCompareBaselineVsNext && (
              <button
                id="btn-compare-set1-vs-set2"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() =>
                  onCompareBaselineVsNext(
                    followUpComparison.representativePair!.baselineSlot,
                    followUpComparison.representativePair!.nextSlot,
                  )
                }
              >
                <Columns2 size={14} />
                <span>{followUpComparison.representativePair.ctaLabel}</span>
              </button>
            )}

            {followUpComparison.followUpAction && (
              <button
                id="btn-followup-fallback-action"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (
                    followUpComparison.followUpAction!.kind === 'inspect_unclear' &&
                    followUpComparison.followUpAction!.slotIndex !== undefined
                  ) {
                    if (activeSetKey !== 'next' && onSwitchPracticeSet) {
                      onSwitchPracticeSet('next');
                    }
                    onInspectSlot(followUpComparison.followUpAction!.slotIndex);
                  } else {
                    nextSetFileInputRef.current?.click();
                  }
                }}
              >
                <span>{followUpComparison.followUpAction.label}</span>
              </button>
            )}

            {followUpComparison.unverifiedSideBySidePair && onCompareBaselineVsNext && (
              <button
                id="btn-compare-unverified-side-by-side"
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onCompareBaselineVsNext(
                    followUpComparison.unverifiedSideBySidePair!.baselineSlot,
                    followUpComparison.unverifiedSideBySidePair!.nextSlot,
                  )
                }
              >
                <Columns2 size={13} />
                <span>Watch side by side anyway (unverified)</span>
              </button>
            )}

            {onCompareBaselineVsNext &&
              baselineSet.slots.some(Boolean) &&
              nextSetSlots.some(
                (s, i) =>
                  s !== null &&
                  !followUpComparison.crossSetExcludedSlotIndices.includes(i as 0 | 1 | 2),
              ) && (
                <button
                  id="btn-toggle-custom-pair-picker"
                  type="button"
                  className="btn btn-sm btn-ghost"
                  aria-expanded={pairPickerOpen}
                  onClick={() => {
                    if (!pairPickerOpen) {
                      const defBase =
                        followUpComparison.representativePair?.baselineSlot.slotIndex ??
                        (baselineSet.slots.find((s) => s !== null)?.slotIndex ?? 0);
                      const defNext =
                        followUpComparison.representativePair?.nextSlot.slotIndex ??
                        (nextSetSlots.find(
                          (s, i) =>
                            s !== null &&
                            !followUpComparison.crossSetExcludedSlotIndices.includes(i as 0 | 1 | 2),
                        )?.slotIndex ?? 0);
                      setCustomSet1SlotIdx(defBase);
                      setCustomSet2SlotIdx(defNext);
                    }
                    setPairPickerOpen((v) => !v);
                  }}
                >
                  <span>{pairPickerOpen ? 'Hide serve picker' : 'Choose different serves'}</span>
                </button>
              )}
          </div>

          {pairPickerOpen && onCompareBaselineVsNext && (
            <div
              id="followup-pair-picker"
              style={{
                display: 'flex',
                gap: 8,
                flexWrap: 'wrap',
                alignItems: 'center',
                paddingTop: 6,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>First set:</span>
                <select
                  id="select-followup-set1"
                  className="input-select-sm"
                  value={customSet1SlotIdx}
                  onChange={(e) => setCustomSet1SlotIdx(Number(e.target.value) as 0 | 1 | 2)}
                >
                  {baselineSet.slots.map((s, i) =>
                    s ? (
                      <option key={i} value={i}>
                        {s.label}
                      </option>
                    ) : null,
                  )}
                </select>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Next set:</span>
                <select
                  id="select-followup-set2"
                  className="input-select-sm"
                  value={customSet2SlotIdx}
                  onChange={(e) => setCustomSet2SlotIdx(Number(e.target.value) as 0 | 1 | 2)}
                >
                  {nextSetSlots.map((s, i) =>
                    s &&
                    !followUpComparison.crossSetExcludedSlotIndices.includes(i as 0 | 1 | 2) ? (
                      <option key={i} value={i}>
                        {s.label}
                      </option>
                    ) : null,
                  )}
                </select>
              </label>

              <button
                id="btn-compare-custom-sets"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                disabled={!baselineSet.slots[customSet1SlotIdx] || !nextSetSlots[customSet2SlotIdx]}
                onClick={() => {
                  const base = baselineSet.slots[customSet1SlotIdx];
                  const next = nextSetSlots[customSet2SlotIdx];
                  if (base && next) onCompareBaselineVsNext(base, next);
                }}
              >
                <Columns2 size={13} />
                <span>Compare chosen serves</span>
              </button>
            </div>
          )}

          <p className="finding-sub" style={{ margin: 0, fontSize: 11.5 }}>
            {followUpComparison.caveatLine}
          </p>
        </section>
      )}

      {/* Explicit per-source original speed confirmation (applies only to that recording without re-running pose tracking) */}
      {report.unknownSpeedSources.length > 0 && onConfirmSourceSpeed && (
        <section
          id="consistency-confirm-speed-bar"
          className="consistency-speed-confirm-bar panel"
          aria-label="Confirm original recording speed"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <strong style={{ fontSize: 13 }}>Want to compare the time gaps too?</strong>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Original recording speed is currently Not sure. Confirming Normal speed updates only
              that recording immediately without re-analyzing your video.
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {report.unknownSpeedSources.map((src, idx) => {
              const scopeText =
                src.slotLabels.length === 1
                  ? src.slotLabels[0]
                  : src.slotLabels.length === 2
                    ? `${src.slotLabels[0]} & ${src.slotLabels[1]}`
                    : `${src.slotLabels[0]}–${src.slotLabels[src.slotLabels.length - 1]}`;
              return (
                <button
                  key={src.sourceFingerprint}
                  id={`btn-confirm-source-normal-${idx + 1}`}
                  type="button"
                  className="btn btn-sm btn-secondary-lime"
                  onClick={() => onConfirmSourceSpeed(src.sourceFingerprint, 'normal')}
                >
                  Confirm Normal speed ({scopeText})
                </button>
              );
            })}
          </div>
        </section>
      )}

      {setRecapOpen && (
        <section
          id="set-recap-preview-modal"
          className="recap-preview-box panel"
          role="dialog"
          aria-label="Practice set recap preview"
          style={{ padding: 14 }}
        >
          <div className="finding-card-top">
            <strong style={{ fontSize: 13 }}>Practice set recap (stays on this device)</strong>
            <button
              id="btn-close-set-recap"
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setSetRecapOpen(false)}
              aria-label="Close practice set recap"
            >
              <X size={13} />
            </button>
          </div>
          <label className="mark-moment-toggle" style={{ fontSize: 12 }}>
            <input
              id="checkbox-set-recap-images"
              type="checkbox"
              checked={setRecapIncludeImages}
              onChange={(e) => setSetRecapIncludeImages(e.target.checked)}
            />
            <span>Include extracted serve frames (off by default for privacy)</span>
          </label>
          {setRecapRendering && (
            <p className="finding-sub" style={{ margin: 0, fontSize: 12 }}>
              Preparing local PNG preview...
            </p>
          )}
          {setRecapPreviewUrl && (
            <img
              id="set-recap-preview-img"
              src={setRecapPreviewUrl}
              alt="Generated local practice set recap card preview"
              className="recap-preview-img"
            />
          )}
          {setRecapError && (
            <div className="alert-box alert-box-warn" role="alert" style={{ padding: '8px 10px', fontSize: 12 }}>
              <AlertCircle size={14} style={{ flexShrink: 0 }} />
              <span>{setRecapError}</span>
            </div>
          )}
          {setRecapStatus && (
            <p className="finding-sub" role="status" style={{ margin: 0, fontSize: 12, color: 'var(--accent-lime)' }}>
              {setRecapStatus}
            </p>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              id="btn-download-set-recap"
              type="button"
              className="btn btn-sm btn-secondary-lime"
              onClick={() => void handleDownloadSetRecap()}
            >
              <Download size={13} />
              <span>Download PNG</span>
            </button>
            <button
              id="btn-copy-set-recap"
              type="button"
              className="btn btn-sm"
              onClick={() => void handleCopySetRecapText()}
            >
              <Copy size={13} />
              <span>Copy text recap</span>
            </button>
            {setRecapPreviewUrl && (
              <a
                href={setRecapPreviewUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm btn-ghost"
              >
                <ExternalLink size={13} />
                <span>Open image</span>
              </a>
            )}
          </div>
        </section>
      )}

      {/* Freeze at the same moment: switches every serve to its own checkpoint frame */}
      <section
        id="freeze-same-moment-bar"
        className="consistency-phase-bar freeze-moment-bar"
        aria-label="Freeze at the same moment"
      >
        <div className="freeze-moment-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="consistency-phase-label">Freeze at the same moment:</span>
            <div className="consistency-phase-pills" role="group" aria-label="Checkpoint moment">
              <button
                id="btn-phase-toss"
                type="button"
                className="speed-pill"
                data-active={thumbPhase === 'toss_peak'}
                onClick={() => {
                  setReplayingSlotIndex(null);
                  setThumbPhase('toss_peak');
                }}
              >
                Hand highest
              </button>
              <button
                id="btn-phase-knees"
                type="button"
                className="speed-pill"
                data-active={thumbPhase === 'leg_extension'}
                onClick={() => {
                  setReplayingSlotIndex(null);
                  setThumbPhase('leg_extension');
                }}
              >
                Knees start to straighten
              </button>
            </div>
          </div>

          <button
            id="btn-consistency-toggle-marks"
            type="button"
            className="btn btn-sm btn-ghost"
            aria-pressed={!showFreezeMarks}
            onClick={() => setShowFreezeMarks((v) => !v)}
          >
            {showFreezeMarks ? <EyeOff size={13} /> : <Eye size={13} />}
            <span>{showFreezeMarks ? 'Hide marks' : 'Show marks'}</span>
          </button>
        </div>

        <p id="freeze-moment-cue" className="freeze-moment-cue">
          {thumbPhase === 'toss_peak'
            ? 'Each serve is frozen at its own tossing-hand peak — compare what your knees are doing across serves.'
            : 'Each serve is frozen where your knees begin straightening — compare where your tossing hand is across serves.'}
        </p>
      </section>

      {/* Direct comparison shortcut when athlete tagged one serve "In" and another as a miss */}
      {report.resultComparisonSuggestion && (
        <div id="consistency-result-compare-banner" className="consistency-result-banner">
          <span>{report.resultComparisonSuggestion.orderSummary}</span>
          <button
            id="btn-compare-tagged-results"
            type="button"
            className="btn btn-sm btn-secondary-lime"
            onClick={() =>
              onCompareSlots(
                report.resultComparisonSuggestion!.slotIndexA,
                report.resultComparisonSuggestion!.slotIndexB,
              )
            }
          >
            <Columns2 size={13} />
            <span>{report.resultComparisonSuggestion.label}</span>
          </button>
        </div>
      )}

      {/* Compact mobile Serve 1 / Serve 2 / Serve 3 selector so narrow screens show full-width legible frames */}
      <div
        id="consistency-mobile-selector"
        className="consistency-mobile-selector"
        role="tablist"
        aria-label="Choose serve slot"
      >
        {([0, 1, 2] as const).map((idx) => (
          <button
            key={idx}
            id={`btn-mobile-slot-${idx + 1}`}
            type="button"
            role="tab"
            aria-selected={mobileActiveSlot === idx}
            className="speed-pill"
            data-active={mobileActiveSlot === idx}
            onClick={() => setMobileActiveSlot(idx)}
          >
            Serve {idx + 1}
          </button>
        ))}
      </div>

      {/* Three clickable serve tiles */}
      <section className="consistency-grid" aria-label="Three practice serves">
        {([0, 1, 2] as const).map((idx) => {
          const slot = slots[idx];
          const isSelected = selectedPair.includes(idx);
          const isMobileActive = mobileActiveSlot === idx;

          if (!slot) {
            return (
              <article
                key={idx}
                id={`consistency-slot-${idx + 1}`}
                className="consistency-slot-card consistency-slot-empty"
                data-mobile-active={isMobileActive}
              >
                <div className="consistency-slot-top">
                  <span className="section-label" style={{ margin: 0 }}>
                    Serve {idx + 1} of 3
                  </span>
                  <span className="badge">Not added</span>
                </div>
                <p className="consistency-empty-copy">
                  Add another serve from a separate recording, or choose an unused serve window
                  from your Serve 1 video.
                </p>
                <div className="consistency-empty-actions">
                  <button
                    id={`btn-add-slot-file-${idx + 1}`}
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => fileInputRefs.current[idx]?.click()}
                  >
                    <Upload size={13} />
                    <span>Choose video</span>
                  </button>
                  {canReuseServe1Video && (
                    <button
                      id={`btn-add-slot-same-video-${idx + 1}`}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onAddSlotFromExistingVideo(idx)}
                    >
                      <Plus size={13} />
                      <span>Pick window from Serve 1 video</span>
                    </button>
                  )}
                </div>
                <input
                  ref={(el) => {
                    fileInputRefs.current[idx] = el;
                  }}
                  id={`input-slot-file-${idx + 1}`}
                  type="file"
                  accept="video/*,.mp4,.mov,.webm,.m4v"
                  style={{ display: 'none' }}
                  onChange={handleFileChange(idx)}
                />
              </article>
            );
          }

          const speed = getRecordingSpeed(slot.recordingSpeed ?? slot.analysis.recordingSpeed);
          const normalSpeed = isRealTimeTimingAllowed(speed);
          const isManual =
            slot.analysis.timing.provenance === 'manually_marked' ||
            slot.analysis.timing.provenance === 'mixed';
          const visibleOrder = report.visibleOrderServes.find((v) => v.slotIndex === idx);
          const excludedNote = report.excludedServes.find((e) => e.slotIndex === idx);
          const crossSetDup =
            activeSetKey === 'next' && followUpComparison
              ? followUpComparison.crossSetDuplicates.find((d) => d.nextSlotIndex === idx)
              : undefined;
          const actionableShort = crossSetDup
            ? `Repeats ${crossSetDup.baselineLabel} — excluded from Next set counts`
            : buildShortActionableSlotMessage(slot, excludedNote);

          const phaseEvent =
            thumbPhase === 'toss_peak'
              ? slot.analysis.tossWristPeak
              : slot.analysis.legExtensionOnset;
          const thumb = phaseEvent.thumbnailDataUrl ?? null;
          const phaseLabel =
            thumbPhase === 'toss_peak' ? 'Hand highest' : 'Knees start to straighten';
          const usable =
            normalSpeed &&
            Boolean(visibleOrder) &&
            slot.analysis.timing.available &&
            slot.analysis.timing.deltaMs !== null;
          const localRes = Math.max(
            slot.analysis.timing.localResolutionMs ??
              slot.analysis.cadence.medianIntervalMs ??
              40,
            20,
          );

          const freezeMarker = resolveFreezeCheckpointMarker(slot.analysis, thumbPhase);
          const isReplayingThis =
            replayingSlotIndex === idx && phaseEvent.detected && phaseEvent.timestampSec !== null;
          const markerPos =
            freezeMarker.marker && showFreezeMarks
              ? mapNormPointIntoContainedBox(
                  freezeMarker.marker.normX,
                  freezeMarker.marker.normY,
                  slot.video.aspectRatio || 16 / 9,
                  4 / 3,
                )
              : null;

          return (
            <article
              key={idx}
              id={`consistency-slot-${idx + 1}`}
              className="consistency-slot-card"
              data-selected={isSelected}
              data-mobile-active={isMobileActive}
            >
              <div className="consistency-slot-top">
                <button
                  id={`btn-select-slot-${idx + 1}`}
                  type="button"
                  className="consistency-select-toggle"
                  aria-pressed={isSelected}
                  onClick={() => toggleSlotSelection(idx)}
                >
                  <CheckCircle2
                    size={15}
                    style={{ color: isSelected ? 'var(--accent-lime)' : 'var(--text-muted)' }}
                  />
                  <span>{slot.label}</span>
                </button>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {!normalSpeed && (
                    <span className="badge">
                      {visibleOrder ? 'Order only' : 'Replay only'}
                    </span>
                  )}
                  {excludedNote?.reasonKind === 'duplicate_serve' && (
                    <span className="badge badge-warn">Duplicate</span>
                  )}
                  {isManual && <span className="badge badge-lime">Manually marked</span>}
                  {excludedNote?.reasonKind === 'missing_moments' && (
                    <span className="badge badge-warn">Missing moment</span>
                  )}
                </div>
              </div>

              <div className="consistency-frame-stage">
                {isReplayingThis ? (
                  <div className="consistency-inline-video-wrap">
                    <video
                      ref={inlineReplayVideoRef}
                      id={`consistency-replay-video-${idx + 1}`}
                      src={slot.video.objectUrl}
                      className="consistency-inline-video"
                      playsInline
                      muted
                      preload="auto"
                    />
                    <span className="consistency-thumb-phase-chip">
                      Slow replay · {phaseLabel}
                    </span>
                  </div>
                ) : (
                  <button
                    id={`btn-inspect-slot-thumb-${idx + 1}`}
                    type="button"
                    className="consistency-thumb-btn"
                    onClick={() => onInspectSlot(idx)}
                    title={`Open ${slot.label} in Review`}
                  >
                    {thumb ? (
                      <>
                        <img
                          src={thumb}
                          alt={`${slot.label} — ${phaseLabel}`}
                          className="consistency-thumb-img"
                        />
                        {markerPos && freezeMarker.marker && (
                          <span
                            className={`freeze-landmark-ring tone-${freezeMarker.marker.tone}`}
                            style={{
                              left: `${markerPos.leftPct.toFixed(2)}%`,
                              top: `${markerPos.topPct.toFixed(2)}%`,
                            }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="consistency-thumb-phase-chip">
                          {phaseLabel}
                          {phaseEvent.timestampSec !== null
                            ? ` · ${phaseEvent.timestampSec.toFixed(2)}s`
                            : ''}
                          {freezeMarker.manualWithoutLandmark ? ' · Manual' : ''}
                        </span>
                      </>
                    ) : (
                      <div className="consistency-thumb-placeholder">
                        <Film size={20} />
                        <span>
                          {phaseEvent.detected
                            ? 'Tap to inspect replay'
                            : `${phaseLabel} not verified`}
                        </span>
                      </div>
                    )}
                  </button>
                )}
              </div>

              <div className="consistency-slot-metric">
                {actionableShort ? (
                  <span style={{ color: 'var(--status-warn)', fontSize: 12.5 }}>
                    <AlertCircle size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                    {actionableShort}
                  </span>
                ) : usable && slot.analysis.timing.deltaMs !== null ? (
                  <>
                    <strong className="mono" style={{ fontSize: 15, color: 'var(--text-primary)' }}>
                      {formatDeltaCompact(slot.analysis.timing.deltaMs, localRes)}
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {slot.analysis.timing.deltaMs > localRes
                        ? 'knees after tossing hand'
                        : slot.analysis.timing.deltaMs < -localRes
                          ? 'knees before tossing hand'
                          : 'too close to separate'}
                    </span>
                  </>
                ) : visibleOrder ? (
                  <>
                    <strong style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>
                      {visibleOrder.orderClass === 'knees_after_toss'
                        ? 'Hand peaked first'
                        : visibleOrder.orderClass === 'knees_before_toss'
                          ? 'Knees straightened first'
                          : 'Too close to tell'}
                    </strong>
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {speed === 'slow_motion' ? 'slow motion · order only' : 'speed not confirmed'}
                    </span>
                  </>
                ) : (
                  <span style={{ color: 'var(--status-warn)', fontSize: 12.5 }}>
                    <AlertCircle size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                    Couldn’t verify both moments — replace or mark manually
                  </span>
                )}
              </div>

              {/* Optional athlete-reported result tag */}
              <div className="result-tag-row" aria-label={`${slot.label} optional result`}>
                <span className="result-tag-label">Result (optional):</span>
                <div className="result-tag-pills">
                  {RESULT_TAG_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      id={`btn-slot-${idx + 1}-tag-${opt.id}`}
                      type="button"
                      className="result-tag-pill"
                      data-active={slot.resultTag === opt.id}
                      onClick={() =>
                        onUpdateResultTag(idx, slot.resultTag === opt.id ? null : opt.id)
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="consistency-slot-actions">
                {phaseEvent.detected && phaseEvent.timestampSec !== null && (
                  <button
                    id={`btn-replay-slot-moment-${idx + 1}`}
                    type="button"
                    className={`btn btn-sm ${isReplayingThis ? 'btn-secondary-lime' : ''}`}
                    onClick={() =>
                      setReplayingSlotIndex((prev) => (prev === idx ? null : idx))
                    }
                  >
                    {isReplayingThis ? <Pause size={12} /> : <Play size={12} />}
                    <span>{isReplayingThis ? 'Freeze frame' : 'Replay moment'}</span>
                  </button>
                )}
                <button
                  id={`btn-inspect-slot-${idx + 1}`}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setReplayingSlotIndex(null);
                    onInspectSlot(idx);
                  }}
                >
                  <Edit3 size={12} />
                  <span>{visibleOrder ? 'Inspect / mark' : 'Mark manually'}</span>
                </button>
                <button
                  id={`btn-replace-slot-${idx + 1}`}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => fileInputRefs.current[idx]?.click()}
                >
                  <RefreshCw size={12} />
                  <span>Replace</span>
                </button>
                <input
                  ref={(el) => {
                    fileInputRefs.current[idx] = el;
                  }}
                  id={`input-slot-file-${idx + 1}`}
                  type="file"
                  accept="video/*,.mp4,.mov,.webm,.m4v"
                  style={{ display: 'none' }}
                  onChange={handleFileChange(idx)}
                />
              </div>
            </article>
          );
        })}
      </section>

      {/* Movement-anchored shared timeline (0s = chosen movement, NOT arbitrary trim start) */}
      {report.usableIntervals.length > 0 && (
        <section id="consistency-shared-timeline" className="panel" style={{ padding: 16 }}>
          <div className="consistency-timeline-head">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="section-label" style={{ margin: 0 }}>
                Movement-aligned timeline (0s ={' '}
                {timelineAnchor === 'toss_peak'
                  ? 'tossing hand highest'
                  : 'knees start to straighten'}
                )
              </span>
              <div className="consistency-phase-pills" role="group" aria-label="Timeline 0s alignment">
                <button
                  id="btn-timeline-anchor-toss"
                  type="button"
                  className="speed-pill"
                  data-active={timelineAnchor === 'toss_peak'}
                  onClick={() => setTimelineAnchor('toss_peak')}
                >
                  Align at tossing hand (0s)
                </button>
                <button
                  id="btn-timeline-anchor-knees"
                  type="button"
                  className="speed-pill"
                  data-active={timelineAnchor === 'leg_extension'}
                  onClick={() => setTimelineAnchor('leg_extension')}
                >
                  Align at knees (0s)
                </button>
              </div>
            </div>

            <div className="consistency-legend">
              <span>
                <i className="legend-dot legend-dot-lime" /> Tossing hand highest
              </span>
              <span>
                <i className="legend-dot legend-dot-cyan" /> Knees start to straighten
              </span>
            </div>
          </div>

          <div className="consistency-timeline-rows">
            {report.usableIntervals.map((item) => {
              const deltaSec = item.deltaMs / 1000;
              const tossOffsetSec = timelineAnchor === 'toss_peak' ? 0 : -deltaSec;
              const legOffsetSec = timelineAnchor === 'toss_peak' ? deltaSec : 0;
              const tossPct = offsetToPct(tossOffsetSec);
              const legPct = offsetToPct(legOffsetSec);
              const barLeft = Math.min(tossPct, legPct);
              const barWidth = Math.max(1.5, Math.abs(legPct - tossPct));

              return (
                <div key={item.slotIndex} className="consistency-timeline-row">
                  <div className="consistency-timeline-label">
                    <strong>{item.label}</strong>
                    {item.resultTag && (
                      <span className="badge" style={{ fontSize: 10 }}>
                        {formatServeResultTag(item.resultTag)}
                      </span>
                    )}
                    {item.isManual && (
                      <span className="badge badge-lime" style={{ fontSize: 10 }}>
                        Manual
                      </span>
                    )}
                  </div>
                  <div className="consistency-timeline-track">
                    <span
                      className="consistency-zero-line"
                      style={{ left: `${zeroLinePct}%` }}
                      title="0.00s alignment anchor"
                    />
                    <div
                      className="consistency-timeline-span"
                      style={{ left: `${barLeft}%`, width: `${barWidth}%` }}
                    />
                    <span
                      className="consistency-marker consistency-marker-lime"
                      style={{ left: `${tossPct}%` }}
                      title={`Tossing hand (${tossOffsetSec >= 0 ? '+' : ''}${tossOffsetSec.toFixed(2)}s relative to 0s)`}
                    />
                    <span
                      className="consistency-marker consistency-marker-cyan"
                      style={{ left: `${legPct}%` }}
                      title={`Knees straighten (${legOffsetSec >= 0 ? '+' : ''}${legOffsetSec.toFixed(2)}s relative to 0s)`}
                    />
                  </div>
                  <span className="mono consistency-timeline-val">
                    {formatDeltaCompact(item.deltaMs, item.localResolutionMs)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Excluded / missing / duplicate serve actions + collapsible "Why couldn't you measure this?" */}
      {(() => {
        const blockingExcludedNotes = report.excludedServes.filter((e) => !e.hasVisibleOrder);
        if (blockingExcludedNotes.length === 0) return null;
        return (
          <section id="consistency-excluded-notes" className="collapsible-panel">
            <button
              id="btn-why-not-measured"
              type="button"
              className="collapsible-trigger"
              aria-expanded={whyOpen}
              onClick={() => setWhyOpen((o) => !o)}
            >
              <span className="collapsible-trigger-left">
                <AlertCircle size={15} style={{ color: 'var(--status-warn)' }} />
                <span>
                  Why couldn’t you measure{' '}
                  {blockingExcludedNotes.map((n) => n.label).join(' & ')}?
                </span>
              </span>
              {whyOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>

            {whyOpen && (
              <div className="collapsible-body consistency-excluded-list">
                {blockingExcludedNotes.map((note) => (
                  <div key={note.slotIndex} className="alert-box alert-box-warn">
                    <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ flex: 1 }}>
                      <span>{note.explanation}</span>
                      {(note.reasonKind === 'missing_moments' ||
                        note.reasonKind === 'duplicate_serve' ||
                        note.reasonKind === 'possible_duplicate') && (
                        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onInspectSlot(note.slotIndex)}
                          >
                            {note.reasonKind === 'missing_moments'
                              ? `Mark ${note.label} manually`
                              : `Preview ${note.label}`}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => fileInputRefs.current[note.slotIndex]?.click()}
                          >
                            Replace {note.label}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* Evidence-grounded Next check card + real "Test this on my next 3 serves" loop */}
      <section id="consistency-next-check" className="panel consistency-next-check-card">
        <div className="finding-card-top">
          <span className="section-label" style={{ margin: 0 }}>
            Next practice check
          </span>
        </div>

        <p className="finding-sub" style={{ margin: 0 }}>
          {report.nextCheckSuggestion}
        </p>

        {onStartNextSetFromFile && report.totalFilledCount >= 1 && (
          <div className="next-set-action-row">
            <button
              id="btn-start-next-set"
              type="button"
              className="btn btn-primary"
              onClick={() => nextSetFileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>Test this on my next 3 serves</span>
            </button>
            <span className="finding-sub" style={{ margin: 0, fontSize: 11.5 }}>
              Keeps this set as your baseline in this private session. Refreshing or tapping Clear
              session discards it—use Save set recap first if you want a local copy.
            </span>
            <input
              ref={nextSetFileInputRef}
              id="input-next-set-file"
              type="file"
              accept="video/*,.mp4,.mov,.webm,.m4v"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onStartNextSetFromFile(file);
              }}
            />
          </div>
        )}
      </section>

      {/* Secondary expandable details view: measured intervals, median, range, and caveat */}
      <section className="collapsible-panel">
        <button
          id="btn-toggle-consistency-details"
          type="button"
          className="collapsible-trigger"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((o) => !o)}
        >
          <span>See measurements</span>
          {detailsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {detailsOpen && (
          <div id="consistency-details-body" className="collapsible-body">
            {report.usableIntervals.length >= 2 &&
            report.medianMs !== null &&
            report.rangeMs !== null ? (
              <div className="consistency-stats-grid">
                <div className="consistency-stat-box">
                  <span className="section-label">Median interval</span>
                  <strong id="consistency-median-val" className="mono">
                    {formatDeltaCompact(report.medianMs, report.combinedResolutionMs ?? 40)}
                  </strong>
                </div>
                <div className="consistency-stat-box">
                  <span className="section-label">Range (min–max spread)</span>
                  <strong id="consistency-range-val" className="mono">
                    {(report.rangeMs / 1000).toFixed(2)}s
                  </strong>
                </div>
                <div className="consistency-stat-box">
                  <span className="section-label">Frame resolution floor</span>
                  <strong className="mono">~{report.combinedResolutionMs} ms</strong>
                </div>
              </div>
            ) : (
              <p className="finding-sub" style={{ margin: 0 }}>
                Add at least two distinct normal-speed serves with verified moments to compute
                median and range.
              </p>
            )}

            <p id="consistency-caveat-line" className="finding-sub" style={{ margin: '10px 0 0' }}>
              {report.caveatLine}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

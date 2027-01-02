import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Layers,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Scissors,
  Sliders,
  StepBack,
  StepForward,
  Video,
  X,
} from 'lucide-react';
import type { VerifiedReferenceDescriptor } from '../analysis/precomputedDemo';
import { getRecordingSpeed } from '../analysis/recordingSpeedPolicy';
import {
  buildMomentCards,
  buildPlainEnglishSummary,
  buildServeCoachingGuidance,
  buildValidationReportMarkdown,
  formatDiffMs,
  formatMomentTimestamp,
  hasAnyUserOverride,
  isDeviceSkippedAnalysis,
  isNoPersonAnalysis,
  UNIFIED_FRAMING_INSTRUCTION,
} from '../coaching/evidenceInterpreter';
import {
  buildSingleServeRecapText,
  renderPracticeRecapCard,
} from '../visualization/practiceRecap';
import { TelemetryPlot } from './TelemetryPlot';
import { VideoStage, type VideoSeekRequest } from './VideoStage';
import type {
  BlindValidationMarkers,
  ObservationFocus,
  OverlayVisibility,
  ServeResultTag,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../types/analysis';

interface ReviewScreenProps {
  video: VideoMetadata;
  analysis: ServeTimingAnalysis;
  blindValidationInitial?: boolean;
  verifiedReference?: VerifiedReferenceDescriptor | null;
  /** Optional athlete-reported result tag for this serve (never inferred by pose tracking) */
  resultTag?: ServeResultTag | null;
  onChangeResultTag?: (tag: ServeResultTag | null) => void;
  /** Opens the 3-serve "Check my consistency" workflow starting with this serve as Serve 1 */
  onOpenConsistency?: () => void;
  /** Explicitly confirms normal original speed for this recording source without re-running pose tracking */
  onConfirmNormalSpeed?: () => void;
  /** Optional badge label when inspecting a serve inside an active consistency set (e.g. "Serve 2") */
  activeServeLabel?: string;
  /** Optional restored playback position when returning from Comparison */
  initialTimeSec?: number | null;
  /** Optional restored observation focus when returning from Comparison */
  initialFocus?: ObservationFocus | null;
  /** Reports active frame time and focus back to App so returning from Comparison restores exact state */
  onReviewStateChange?: (state: { timeSec: number; focus: ObservationFocus }) => void;
  /** Optional learning question carried over from the guided demo */
  carryoverQuestion?: string | null;
  /** Optional checkpoint focus carried over from the guided demo ('toss_peak' or 'leg_extension') */
  initialFocusCheckpoint?: 'toss_peak' | 'leg_extension' | null;
  /** Optional callback to look back at the matching checkpoint in the guided demo without losing this upload */
  onLookBackAtLesson?: (checkpointId: 'tossing_hand' | 'knees') => void;
  /** Optional callback to pick/record another serve preserving handedness while resetting clip-specific state */
  onTryAnotherServe?: (file: File) => void;
  onOverrideEvent: (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => void;
  /** Opens a second local video file for synchronized comparison against this serve */
  onSelectComparisonFile?: (file: File) => void;
  /** Optional handler when a verified reference clip is available for 1-click comparison */
  onCompareWithVerifiedReference?: () => void;
  isPreparingComparison?: boolean;
  comparisonProgressText?: string | null;
  comparisonError?: string | null;
  onCancelComparison?: () => void;
  onRetryAnalysis?: () => void;
  onRetrim: () => void;
  onShowFilmingGuide: () => void;
  onNewVideo: () => void;
}

function provenanceBadgeClass(label: 'Estimated' | 'Manually marked' | "Couldn't verify"): string {
  if (label === 'Manually marked') return 'badge badge-lime';
  if (label === 'Estimated') return 'badge badge-ok';
  return 'badge';
}

export function ReviewScreen({
  video,
  analysis,
  blindValidationInitial = false,
  verifiedReference = null,
  resultTag = null,
  onChangeResultTag,
  onOpenConsistency,
  onConfirmNormalSpeed,
  activeServeLabel,
  initialTimeSec = null,
  initialFocus = null,
  onReviewStateChange,
  carryoverQuestion = null,
  initialFocusCheckpoint = null,
  onLookBackAtLesson,
  onTryAnotherServe,
  onOverrideEvent,
  onSelectComparisonFile,
  onCompareWithVerifiedReference,
  isPreparingComparison = false,
  comparisonProgressText = null,
  comparisonError = null,
  onCancelComparison,
  onRetryAnalysis,
  onRetrim,
  onShowFilmingGuide,
  onNewVideo,
}: ReviewScreenProps) {
  const initialMatchedCheckpointSec = useMemo(() => {
    if (blindValidationInitial || !initialFocusCheckpoint) return null;
    if (initialFocusCheckpoint === 'leg_extension' && analysis.legExtensionOnset.detected) {
      return analysis.legExtensionOnset.timestampSec;
    }
    if (initialFocusCheckpoint === 'toss_peak' && analysis.tossWristPeak.detected) {
      return analysis.tossWristPeak.timestampSec;
    }
    return null;
  }, [blindValidationInitial, initialFocusCheckpoint, analysis]);

  const [focus, setFocus] = useState<ObservationFocus>(
    initialFocus ??
      (initialMatchedCheckpointSec !== null && initialFocusCheckpoint
        ? initialFocusCheckpoint
        : 'timing'),
  );
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [inlineFixTarget, setInlineFixTarget] = useState<'toss_peak' | 'leg_extension' | null>(
    null,
  );
  const [lastUndoState, setLastUndoState] = useState<{
    target: 'toss_peak' | 'leg_extension';
    prevSec: number | null;
  } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const [introReplayActive, setIntroReplayActive] = useState<boolean>(
    !blindValidationInitial && initialMatchedCheckpointSec === null && initialTimeSec === null,
  );
  const compareFileInputRef = useRef<HTMLInputElement | null>(null);
  const tryAnotherFileInputRef = useRef<HTMLInputElement | null>(null);

  const [blind, setBlind] = useState<BlindValidationMarkers>({
    tossPeakSec: null,
    legExtensionSec: null,
    revealed: !blindValidationInitial,
    classification: 'unclassified',
    note: '',
  });

  const [overlay, setOverlay] = useState<OverlayVisibility>({
    masterVisible: true,
    showTossingArm: true,
    showWristTrajectory: true,
    showLegAngles: true,
    showReferenceLines: true,
    showFullPoseDebug: false,
  });

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(
    initialTimeSec ?? initialMatchedCheckpointSec ?? analysis.trimWindow.startSec,
  );
  const [seekRequest, setSeekRequest] = useState<VideoSeekRequest | null>(() => {
    if (blindValidationInitial) {
      return {
        mode: 'pause_on_frame',
        timestampSec: analysis.trimWindow.startSec,
        nonce: 1,
      };
    }
    if (initialTimeSec !== null) {
      return {
        mode: 'pause_on_frame',
        timestampSec: initialTimeSec,
        nonce: 1,
      };
    }
    if (initialMatchedCheckpointSec !== null) {
      return {
        mode: 'pause_on_frame',
        timestampSec: initialMatchedCheckpointSec,
        nonce: 1,
      };
    }
    return {
      mode: 'initial_play',
      timestampSec: analysis.trimWindow.startSec,
      nonce: 1,
    };
  });

  useEffect(() => {
    onReviewStateChange?.({ timeSec: currentTimeSec, focus });
  }, [currentTimeSec, focus, onReviewStateChange]);

  const requestPauseOnFrame = useCallback((timestampSec: number) => {
    setIntroReplayActive(false);
    setSeekRequest((prev) => ({
      mode: 'pause_on_frame',
      timestampSec,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const requestMomentSlowReplay = useCallback(
    (id: 'toss_peak' | 'leg_extension', targetTimestampSec: number) => {
      setIntroReplayActive(false);
      setFocus(id);
      const winStart = Math.max(analysis.trimWindow.startSec, targetTimestampSec - 0.35);
      const winEnd = Math.min(analysis.trimWindow.endSec, targetTimestampSec + 0.35);
      setSeekRequest((prev) => ({
        mode: 'moment_slow_replay',
        timestampSec: targetTimestampSec,
        windowStartSec: winStart,
        windowEndSec: winEnd,
        targetRate: 0.25,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
    },
    [analysis.trimWindow.startSec, analysis.trimWindow.endSec],
  );

  const requestReplayBoth = useCallback(() => {
    setIntroReplayActive(false);
    setFocus('timing');
    setSeekRequest((prev) => ({
      mode: 'replay_both',
      timestampSec: analysis.trimWindow.startSec,
      targetRate: 0.25,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, [analysis.trimWindow.startSec]);

  const momentCards = useMemo(
    () => buildMomentCards(analysis, video.isReferenceClip ? video.displayLabel : undefined),
    [analysis, video.isReferenceClip, video.displayLabel],
  );
  const summaryCopy = useMemo(
    () => buildPlainEnglishSummary(analysis, video.isReferenceClip ? video.displayLabel : undefined),
    [analysis, video.isReferenceClip, video.displayLabel],
  );
  const coachingGuidance = useMemo(
    () => buildServeCoachingGuidance(analysis, resultTag),
    [analysis, resultTag],
  );
  const noPerson = useMemo(() => isNoPersonAnalysis(analysis), [analysis]);
  const deviceSkipped = useMemo(() => isDeviceSkippedAnalysis(analysis), [analysis]);
  const anyOverride = useMemo(() => hasAnyUserOverride(analysis), [analysis]);

  const handlePauseMoment = (id: 'toss_peak' | 'leg_extension', targetTimestampSec: number | null) => {
    setFocus(id);
    if (targetTimestampSec !== null) {
      requestPauseOnFrame(targetTimestampSec);
    }
  };

  const handleCoachingShowMe = () => {
    const target = coachingGuidance.showMeTarget;
    if (!target) return;
    if (target.mode === 'replay_both') {
      requestReplayBoth();
    } else {
      requestMomentSlowReplay(target.target, target.timestampSec);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCompareFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onSelectComparisonFile) {
      onSelectComparisonFile(file);
    }
    e.target.value = '';
  };

  const handleCopyValidationReport = async () => {
    try {
      const report = buildValidationReportMarkdown({
        video,
        analysis,
        blind,
        includeFileName: false,
      });
      await navigator.clipboard.writeText(report);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const [recapOpen, setRecapOpen] = useState(false);
  // Privacy-first default: identifiable athlete frame images are OFF until explicitly opted in
  const [recapIncludeImages, setRecapIncludeImages] = useState(false);
  const [recapPreviewUrl, setRecapPreviewUrl] = useState<string | null>(null);
  const [recapError, setRecapError] = useState<string | null>(null);
  const [recapStatus, setRecapStatus] = useState<string | null>(null);
  const [recapRendering, setRecapRendering] = useState(false);

  const recapTextModel = useMemo(
    () =>
      buildSingleServeRecapText({
        analysis,
        resultTag,
        includeImages: recapIncludeImages,
        isReferenceClip: video.isReferenceClip,
      }),
    [analysis, resultTag, recapIncludeImages, video.isReferenceClip],
  );

  // Render the exact final preview image whenever the recap modal opens or image toggle changes
  useEffect(() => {
    if (!recapOpen || video.isReferenceClip) return;
    let cancelled = false;

    const candidateImages = momentCards
      .filter((c) => c.detected && c.thumbnailDataUrl)
      .map((c) => ({
        label: c.title,
        timestampText: c.timestampText,
        provenanceText: c.provenanceLabel,
        dataUrl: c.thumbnailDataUrl!,
      }));

    void renderPracticeRecapCard({
      textModel: recapTextModel,
      images: candidateImages,
      includeImages: recapIncludeImages,
      isReferenceClip: Boolean(video.isReferenceClip),
    }).then((outcome) => {
      if (cancelled) return;
      setRecapRendering(false);
      if (outcome.ok) {
        setRecapPreviewUrl(outcome.dataUrl);
        setRecapError(null);
      } else {
        setRecapPreviewUrl(null);
        setRecapError(outcome.errorMessage);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [recapOpen, recapIncludeImages, recapTextModel, momentCards, video.isReferenceClip]);

  const handleDownloadRecapPng = async () => {
    if (video.isReferenceClip) return;
    setRecapError(null);
    const candidateImages = momentCards
      .filter((c) => c.detected && c.thumbnailDataUrl)
      .map((c) => ({
        label: c.title,
        timestampText: c.timestampText,
        provenanceText: c.provenanceLabel,
        dataUrl: c.thumbnailDataUrl!,
      }));

    const outcome = await renderPracticeRecapCard({
      textModel: recapTextModel,
      images: candidateImages,
      includeImages: recapIncludeImages,
      isReferenceClip: Boolean(video.isReferenceClip),
    });

    if (!outcome.ok) {
      setRecapError(outcome.errorMessage);
      return;
    }

    setRecapPreviewUrl(outcome.dataUrl);
    try {
      const link = document.createElement('a');
      link.href = outcome.dataUrl;
      link.download = 'replay360-practice-recap.png';
      link.click();
      setRecapStatus('Download requested — check your device downloads.');
      window.setTimeout(() => setRecapStatus(null), 3500);
    } catch {
      setRecapError('Automatic download did not start. Tap Open image to save manually or copy the text recap.');
    }
  };

  const handleCopyRecapText = async () => {
    try {
      await navigator.clipboard.writeText(recapTextModel.plainTextSummary);
      setRecapStatus('Text recap copied.');
      window.setTimeout(() => setRecapStatus(null), 2500);
    } catch {
      setRecapError('Could not access clipboard on this browser.');
    }
  };

  const showBlindGate = blindValidationInitial && !blind.revealed;
  const showCleanNoPersonState = noPerson && !anyOverride && !showBlindGate;
  const showDeviceSkippedState = deviceSkipped && !anyOverride && !showBlindGate;
  const effectiveSpeed = getRecordingSpeed(analysis);

  const timingProvenanceBadge =
    analysis.timing.provenance === 'manually_marked'
      ? { text: 'Manually marked', cls: 'badge badge-lime' }
      : analysis.timing.provenance === 'mixed'
        ? { text: 'Mixed (1 estimated · 1 manual)', cls: 'badge badge-warn' }
        : analysis.timing.provenance === 'estimated'
          ? { text: 'Estimated', cls: 'badge badge-ok' }
          : null;

  return (
    <div className="review-layout">
      <div className="review-stage-column">
        <VideoStage
          video={video}
          analysis={analysis}
          focus={focus}
          currentTimeSec={currentTimeSec}
          overlayVisibility={overlay}
          hideAutomaticMarkers={showBlindGate}
          hideOverlayDuringIntro={introReplayActive}
          seekRequest={seekRequest}
          onTimeChange={setCurrentTimeSec}
          onSelectFocus={(nextFocus) => {
            setIntroReplayActive(false);
            setFocus(nextFocus);
          }}
          onToggleMasterOverlay={() =>
            setOverlay((prev) => ({ ...prev, masterVisible: !prev.masterVisible }))
          }
          onIntroReplayFinished={() => setIntroReplayActive(false)}
        />

        {/* Evidence-first compact two-moment strip directly under the video player */}
        {!showBlindGate && !showCleanNoPersonState && !showDeviceSkippedState && (
          <div
            id="review-evidence-strip"
            className="review-evidence-strip"
            aria-label="Your two extracted serve frames"
          >
            {momentCards.map((card) => {
              const isToss = card.id === 'toss_peak';
              const isActive = focus === card.id;
              return (
                <button
                  key={card.id}
                  id={`btn-evidence-strip-${card.id}`}
                  type="button"
                  className="evidence-strip-tile"
                  data-active={isActive}
                  data-accent={isToss ? 'lime' : 'cyan'}
                  disabled={!card.detected || card.targetTimestampSec === null}
                  onClick={() => handlePauseMoment(card.id, card.targetTimestampSec)}
                >
                  {card.thumbnailDataUrl ? (
                    <img
                      src={card.thumbnailDataUrl}
                      alt={`${card.title} extracted frame`}
                      className="evidence-strip-thumb"
                    />
                  ) : (
                    <div className="evidence-strip-thumb evidence-strip-empty" aria-hidden="true">
                      <span>{isToss ? 'T' : 'K'}</span>
                    </div>
                  )}
                  <div className="evidence-strip-meta">
                    <span className="evidence-strip-label">{card.title}</span>
                    <div className="evidence-strip-subrow">
                      <span
                        className="mono evidence-strip-time"
                        style={{ color: isToss ? 'var(--accent-lime)' : 'var(--accent-cyan)' }}
                      >
                        {card.timestampText}
                      </span>
                      <span className={provenanceBadgeClass(card.provenanceLabel)}>
                        {card.provenanceLabel}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <aside className="inspector-panel" aria-label="Serve review summary">
        <div className="inspector-scroll">
          {/* ==================== BLIND VALIDATION GATE ==================== */}
          {showBlindGate && (
            <section id="blind-validation-panel" className="finding-card">
              <div className="finding-card-top">
                <span className="badge badge-lime">Blind Validation</span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Playhead: {currentTimeSec.toFixed(2)}s
                </span>
              </div>
              <h1 className="finding-headline">Mark both moments by eye first</h1>
              <p className="finding-sub">
                Scrub or step through your serve and mark where you visually see each moment before
                revealing Replay 360’s estimates.
              </p>

              <div className="blind-step-row">
                <div>
                  <div className="blind-step-label">1. Highest point of the tossing hand</div>
                  <div className="mono" style={{ fontSize: 13, color: 'var(--accent-lime)' }}>
                    {blind.tossPeakSec !== null ? `${blind.tossPeakSec.toFixed(2)}s` : 'Not marked yet'}
                  </div>
                </div>
                <button
                  id="btn-blind-mark-toss"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setBlind((b) => ({ ...b, tossPeakSec: currentTimeSec }))}
                >
                  Mark {currentTimeSec.toFixed(2)}s
                </button>
              </div>

              <div className="blind-step-row">
                <div>
                  <div className="blind-step-label">2. Knees begin to straighten</div>
                  <div className="mono" style={{ fontSize: 13, color: 'var(--accent-cyan)' }}>
                    {blind.legExtensionSec !== null
                      ? `${blind.legExtensionSec.toFixed(2)}s`
                      : 'Not marked yet'}
                  </div>
                </div>
                <button
                  id="btn-blind-mark-leg"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setBlind((b) => ({ ...b, legExtensionSec: currentTimeSec }))}
                >
                  Mark {currentTimeSec.toFixed(2)}s
                </button>
              </div>

              <button
                id="btn-blind-reveal"
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={blind.tossPeakSec === null && blind.legExtensionSec === null}
                onClick={() => {
                  setIntroReplayActive(false);
                  setBlind((b) => ({ ...b, revealed: true }));
                }}
              >
                <Eye size={15} />
                <span>Reveal estimate &amp; compare</span>
              </button>

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setIntroReplayActive(false);
                  setBlind((b) => ({ ...b, revealed: true }));
                }}
              >
                Skip blind test and show estimate
              </button>
            </section>
          )}

          {/* ==================== DEVICE-SKIPPED FRAMES RECOVERY STATE ==================== */}
          {showDeviceSkippedState && (
            <section id="device-skipped-card" className="finding-card finding-card-error" role="alert">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertCircle size={20} style={{ color: 'var(--status-warn)', flexShrink: 0 }} />
                <h1 className="finding-headline" style={{ margin: 0 }}>
                  {summaryCopy.headline}
                </h1>
              </div>

              <p className="finding-sub">{summaryCopy.sentence}</p>

              <div className="recovery-actions">
                {onRetryAnalysis && (
                  <button
                    id="btn-recovery-retry"
                    type="button"
                    className="btn btn-primary"
                    onClick={onRetryAnalysis}
                  >
                    <RotateCcw size={15} />
                    <span>Analyze again</span>
                  </button>
                )}
                <button
                  id="btn-recovery-adjust-clip"
                  type="button"
                  className="btn"
                  onClick={onRetrim}
                >
                  <Scissors size={15} />
                  <span>Adjust clip</span>
                </button>
                <button
                  id="btn-recovery-new-video"
                  type="button"
                  className="btn"
                  onClick={onNewVideo}
                >
                  <Film size={15} />
                  <span>Choose another video</span>
                </button>
              </div>
            </section>
          )}

          {/* ==================== CLEAN NO-PERSON RECOVERY STATE ==================== */}
          {showCleanNoPersonState && (
            <section id="no-person-card" className="finding-card finding-card-error" role="alert">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertCircle size={20} style={{ color: 'var(--status-err)', flexShrink: 0 }} />
                <h1 className="finding-headline" style={{ margin: 0 }}>
                  We couldn’t see a player clearly enough
                </h1>
              </div>

              <p className="finding-sub">
                No clear player body appeared in this clip, so Replay 360 didn’t estimate either
                moment. {UNIFIED_FRAMING_INSTRUCTION}
              </p>

              <div className="recovery-actions">
                <button
                  id="btn-recovery-adjust-clip"
                  type="button"
                  className="btn btn-primary"
                  onClick={onRetrim}
                >
                  <Scissors size={15} />
                  <span>Adjust clip</span>
                </button>

                <button
                  id="btn-recovery-filming-guide"
                  type="button"
                  className="btn"
                  onClick={onShowFilmingGuide}
                >
                  <Video size={15} />
                  <span>How to film</span>
                </button>

                <button
                  id="btn-recovery-new-video"
                  type="button"
                  className="btn"
                  onClick={onNewVideo}
                >
                  <Film size={15} />
                  <span>Choose another video</span>
                </button>
              </div>
            </section>
          )}

          {/* ==================== MAIN ATHLETE FINDING, EVIDENCE COACHING & CLICKABLE MOMENTS ==================== */}
          {!showBlindGate && !showCleanNoPersonState && !showDeviceSkippedState && (
            <>
              <section id="main-finding-card" className="finding-card">
                <div className="finding-card-top">
                  <span className="section-label" style={{ margin: 0 }}>
                    {activeServeLabel
                      ? `${activeServeLabel} · Timing`
                      : video.isReferenceClip && video.displayLabel
                        ? `${video.displayLabel}${video.subtitle ? ` · ${video.subtitle}` : ''}`
                        : 'Serve Timing'}
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {effectiveSpeed !== 'normal' && (
                      <span id="badge-review-speed" className="badge badge-warn">
                        {effectiveSpeed === 'slow_motion'
                          ? 'Already slowed'
                          : 'Speed not confirmed'}
                      </span>
                    )}
                    {timingProvenanceBadge && (
                      <span className={timingProvenanceBadge.cls}>{timingProvenanceBadge.text}</span>
                    )}
                  </div>
                </div>

                {carryoverQuestion && !video.isReferenceClip && (
                  <div id="review-carryover-question" className="carryover-question-banner">
                    <span className="carryover-question-label">From the guided lesson</span>
                    <span>{carryoverQuestion}</span>
                    {onLookBackAtLesson && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                        <button
                          id="btn-look-back-at-lesson"
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            onLookBackAtLesson(
                              focus === 'leg_extension' ? 'knees' : 'tossing_hand',
                            )
                          }
                        >
                          <Eye size={12} />
                          <span>
                            Look back at lesson (
                            {focus === 'leg_extension' ? 'Knees' : 'Tossing hand'})
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <h1 className="finding-headline">{summaryCopy.headline}</h1>
                <p className="finding-sub">{summaryCopy.sentence}</p>

                {noPerson && anyOverride && (
                  <div className="alert-box alert-box-warn" style={{ padding: '10px 12px' }}>
                    <AlertCircle size={15} />
                    <span>
                      Automatic player detection did not find a player in this clip. This comparison
                      comes strictly from your manual markers.
                    </span>
                  </div>
                )}

                {analysis.timing.available && (
                  <button
                    id="btn-replay-both"
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={requestReplayBoth}
                  >
                    <Repeat size={15} />
                    <span>Replay both in slow motion</span>
                  </button>
                )}

                {/* Comparison & 3-serve consistency actions */}
                <div className="compare-cta-stack">
                  {!video.isReferenceClip && onOpenConsistency && (
                    <button
                      id="btn-check-consistency"
                      type="button"
                      className="btn btn-secondary-lime"
                      style={{ width: '100%' }}
                      onClick={onOpenConsistency}
                    >
                      {activeServeLabel ? <ArrowLeft size={15} /> : <Layers size={15} />}
                      <span>
                        {activeServeLabel ? 'Back to my set' : 'Check two more serves'}
                      </span>
                    </button>
                  )}

                  {!video.isReferenceClip &&
                    verifiedReference &&
                    onCompareWithVerifiedReference && (
                      <button
                        id="btn-compare-with-reference"
                        type="button"
                        className="btn btn-secondary-lime"
                        style={{ width: '100%' }}
                        disabled={isPreparingComparison}
                        onClick={onCompareWithVerifiedReference}
                      >
                        <Columns2 size={15} />
                        <span>
                          {isPreparingComparison
                            ? `Preparing ${verifiedReference.playerName} comparison...`
                            : `Compare my serve with ${verifiedReference.playerName}`}
                        </span>
                      </button>
                    )}

                  {onSelectComparisonFile && (
                    <>
                      <button
                        id="btn-compare-local-video"
                        type="button"
                        className={
                          !video.isReferenceClip && (verifiedReference || onOpenConsistency)
                            ? 'btn btn-sm'
                            : 'btn btn-secondary-lime'
                        }
                        style={{ width: '100%' }}
                        disabled={isPreparingComparison}
                        onClick={() => compareFileInputRef.current?.click()}
                      >
                        <Columns2 size={15} />
                        <span>
                          {isPreparingComparison
                            ? 'Analyzing Serve B...'
                            : video.isReferenceClip && video.displayLabel
                              ? `Compare my serve with ${video.displayLabel}`
                              : 'Compare with another serve'}
                        </span>
                      </button>
                      <input
                        ref={compareFileInputRef}
                        id="input-compare-video-file"
                        type="file"
                        accept="video/*,.mp4,.mov,.webm,.m4v"
                        style={{ display: 'none' }}
                        onChange={handleCompareFileChange}
                      />
                    </>
                  )}

                  {isPreparingComparison && comparisonProgressText && (
                    <div className="compare-prep-row" role="status" aria-live="polite">
                      <span>{comparisonProgressText}</span>
                      {onCancelComparison && (
                        <button
                          id="btn-cancel-compare-prep"
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={onCancelComparison}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  )}

                  {comparisonError && (
                    <div className="alert-box alert-box-error" role="alert">
                      <AlertCircle size={15} />
                      <span>{comparisonError}</span>
                    </div>
                  )}
                </div>

                {/* Optional athlete-reported result tag (clearly separated from camera measurements) */}
                {!video.isReferenceClip && onChangeResultTag && (
                  <div className="result-tag-row" aria-label="Optional serve result">
                    <span className="result-tag-label">Optional result (you mark this):</span>
                    <div className="result-tag-pills">
                      {(
                        [
                          { id: 'in', label: 'In' },
                          { id: 'net', label: 'Net' },
                          { id: 'long', label: 'Long' },
                          { id: 'wide', label: 'Wide' },
                          { id: 'not_sure', label: 'Not sure' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          id={`btn-review-result-${opt.id}`}
                          type="button"
                          className="result-tag-pill"
                          data-active={resultTag === opt.id}
                          onClick={() => onChangeResultTag(resultTag === opt.id ? null : opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {video.creditLine && (
                  <p className="review-sample-credit">{video.creditLine}</p>
                )}
              </section>

              {/* Coach-style card separating What the camera saw / What you marked / What to try */}
              {!video.isReferenceClip && (
                <section
                  id="coaching-guidance-card"
                  className={`coaching-card ${
                    coachingGuidance.kind === 'needs_better_footage' ? 'coaching-card-warn' : ''
                  }`}
                  aria-label="What to look at on your next serve"
                >
                  <div className="coaching-card-head">
                    <span className="section-label" style={{ margin: 0 }}>
                      {coachingGuidance.kicker}
                    </span>
                    {coachingGuidance.showMeTarget && (
                      <button
                        id="btn-coaching-show-me"
                        type="button"
                        className="btn btn-sm btn-secondary-lime"
                        onClick={handleCoachingShowMe}
                      >
                        <Play size={12} />
                        <span>{coachingGuidance.showMeTarget.label}</span>
                      </button>
                    )}
                  </div>

                  <div id="coaching-evidence-layer" className="coaching-layer-label">
                    {coachingGuidance.evidenceLayerTitle}
                  </div>
                  <p id="coaching-observation-text" className="coaching-observation">
                    {coachingGuidance.observation}
                  </p>

                  {coachingGuidance.manualCorrectionNote && (
                    <div id="coaching-manual-note" className="coaching-reported-box">
                      <strong>What you marked:</strong>{' '}
                      <span>{coachingGuidance.manualCorrectionNote}</span>
                    </div>
                  )}

                  {coachingGuidance.speedCaveat && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <p
                        id="coaching-speed-caveat"
                        style={{
                          margin: 0,
                          fontSize: 12,
                          color: 'var(--status-warn)',
                          lineHeight: 1.45,
                        }}
                      >
                        {coachingGuidance.speedCaveat}
                      </p>
                      {effectiveSpeed === 'unknown' && onConfirmNormalSpeed && (
                        <div>
                          <button
                            id="btn-review-confirm-normal-speed"
                            type="button"
                            className="btn btn-sm btn-secondary-lime"
                            onClick={onConfirmNormalSpeed}
                          >
                            Confirm Normal speed (no re-analysis)
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {coachingGuidance.athleteReportedNote && (
                    <div id="coaching-athlete-reported" className="coaching-reported-box">
                      <strong>You reported:</strong>{' '}
                      <span>{coachingGuidance.athleteReportedNote}</span>
                    </div>
                  )}

                  <div className="coaching-exercise-block">
                    <div className="coaching-experiment-label">
                      {coachingGuidance.experimentLabel}
                    </div>
                    <div className="coaching-exercise-title">{coachingGuidance.exerciseTitle}</div>
                    <p className="coaching-exercise-steps">{coachingGuidance.exerciseSteps}</p>
                  </div>

                  <div className="coaching-check-row">
                    <strong>Next recording check:</strong>{' '}
                    <span>{coachingGuidance.nextRecordingCheck}</span>
                  </div>

                  {(onSelectComparisonFile || onTryAnotherServe) && (
                    <div className="coaching-try-again-row">
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {onSelectComparisonFile && (
                          <button
                            id="btn-try-it-again"
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={isPreparingComparison}
                            onClick={() => compareFileInputRef.current?.click()}
                          >
                            <Repeat size={13} />
                            <span>Compare with my next serve</span>
                          </button>
                        )}
                        {onTryAnotherServe && (
                          <>
                            <button
                              id="btn-try-another-serve"
                              type="button"
                              className="btn btn-sm"
                              onClick={() => tryAnotherFileInputRef.current?.click()}
                            >
                              <Film size={13} />
                              <span>Try another serve</span>
                            </button>
                            <input
                              ref={tryAnotherFileInputRef}
                              id="input-try-another-serve"
                              type="file"
                              accept="video/*,.mp4,.mov,.webm,.m4v"
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) onTryAnotherServe(file);
                                e.target.value = '';
                              }}
                            />
                          </>
                        )}
                        <button
                          id="btn-save-practice-recap"
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => {
                            setRecapRendering(true);
                            setRecapError(null);
                            setRecapOpen(true);
                          }}
                        >
                          <Download size={13} />
                          <span>Save practice recap</span>
                        </button>
                      </div>
                      <span className="coaching-try-again-hint">
                        Compare keeps this serve side by side; Try another serve starts fresh while
                        remembering {analysis.dominantHand === 'left' ? 'left' : 'right'}-handed.
                      </span>
                    </div>
                  )}

                  {recapOpen && (
                    <div
                      id="recap-preview-modal"
                      className="recap-preview-box"
                      role="dialog"
                      aria-label="Practice recap preview"
                    >
                      <div className="finding-card-top">
                        <strong style={{ fontSize: 13 }}>Practice recap (stays on this device)</strong>
                        <button
                          id="btn-close-recap"
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => setRecapOpen(false)}
                          aria-label="Close recap preview"
                        >
                          <X size={13} />
                        </button>
                      </div>
                      <label className="mark-moment-toggle" style={{ fontSize: 12 }}>
                        <input
                          id="checkbox-recap-images"
                          type="checkbox"
                          checked={recapIncludeImages}
                          onChange={(e) => {
                            setRecapRendering(true);
                            setRecapError(null);
                            setRecapIncludeImages(e.target.checked);
                          }}
                        />
                        <span>Include my extracted frame images (off by default for privacy)</span>
                      </label>

                      {recapRendering && (
                        <p className="finding-sub" style={{ margin: 0, fontSize: 12 }}>
                          Preparing local PNG preview...
                        </p>
                      )}

                      {recapPreviewUrl && (
                        <img
                          id="recap-preview-card-img"
                          src={recapPreviewUrl}
                          alt="Generated local practice recap card preview"
                          className="recap-preview-img"
                        />
                      )}

                      {!recapPreviewUrl && !recapRendering && (
                        <p className="finding-sub" style={{ margin: 0, fontSize: 12 }}>
                          <strong>{recapTextModel.findingHeadline}</strong> —{' '}
                          {recapTextModel.findingDetail}
                        </p>
                      )}

                      {recapError && (
                        <div className="alert-box alert-box-warn" role="alert" style={{ padding: '8px 10px', fontSize: 12 }}>
                          <AlertCircle size={14} style={{ flexShrink: 0 }} />
                          <span>{recapError}</span>
                        </div>
                      )}

                      {recapStatus && (
                        <p id="recap-status-msg" className="finding-sub" role="status" style={{ margin: 0, fontSize: 12, color: 'var(--accent-lime)' }}>
                          {recapStatus}
                        </p>
                      )}

                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          id="btn-download-recap-png"
                          type="button"
                          className="btn btn-sm btn-secondary-lime"
                          onClick={() => void handleDownloadRecapPng()}
                        >
                          <Download size={13} />
                          <span>Download PNG</span>
                        </button>
                        <button
                          id="btn-copy-recap-text"
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleCopyRecapText()}
                        >
                          <Copy size={13} />
                          <span>Copy text recap</span>
                        </button>
                        {recapPreviewUrl && (
                          <a
                            id="link-open-recap-image"
                            href={recapPreviewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-sm btn-ghost"
                          >
                            <ExternalLink size={13} />
                            <span>Open image</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Direct inline Hide marks toggle & quick undo bar right above the two real moments */}
              <div className="moment-quick-bar">
                <button
                  id="btn-inline-toggle-marks"
                  type="button"
                  className="btn btn-sm"
                  aria-pressed={!overlay.masterVisible}
                  onClick={() =>
                    setOverlay((prev) => ({ ...prev, masterVisible: !prev.masterVisible }))
                  }
                >
                  {overlay.masterVisible ? <EyeOff size={13} /> : <Eye size={13} />}
                  <span>{overlay.masterVisible ? 'Hide marks' : 'Show marks'}</span>
                </button>
                {lastUndoState && (
                  <button
                    id="btn-inline-undo-mark"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      onOverrideEvent(lastUndoState.target, lastUndoState.prevSec);
                      setLastUndoState(null);
                    }}
                  >
                    <RotateCcw size={12} />
                    <span>Undo frame edit</span>
                  </button>
                )}
              </div>

              {/* Two simple, clickable finding cards */}
              <div className="moment-cards-stack">
                {momentCards.map((card) => {
                  const isToss = card.id === 'toss_peak';
                  const canReplayMoment = card.detected && card.targetTimestampSec !== null;
                  const isInlineFixing = inlineFixTarget === card.id;
                  const stepSec = Math.max(
                    0.016,
                    (analysis.cadence.medianIntervalMs ?? 33.33) / 1000,
                  );
                  const currentEvent = isToss ? analysis.tossWristPeak : analysis.legExtensionOnset;
                  const prevOverrideValue =
                    currentEvent.origin === 'user_adjusted' ? currentEvent.timestampSec : null;

                  return (
                    <article
                      key={card.id}
                      id={`moment-card-${card.id}`}
                      className={`moment-card ${canReplayMoment ? 'moment-card-clickable' : ''}`}
                      data-selected={focus === card.id}
                      data-accent={isToss ? 'lime' : 'cyan'}
                      onClick={() => {
                        if (canReplayMoment && card.targetTimestampSec !== null) {
                          requestMomentSlowReplay(card.id, card.targetTimestampSec);
                        }
                      }}
                    >
                      <div className="moment-card-row">
                        {card.thumbnailDataUrl ? (
                          <img
                            src={card.thumbnailDataUrl}
                            alt={`${card.title} frame`}
                            className="moment-thumb"
                          />
                        ) : (
                          <div className="moment-thumb moment-thumb-empty" aria-hidden="true">
                            <span>{isToss ? 'T' : 'K'}</span>
                          </div>
                        )}

                        <div className="moment-card-info">
                          <div className="moment-card-title-row">
                            <h2 className="moment-card-title">{card.title}</h2>
                            <span className={provenanceBadgeClass(card.provenanceLabel)}>
                              {card.provenanceLabel}
                            </span>
                          </div>

                          <div
                            className="moment-card-time mono"
                            style={{ color: isToss ? 'var(--accent-lime)' : 'var(--accent-cyan)' }}
                          >
                            {card.timestampText}
                          </div>

                          <p className="moment-card-desc">{card.detailLine}</p>

                          <div
                            className="moment-card-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canReplayMoment && card.targetTimestampSec !== null ? (
                              <>
                                <button
                                  id={`btn-replay-${card.id}`}
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() =>
                                    requestMomentSlowReplay(card.id, card.targetTimestampSec!)
                                  }
                                >
                                  <Play size={12} />
                                  <span>Slow-mo replay</span>
                                </button>
                                <button
                                  id={`btn-show-${card.id}`}
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  onClick={() =>
                                    handlePauseMoment(card.id, card.targetTimestampSec)
                                  }
                                >
                                  <Pause size={12} />
                                  <span>Pause on frame</span>
                                </button>
                              </>
                            ) : card.canNarrowClip ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={onRetrim}
                              >
                                <Scissors size={12} />
                                <span>Adjust clip</span>
                              </button>
                            ) : null}

                            <button
                              id={`btn-wrong-frame-${card.id}`}
                              type="button"
                              className="btn btn-sm btn-ghost"
                              aria-expanded={isInlineFixing}
                              onClick={() => {
                                if (isInlineFixing) {
                                  setInlineFixTarget(null);
                                } else {
                                  setInlineFixTarget(card.id);
                                  handlePauseMoment(
                                    card.id,
                                    card.targetTimestampSec ?? currentTimeSec,
                                  );
                                }
                              }}
                            >
                              <Crosshair size={12} />
                              <span>
                                {card.detected ? 'That frame looks wrong' : 'Mark manually'}
                              </span>
                            </button>
                          </div>

                          {isInlineFixing && (
                            <div
                              id={`inline-fix-bar-${card.id}`}
                              className="inline-fix-bar"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="inline-fix-caption mono">
                                Current frame: {currentTimeSec.toFixed(2)}s
                              </span>
                              <div className="inline-fix-controls">
                                <button
                                  id={`btn-inline-step-back-${card.id}`}
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() =>
                                    requestPauseOnFrame(
                                      Math.max(analysis.trimWindow.startSec, currentTimeSec - stepSec),
                                    )
                                  }
                                >
                                  <StepBack size={12} />
                                  <span>−1f</span>
                                </button>
                                <button
                                  id={`btn-inline-step-fwd-${card.id}`}
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() =>
                                    requestPauseOnFrame(
                                      Math.min(analysis.trimWindow.endSec, currentTimeSec + stepSec),
                                    )
                                  }
                                >
                                  <StepForward size={12} />
                                  <span>+1f</span>
                                </button>
                                <button
                                  id={`btn-inline-save-${card.id}`}
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  onClick={() => {
                                    setLastUndoState({
                                      target: card.id,
                                      prevSec: prevOverrideValue,
                                    });
                                    onOverrideEvent(card.id, currentTimeSec);
                                    setInlineFixTarget(null);
                                  }}
                                >
                                  <Check size={12} />
                                  <span>Use this frame</span>
                                </button>
                                {currentEvent.origin === 'user_adjusted' && (
                                  <button
                                    id={`btn-inline-reset-${card.id}`}
                                    type="button"
                                    className="btn btn-sm btn-ghost"
                                    onClick={() => {
                                      setLastUndoState({
                                        target: card.id,
                                        prevSec: prevOverrideValue,
                                      });
                                      onOverrideEvent(card.id, null);
                                      setInlineFixTarget(null);
                                    }}
                                  >
                                    <RotateCcw size={12} />
                                    <span>Reset auto</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          {/* ==================== BLIND VALIDATION COMPARISON (SHOWN EVEN ON NO-PLAYER REVEAL) ==================== */}
          {blindValidationInitial && blind.revealed && (
            <section id="blind-comparison-card" className="collapsible-panel">
              <div className="panel-header" style={{ padding: '12px 14px' }}>
                <span className="panel-title" style={{ fontSize: 13.5 }}>
                  Blind Validation Comparison
                </span>
                <button
                  id="btn-copy-validation-report"
                  type="button"
                  className="btn btn-sm"
                  onClick={handleCopyValidationReport}
                >
                  {copiedReport ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedReport ? 'Copied' : 'Copy report'}</span>
                </button>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <table className="validation-table mono">
                  <thead>
                    <tr>
                      <th>Moment</th>
                      <th>Your mark</th>
                      <th>Auto est.</th>
                      <th>Diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Tossing hand</td>
                      <td>{blind.tossPeakSec !== null ? `${blind.tossPeakSec.toFixed(2)}s` : '—'}</td>
                      <td>
                        {analysis.autoTossWristPeak.timestampSec !== null
                          ? `${analysis.autoTossWristPeak.timestampSec.toFixed(2)}s`
                          : '—'}
                      </td>
                      <td>
                        {formatDiffMs(blind.tossPeakSec, analysis.autoTossWristPeak.timestampSec)}
                      </td>
                    </tr>
                    <tr>
                      <td>Knees start</td>
                      <td>
                        {blind.legExtensionSec !== null
                          ? `${blind.legExtensionSec.toFixed(2)}s`
                          : '—'}
                      </td>
                      <td>
                        {analysis.autoLegExtensionOnset.timestampSec !== null
                          ? `${analysis.autoLegExtensionOnset.timestampSec.toFixed(2)}s`
                          : '—'}
                      </td>
                      <td>
                        {formatDiffMs(
                          blind.legExtensionSec,
                          analysis.autoLegExtensionOnset.timestampSec,
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="field-group">
                  <label htmlFor="select-validation-class" className="field-label" style={{ fontSize: 12 }}>
                    How would you classify this clip?
                  </label>
                  <select
                    id="select-validation-class"
                    className="select-input"
                    value={blind.classification}
                    onChange={(e) =>
                      setBlind((b) => ({
                        ...b,
                        classification: e.target.value as BlindValidationMarkers['classification'],
                      }))
                    }
                  >
                    <option value="unclassified">Select classification...</option>
                    <option value="match">Matches my visual judgment</option>
                    <option value="detector_error">Clear footage — detector error</option>
                    <option value="ambiguous_footage">Ambiguous footage / occlusion</option>
                  </select>
                </div>
              </div>
            </section>
          )}

          {/* ==================== OPTIONAL DRAWER: ADJUST MARKERS ==================== */}
          {!showBlindGate && (
            <section className="collapsible-panel">
              <button
                id="btn-toggle-adjust-drawer"
                type="button"
                className="collapsible-trigger"
                aria-expanded={adjustOpen}
                onClick={() => setAdjustOpen((p) => !p)}
              >
                <span className="collapsible-trigger-left">
                  <Crosshair size={15} style={{ color: 'var(--accent-lime)' }} />
                  <span>Adjust markers</span>
                </span>
                {adjustOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {adjustOpen && (
                <div className="collapsible-body drawer-stack">
                  <div className="kv-cell" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="kv-label" style={{ margin: 0 }}>
                      Current video frame
                    </span>
                    <span className="kv-value" style={{ color: 'var(--accent-lime)' }}>
                      {currentTimeSec.toFixed(2)}s
                    </span>
                  </div>

                  <div className="drawer-action-card">
                    <div className="telemetry-head">
                      <span>Highest point of the tossing hand</span>
                      <span className="mono" style={{ color: 'var(--accent-lime)' }}>
                        {formatMomentTimestamp(
                          analysis.tossWristPeak.timestampSec,
                          analysis.cadence.timestampPrecision,
                        )}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        id="btn-override-toss"
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => onOverrideEvent('toss_peak', currentTimeSec)}
                      >
                        Mark here ({currentTimeSec.toFixed(2)}s)
                      </button>
                      {analysis.tossWristPeak.origin === 'user_adjusted' && (
                        <button
                          id="btn-reset-toss"
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOverrideEvent('toss_peak', null)}
                          title="Restore original automatic estimate"
                        >
                          <RotateCcw size={13} />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="drawer-action-card">
                    <div className="telemetry-head">
                      <span>Knees begin to straighten</span>
                      <span className="mono" style={{ color: 'var(--accent-cyan)' }}>
                        {formatMomentTimestamp(
                          analysis.legExtensionOnset.timestampSec,
                          analysis.cadence.timestampPrecision,
                        )}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        id="btn-override-leg"
                        type="button"
                        className="btn btn-sm"
                        style={{
                          flex: 1,
                          borderColor: 'var(--accent-cyan-border)',
                          color: 'var(--accent-cyan)',
                          background: 'var(--accent-cyan-dim)',
                        }}
                        onClick={() => onOverrideEvent('leg_extension', currentTimeSec)}
                      >
                        Mark here ({currentTimeSec.toFixed(2)}s)
                      </button>
                      {analysis.legExtensionOnset.origin === 'user_adjusted' && (
                        <button
                          id="btn-reset-leg"
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOverrideEvent('leg_extension', null)}
                          title="Restore original automatic estimate"
                        >
                          <RotateCcw size={13} />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ==================== OPTIONAL DRAWER: DETAILS, GRAPHS & OVERLAYS ==================== */}
          {!showBlindGate && !showCleanNoPersonState && (
            <section className="collapsible-panel">
              <button
                id="btn-toggle-details-drawer"
                type="button"
                className="collapsible-trigger"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((p) => !p)}
              >
                <span className="collapsible-trigger-left">
                  <Sliders size={15} />
                  <span>Details &amp; graphs</span>
                </span>
                {detailsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {detailsOpen && (
                <div className="collapsible-body drawer-stack">
                  <div className="section-label">Drawing layers</div>
                  <div className="overlay-toggles">
                    <button
                      id="btn-toggle-toss-arm"
                      type="button"
                      className="toggle-chip"
                      data-active={overlay.masterVisible && overlay.showTossingArm}
                      disabled={!overlay.masterVisible}
                      onClick={() => setOverlay((p) => ({ ...p, showTossingArm: !p.showTossingArm }))}
                    >
                      <span className="toggle-chip-dot" style={{ background: 'var(--accent-lime)' }} />
                      <span>Tossing arm</span>
                    </button>

                    <button
                      id="btn-toggle-wrist-path"
                      type="button"
                      className="toggle-chip"
                      data-active={overlay.masterVisible && overlay.showWristTrajectory}
                      disabled={!overlay.masterVisible}
                      onClick={() =>
                        setOverlay((p) => ({ ...p, showWristTrajectory: !p.showWristTrajectory }))
                      }
                    >
                      <span>Wrist path</span>
                    </button>

                    <button
                      id="btn-toggle-leg-angles"
                      type="button"
                      className="toggle-chip"
                      data-active={overlay.masterVisible && overlay.showLegAngles}
                      disabled={!overlay.masterVisible}
                      onClick={() => setOverlay((p) => ({ ...p, showLegAngles: !p.showLegAngles }))}
                    >
                      <span className="toggle-chip-dot" style={{ background: 'var(--accent-cyan)' }} />
                      <span>Knee angle</span>
                    </button>

                    <button
                      id="btn-toggle-ref-lines"
                      type="button"
                      className="toggle-chip"
                      data-active={overlay.masterVisible && overlay.showReferenceLines}
                      disabled={!overlay.masterVisible}
                      onClick={() =>
                        setOverlay((p) => ({ ...p, showReferenceLines: !p.showReferenceLines }))
                      }
                    >
                      <span>Reference lines</span>
                    </button>

                    <button
                      id="btn-toggle-full-pose"
                      type="button"
                      className="toggle-chip"
                      data-active={overlay.masterVisible && overlay.showFullPoseDebug}
                      disabled={!overlay.masterVisible}
                      onClick={() =>
                        setOverlay((p) => ({ ...p, showFullPoseDebug: !p.showFullPoseDebug }))
                      }
                    >
                      <span>Full pose</span>
                    </button>
                  </div>

                  <div className="section-label">Tracked signals</div>
                  <TelemetryPlot
                    title={`Tossing wrist height (${analysis.tossingSide})`}
                    unit="% frame"
                    accentColor="#D4FF2A"
                    analysis={analysis}
                    metric="wrist"
                    currentTimeSec={currentTimeSec}
                    onSeek={(t) => requestPauseOnFrame(t)}
                  />

                  <TelemetryPlot
                    title={
                      analysis.legEvidenceSource === 'left'
                        ? 'Left knee angle (2D)'
                        : analysis.legEvidenceSource === 'right'
                          ? 'Right knee angle (2D)'
                          : 'Knee angle (2D)'
                    }
                    unit="deg"
                    accentColor="#4CC9F0"
                    analysis={analysis}
                    metric="knee"
                    currentTimeSec={currentTimeSec}
                    onSeek={(t) => requestPauseOnFrame(t)}
                  />

                  <div className="section-label">Sampling &amp; model info</div>
                  <div className="kv-grid">
                    <div className="kv-cell">
                      <div className="kv-label">Unique frames</div>
                      <div className="kv-value">
                        {analysis.cadence.uniqueDecodedFrameCount}
                        {analysis.cadence.duplicateFramesSkipped > 0
                          ? ` (${analysis.cadence.duplicateFramesSkipped} dup skipped)`
                          : ''}
                      </div>
                    </div>
                    <div className="kv-cell">
                      <div className="kv-label">Player tracked</div>
                      <div className="kv-value">
                        {Math.round(analysis.cadence.poseDetectionRate * 100)}%
                      </div>
                    </div>
                    <div className="kv-cell">
                      <div className="kv-label">Frame spacing</div>
                      <div className="kv-value" style={{ fontSize: 12 }}>
                        {analysis.cadence.medianIntervalMs !== null
                          ? `${Math.round(analysis.cadence.medianIntervalMs)} ms med (${Math.round(analysis.cadence.minIntervalMs ?? 0)}–${Math.round(analysis.cadence.maxIntervalMs ?? 0)})`
                          : '—'}
                      </div>
                    </div>
                    <div className="kv-cell">
                      <div className="kv-label">Timestamp mode</div>
                      <div className="kv-value" style={{ fontSize: 11.5 }}>
                        {analysis.cadence.timestampPrecision === 'exact_media_time'
                          ? 'Media PTS'
                          : 'Approx. seek'}
                      </div>
                    </div>
                    <div className="kv-cell">
                      <div className="kv-label">Leg tracked</div>
                      <div className="kv-value" style={{ textTransform: 'capitalize' }}>
                        {analysis.legEvidenceSource}
                      </div>
                    </div>
                    <div className="kv-cell">
                      <div className="kv-label">Device engine</div>
                      <div className="kv-value">{analysis.delegateUsed}</div>
                    </div>
                  </div>

                  {analysis.qualityIssues.length > 0 && (
                    <div className="drawer-stack">
                      <div className="section-label">Clip notes</div>
                      {analysis.qualityIssues.map((issue) => (
                        <div
                          key={`${issue.code}-${issue.title}`}
                          className={`alert-box ${
                            issue.severity === 'error'
                              ? 'alert-box-error'
                              : issue.severity === 'warning'
                                ? 'alert-box-warn'
                                : 'alert-box-info'
                          }`}
                          style={{ padding: '10px 12px' }}
                        >
                          <AlertCircle size={15} style={{ flexShrink: 0 }} />
                          <div>
                            <strong style={{ display: 'block', marginBottom: 2 }}>{issue.title}</strong>
                            <span>{issue.detail}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="drawer-stack">
                    <div className="section-label">What this checks</div>
                    <ul className="limitation-list">
                      {analysis.limitations.map((lim) => (
                        <li key={lim}>{lim}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Sticky bottom utility actions */}
        {!showCleanNoPersonState && (
          <div className="review-footer-actions">
            <button
              id="btn-review-adjust-clip"
              type="button"
              className="btn btn-sm"
              onClick={onRetrim}
            >
              <Scissors size={13} />
              <span>Adjust clip</span>
            </button>
            <button
              id="btn-review-new-video"
              type="button"
              className="btn btn-sm"
              onClick={onNewVideo}
            >
              <Film size={13} />
              <span>New video</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

import { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Eye,
  Film,
  Play,
  Repeat,
  RotateCcw,
  Scissors,
  Sliders,
  Video,
} from 'lucide-react';
import {
  buildMomentCards,
  formatMomentTimestamp,
  hasAnyUserOverride,
  isNoPersonAnalysis,
} from '../coaching/evidenceInterpreter';
import { TelemetryPlot } from './TelemetryPlot';
import { VideoStage } from './VideoStage';
import type {
  BlindValidationMarkers,
  ObservationFocus,
  OverlayVisibility,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../types/analysis';

interface ReviewScreenProps {
  video: VideoMetadata;
  analysis: ServeTimingAnalysis;
  blindValidationInitial?: boolean;
  onOverrideEvent: (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => void;
  onRetrim: () => void;
  onShowFilmingGuide: () => void;
  onNewVideo: () => void;
}

function provenanceBadgeClass(label: 'Estimated' | 'Manually marked' | "Couldn't verify"): string {
  if (label === 'Manually marked') return 'badge badge-lime';
  if (label === 'Estimated') return 'badge badge-ok';
  return 'badge';
}

function formatDiffMs(humanSec: number | null, autoSec: number | null): string {
  if (humanSec === null || autoSec === null) return '—';
  const diff = Math.round((autoSec - humanSec) * 1000);
  return `${diff >= 0 ? '+' : ''}${diff} ms`;
}

export function ReviewScreen({
  video,
  analysis,
  blindValidationInitial = false,
  onOverrideEvent,
  onRetrim,
  onShowFilmingGuide,
  onNewVideo,
}: ReviewScreenProps) {
  const [focus, setFocus] = useState<ObservationFocus>('timing');
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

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

  const initialTime = blind.revealed
    ? analysis.tossWristPeak.timestampSec ??
      analysis.legExtensionOnset.timestampSec ??
      analysis.trimWindow.startSec
    : analysis.trimWindow.startSec;

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(initialTime);
  const [seekRequest, setSeekRequest] = useState<{
    timestampSec: number;
    nonce: number;
    pause?: boolean;
    playLoopWindow?: boolean;
  } | null>({
    timestampSec: initialTime,
    nonce: 1,
    pause: true,
  });

  const requestSeek = useCallback((timestampSec: number, pause: boolean = true) => {
    setSeekRequest((prev) => ({
      timestampSec,
      pause,
      playLoopWindow: false,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const requestReplayBoth = useCallback(() => {
    setFocus('timing');
    setSeekRequest((prev) => ({
      timestampSec: analysis.trimWindow.startSec,
      pause: false,
      playLoopWindow: true,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, [analysis.trimWindow.startSec]);

  const momentCards = useMemo(() => buildMomentCards(analysis), [analysis]);
  const noPerson = useMemo(() => isNoPersonAnalysis(analysis), [analysis]);
  const anyOverride = useMemo(() => hasAnyUserOverride(analysis), [analysis]);

  const handleShowMoment = (id: 'toss_peak' | 'leg_extension', targetTimestampSec: number | null) => {
    setFocus(id);
    if (targetTimestampSec !== null) {
      requestSeek(targetTimestampSec, true);
    }
  };

  const buildValidationReportMarkdown = () => {
    const autoToss = analysis.autoTossWristPeak.timestampSec;
    const autoLeg = analysis.autoLegExtensionOnset.timestampSec;
    const humanDelta =
      blind.tossPeakSec !== null && blind.legExtensionSec !== null
        ? Math.round((blind.legExtensionSec - blind.tossPeakSec) * 1000)
        : null;
    const autoDelta = analysis.autoTiming.deltaMs;

    return [
      `### Local Serve Validation Entry (No Video Uploaded)`,
      `- **Clip:** \`${video.fileName}\` (${video.width}×${video.height}, ${video.orientation}, trim ${analysis.trimWindow.startSec.toFixed(2)}s–${analysis.trimWindow.endSec.toFixed(2)}s)`,
      `- **Racket hand:** ${analysis.dominantHand}`,
      `- **Decoding:** ${analysis.cadence.extractionMethod} (${analysis.cadence.uniqueDecodedFrameCount} unique frames / ${analysis.cadence.requestedSampleCount} samples, ${analysis.cadence.timestampPrecision})`,
      `- **Tossing hand highest:** Visual ${blind.tossPeakSec !== null ? `${blind.tossPeakSec.toFixed(2)}s` : '—'} | Auto ${autoToss !== null ? `${autoToss.toFixed(2)}s` : "couldn't verify"} | Diff: ${formatDiffMs(blind.tossPeakSec, autoToss)}`,
      `- **Knees begin to straighten:** Visual ${blind.legExtensionSec !== null ? `${blind.legExtensionSec.toFixed(2)}s` : '—'} | Auto ${autoLeg !== null ? `${autoLeg.toFixed(2)}s` : "couldn't verify"} | Diff: ${formatDiffMs(blind.legExtensionSec, autoLeg)}`,
      `- **Timing delta (leg − toss):** Visual ${humanDelta !== null ? `${humanDelta} ms` : '—'} | Auto ${autoDelta !== null ? `${autoDelta} ms` : '—'}`,
      `- **Classification:** ${blind.classification}`,
      blind.note.trim() ? `- **Note:** ${blind.note.trim()}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleCopyValidationReport = async () => {
    try {
      await navigator.clipboard.writeText(buildValidationReportMarkdown());
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const showBlindGate = blindValidationInitial && !blind.revealed;
  const showCleanNoPersonState = noPerson && !anyOverride && !showBlindGate;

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
      <VideoStage
        video={video}
        analysis={analysis}
        focus={focus}
        currentTimeSec={currentTimeSec}
        overlayVisibility={overlay}
        hideAutomaticMarkers={showBlindGate}
        seekRequest={seekRequest}
        onTimeChange={setCurrentTimeSec}
        onSelectFocus={setFocus}
        onToggleMasterOverlay={() =>
          setOverlay((prev) => ({ ...prev, masterVisible: !prev.masterVisible }))
        }
      />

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
                  <div className="blind-step-label">1. Tossing hand at its highest</div>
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
                onClick={() => setBlind((b) => ({ ...b, revealed: true }))}
              >
                <Eye size={15} />
                <span>Reveal estimate &amp; compare</span>
              </button>

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setBlind((b) => ({ ...b, revealed: true }))}
              >
                Skip blind test and show estimate
              </button>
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
                moment. Make sure one server is well-lit and visible from shoes to tossing hand.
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

          {/* ==================== MAIN ATHLETE FINDING & MOMENT CARDS ==================== */}
          {!showBlindGate && !showCleanNoPersonState && (
            <>
              <section id="main-finding-card" className="finding-card">
                <div className="finding-card-top">
                  <span className="section-label" style={{ margin: 0 }}>
                    Serve Timing
                  </span>
                  {timingProvenanceBadge && (
                    <span className={timingProvenanceBadge.cls}>{timingProvenanceBadge.text}</span>
                  )}
                </div>

                {analysis.timing.available ? (
                  <>
                    <h1 className="finding-headline">{analysis.timing.headline}</h1>
                    <p className="finding-sub">{analysis.timing.neutralExplanation}</p>

                    {noPerson && anyOverride && (
                      <div className="alert-box alert-box-warn" style={{ padding: '10px 12px' }}>
                        <AlertCircle size={15} />
                        <span>
                          Automatic player detection did not find a player in this clip. This
                          comparison comes strictly from your manual markers.
                        </span>
                      </div>
                    )}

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
                  </>
                ) : (
                  <>
                    <h1 className="finding-headline">Only one moment could be verified</h1>
                    <p className="finding-sub">
                      Replay 360 shows only what it could clearly see below. Adjust the clip or mark
                      the missing moment manually to compare timing.
                    </p>
                  </>
                )}
              </section>

              {/* Two clearly labeled athlete moment cards with real local thumbnails */}
              <div className="moment-cards-stack">
                {momentCards.map((card) => {
                  const isToss = card.id === 'toss_peak';
                  return (
                    <article
                      key={card.id}
                      id={`moment-card-${card.id}`}
                      className="moment-card"
                      data-selected={focus === card.id}
                      data-accent={isToss ? 'lime' : 'cyan'}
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

                          <div className="moment-card-actions">
                            {card.detected && card.targetTimestampSec !== null ? (
                              <button
                                id={`btn-show-${card.id}`}
                                type="button"
                                className="btn btn-sm"
                                onClick={() => handleShowMoment(card.id, card.targetTimestampSec)}
                              >
                                <Play size={12} />
                                <span>Show me</span>
                              </button>
                            ) : card.canNarrowClip ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={onRetrim}
                              >
                                <Scissors size={12} />
                                <span>Adjust clip</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                onClick={() => setAdjustOpen(true)}
                              >
                                <Crosshair size={12} />
                                <span>Mark manually</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Blind validation comparison summary (shown after revealing!) */}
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
                          <td>Toss peak</td>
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
            </>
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
                      <span>Tossing hand at its highest</span>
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
                    onSeek={(t) => requestSeek(t, true)}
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
                    onSeek={(t) => requestSeek(t, true)}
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
                    <>
                      <div className="section-label">Notes on this clip</div>
                      {analysis.qualityIssues.map((issue) => (
                        <div
                          key={issue.code}
                          className={`alert-box ${
                            issue.severity === 'error'
                              ? 'alert-box-error'
                              : issue.severity === 'warning'
                                ? 'alert-box-warn'
                                : 'alert-box-info'
                          }`}
                        >
                          <div>
                            <strong style={{ display: 'block', marginBottom: 2 }}>{issue.title}</strong>
                            <span>{issue.detail}</span>
                          </div>
                        </div>
                      ))}
                    </>
                  )}

                  <ul className="limitation-list">
                    {analysis.limitations.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Clean bottom clip actions */}
          {!showCleanNoPersonState && (
            <div style={{ display: 'flex', gap: 8, paddingTop: 4 }}>
              <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={onRetrim}>
                <Scissors size={13} />
                <span>Adjust clip</span>
              </button>
              <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={onNewVideo}>
                <Film size={13} />
                <span>New serve</span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

import { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Crosshair,
  Info,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import {
  buildAthleteNoteHonestyBanner,
  buildObservationCards,
} from '../coaching/evidenceInterpreter';
import { TelemetryPlot } from './TelemetryPlot';
import { VideoStage } from './VideoStage';
import type {
  AthleteContext,
  ObservationFocus,
  ServeTimingAnalysis,
  VideoMetadata,
} from '../types/analysis';

interface ReviewScreenProps {
  video: VideoMetadata;
  athleteContext: AthleteContext;
  analysis: ServeTimingAnalysis;
  onOverrideEvent: (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => void;
  onRetrim: () => void;
  onNewVideo: () => void;
}

type InspectorTab = 'observations' | 'measurements' | 'adjust';

function confidenceBadgeClass(conf: ServeTimingAnalysis['tossWristPeak']['confidence']): string {
  switch (conf) {
    case 'high':
      return 'badge badge-ok';
    case 'medium':
      return 'badge badge-warn';
    case 'low':
      return 'badge badge-err';
    default:
      return 'badge';
  }
}

export function ReviewScreen({
  video,
  athleteContext,
  analysis,
  onOverrideEvent,
  onRetrim,
  onNewVideo,
}: ReviewScreenProps) {
  const [focus, setFocus] = useState<ObservationFocus>('timing');
  const [activeTab, setActiveTab] = useState<InspectorTab>('observations');

  const initialTime =
    analysis.tossWristPeak.timestampSec ??
    analysis.legExtensionOnset.timestampSec ??
    analysis.trimWindow.startSec;

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(initialTime);
  const [seekRequest, setSeekRequest] = useState<{
    timestampSec: number;
    nonce: number;
    pause?: boolean;
  } | null>({
    timestampSec: initialTime,
    nonce: 1,
    pause: true,
  });

  const requestSeek = useCallback((timestampSec: number, pause: boolean = true) => {
    setSeekRequest((prev) => ({
      timestampSec,
      pause,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const observationCards = useMemo(() => buildObservationCards(analysis), [analysis]);
  const noteBanner = useMemo(
    () => buildAthleteNoteHonestyBanner(athleteContext),
    [athleteContext],
  );

  const handleSelectCard = (cardId: ObservationFocus, targetTimestampSec: number | null) => {
    setFocus(cardId);
    if (targetTimestampSec !== null) {
      requestSeek(targetTimestampSec, true);
    }
  };

  return (
    <div className="review-layout">
      <VideoStage
        video={video}
        analysis={analysis}
        focus={focus}
        currentTimeSec={currentTimeSec}
        seekRequest={seekRequest}
        onTimeChange={setCurrentTimeSec}
        onSelectFocus={setFocus}
      />

      <aside className="inspector-panel" aria-label="Technical inspection panel">
        <div className="inspector-tabs" role="tablist">
          <button
            id="tab-observations"
            type="button"
            role="tab"
            aria-selected={activeTab === 'observations'}
            className="inspector-tab"
            data-active={activeTab === 'observations'}
            onClick={() => setActiveTab('observations')}
          >
            Observations
          </button>
          <button
            id="tab-measurements"
            type="button"
            role="tab"
            aria-selected={activeTab === 'measurements'}
            className="inspector-tab"
            data-active={activeTab === 'measurements'}
            onClick={() => setActiveTab('measurements')}
          >
            Measurements
          </button>
          <button
            id="tab-adjust"
            type="button"
            role="tab"
            aria-selected={activeTab === 'adjust'}
            className="inspector-tab"
            data-active={activeTab === 'adjust'}
            onClick={() => setActiveTab('adjust')}
          >
            Adjust &amp; Verify
          </button>
        </div>

        <div className="inspector-scroll">
          {activeTab === 'observations' && (
            <>
              {analysis.status === 'insufficient_data' && (
                <div id="insufficient-data-banner" className="alert-box alert-box-error" role="alert">
                  <AlertCircle size={16} />
                  <div>
                    <strong style={{ display: 'block', marginBottom: 2 }}>
                      Analysis could not establish serve timing
                    </strong>
                    <span>
                      Replay 360 did not generate fallback numbers or generic coaching advice. Review
                      the visibility diagnostics below or adjust the trim window.
                    </span>
                  </div>
                </div>
              )}

              {noteBanner && (
                <div className="alert-box alert-box-info">
                  <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{noteBanner}</span>
                </div>
              )}

              {observationCards.map((card) => (
                <button
                  key={card.id}
                  id={`obs-card-${card.id}`}
                  type="button"
                  className="obs-card"
                  data-selected={focus === card.id}
                  data-accent={card.id === 'leg_extension' ? 'cyan' : 'lime'}
                  onClick={() => handleSelectCard(card.id, card.targetTimestampSec)}
                >
                  <div className="obs-card-top">
                    <span className="obs-card-title">{card.title}</span>
                    <span className="obs-card-metric">{card.timestampLabel}</span>
                  </div>

                  <div className="obs-card-meta">
                    <span className={confidenceBadgeClass(card.confidence)}>
                      {card.confidence} confidence
                    </span>
                    {card.origin === 'user_adjusted' && (
                      <span className="badge badge-lime">User-adjusted</span>
                    )}
                    {card.origin === 'auto' && <span className="badge">Auto-detected</span>}
                  </div>

                  <p className="obs-card-body">{card.description}</p>
                  <p className="obs-card-verify">{card.verificationPrompt}</p>
                </button>
              ))}

              {analysis.qualityIssues.length > 0 && (
                <>
                  <div className="section-label">Footage &amp; Tracking Diagnostics</div>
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
                      {issue.severity === 'error' ? (
                        <AlertCircle size={15} />
                      ) : issue.severity === 'warning' ? (
                        <AlertTriangle size={15} />
                      ) : (
                        <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                      )}
                      <div>
                        <strong style={{ display: 'block', marginBottom: 2 }}>{issue.title}</strong>
                        <span>{issue.detail}</span>
                      </div>
                    </div>
                  ))}
                </>
              )}

              <div className="section-label">Important Measurement Limits</div>
              <ul className="limitation-list">
                {analysis.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>

              <div className="alert-box alert-box-info" style={{ marginTop: 4 }}>
                <Sliders size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong style={{ display: 'block', color: 'var(--text-primary)', marginBottom: 2 }}>
                    Milestone 1 Scope Boundary
                  </strong>
                  <span>
                    Personalized drills, technique scoring, racket/ball tracking, and multi-session
                    comparison are intentionally unfinished until real-footage timing accuracy is
                    validated.
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, paddingTop: 4 }}>
                <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={onRetrim}>
                  Adjust Trim
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={onNewVideo}
                >
                  New Video
                </button>
              </div>
            </>
          )}

          {activeTab === 'measurements' && (
            <>
              <div className="section-label">Measured Curves (Click to Seek)</div>

              <TelemetryPlot
                title={`Tossing Wrist Elevation (${analysis.tossingSide})`}
                unit="% height"
                accentColor="#D4FF2A"
                analysis={analysis}
                metric="wrist"
                currentTimeSec={currentTimeSec}
                onSeek={(t) => requestSeek(t, true)}
              />

              <TelemetryPlot
                title="2D Composite Knee Angle"
                unit="deg"
                accentColor="#4CC9F0"
                analysis={analysis}
                metric="knee"
                currentTimeSec={currentTimeSec}
                onSeek={(t) => requestSeek(t, true)}
              />

              <div className="section-label">Real Video Sampling &amp; Runtime</div>
              <div className="kv-grid">
                <div className="kv-cell">
                  <div className="kv-label">Analyzed Frames</div>
                  <div className="kv-value">{analysis.cadence.analyzedFrameCount}</div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Pose Tracked</div>
                  <div className="kv-value">
                    {Math.round(analysis.cadence.poseDetectionRate * 100)}% (
                    {analysis.cadence.poseDetectedFrameCount})
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Effective Rate</div>
                  <div className="kv-value">
                    {analysis.cadence.effectiveSampleRateHz !== null
                      ? `${analysis.cadence.effectiveSampleRateHz.toFixed(1)} Hz`
                      : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Time Uncertainty</div>
                  <div className="kv-value">
                    {analysis.cadence.temporalUncertaintyMs !== null
                      ? `±${analysis.cadence.temporalUncertaintyMs} ms`
                      : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Frame dt (Min/Med/Max)</div>
                  <div className="kv-value" style={{ fontSize: 12 }}>
                    {analysis.cadence.minIntervalMs !== null &&
                    analysis.cadence.medianIntervalMs !== null &&
                    analysis.cadence.maxIntervalMs !== null
                      ? `${Math.round(analysis.cadence.minIntervalMs)}/${Math.round(analysis.cadence.medianIntervalMs)}/${Math.round(analysis.cadence.maxIntervalMs)} ms`
                      : '—'}
                  </div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Runtime Delegate</div>
                  <div className="kv-value">{analysis.delegateUsed}</div>
                </div>
              </div>

              <div className="kv-cell">
                <div className="kv-label">Knee Flexion Range Observed</div>
                <div className="kv-value" style={{ fontSize: 12.5 }}>
                  {analysis.kneeFlexionSummary.minKneeAngleDeg !== null &&
                  analysis.kneeFlexionSummary.maxKneeAngleDegAfterTrough !== null
                    ? `${analysis.kneeFlexionSummary.minKneeAngleDeg.toFixed(0)}° bend → ${analysis.kneeFlexionSummary.maxKneeAngleDegAfterTrough.toFixed(0)}° extended (Δ ${analysis.kneeFlexionSummary.extensionRangeDeg?.toFixed(0)}°)`
                    : 'Not reliably measurable'}
                </div>
              </div>

              <div className="kv-cell">
                <div className="kv-label">Pose Model</div>
                <div className="kv-value" style={{ fontSize: 12 }}>
                  {analysis.modelName}
                </div>
              </div>
            </>
          )}

          {activeTab === 'adjust' && (
            <>
              <div className="alert-box alert-box-info">
                <Crosshair size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  Automated 2D pose tracking can drift during fast motion or partial occlusion.
                  Scrub or step frames on the video player, then mark either moment manually to
                  recalculate the timing delta immediately.
                </span>
              </div>

              <div className="kv-cell">
                <div className="kv-label">Current Video Playhead</div>
                <div className="kv-value" style={{ fontSize: 18, color: 'var(--accent-lime)' }}>
                  {currentTimeSec.toFixed(3)}s
                </div>
              </div>

              <div className="telemetry-box">
                <div className="telemetry-head">
                  <span>Tossing Wrist Peak</span>
                  <span className="mono" style={{ color: 'var(--accent-lime)' }}>
                    {analysis.tossWristPeak.timestampSec !== null
                      ? `${analysis.tossWristPeak.timestampSec.toFixed(3)}s`
                      : 'Unset'}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Current source:{' '}
                  <strong>
                    {analysis.tossWristPeak.origin === 'user_adjusted'
                      ? 'User-adjusted'
                      : analysis.tossWristPeak.detected
                        ? 'Auto-detected'
                        : 'Not detected'}
                  </strong>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    id="btn-override-toss"
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => onOverrideEvent('toss_peak', currentTimeSec)}
                  >
                    Set to {currentTimeSec.toFixed(2)}s
                  </button>
                  {analysis.tossWristPeak.origin === 'user_adjusted' && (
                    <button
                      id="btn-reset-toss"
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onOverrideEvent('toss_peak', null)}
                      title="Reset to auto-detected timestamp"
                    >
                      <RotateCcw size={13} />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="telemetry-box">
                <div className="telemetry-head">
                  <span>Leg Extension Onset</span>
                  <span className="mono" style={{ color: 'var(--accent-cyan)' }}>
                    {analysis.legExtensionOnset.timestampSec !== null
                      ? `${analysis.legExtensionOnset.timestampSec.toFixed(3)}s`
                      : 'Unset'}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Current source:{' '}
                  <strong>
                    {analysis.legExtensionOnset.origin === 'user_adjusted'
                      ? 'User-adjusted'
                      : analysis.legExtensionOnset.detected
                        ? 'Auto-detected'
                        : 'Not detected'}
                  </strong>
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
                    Set to {currentTimeSec.toFixed(2)}s
                  </button>
                  {analysis.legExtensionOnset.origin === 'user_adjusted' && (
                    <button
                      id="btn-reset-leg"
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onOverrideEvent('leg_extension', null)}
                      title="Reset to auto-detected timestamp"
                    >
                      <RotateCcw size={13} />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="kv-cell">
                <div className="kv-label">Updated Timing Difference</div>
                <div className="kv-value" style={{ fontSize: 14 }}>
                  {analysis.timing.headline}
                </div>
              </div>

              <div className="section-label">Keyboard Shortcuts</div>
              <div className="kv-grid">
                <div className="kv-cell">
                  <div className="kv-label">Play / Pause</div>
                  <div className="kv-value">Space</div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Step Frame</div>
                  <div className="kv-value">← / →</div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Hide Overlays</div>
                  <div className="kv-value">H</div>
                </div>
                <div className="kv-cell">
                  <div className="kv-label">Loop Window</div>
                  <div className="kv-value">L</div>
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

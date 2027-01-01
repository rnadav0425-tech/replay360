import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Edit3,
  Film,
  Layers,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  analyzeConsistencySet,
  formatRecordingSpeedLabel,
  formatServeResultTag,
} from '../analysis/consistencyAnalyzer';
import type {
  PracticeServeSlot,
  ServeResultTag,
} from '../types/analysis';

interface ConsistencyScreenProps {
  slots: [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null];
  /** Allows picking another serve window from Serve 1's video (same longer practice clip) */
  canReuseServe1Video: boolean;
  onAddSlotFromFile: (slotIndex: 0 | 1 | 2, file: File) => void;
  onAddSlotFromExistingVideo: (slotIndex: 0 | 1 | 2) => void;
  onInspectSlot: (slotIndex: 0 | 1 | 2) => void;
  onUpdateResultTag: (slotIndex: 0 | 1 | 2, tag: ServeResultTag | null) => void;
  onCompareSlots: (slotIndexA: 0 | 1 | 2, slotIndexB: 0 | 1 | 2) => void;
  onBackToReview: () => void;
}

const RESULT_TAG_OPTIONS: Array<{ id: ServeResultTag; label: string }> = [
  { id: 'in', label: 'In' },
  { id: 'net', label: 'Net' },
  { id: 'long', label: 'Long' },
  { id: 'wide', label: 'Wide' },
  { id: 'not_sure', label: 'Not sure' },
];

function formatDeltaCompact(ms: number): string {
  const abs = (Math.abs(ms) / 1000).toFixed(2);
  if (Math.abs(ms) < 25) return '0.00s';
  return ms > 0 ? `+${abs}s` : `-${abs}s`;
}

export function ConsistencyScreen({
  slots,
  canReuseServe1Video,
  onAddSlotFromFile,
  onAddSlotFromExistingVideo,
  onInspectSlot,
  onUpdateResultTag,
  onCompareSlots,
  onBackToReview,
}: ConsistencyScreenProps) {
  const report = analyzeConsistencySet(slots);
  const [selectedPair, setSelectedPair] = useState<Array<0 | 1 | 2>>(() => {
    const filledIndices = slots
      .map((s, idx) => (s ? (idx as 0 | 1 | 2) : null))
      .filter((v): v is 0 | 1 | 2 => v !== null);
    return filledIndices.slice(0, 2);
  });
  const [detailsOpen, setDetailsOpen] = useState(false);

  const fileInputRefs = useRef<Array<HTMLInputElement | null>>([null, null, null]);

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

  // Shared timeline scale across all filled normal-speed serves with timing
  const timelineMaxSec = Math.max(
    1.5,
    ...report.usableIntervals.map((u) => Math.max(u.tossRelativeSec, u.legRelativeSec) + 0.3),
  );

  return (
    <main className="page-container consistency-page">
      <div className="consistency-header">
        <div>
          <div className="section-label" style={{ marginBottom: 4 }}>
            <Layers size={12} style={{ marginRight: 5, verticalAlign: '-1px' }} />
            Practice Set · Check My Consistency ({report.totalFilledCount} of 3)
          </div>
          <h1 id="consistency-summary-headline" className="consistency-title">
            {report.summaryHeadline}
          </h1>
          <p id="consistency-summary-sentence" className="consistency-subtitle">
            {report.summarySentence}
          </p>
        </div>

        <div className="consistency-header-actions">
          {validPair && (
            <button
              id="btn-consistency-compare-pair"
              type="button"
              className="btn btn-primary"
              onClick={() => onCompareSlots(validPair[0], validPair[1])}
            >
              <Columns2 size={15} />
              <span>
                Compare Serve {validPair[0] + 1} &amp; Serve {validPair[1] + 1}
              </span>
            </button>
          )}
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

      {/* Direct comparison shortcut when athlete tagged one serve "In" and another as a miss */}
      {report.resultComparisonSuggestion && (
        <div id="consistency-result-compare-banner" className="consistency-result-banner">
          <span>
            You tagged different outcomes in this set—compare them side by side to see whether your
            motion changed (Replay 360 does not claim timing caused the result).
          </span>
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

      {/* Three clickable serve tiles */}
      <section className="consistency-grid" aria-label="Three practice serves">
        {([0, 1, 2] as const).map((idx) => {
          const slot = slots[idx];
          const isSelected = selectedPair.includes(idx);

          if (!slot) {
            return (
              <article
                key={idx}
                id={`consistency-slot-${idx + 1}`}
                className="consistency-slot-card consistency-slot-empty"
              >
                <div className="consistency-slot-top">
                  <span className="section-label" style={{ margin: 0 }}>
                    Serve {idx + 1} of 3
                  </span>
                  <span className="badge">Not added</span>
                </div>
                <p className="consistency-empty-copy">
                  Add another serve from a separate recording, or choose a different serve window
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

          const speed = slot.recordingSpeed ?? slot.analysis.recordingSpeed ?? 'normal';
          const isManual =
            slot.analysis.timing.provenance === 'manually_marked' ||
            slot.analysis.timing.provenance === 'mixed';
          const thumb =
            slot.analysis.tossWristPeak.thumbnailDataUrl ??
            slot.analysis.legExtensionOnset.thumbnailDataUrl ??
            null;
          const usable = slot.analysis.timing.available && slot.analysis.timing.deltaMs !== null;

          return (
            <article
              key={idx}
              id={`consistency-slot-${idx + 1}`}
              className="consistency-slot-card"
              data-selected={isSelected}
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
                  {speed !== 'normal' && (
                    <span className="badge badge-warn">{formatRecordingSpeedLabel(speed)}</span>
                  )}
                  {isManual && <span className="badge badge-lime">Manually marked</span>}
                  {speed === 'normal' && !usable && (
                    <span className="badge badge-warn">Missing moment</span>
                  )}
                </div>
              </div>

              <button
                id={`btn-inspect-slot-thumb-${idx + 1}`}
                type="button"
                className="consistency-thumb-btn"
                onClick={() => onInspectSlot(idx)}
                title={`Open ${slot.label} in Review`}
              >
                {thumb ? (
                  <img
                    src={thumb}
                    alt={`${slot.label} frame preview`}
                    className="consistency-thumb-img"
                  />
                ) : (
                  <div className="consistency-thumb-placeholder">
                    <Film size={20} />
                    <span>Tap to inspect replay</span>
                  </div>
                )}
              </button>

              <div className="consistency-slot-metric">
                {speed !== 'normal' ? (
                  <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>
                    Visual replay only ({formatRecordingSpeedLabel(speed).toLowerCase()})
                  </span>
                ) : usable && slot.analysis.timing.deltaMs !== null ? (
                  <>
                    <strong className="mono" style={{ fontSize: 15, color: 'var(--text-primary)' }}>
                      {formatDeltaCompact(slot.analysis.timing.deltaMs)}
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {slot.analysis.timing.deltaMs > 25
                        ? 'knees after tossing hand'
                        : slot.analysis.timing.deltaMs < -25
                          ? 'knees before tossing hand'
                          : 'too close to separate'}
                    </span>
                  </>
                ) : (
                  <span style={{ color: 'var(--status-warn)', fontSize: 12.5 }}>
                    <AlertCircle size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                    Couldn’t verify both moments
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
                <button
                  id={`btn-inspect-slot-${idx + 1}`}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onInspectSlot(idx)}
                >
                  <Edit3 size={12} />
                  <span>{usable ? 'Inspect / mark' : 'Mark manually'}</span>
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

      {/* Shared timeline across usable normal-speed serves */}
      {report.usableIntervals.length > 0 && (
        <section id="consistency-shared-timeline" className="panel" style={{ padding: 16 }}>
          <div className="consistency-timeline-head">
            <span className="section-label" style={{ margin: 0 }}>
              Shared timing timeline (normal-speed serves)
            </span>
            <div className="consistency-legend">
              <span>
                <i className="legend-dot legend-dot-lime" /> Tossing hand highest
              </span>
              <span>
                <i className="legend-dot legend-dot-cyan" /> Knees begin to straighten
              </span>
            </div>
          </div>

          <div className="consistency-timeline-rows">
            {report.usableIntervals.map((item) => {
              const tossPct = Math.min(96, Math.max(4, (item.tossRelativeSec / timelineMaxSec) * 100));
              const legPct = Math.min(96, Math.max(4, (item.legRelativeSec / timelineMaxSec) * 100));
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
                    <div
                      className="consistency-timeline-span"
                      style={{ left: `${barLeft}%`, width: `${barWidth}%` }}
                    />
                    <span
                      className="consistency-marker consistency-marker-lime"
                      style={{ left: `${tossPct}%` }}
                      title={`Tossing hand: ${item.tossRelativeSec.toFixed(2)}s into clip`}
                    />
                    <span
                      className="consistency-marker consistency-marker-cyan"
                      style={{ left: `${legPct}%` }}
                      title={`Knees straighten: ${item.legRelativeSec.toFixed(2)}s into clip`}
                    />
                  </div>
                  <span className="mono consistency-timeline-val">
                    {formatDeltaCompact(item.deltaMs)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Excluded / missing serve notes (never counted as 0 ms) */}
      {report.excludedServes.length > 0 && (
        <section id="consistency-excluded-notes" className="consistency-excluded-list">
          {report.excludedServes.map((note) => (
            <div key={note.slotIndex} className="alert-box alert-box-warn">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div style={{ flex: 1 }}>
                <span>{note.explanation}</span>
                {note.reasonKind === 'missing_moments' && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onInspectSlot(note.slotIndex)}
                    >
                      Mark {note.label} manually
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
        </section>
      )}

      {/* Secondary expandable details view: 3 measured intervals, median, range, and caveat */}
      <section className="collapsible-panel">
        <button
          id="btn-toggle-consistency-details"
          type="button"
          className="collapsible-trigger"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((o) => !o)}
        >
          <span>Practice-set numbers (median, range &amp; frame resolution)</span>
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
                    {formatDeltaCompact(report.medianMs)}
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
                Add at least two normal-speed serves with verified moments to compute median and
                range.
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

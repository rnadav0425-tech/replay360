import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  FastForward,
  Pause,
  Play,
  Rewind,
  Scissors,
} from 'lucide-react';
import type { VideoMetadata } from '../types/analysis';
import type { ForehandSwingAttempt } from '../types/forehand';

interface ForehandTimelinePickerProps {
  video: VideoMetadata;
  existingSwings: ForehandSwingAttempt[];
  nextSwingLabel: string;
  isMirrored: boolean;
  onSelectSwingMoment: (params: {
    centerSec: number;
    trimWindow: { startSec: number; endSec: number };
    thumbnailDataUrl: string | null;
  }) => void;
  onCancel: () => void;
}

function captureStill(v: HTMLVideoElement): string | null {
  if (v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return null;
  try {
    const cw = 320;
    const ch = Math.max(120, Math.round((v.videoHeight / v.videoWidth) * cw));
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, cw, ch);
    return c.toDataURL('image/jpeg', 0.78);
  } catch {
    return null;
  }
}

export function ForehandTimelinePicker({
  video,
  existingSwings,
  nextSwingLabel,
  isMirrored,
  onSelectSwingMoment,
  onCancel,
}: ForehandTimelinePickerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dur = Math.max(0.5, video.durationSec);

  // Start playhead just after the last marked swing if there is room, else at 50% — NEVER trapped in a small sub-window!
  const sameSourceSwings = existingSwings.filter(
    (s) => s.video.sourceFingerprint === video.sourceFingerprint,
  );
  const initialSec = (() => {
    if (sameSourceSwings.length === 0) return Number((dur * 0.5).toFixed(2));
    const latestEnd = Math.max(...sameSourceSwings.map((s) => s.trimWindow.endSec));
    if (dur - latestEnd >= 1.5) return Number(Math.min(dur - 0.5, latestEnd + 1.0).toFixed(2));
    const earliestStart = Math.min(...sameSourceSwings.map((s) => s.trimWindow.startSec));
    if (earliestStart >= 1.5) return Number(Math.max(0.5, earliestStart - 1.0).toFixed(2));
    return Number((dur * 0.5).toFixed(2));
  })();

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(initialSec);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [overlapWarning, setOverlapWarning] = useState<string | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (Number.isFinite(v.currentTime)) setCurrentTimeSec(v.currentTime);
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => {
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, []);

  const seekFullTimeline = useCallback(
    (targetSec: number) => {
      const clamped = Math.max(0, Math.min(dur, targetSec));
      setCurrentTimeSec(clamped);
      setOverlapWarning(null);
      const v = videoRef.current;
      if (v) {
        if (!v.paused) v.pause();
        try {
          v.currentTime = clamped;
        } catch {
          // ignore jsdom
        }
      }
    },
    [dur],
  );

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime >= dur - 0.05) v.currentTime = 0;
      v.playbackRate = playbackRate;
      const p = v.play();
      if (p && typeof p.catch === 'function') void p.catch(() => setIsPlaying(false));
    } else {
      v.pause();
    }
  };

  const nearbyExisting = sameSourceSwings.find(
    (s) => Math.abs(s.contactMark.timestampSec - currentTimeSec) <= 0.45,
  );

  const handleMarkThisSwing = () => {
    const v = videoRef.current;
    const t = v && !v.paused && Number.isFinite(v.currentTime) ? v.currentTime : currentTimeSec;
    if (v && !v.paused) v.pause();

    const collision = sameSourceSwings.find(
      (s) => Math.abs(s.contactMark.timestampSec - t) <= 0.45,
    );
    if (collision) {
      setOverlapWarning(
        `This spot (${t.toFixed(1)}s) is right on top of ${collision.label} (${collision.contactMark.timestampSec.toFixed(1)}s). Scrub to a different forehand in your recording.`,
      );
      return;
    }

    const startSec = Math.max(0, Number((t - 1.5).toFixed(2)));
    const endSec = Math.min(dur, Number((t + 1.5).toFixed(2)));
    const thumb = v ? captureStill(v) : null;
    onSelectSwingMoment({
      centerSec: Number(t.toFixed(3)),
      trimWindow: { startSec, endSec: Math.max(startSec + 0.4, endSec) },
      thumbnailDataUrl: thumb,
    });
  };

  return (
    <main className="page-container forehand-review-page">
      <div className="forehand-compact-header">
        <div>
          <span className="section-label" style={{ margin: 0 }}>
            Full recording · Pick {nextSwingLabel}
          </span>
          <h1 id="forehand-picker-headline" className="forehand-headline">
            Scrub to your next forehand, then tap Mark this swing.
          </h1>
        </div>
        <button id="btn-picker-cancel" type="button" className="btn btn-sm" onClick={onCancel}>
          <ArrowLeft size={14} />
          <span>Back</span>
        </button>
      </div>

      <div
        className={`forehand-stage${video.orientation === 'portrait' ? ' forehand-stage-portrait' : ''}`}
      >
        <video
          ref={videoRef}
          id="forehand-picker-video"
          src={video.objectUrl}
          playsInline
          muted
          preload="auto"
          className="forehand-stage-video"
          style={isMirrored ? { transform: 'scaleX(-1)' } : undefined}
          onLoadedMetadata={() => {
            if (videoRef.current) {
              videoRef.current.currentTime = initialSec;
            }
          }}
        />
        <div className="forehand-hud-chip mono">
          {currentTimeSec.toFixed(2)}s / {dur.toFixed(1)}s
        </div>
      </div>

      {/* Full-recording scrubber with discreet markers for already-used swings */}
      <section className="panel forehand-controls-bar" aria-label="Full recording timeline">
        <div className="forehand-timeline-track-wrap">
          <input
            id="forehand-full-timeline-scrubber"
            type="range"
            aria-label="Scrub full recording timeline"
            min={0}
            max={dur}
            step={0.05}
            value={Math.max(0, Math.min(dur, currentTimeSec))}
            onChange={(e) => seekFullTimeline(Number(e.target.value))}
            className="forehand-scrubber"
          />
          {sameSourceSwings.length > 0 && (
            <div className="forehand-used-markers" aria-label="Already marked swings">
              {sameSourceSwings.map((s) => {
                const pct = Math.max(2, Math.min(98, (s.contactMark.timestampSec / dur) * 100));
                return (
                  <button
                    key={s.id}
                    type="button"
                    className="forehand-used-tick"
                    style={{ left: `${pct}%` }}
                    title={`${s.label} at ${s.contactMark.timestampSec.toFixed(1)}s`}
                    onClick={() => seekFullTimeline(s.contactMark.timestampSec)}
                  >
                    <span>{s.isMyReference ? 'Ref' : s.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="forehand-playback-row">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button id="btn-picker-play" type="button" className="btn btn-sm" onClick={togglePlay}>
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => seekFullTimeline(currentTimeSec - 1)}
            >
              <Rewind size={13} />
              <span>-1s</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => seekFullTimeline(currentTimeSec + 1)}
            >
              <span>+1s</span>
              <FastForward size={13} />
            </button>
            {([0.5, 1, 2] as const).map((r) => (
              <button
                key={r}
                type="button"
                className="speed-pill"
                data-active={playbackRate === r}
                onClick={() => setPlaybackRate(r)}
              >
                {r}×
              </button>
            ))}
          </div>

          <button
            id="btn-picker-mark-this-swing"
            type="button"
            className="btn btn-primary"
            onClick={handleMarkThisSwing}
          >
            <Scissors size={15} />
            <span>Mark this swing ({currentTimeSec.toFixed(1)}s)</span>
          </button>
        </div>

        {(overlapWarning || nearbyExisting) && (
          <div className="alert-box alert-box-warn" role="alert" style={{ padding: '8px 10px', fontSize: 12.5 }}>
            <AlertCircle size={14} style={{ flexShrink: 0 }} />
            <span>
              {overlapWarning ??
                `Playhead is close to ${nearbyExisting!.label} (${nearbyExisting!.contactMark.timestampSec.toFixed(1)}s). Scrub to a different forehand before marking.`}
            </span>
          </div>
        )}
      </section>
    </main>
  );
}

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Film,
  Flag,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { releaseVideoObjectUrl } from '../privacy/privacyGuard';

interface LocalReferenceViewerProps {
  onSelectOwnServe: (file: File) => void;
  onBack: () => void;
}

function formatSec(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '—';
  return `${sec.toFixed(2)}s`;
}

/**
 * Normal, local-only "Open a reference clip on this device" workflow:
 * - Works on phone or laptop without a terminal, JSON editor, or localhost dev flag.
 * - Keeps the file strictly in local browser memory (zero uploads, zero publisher controls).
 * - Never labels an arbitrary user-selected file as Alexander Zverev.
 */
export function LocalReferenceViewer({ onSelectOwnServe, onBack }: LocalReferenceViewerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const refInputRef = useRef<HTMLInputElement | null>(null);
  const ownInputRef = useRef<HTMLInputElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const loopEndRef = useRef<number | null>(null);

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [startSec, setStartSec] = useState<number | null>(null);
  const [endSec, setEndSec] = useState<number | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [frameStepSec, setFrameStepSec] = useState<number>(1 / 30);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      releaseVideoObjectUrl(urlRef.current);
      urlRef.current = null;
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !objectUrl) return;

    let measured = false;
    let lastMediaTime: number | null = null;
    let rvfcId: number | null = null;

    const onLoadedMetadata = () => {
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      setDurationSec(dur);
      setStartSec(0);
      setEndSec(dur);
      setErrorMsg(null);
    };

    const onTimeUpdate = () => {
      const t = video.currentTime;
      setCurrentTimeSec(t);
      if (loopEndRef.current !== null && !video.paused && t >= loopEndRef.current - 0.04) {
        video.pause();
        loopEndRef.current = null;
      }
    };

    const onError = () => {
      setErrorMsg('This browser could not decode that video file. Try an MP4 or WebM clip.');
    };

    const rvfcVideo = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };
    const trackStep = (_now: number, meta: { mediaTime: number }) => {
      if (!measured && lastMediaTime !== null) {
        const dt = meta.mediaTime - lastMediaTime;
        if (dt > 0.005 && dt < 0.1) {
          setFrameStepSec(dt);
          measured = true;
        }
      }
      lastMediaTime = meta.mediaTime;
      if (!measured && rvfcVideo.requestVideoFrameCallback) {
        rvfcId = rvfcVideo.requestVideoFrameCallback(trackStep);
      }
    };
    if (rvfcVideo.requestVideoFrameCallback) {
      rvfcId = rvfcVideo.requestVideoFrameCallback(trackStep);
    }

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('error', onError);
    if (video.readyState >= 1) onLoadedMetadata();

    return () => {
      if (rvfcId !== null && rvfcVideo.cancelVideoFrameCallback) {
        rvfcVideo.cancelVideoFrameCallback(rvfcId);
      }
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('error', onError);
      try {
        video.pause();
      } catch {
        // Ignore pause error
      }
    };
  }, [objectUrl]);

  const handleSelectReferenceFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    releaseVideoObjectUrl(urlRef.current);
    const nextUrl = URL.createObjectURL(file);
    urlRef.current = nextUrl;
    loopEndRef.current = null;
    setObjectUrl(nextUrl);
    setCurrentTimeSec(0);
    setPlaybackRate(1);
    setErrorMsg(null);
  };

  const handleClearFile = () => {
    const v = videoRef.current;
    if (v) {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {
        // Ignore cleanup failure
      }
    }
    releaseVideoObjectUrl(urlRef.current);
    urlRef.current = null;
    loopEndRef.current = null;
    setObjectUrl(null);
    setDurationSec(0);
    setStartSec(null);
    setEndSec(null);
    setCurrentTimeSec(0);
    setErrorMsg(null);
  };

  const handleChangeSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  };

  const handleStepFrame = (dir: -1 | 1) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    const minT = startSec ?? 0;
    const maxT = endSec ?? (durationSec || v.duration || 0);
    const next = Math.max(minT, Math.min(maxT, v.currentTime + dir * frameStepSec));
    v.currentTime = next;
    setCurrentTimeSec(next);
  };

  const canPreviewSelection =
    objectUrl !== null &&
    startSec !== null &&
    endSec !== null &&
    endSec > startSec + 0.2;

  const handlePreviewServe = () => {
    const v = videoRef.current;
    if (!v || !canPreviewSelection || startSec === null || endSec === null) return;
    loopEndRef.current = endSec;
    v.playbackRate = playbackRate;
    v.currentTime = startSec;
    setCurrentTimeSec(startSec);
    const p = v.play();
    if (p) p.catch(() => {});
  };

  return (
    <main className="watch-demo-page">
      <div className="watch-demo-clean-header">
        <button id="btn-local-ref-back" type="button" className="btn btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          <span>Back</span>
        </button>
        <h1 className="watch-demo-clean-title">Local reference clip (on this device)</h1>
      </div>

      <div className="alert-box" role="status" style={{ fontSize: 12.5 }}>
        <Lock size={14} style={{ color: 'var(--status-ok)', flexShrink: 0 }} />
        <span>
          Private playback on this device only. Your reference file stays in local browser memory
          and is never uploaded or published to the public website.
        </span>
      </div>

      <section className="watch-demo-stage" aria-label="Local reference clip player">
        <div className="watch-demo-player-frame">
          {objectUrl ? (
            <video
              ref={videoRef}
              id="local-reference-video"
              className="watch-demo-iframe"
              src={objectUrl}
              controls
              playsInline
              preload="metadata"
            />
          ) : (
            <div className="watch-demo-fallback">
              <Film size={28} style={{ color: 'var(--accent-lime)' }} />
              <h2 className="watch-demo-fallback-title">Open a reference clip on this device</h2>
              <p className="watch-demo-fallback-desc">
                Select a permitted serve video stored on your phone or computer to play in slow
                motion, step frame by frame, and mark a clean replay loop.
              </p>
              <button
                id="btn-choose-local-reference"
                type="button"
                className="btn btn-primary"
                onClick={() => refInputRef.current?.click()}
              >
                <Upload size={15} />
                <span>Choose video file</span>
              </button>
            </div>
          )}
          <input
            ref={refInputRef}
            id="input-local-reference-file"
            type="file"
            accept="video/*,.mp4,.mov,.webm,.m4v"
            style={{ display: 'none' }}
            onChange={handleSelectReferenceFile}
          />
        </div>

        {errorMsg && (
          <div className="alert-box alert-box-error" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {objectUrl && (
          <div className="watch-demo-controls-bar">
            <div className="watch-demo-controls-left">
              <button
                id="btn-local-ref-preview"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!canPreviewSelection}
                onClick={handlePreviewServe}
              >
                <RotateCcw size={13} />
                <span>Preview this serve</span>
              </button>

              <button
                id="btn-local-ref-mark-start"
                type="button"
                className="btn btn-sm"
                onClick={() => setStartSec(videoRef.current?.currentTime ?? currentTimeSec)}
              >
                <Flag size={12} />
                <span>Start ({formatSec(startSec)})</span>
              </button>

              <button
                id="btn-local-ref-mark-end"
                type="button"
                className="btn btn-sm"
                onClick={() => setEndSec(videoRef.current?.currentTime ?? currentTimeSec)}
              >
                <Flag size={12} />
                <span>End ({formatSec(endSec)})</span>
              </button>
            </div>

            <div className="watch-demo-controls-left">
              <button
                id="btn-local-ref-step-back"
                type="button"
                className="btn btn-sm"
                onClick={() => handleStepFrame(-1)}
                aria-label="Step back 0.03 seconds"
              >
                <ChevronLeft size={13} />
                <span>−0.03s</span>
              </button>
              <button
                id="btn-local-ref-step-fwd"
                type="button"
                className="btn btn-sm"
                onClick={() => handleStepFrame(1)}
                aria-label="Step forward 0.03 seconds"
              >
                <span>+0.03s</span>
                <ChevronRight size={13} />
              </button>
              {[0.25, 0.5, 1].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  className="btn btn-sm"
                  data-active={playbackRate === rate}
                  onClick={() => handleChangeSpeed(rate)}
                >
                  {rate}×
                </button>
              ))}
              <button
                id="btn-local-ref-replace"
                type="button"
                className="btn btn-sm"
                onClick={() => refInputRef.current?.click()}
              >
                <RefreshCw size={12} />
                <span>Replace</span>
              </button>
              <button
                id="btn-local-ref-clear"
                type="button"
                className="btn btn-sm"
                onClick={handleClearFile}
              >
                <Trash2 size={12} />
                <span>Clear</span>
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
          <button
            id="btn-local-ref-analyze-own"
            type="button"
            className="btn btn-secondary-lime"
            onClick={() => ownInputRef.current?.click()}
          >
            <Play size={14} />
            <span>Now analyze my serve</span>
          </button>
          <input
            ref={ownInputRef}
            id="input-local-ref-own-serve"
            type="file"
            accept="video/*,.mp4,.mov,.webm,.m4v"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onSelectOwnServe(f);
            }}
          />
        </div>
      </section>
    </main>
  );
}

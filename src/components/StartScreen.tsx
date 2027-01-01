import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronDown,
  ChevronUp,
  Lock,
  Pause,
  Play,
  Upload,
  Video,
} from 'lucide-react';
import { FilmingGuide } from './FilmingGuide';

export const FEATURED_PLAYER_NAME = 'Zarina Diyas';
export const SAMPLE_SERVE_URL = `${import.meta.env.BASE_URL}samples/pro-serve-zarina-diyas-wimbledon.mp4`;
export const SAMPLE_SERVE_ATTRIBUTION =
  'Zarina Diyas · Wimbledon 2017 · Filmed by John Lees Edmondson (CC BY-SA 4.0) · Not an endorsement';

interface StartScreenProps {
  isLoadingVideo: boolean;
  isLoadingSample?: boolean;
  errorMessage: string | null;
  defaultGuideOpen?: boolean;
  onSelectFile: (file: File) => void;
  onTrySampleServe: () => void;
  onDismissError: () => void;
}

export function StartScreen({
  isLoadingVideo,
  isLoadingSample = false,
  errorMessage,
  defaultGuideOpen = false,
  onSelectFile,
  onTrySampleServe,
  onDismissError,
}: StartScreenProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [guideOpen, setGuideOpen] = useState(defaultGuideOpen);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectFile(file);
    }
  };

  const toggleSamplePreview = () => {
    const el = previewVideoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {
        // Ignore browser autoplay rejection
      });
    } else {
      el.pause();
    }
  };

  const busy = isLoadingVideo || isLoadingSample;

  return (
    <main className="page-container start-page-showcase">
      <section className="start-layout-grid" aria-labelledby="start-heading">
        <div className="start-primary-col">
          <div className="start-hero-header">
            <h1 id="start-heading" className="start-title">
              Review your serve
            </h1>
            <p className="start-lead">
              See when your tossing hand peaks and your legs begin to straighten.
            </p>
          </div>

          <div
            id="video-dropzone"
            className="upload-zone"
            data-dragging={isDragging}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <div className="upload-actions-primary">
              <button
                id="btn-choose-video"
                type="button"
                className="btn btn-primary btn-lg"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={18} />
                <span>{isLoadingVideo ? 'Opening video...' : 'Choose video'}</span>
              </button>

              <button
                id="btn-record-video"
                type="button"
                className="btn btn-lg"
                disabled={busy}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={17} />
                <span>Record</span>
              </button>
            </div>

            <p className="upload-drop-hint">
              Or drop an MP4, MOV, or WebM clip here · Portrait or landscape
            </p>

            <div className="local-privacy-note">
              <Lock size={13} />
              <span>Processed on your device. Your video stays private and is never uploaded.</span>
            </div>

            <input
              ref={fileInputRef}
              id="input-video-file"
              type="file"
              accept="video/*,.mp4,.mov,.webm,.m4v"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <input
              ref={cameraInputRef}
              id="input-camera-capture"
              type="file"
              accept="video/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
          </div>

          {errorMessage && (
            <div id="upload-error-alert" className="alert-box alert-box-error" role="alert">
              <AlertCircle size={16} />
              <div style={{ flex: 1 }}>
                <strong style={{ display: 'block', marginBottom: 2 }}>Unable to open file</strong>
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onDismissError}
                aria-label="Dismiss error"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Collapsible "How to film" section */}
          <section className="collapsible-panel" aria-labelledby="how-to-film-toggle">
            <button
              id="how-to-film-toggle"
              type="button"
              className="collapsible-trigger"
              aria-expanded={guideOpen}
              onClick={() => setGuideOpen((prev) => !prev)}
            >
              <span className="collapsible-trigger-left">
                <Video size={16} style={{ color: 'var(--accent-lime)' }} />
                <span>How to film</span>
                <span className="collapsible-trigger-sub">Side view · full body · 60 fps ideal</span>
              </span>
              {guideOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
            </button>

            {guideOpen && (
              <div className="collapsible-body">
                <FilmingGuide />
              </div>
            )}
          </section>
        </div>

        {/* Prominent featured professional serve preview + one-tap review */}
        <section
          id="sample-serve-card"
          className="sample-serve-card"
          aria-label={`Featured serve: ${FEATURED_PLAYER_NAME}`}
        >
          <div className="sample-preview-shell">
            <video
              ref={previewVideoRef}
              id="sample-serve-preview-video"
              className="sample-preview-video"
              src={SAMPLE_SERVE_URL}
              playsInline
              muted
              loop
              preload="metadata"
              onPlay={() => setPreviewPlaying(true)}
              onPause={() => setPreviewPlaying(false)}
              onClick={toggleSamplePreview}
            />
            <button
              id="btn-sample-preview-toggle"
              type="button"
              className="sample-preview-play-btn"
              onClick={toggleSamplePreview}
              aria-label={previewPlaying ? 'Pause serve preview' : 'Play serve preview'}
            >
              {previewPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{previewPlaying ? 'Pause' : 'Play preview'}</span>
            </button>
          </div>

          <div className="sample-serve-footer">
            <div className="sample-serve-meta">
              <div className="sample-serve-kicker">Featured tour serve</div>
              <h2 className="sample-serve-title">{FEATURED_PLAYER_NAME} · Wimbledon 2017</h2>
              <p className="sample-serve-desc">
                Former WTA World No. 31 · See her full serve at normal speed, then replay each
                moment in slow motion.
              </p>
            </div>

            <div className="sample-serve-actions">
              <button
                id="btn-try-real-serve"
                type="button"
                className="btn btn-secondary-lime btn-lg"
                disabled={busy}
                onClick={onTrySampleServe}
              >
                <Play size={16} />
                <span>
                  {isLoadingSample
                    ? 'Loading serve...'
                    : `Watch ${FEATURED_PLAYER_NAME} serve`}
                </span>
              </button>
            </div>

            <p className="sample-serve-credit">
              Filmed by John Lees Edmondson · Wikimedia Commons (CC BY-SA 4.0) · Example clip
              only, not an endorsement
            </p>
          </div>
        </section>
      </section>
    </main>
  );
}

import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronDown,
  ChevronUp,
  Columns2,
  Lock,
  Pause,
  Play,
  Upload,
  Video,
} from 'lucide-react';
import {
  PRO_REFERENCE_CLIP_URL,
  SAMPLE_PLAYER_CLIP_URL,
} from '../analysis/precomputedDemo';
import { FilmingGuide } from './FilmingGuide';

export const FEATURED_PLAYER_NAME = 'Zarina Diyas';
export const SAMPLE_SERVE_URL = PRO_REFERENCE_CLIP_URL;
export const SAMPLE_SERVE_ATTRIBUTION =
  'Temporary pro reference: Zarina Diyas · Wimbledon 2017 · Filmed by John Lees Edmondson (CC BY-SA 4.0) · Not an endorsement';

interface StartScreenProps {
  isLoadingVideo: boolean;
  isLoadingComparison?: boolean;
  comparisonLoadingText?: string | null;
  errorMessage: string | null;
  defaultGuideOpen?: boolean;
  onSelectFile: (file: File) => void;
  onTryComparisonDemo: () => void;
  onDismissError: () => void;
}

export function StartScreen({
  isLoadingVideo,
  isLoadingComparison = false,
  comparisonLoadingText = null,
  errorMessage,
  defaultGuideOpen = false,
  onSelectFile,
  onTryComparisonDemo,
  onDismissError,
}: StartScreenProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [guideOpen, setGuideOpen] = useState(defaultGuideOpen);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const samplePreviewRef = useRef<HTMLVideoElement | null>(null);
  const proPreviewRef = useRef<HTMLVideoElement | null>(null);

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

  const toggleDualPreview = () => {
    const v1 = samplePreviewRef.current;
    const v2 = proPreviewRef.current;
    if (!v1 || !v2) return;

    if (v1.paused && v2.paused) {
      void Promise.all([
        v1.play().catch(() => {}),
        v2.play().catch(() => {}),
      ]);
      setPreviewPlaying(true);
    } else {
      v1.pause();
      v2.pause();
      setPreviewPlaying(false);
    }
  };

  const busy = isLoadingVideo || isLoadingComparison;

  return (
    <main className="page-container start-page-showcase">
      <section className="start-layout-grid" aria-labelledby="start-heading">
        {/* Left / Top column: Clear headline + Analyze my serve + Record + How to film */}
        <div className="start-primary-col">
          <div className="start-hero-header">
            <h1 id="start-heading" className="start-title">
              Review your serve
            </h1>
            <p className="start-lead">
              See two real serves move together, spot the clearest timing difference between the
              highest point of the tossing hand and knee straightening, and replay it in slow motion.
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
                id="btn-try-comparison"
                type="button"
                className="btn btn-primary btn-lg"
                disabled={busy}
                onClick={onTryComparisonDemo}
              >
                <Columns2 size={18} />
                <span>
                  {isLoadingComparison
                    ? comparisonLoadingText ?? 'Opening comparison...'
                    : 'Try a comparison'}
                </span>
              </button>

              <button
                id="btn-choose-video"
                type="button"
                className="btn btn-secondary-lime btn-lg"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={17} />
                <span>{isLoadingVideo ? 'Opening video...' : 'Analyze my serve'}</span>
              </button>
            </div>

            <div className="upload-secondary-row">
              <button
                id="btn-record-video"
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={14} />
                <span>Record on this device</span>
              </button>
              <span className="upload-drop-hint">or drop an MP4, MOV, or WebM clip here</span>
            </div>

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

        {/* Right / Secondary column: Playable side-by-side preview of BOTH athletes */}
        <section
          id="sample-comparison-card"
          className="sample-serve-card"
          aria-label={`Playable comparison preview: Sample player and ${FEATURED_PLAYER_NAME}`}
        >
          <div className="start-dual-preview-grid" onClick={toggleDualPreview}>
            <div className="start-dual-preview-pane">
              <div className="start-dual-preview-tag">Sample player</div>
              <video
                ref={samplePreviewRef}
                id="start-preview-sample-video"
                className="sample-preview-video"
                src={SAMPLE_PLAYER_CLIP_URL}
                playsInline
                muted
                loop
                preload="metadata"
              />
            </div>

            <div className="start-dual-preview-pane">
              <div className="start-dual-preview-tag">
                {FEATURED_PLAYER_NAME} <span className="start-dual-preview-sub">· Temp ref</span>
              </div>
              <video
                ref={proPreviewRef}
                id="start-preview-pro-video"
                className="sample-preview-video"
                src={PRO_REFERENCE_CLIP_URL}
                playsInline
                muted
                loop
                preload="metadata"
              />
            </div>

            <button
              id="btn-dual-preview-toggle"
              type="button"
              className="sample-preview-play-btn"
              onClick={(e) => {
                e.stopPropagation();
                toggleDualPreview();
              }}
              aria-label={previewPlaying ? 'Pause comparison preview' : 'Play comparison preview'}
            >
              {previewPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{previewPlaying ? 'Pause preview' : 'Play preview'}</span>
            </button>
          </div>

          <div className="sample-serve-footer">
            <div className="sample-serve-meta">
              <div className="sample-serve-kicker">What you’ll see in Try a comparison</div>
              <h2 className="sample-serve-title">
                Sample player vs. {FEATURED_PLAYER_NAME}
              </h2>
              <p className="sample-serve-desc">
                Both serves play together at normal speed first, then one tap replays the timing
                difference at quarter speed with body highlights.
              </p>
            </div>

            <p className="sample-serve-credit">
              Sample player: Dardo 86 7 (CC BY-SA 3.0) · Temporary pro reference: Zarina Diyas,
              Wimbledon 2017, filmed by John Lees Edmondson (CC BY-SA 4.0) · Not an endorsement
            </p>
          </div>
        </section>
      </section>
    </main>
  );
}

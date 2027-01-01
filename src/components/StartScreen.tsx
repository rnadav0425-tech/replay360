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
import type { VerifiedReferenceDescriptor } from '../analysis/precomputedDemo';
import { FilmingGuide } from './FilmingGuide';

interface StartScreenProps {
  isLoadingVideo: boolean;
  errorMessage: string | null;
  defaultGuideOpen?: boolean;
  /** Non-null ONLY when a verified, rights-cleared reference serve clip is bundled. */
  verifiedReference?: VerifiedReferenceDescriptor | null;
  isLoadingReference?: boolean;
  referenceLoadingText?: string | null;
  onSelectFile: (file: File) => void;
  onWatchVerifiedReference?: () => void;
  onDismissError: () => void;
}

export function StartScreen({
  isLoadingVideo,
  errorMessage,
  defaultGuideOpen = false,
  verifiedReference = null,
  isLoadingReference = false,
  referenceLoadingText = null,
  onSelectFile,
  onWatchVerifiedReference,
  onDismissError,
}: StartScreenProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [guideOpen, setGuideOpen] = useState(defaultGuideOpen);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const refPreviewRef = useRef<HTMLVideoElement | null>(null);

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

  const toggleReferencePreview = () => {
    const el = refPreviewRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
      setPreviewPlaying(true);
    } else {
      el.pause();
      setPreviewPlaying(false);
    }
  };

  const busy = isLoadingVideo || isLoadingReference;
  const hasVerifiedReference = Boolean(verifiedReference && onWatchVerifiedReference);

  return (
    <main className="page-container start-page-showcase">
      <section
        className={hasVerifiedReference ? 'start-layout-grid' : 'start-layout-single'}
        aria-labelledby="start-heading"
      >
        {/* Primary column: Clear headline + Analyze my serve + Record + How to film */}
        <div className="start-primary-col">
          <div className="start-hero-header">
            <h1 id="start-heading" className="start-title">
              Review your serve
            </h1>
            <p className="start-lead">
              See when your tossing hand reaches its highest point, when your knees begin to
              straighten, and compare two serves side by side in slow motion.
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
                <Upload size={17} />
                <span>{isLoadingVideo ? 'Opening video...' : 'Analyze my serve'}</span>
              </button>

              {hasVerifiedReference && verifiedReference && (
                <button
                  id="btn-watch-reference"
                  type="button"
                  className="btn btn-secondary-lime btn-lg"
                  disabled={busy}
                  onClick={onWatchVerifiedReference}
                >
                  <Play size={16} />
                  <span>
                    {isLoadingReference
                      ? referenceLoadingText ?? 'Opening reference...'
                      : `Watch ${verifiedReference.playerName}’s first serve`}
                  </span>
                </button>
              )}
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

        {/* Rendered ONLY when a verified, rights-cleared reference clip is actually available */}
        {hasVerifiedReference && verifiedReference && (
          <section
            id="verified-reference-card"
            className="sample-serve-card"
            aria-label={`Playable preview: ${verifiedReference.playerName} ${verifiedReference.subtitle}`}
          >
            <div className="reference-single-preview-wrap" onClick={toggleReferencePreview}>
              <div className="start-dual-preview-tag">
                {verifiedReference.playerName}{' '}
                <span className="start-dual-preview-sub">· {verifiedReference.subtitle}</span>
              </div>
              <video
                ref={refPreviewRef}
                id="start-preview-reference-video"
                className="sample-preview-video"
                src={verifiedReference.videoUrl}
                playsInline
                muted
                loop
                preload="metadata"
              />
              <button
                id="btn-reference-preview-toggle"
                type="button"
                className="sample-preview-play-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleReferencePreview();
                }}
                aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
              >
                {previewPlaying ? <Pause size={14} /> : <Play size={14} />}
                <span>{previewPlaying ? 'Pause preview' : 'Play preview'}</span>
              </button>
            </div>

            <div className="sample-serve-footer">
              <div className="sample-serve-meta">
                <div className="sample-serve-kicker">{verifiedReference.subtitle}</div>
                <h2 className="sample-serve-title">{verifiedReference.playerName}</h2>
                <p className="sample-serve-desc">
                  Watch the full serve at normal speed, inspect both timing moments in slow motion,
                  and compare it with your own clip.
                </p>
              </div>
              <p className="sample-serve-credit">{verifiedReference.creditLine}</p>
            </div>
          </section>
        )}
      </section>
    </main>
  );
}

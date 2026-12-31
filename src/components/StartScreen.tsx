import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronDown,
  ChevronUp,
  Lock,
  Upload,
  Video,
} from 'lucide-react';
import { FilmingGuide } from './FilmingGuide';

interface StartScreenProps {
  isLoadingVideo: boolean;
  errorMessage: string | null;
  defaultGuideOpen?: boolean;
  onSelectFile: (file: File) => void;
  onDismissError: () => void;
}

export function StartScreen({
  isLoadingVideo,
  errorMessage,
  defaultGuideOpen = false,
  onSelectFile,
  onDismissError,
}: StartScreenProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [guideOpen, setGuideOpen] = useState(defaultGuideOpen);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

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

  return (
    <main className="page-container start-page-narrow">
      <section className="start-hero-card" aria-labelledby="start-heading">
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
              disabled={isLoadingVideo}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={18} />
              <span>{isLoadingVideo ? 'Opening video...' : 'Choose video'}</span>
            </button>

            <button
              id="btn-record-video"
              type="button"
              className="btn btn-lg"
              disabled={isLoadingVideo}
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
      </section>
    </main>
  );
}

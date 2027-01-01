import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronDown,
  ChevronUp,
  Lock,
  Play,
  Upload,
  Video,
} from 'lucide-react';
import {
  getViewingDemoCtaLabel,
  type ViewingDemoClip,
} from '../analysis/viewingDemoConfig';
import { FilmingGuide } from './FilmingGuide';

interface StartScreenProps {
  isLoadingVideo: boolean;
  errorMessage: string | null;
  defaultGuideOpen?: boolean;
  viewingDemo: ViewingDemoClip;
  onSelectFile: (file: File) => void;
  onOpenViewingDemo: () => void;
  onDismissError: () => void;
}

export function StartScreen({
  isLoadingVideo,
  errorMessage,
  defaultGuideOpen = false,
  viewingDemo,
  onSelectFile,
  onOpenViewingDemo,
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

  const watchCtaLabel = getViewingDemoCtaLabel(viewingDemo);

  return (
    <main className="page-container start-page-showcase">
      <section className="start-layout-single" aria-labelledby="start-heading">
        <div className="start-primary-col">
          <div className="start-hero-header">
            <h1 id="start-heading" className="start-title">
              Review your serve
            </h1>
            <p className="start-lead">
              Replay your serve in slow motion and see how your tossing arm and legs move together.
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
            {viewingDemo.posterUrl && (
              <div className="start-demo-poster">
                <img
                  src={viewingDemo.posterUrl}
                  alt={`${viewingDemo.playerName} serve preview frame`}
                  className="start-demo-poster-img"
                />
              </div>
            )}

            {/* Primary replay-tool action bar: side-by-side on desktop, stacked on mobile */}
            <div className="start-primary-actions">
              <button
                id="btn-choose-video"
                type="button"
                className="btn btn-primary btn-lg"
                disabled={isLoadingVideo}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={17} />
                <span>{isLoadingVideo ? 'Opening video...' : 'Analyze my serve'}</span>
              </button>

              <button
                id="btn-watch-zverev-demo"
                type="button"
                className="btn btn-secondary-lime btn-lg"
                disabled={isLoadingVideo}
                onClick={onOpenViewingDemo}
              >
                <Play size={16} />
                <span>{watchCtaLabel}</span>
              </button>
            </div>

            <div className="upload-secondary-row">
              <button
                id="btn-record-video"
                type="button"
                className="btn btn-sm"
                disabled={isLoadingVideo}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={14} />
                <span>Record on this device</span>
              </button>
              <span className="upload-drop-hint">or drop an MP4, MOV, or WebM clip here</span>
            </div>

            <div className="local-privacy-note">
              <Lock size={13} />
              <span>
                Your video stays private on your device. Zverev’s viewing clip loads through YouTube
                only when you tap Watch.
              </span>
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
      </section>
    </main>
  );
}

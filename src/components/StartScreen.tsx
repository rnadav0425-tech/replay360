import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertCircle, Camera, Upload } from 'lucide-react';
import { FilmingGuide } from './FilmingGuide';

interface StartScreenProps {
  isLoadingVideo: boolean;
  errorMessage: string | null;
  onSelectFile: (file: File) => void;
  onDismissError: () => void;
}

export function StartScreen({
  isLoadingVideo,
  errorMessage,
  onSelectFile,
  onDismissError,
}: StartScreenProps) {
  const [isDragging, setIsDragging] = useState(false);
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
    <main className="page-container">
      <div className="start-grid">
        <section className="start-intro" aria-labelledby="start-heading">
          <div className="eyebrow">Milestone 1 · Tennis Serve Timing Lab</div>
          <h1 id="start-heading" className="start-title">
            Measure your serve from your own video—not generic templates.
          </h1>
          <p className="start-lead">
            Upload or record one tennis serve. Replay 360 runs real browser-based pose tracking
            locally on your device to locate when your tossing wrist reaches its highest visible
            point and when visible leg extension begins—showing exact timestamps, visual evidence,
            and honest measurement limits.
          </p>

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
            <div className="upload-icon-wrap" aria-hidden="true">
              <Upload size={22} />
            </div>
            <h2 className="upload-zone-title">
              {isLoadingVideo ? 'Validating video metadata...' : 'Drop a tennis serve video here'}
            </h2>
            <p className="upload-zone-sub">
              Your footage never leaves this browser tab. Trim to a single serve on the next screen
              before running pose tracking.
            </p>

            <div className="upload-actions">
              <button
                id="btn-choose-video"
                type="button"
                className="btn btn-primary"
                disabled={isLoadingVideo}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                <span>Select Video File</span>
              </button>

              <button
                id="btn-record-video"
                type="button"
                className="btn"
                disabled={isLoadingVideo}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={15} />
                <span>Record on Device</span>
              </button>
            </div>

            <div className="upload-meta-line">
              MP4 · MOV (browser-compatible) · WebM · Portrait or Landscape · Max 500 MB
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

          <div className="scope-strip" aria-label="Current platform capabilities">
            <div className="scope-item">
              <div className="scope-item-head">
                <span className="scope-item-title">Serve Timing</span>
                <span className="badge badge-lime">Active</span>
              </div>
              <p className="scope-item-desc">
                Toss wrist peak vs. leg extension onset with visual overlays &amp; manual correction.
              </p>
            </div>

            <div className="scope-item">
              <div className="scope-item-head">
                <span className="scope-item-title">Coaching &amp; Drills</span>
                <span className="badge">Planned</span>
              </div>
              <p className="scope-item-desc">
                Personalized drills and coaching cues will be added after real-footage validation.
              </p>
            </div>

            <div className="scope-item">
              <div className="scope-item-head">
                <span className="scope-item-title">Compare &amp; History</span>
                <span className="badge">Planned</span>
              </div>
              <p className="scope-item-desc">
                Side-by-side serve comparison, ball/racket tracking, and progress history are not yet built.
              </p>
            </div>
          </div>
        </section>

        <FilmingGuide />
      </div>
    </main>
  );
}

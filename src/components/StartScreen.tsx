import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  Play,
  Upload,
  Video,
} from 'lucide-react';
import {
  DEMO_CARRYOVER_QUESTION,
  isGuidedLessonReady,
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

  const demoReady = isGuidedLessonReady(viewingDemo);
  const lessonQuestion = viewingDemo.lessonQuestion ?? DEMO_CARRYOVER_QUESTION;

  return (
    <main className="page-container start-page-showcase">
      <section className="start-layout-workspace" aria-labelledby="start-heading">
        <div className="start-hero-header">
          <h1 id="start-heading" className="start-title">
            See how your serve comes together
          </h1>
          <p className="start-lead">
            Watch your tossing arm and knees move frame by frame—privately on your device.
          </p>
        </div>

        {/* Two-choice athlete workspace: Personal serve path OR Guided Zverev Demo */}
        <div className="workspace-split-grid">
          {/* Card 1: Personal serve analysis + recording */}
          <div
            id="video-dropzone"
            className="upload-zone workspace-card workspace-card-primary"
            data-dragging={isDragging}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <div className="workspace-card-head">
              <span className="section-label" style={{ margin: 0 }}>
                Your serve
              </span>
              <span className="badge badge-ok">On-device</span>
            </div>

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
                id="btn-record-video"
                type="button"
                className="btn btn-lg start-record-btn"
                disabled={isLoadingVideo}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={16} />
                <span>Record a serve</span>
              </button>
            </div>

            {/* Compact original court-side framing illustration */}
            <div
              id="start-framing-diagram"
              className="start-framing-strip"
              aria-label="Side-view filming framing guide"
            >
              <svg
                className="start-framing-svg"
                viewBox="0 0 280 84"
                role="img"
                aria-label="Camera placed to the side showing full player from shoes to tossing hand with headroom above"
              >
                <rect
                  x="96"
                  y="6"
                  width="174"
                  height="72"
                  rx="6"
                  fill="rgba(16, 20, 25, 0.9)"
                  stroke="rgba(212, 255, 42, 0.45)"
                  strokeDasharray="4 3"
                  strokeWidth="1.2"
                />
                <line
                  x1="104"
                  y1="71"
                  x2="262"
                  y2="71"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="1.2"
                />
                <line
                  x1="104"
                  y1="14"
                  x2="262"
                  y2="14"
                  stroke="rgba(212,255,42,0.25)"
                  strokeDasharray="2 3"
                  strokeWidth="1"
                />
                <text x="206" y="13" fill="#b8d94c" fontSize="7.5" fontFamily="Inter, sans-serif">
                  headroom
                </text>
                <circle cx="176" cy="31" r="5" fill="#e5ecf4" />
                <line
                  x1="176"
                  y1="36"
                  x2="174"
                  y2="52"
                  stroke="#e5ecf4"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <line
                  x1="176"
                  y1="39"
                  x2="192"
                  y2="21"
                  stroke="#d4ff2a"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle cx="192" cy="21" r="3" fill="#d4ff2a" />
                <polyline
                  points="174,52 183,61 175,70"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points="174,52 169,62 165,70"
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="183" cy="61" r="2.6" fill="#38bdf8" />
                <rect
                  x="12"
                  y="34"
                  width="24"
                  height="16"
                  rx="3"
                  fill="#1b222c"
                  stroke="#94a3b8"
                  strokeWidth="1.2"
                />
                <polygon points="36,39 43,35 43,49 36,45" fill="#94a3b8" />
                <line
                  x1="46"
                  y1="42"
                  x2="94"
                  y2="12"
                  stroke="rgba(212,255,42,0.22)"
                  strokeWidth="1"
                />
                <line
                  x1="46"
                  y1="42"
                  x2="94"
                  y2="72"
                  stroke="rgba(212,255,42,0.22)"
                  strokeWidth="1"
                />
                <text x="10" y="64" fill="#9aa7b8" fontSize="8" fontFamily="Inter, sans-serif">
                  Side camera
                </text>
                <text x="10" y="74" fill="#7c8a9d" fontSize="7.2" fontFamily="Inter, sans-serif">
                  15–20 ft away
                </text>
              </svg>
              <div className="start-framing-copy">
                <strong>Quick framing check</strong>
                <span>
                  Film from the side showing shoes to tossing hand with room above. Or drop an MP4,
                  MOV, or WebM clip anywhere here.
                </span>
              </div>
            </div>

            <div className="local-privacy-note">
              <Lock size={13} />
              <span>Your serve video stays strictly on your device and is never uploaded.</span>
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

          {/* Card 2: Interactive Guided Demo (Alexander Zverev · First serve) */}
          {demoReady ? (
            <button
              id="btn-watch-zverev-demo"
              type="button"
              className="workspace-card workspace-demo-entry"
              disabled={isLoadingVideo}
              onClick={onOpenViewingDemo}
            >
              <div className="workspace-card-head">
                <span className="section-label" style={{ margin: 0 }}>
                  Interactive guided demo
                </span>
                <span className="badge badge-lime">No video needed</span>
              </div>

              {viewingDemo.posterUrl && (
                <div className="start-demo-poster">
                  <img
                    src={viewingDemo.posterUrl}
                    alt={`${viewingDemo.playerName} first serve preview frame`}
                    className="start-demo-poster-img"
                  />
                </div>
              )}

              <div className="workspace-demo-copy">
                <h2 className="workspace-demo-title">{viewingDemo.playerName} · First serve</h2>
                <p className="workspace-demo-question">{lessonQuestion}</p>
              </div>

              <span className="btn btn-secondary-lime btn-lg" style={{ width: '100%' }}>
                <Play size={16} />
                <span>Try the demo</span>
              </span>
            </button>
          ) : (
            <div
              id="zverev-demo-unavailable-card"
              className="workspace-card workspace-demo-blocked"
              aria-live="polite"
            >
              <div className="workspace-card-head">
                <span className="section-label" style={{ margin: 0 }}>
                  Guided demo
                </span>
                <span className="badge badge-warn">
                  <Clock size={11} style={{ marginRight: 4 }} />
                  Temporarily unavailable
                </span>
              </div>

              <div className="workspace-demo-copy">
                <h2 className="workspace-demo-title">{viewingDemo.playerName} · First serve</h2>
                <p className="workspace-demo-question">{lessonQuestion}</p>
                <p id="zverev-demo-blocked-reason" className="workspace-demo-blocked-copy">
                  The interactive Alexander Zverev first-serve lesson is paused while we finalize an
                  authorized single-serve clip with verified checkpoints. Personal on-device serve
                  analysis works right now.
                </p>
              </div>
            </div>
          )}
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

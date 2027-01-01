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

type IllustrationPhase = 'tossing_hand' | 'knees';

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
  const [diagramPct, setDiagramPct] = useState<number>(38);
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

  // Interactive instructional diagram geometry (pure illustration — never video analysis or Zverev)
  const activePhase: IllustrationPhase = diagramPct <= 55 ? 'tossing_hand' : 'knees';
  const tossLift = Math.exp(-(((diagramPct - 38) / 28) ** 2));
  const wristX = 188 + tossLift * 8;
  const wristY = 46 - tossLift * 28;
  const kneeBend = Math.exp(-(((diagramPct - 58) / 22) ** 2));
  const kneeDrive = Math.max(0, (diagramPct - 62) / 38);
  const hipY = 53 + kneeBend * 5 - kneeDrive * 6;
  const frontKneeX = 175 + kneeBend * 12 - kneeDrive * 5;
  const frontKneeY = 63 + kneeBend * 2 - kneeDrive * 4;
  const backKneeX = 169 + kneeBend * 4 - kneeDrive * 2;
  const backKneeY = 64 + kneeBend * 2 - kneeDrive * 3;
  const footY = 74 - kneeDrive * 3;

  const phaseExplanation =
    activePhase === 'tossing_hand'
      ? 'Tossing hand: Replay 360 finds the highest visible frame of your tossing wrist (not the ball).'
      : 'Knees: Replay 360 finds the first visible frame where your knees begin straightening upward out of the bend.';

  return (
    <main className="page-container start-page-showcase">
      <section className="start-layout-workspace" aria-labelledby="start-heading">
        <div className="start-hero-header">
          <h1 id="start-heading" className="start-title">
            See your serve, frame by frame.
          </h1>
          <p className="start-lead">
            See when your tossing hand peaks and your knees start to straighten.
          </p>
        </div>

        {/* Athlete workspace: Upload/Record primary card + Guided Demo (when ready) OR interactive illustration */}
        <div className="workspace-split-grid">
          {/* Card 1: Primary personal serve analysis + recording */}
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

            {/* Compact side-view framing diagram */}
            <div
              id="start-framing-diagram"
              className="start-framing-strip"
              aria-label="Side-view filming framing guide"
            >
              <svg
                className="start-framing-svg"
                viewBox="0 0 280 88"
                role="img"
                aria-label="Side camera placed 15 to 20 feet away showing full server from shoes to raised tossing hand with headroom above"
              >
                <rect
                  x="96"
                  y="6"
                  width="174"
                  height="76"
                  rx="6"
                  fill="rgba(16, 20, 25, 0.92)"
                  stroke="rgba(212, 255, 42, 0.55)"
                  strokeDasharray="4 3"
                  strokeWidth="1.4"
                />
                <line
                  x1="104"
                  y1="74"
                  x2="262"
                  y2="74"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="1.2"
                />
                <line
                  x1="104"
                  y1="14"
                  x2="262"
                  y2="14"
                  stroke="rgba(212,255,42,0.3)"
                  strokeDasharray="2 3"
                  strokeWidth="1"
                />
                <text x="196" y="13" fill="#d4ff2a" fontSize="8" fontWeight="600" fontFamily="Inter, sans-serif">
                  headroom
                </text>
                <circle cx="176" cy="31" r="5" fill="#e5ecf4" />
                <line
                  x1="176"
                  y1="36"
                  x2="174"
                  y2="52"
                  stroke="#e5ecf4"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <line
                  x1="176"
                  y1="39"
                  x2="194"
                  y2="20"
                  stroke="#d4ff2a"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx="194" cy="20" r="3.6" fill="#d4ff2a" />
                <text x="202" y="24" fill="#d4ff2a" fontSize="7.5" fontFamily="Inter, sans-serif">
                  hand
                </text>
                <polyline
                  points="174,52 184,62 175,73"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points="174,52 169,63 165,73"
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="184" cy="62" r="3.2" fill="#38bdf8" />
                <text x="192" y="65" fill="#38bdf8" fontSize="7.5" fontFamily="Inter, sans-serif">
                  knees
                </text>
                <rect
                  x="12"
                  y="34"
                  width="24"
                  height="16"
                  rx="3"
                  fill="#1b222c"
                  stroke="#cbd5e1"
                  strokeWidth="1.3"
                />
                <polygon points="36,39 44,35 44,49 36,45" fill="#cbd5e1" />
                <line
                  x1="46"
                  y1="42"
                  x2="94"
                  y2="12"
                  stroke="rgba(212,255,42,0.28)"
                  strokeWidth="1.1"
                />
                <line
                  x1="46"
                  y1="42"
                  x2="94"
                  y2="76"
                  stroke="rgba(212,255,42,0.28)"
                  strokeWidth="1.1"
                />
                <text x="10" y="64" fill="#cbd5e1" fontSize="8.2" fontWeight="600" fontFamily="Inter, sans-serif">
                  Side view
                </text>
                <text x="10" y="75" fill="#94a3b8" fontSize="7.4" fontFamily="Inter, sans-serif">
                  15–20 ft away
                </text>
              </svg>
              <div className="start-framing-copy">
                <strong>Film from the side</strong>
                <span>
                  Keep shoes, knees, and raised tossing hand inside the frame. Drop an MP4, MOV, or
                  WebM clip here.
                </span>
              </div>
            </div>

            <div className="local-privacy-note">
              <Lock size={13} />
              <span>Processed privately on your device—your video is never uploaded.</span>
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

          {/* Card 2: Verified Zverev Guided Demo (ONLY when ready) OR Compact Interactive Illustration */}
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
                <span className="badge badge-lime">Ready</span>
              </div>
              {viewingDemo.posterUrl && (
                <div className="workspace-demo-poster">
                  <img
                    src={viewingDemo.posterUrl}
                    alt={`${viewingDemo.playerName} first serve preview`}
                  />
                </div>
              )}
              <div className="workspace-demo-body">
                <h2 className="workspace-demo-title">{viewingDemo.playerName} · First serve</h2>
                <p className="workspace-demo-question">{lessonQuestion}</p>
              </div>
              <span className="btn btn-secondary-lime" style={{ width: '100%' }}>
                <Play size={15} />
                <span>Try the demo</span>
              </span>
            </button>
          ) : (
            <section
              id="interactive-how-it-works"
              className="workspace-card workspace-illustration-card"
              aria-label="Interactive illustration of how Replay 360 review works"
            >
              <div className="workspace-card-head">
                <span className="section-label" style={{ margin: 0 }}>
                  How the review works
                </span>
                <span className="badge" id="badge-illustration-disclaimer">
                  Illustration · Not a video analysis
                </span>
              </div>

              <div className="illustration-stage">
                <svg
                  className="illustration-svg"
                  viewBox="0 0 280 96"
                  role="img"
                  aria-label="Schematic serve illustration showing tossing hand and knee straightening checkpoints"
                >
                  <rect
                    x="14"
                    y="6"
                    width="252"
                    height="82"
                    rx="8"
                    fill="rgba(11, 13, 16, 0.9)"
                    stroke="rgba(255,255,255,0.09)"
                    strokeWidth="1"
                  />
                  {/* Court baseline */}
                  <line
                    x1="28"
                    y1="76"
                    x2="252"
                    y2="76"
                    stroke="rgba(255,255,255,0.2)"
                    strokeWidth="1.2"
                  />
                  {/* Head */}
                  <circle cx="174" cy={hipY - 22} r="5.2" fill="#e5ecf4" />
                  {/* Torso */}
                  <line
                    x1="174"
                    y1={hipY - 17}
                    x2="173"
                    y2={hipY}
                    stroke="#e5ecf4"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  {/* Racket arm schematic */}
                  <polyline
                    points={`174,${hipY - 13} 162,${hipY - 6} 156,${hipY - 18}`}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Tossing arm */}
                  <line
                    x1="174"
                    y1={hipY - 13}
                    x2={wristX}
                    y2={wristY}
                    stroke={activePhase === 'tossing_hand' ? '#d4ff2a' : '#cbd5e1'}
                    strokeWidth={activePhase === 'tossing_hand' ? '2.8' : '2.1'}
                    strokeLinecap="round"
                  />
                  {/* Tossing wrist highlight */}
                  {activePhase === 'tossing_hand' && (
                    <circle
                      cx={wristX}
                      cy={wristY}
                      r="8"
                      fill="rgba(212,255,42,0.16)"
                      stroke="#d4ff2a"
                      strokeWidth="1.4"
                    />
                  )}
                  <circle
                    cx={wristX}
                    cy={wristY}
                    r="3.2"
                    fill={activePhase === 'tossing_hand' ? '#d4ff2a' : '#94a3b8'}
                  />
                  {/* Back leg */}
                  <polyline
                    points={`173,${hipY} ${backKneeX},${backKneeY} 165,${footY}`}
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Front leg */}
                  <polyline
                    points={`173,${hipY} ${frontKneeX},${frontKneeY} 176,${footY}`}
                    fill="none"
                    stroke={activePhase === 'knees' ? '#38bdf8' : '#cbd5e1'}
                    strokeWidth={activePhase === 'knees' ? '2.8' : '2.2'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Knee guide ring */}
                  {activePhase === 'knees' && (
                    <circle
                      cx={frontKneeX}
                      cy={frontKneeY}
                      r="8"
                      fill="rgba(56,189,248,0.16)"
                      stroke="#38bdf8"
                      strokeWidth="1.4"
                    />
                  )}
                  <circle
                    cx={frontKneeX}
                    cy={frontKneeY}
                    r="3"
                    fill={activePhase === 'knees' ? '#38bdf8' : '#94a3b8'}
                  />
                  {/* Left schematic callout */}
                  <text
                    x="28"
                    y="28"
                    fill={activePhase === 'tossing_hand' ? '#d4ff2a' : '#94a3b8'}
                    fontSize="9"
                    fontWeight="600"
                    fontFamily="Inter, sans-serif"
                  >
                    1. Tossing hand peak
                  </text>
                  <text
                    x="28"
                    y="43"
                    fill={activePhase === 'knees' ? '#38bdf8' : '#94a3b8'}
                    fontSize="9"
                    fontWeight="600"
                    fontFamily="Inter, sans-serif"
                  >
                    2. Knees start straightening
                  </text>
                </svg>
              </div>

              <div className="illustration-controls">
                <div className="illustration-phase-btns" role="group" aria-label="Select checkpoint illustration">
                  <button
                    id="btn-illustration-toss"
                    type="button"
                    className="btn btn-sm"
                    data-active={activePhase === 'tossing_hand'}
                    onClick={() => setDiagramPct(38)}
                  >
                    Tossing hand
                  </button>
                  <button
                    id="btn-illustration-knees"
                    type="button"
                    className="btn btn-sm"
                    data-active={activePhase === 'knees'}
                    onClick={() => setDiagramPct(72)}
                  >
                    Knees
                  </button>
                </div>

                <input
                  id="slider-illustration-timeline"
                  type="range"
                  className="compare-scrubber"
                  aria-label="Illustration serve timeline"
                  min={0}
                  max={100}
                  value={diagramPct}
                  onChange={(e) => setDiagramPct(Number(e.target.value))}
                />
              </div>

              <p id="illustration-caption" className="illustration-caption">
                {phaseExplanation}
              </p>
            </section>
          )}
        </div>

        {!demoReady && (
          <p id="zverev-demo-status-note" className="start-secondary-status">
            Pro lesson ({viewingDemo.playerName} · First serve) is paused while we finalize an
            authorized clip—personal on-device analysis works right now.
          </p>
        )}

        {errorMessage && (
          <div id="start-error-alert" className="alert-box alert-box-error" role="alert">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ flex: 1 }}>
              <strong style={{ display: 'block', marginBottom: 2 }}>
                Couldn’t open that video
              </strong>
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

        {/* Collapsible extended filming guide */}
        <div className="collapsible-panel">
          <button
            id="btn-toggle-filming-guide"
            type="button"
            className="collapsible-trigger"
            aria-expanded={guideOpen}
            aria-controls="filming-guide-panel"
            onClick={() => setGuideOpen((prev) => !prev)}
          >
            <span className="collapsible-trigger-left">
              <Video size={15} style={{ color: 'var(--accent-lime)' }} />
              <span>How to film</span>
              <span className="collapsible-trigger-hint">Side view · full body · 60 fps ideal</span>
            </span>
            {guideOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {guideOpen && (
            <div id="filming-guide-panel" className="collapsible-body">
              <FilmingGuide />
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

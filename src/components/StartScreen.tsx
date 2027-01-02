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
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  // Interactive instructional diagram geometry (pure illustration — never video analysis or Zverev)
  // Noticeably different poses between Tossing Hand peak (upright trophy load, high tossing wrist, bent knees)
  // and Knees Start Straightening (explosive upward leg drive, straighter knees, lifting heels, tossing arm dropping).
  const activePhase: IllustrationPhase = diagramPct <= 50 ? 'tossing_hand' : 'knees';
  const t = Math.max(0, Math.min(1, diagramPct / 100));
  // Phase curve: peaks tossing wrist around t=0.28, deep knee bend around t=0.45, explosive knee straightening at t=0.72..1.0
  const tossReach = Math.exp(-(((t - 0.28) / 0.28) ** 2));
  const kneeDrive = Math.max(0, Math.min(1, (t - 0.45) / 0.45));
  const kneeFlex = Math.max(0, 1 - kneeDrive) * (0.45 + 0.55 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5));

  const hipX = 148;
  const hipY = 128 + kneeFlex * 18 - kneeDrive * 24;
  const shoulderX = hipX + 2 + kneeDrive * 4;
  const shoulderY = hipY - 46;
  const headX = shoulderX + 2;
  const headY = shoulderY - 17;

  // Tossing arm reaches high above head at toss peak (y ~ 22), lowers toward chest during leg drive (y ~ 72)
  const wristX = shoulderX + 24 + tossReach * 16 - kneeDrive * 12;
  const wristY = shoulderY - 8 - tossReach * 48 + kneeDrive * 18;
  const tossElbowX = (shoulderX + wristX) * 0.5 + 3;
  const tossElbowY = (shoulderY + wristY) * 0.5 + 4;

  // Racket arm drops behind shoulder as knees drive upward
  const rElbowX = shoulderX - 22 - kneeDrive * 4;
  const rElbowY = shoulderY + 10 + kneeDrive * 12;
  const rHandX = rElbowX - 8 + kneeDrive * 14;
  const rHandY = rElbowY - 18 - kneeDrive * 16;

  // Legs: visibly deep bend at trophy load -> visibly straight, driving off toes at knee straightening!
  const footY = 192 - kneeDrive * 12;
  const frontKneeX = hipX + 12 + kneeFlex * 24 - kneeDrive * 8;
  const frontKneeY = hipY + 32 - kneeFlex * 4;
  const frontAnkleX = hipX + 14 - kneeDrive * 2;
  const backKneeX = hipX - 10 + kneeFlex * 14 - kneeDrive * 4;
  const backKneeY = hipY + 33 - kneeFlex * 3;
  const backAnkleX = hipX - 18 + kneeDrive * 4;

  const phaseExplanation =
    activePhase === 'tossing_hand'
      ? 'Tossing hand peak: Replay 360 finds the highest visible frame of your tossing wrist (not the ball).'
      : 'Knees start straightening: Replay 360 finds the first visible frame where your knees begin driving upward out of the bend.';

  return (
    <main className="page-container start-page-showcase">
      <section className="start-layout-workspace" aria-labelledby="start-heading">
        <div className="start-hero-header">
          <h1 id="start-heading" className="start-title">
            See your serve, frame by frame.
          </h1>
          <p className="start-lead">
            Record one serve or three in a single video—and see whether your serve starts the same way each time.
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
                title={
                  isCoarsePointer
                    ? 'Open your phone camera to record a serve'
                    : 'Opens your camera on phones (on desktop browsers this opens the file picker)'
                }
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={16} />
                <span>{isCoarsePointer ? 'Record a serve' : 'Record a serve (phone)'}</span>
              </button>
            </div>

            {/* Compact side-view framing diagram — unified wording matching guide & setup */}
            <div
              id="start-framing-diagram"
              className="start-framing-strip"
              aria-label="Side-view filming framing guide"
            >
              <svg
                className="start-framing-svg"
                viewBox="0 0 260 88"
                role="img"
                aria-label="Side camera showing full server from shoes to raised tossing hand with space above"
              >
                <rect
                  x="84"
                  y="6"
                  width="166"
                  height="76"
                  rx="6"
                  fill="rgba(16, 20, 25, 0.92)"
                  stroke="rgba(212, 255, 42, 0.5)"
                  strokeDasharray="4 3"
                  strokeWidth="1.3"
                />
                <line x1="92" y1="74" x2="242" y2="74" stroke="rgba(255,255,255,0.28)" strokeWidth="1.2" />
                <circle cx="164" cy="30" r="5" fill="#e5ecf4" />
                <line x1="164" y1="35" x2="162" y2="52" stroke="#e5ecf4" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="164" y1="39" x2="182" y2="19" stroke="#d4ff2a" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="182" cy="19" r="3.6" fill="#d4ff2a" />
                <polyline
                  points="162,52 173,62 163,73"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points="162,52 157,63 153,73"
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="173" cy="62" r="3.2" fill="#38bdf8" />
                <rect x="10" y="34" width="24" height="16" rx="3" fill="#1b222c" stroke="#cbd5e1" strokeWidth="1.3" />
                <polygon points="34,39 42,35 42,49 34,45" fill="#cbd5e1" />
                <line x1="44" y1="42" x2="82" y2="12" stroke="rgba(212,255,42,0.28)" strokeWidth="1.1" />
                <line x1="44" y1="42" x2="82" y2="76" stroke="rgba(212,255,42,0.28)" strokeWidth="1.1" />
                <text x="10" y="65" fill="#cbd5e1" fontSize="8.5" fontWeight="600" fontFamily="Inter, sans-serif">
                  Side view
                </text>
              </svg>
              <div className="start-framing-copy">
                <strong>Film from the side</strong>
                <span>
                  Move back until your shoes and fully raised tossing hand fit with space above. Drop an MP4, MOV, or WebM clip here.
                </span>
              </div>
            </div>

            <div className="start-session-steps" aria-label="How a practice check works">
              <div className="start-step-pill">
                <span className="start-step-num">1</span>
                <span>Record 1–3 serves from the side</span>
              </div>
              <div className="start-step-pill">
                <span className="start-step-num">2</span>
                <span>Freeze every serve at the same moment</span>
              </div>
              <div className="start-step-pill">
                <span className="start-step-num">3</span>
                <span>Test again on your next 3 serves</span>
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

          {/* Card 2: Verified Zverev Guided Demo (ONLY when ready) OR Clean Interactive Illustration */}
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
              aria-label="Interactive illustration of what you will see after recording"
            >
              <div className="workspace-card-head">
                <span className="section-label" style={{ margin: 0 }}>
                  What will I see after I record?
                </span>
                <span className="badge" id="badge-illustration-disclaimer">
                  Illustration · Not a video analysis
                </span>
              </div>

              {/* Clean, large full-height athlete figure with ZERO cramped text or nested boxes inside */}
              <div className="illustration-stage-clean">
                <svg
                  className="illustration-svg-tall"
                  viewBox="0 0 280 212"
                  role="img"
                  aria-label="Enlarged schematic serve illustration showing tossing hand peak versus upward knee straightening"
                >
                  {/* Court baseline */}
                  <line
                    x1="36"
                    y1="196"
                    x2="244"
                    y2="196"
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  {/* Subtle ground shadow */}
                  <ellipse cx={hipX} cy="196" rx={30 - kneeDrive * 6} ry="4" fill="rgba(0,0,0,0.45)" />

                  {/* Back leg */}
                  <polyline
                    points={`${hipX - 4},${hipY} ${backKneeX},${backKneeY} ${backAnkleX},${footY}`}
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Front leg (highlighted cyan during knee-drive phase) */}
                  <polyline
                    points={`${hipX + 4},${hipY} ${frontKneeX},${frontKneeY} ${frontAnkleX},${footY}`}
                    fill="none"
                    stroke={activePhase === 'knees' ? '#38bdf8' : '#cbd5e1'}
                    strokeWidth={activePhase === 'knees' ? '9' : '7.5'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Upward knee-drive motion arrow when Knees checkpoint is active */}
                  {activePhase === 'knees' && (
                    <g opacity="0.9">
                      <line
                        x1={frontKneeX + 26}
                        y1={frontKneeY + 14}
                        x2={frontKneeX + 26}
                        y2={frontKneeY - 22}
                        stroke="#38bdf8"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <polyline
                        points={`${frontKneeX + 20},${frontKneeY - 14} ${frontKneeX + 26},${frontKneeY - 22} ${frontKneeX + 32},${frontKneeY - 14}`}
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  )}

                  {/* Torso */}
                  <line
                    x1={shoulderX}
                    y1={shoulderY}
                    x2={hipX}
                    y2={hipY}
                    stroke="#e5ecf4"
                    strokeWidth="11"
                    strokeLinecap="round"
                  />

                  {/* Head */}
                  <circle cx={headX} cy={headY} r="11.5" fill="#e5ecf4" />

                  {/* Racket arm + racket head */}
                  <polyline
                    points={`${shoulderX - 4},${shoulderY + 5} ${rElbowX},${rElbowY} ${rHandX},${rHandY}`}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="5.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <ellipse
                    cx={rHandX - 5}
                    cy={rHandY - 16}
                    rx="7.5"
                    ry="13"
                    transform={`rotate(${-18 + kneeDrive * 24} ${rHandX - 5} ${rHandY - 16})`}
                    fill="rgba(255,255,255,0.04)"
                    stroke="#cbd5e1"
                    strokeWidth="2.2"
                  />

                  {/* Tossing arm (highlighted lime during tossing-hand phase) */}
                  <polyline
                    points={`${shoulderX + 4},${shoulderY + 4} ${tossElbowX},${tossElbowY} ${wristX},${wristY}`}
                    fill="none"
                    stroke={activePhase === 'tossing_hand' ? '#d4ff2a' : '#cbd5e1'}
                    strokeWidth={activePhase === 'tossing_hand' ? '7' : '5.5'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Tossing wrist target ring */}
                  {activePhase === 'tossing_hand' && (
                    <circle
                      cx={wristX}
                      cy={wristY}
                      r="14"
                      fill="rgba(212,255,42,0.16)"
                      stroke="#d4ff2a"
                      strokeWidth="2.2"
                    />
                  )}
                  <circle
                    cx={wristX}
                    cy={wristY}
                    r="5"
                    fill={activePhase === 'tossing_hand' ? '#d4ff2a' : '#94a3b8'}
                  />

                  {/* Front knee target ring */}
                  {activePhase === 'knees' && (
                    <circle
                      cx={frontKneeX}
                      cy={frontKneeY}
                      r="14"
                      fill="rgba(56,189,248,0.18)"
                      stroke="#38bdf8"
                      strokeWidth="2.2"
                    />
                  )}
                  <circle
                    cx={frontKneeX}
                    cy={frontKneeY}
                    r="5"
                    fill={activePhase === 'knees' ? '#38bdf8' : '#94a3b8'}
                  />
                </svg>
              </div>

              {/* Instructional checkpoint selectors & scrubber cleanly OUTSIDE the graphic */}
              <div className="illustration-controls">
                <div className="illustration-phase-btns" role="group" aria-label="Select checkpoint illustration">
                  <button
                    id="btn-illustration-toss"
                    type="button"
                    className="btn btn-sm"
                    data-active={activePhase === 'tossing_hand'}
                    onClick={() => setDiagramPct(28)}
                  >
                    Tossing hand peak
                  </button>
                  <button
                    id="btn-illustration-knees"
                    type="button"
                    className="btn btn-sm"
                    data-active={activePhase === 'knees'}
                    onClick={() => setDiagramPct(76)}
                  >
                    Knees start straightening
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
                {phaseExplanation} Slide back and forth to preview both checkpoints—every server has their own timing.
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

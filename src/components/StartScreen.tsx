import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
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
import { getShotDefinitionById } from '../data/shotLibrary';
import type { ShotType } from '../types/forehand';
import type { TennisShotDefinition } from '../types/rally';
import { AllShotsPanel } from './AllShotsPanel';
import { FilmingGuide } from './FilmingGuide';

interface StartScreenProps {
  shotType?: ShotType;
  onChangeShotType?: (next: ShotType) => void;
  hasExistingServeSession?: boolean;
  hasExistingForehandSession?: boolean;
  hasExistingRallySession?: boolean;
  preferredRallyShotId?: string | null;
  onSelectLibraryShot?: (shot: TennisShotDefinition) => void;
  onResumeServeSession?: () => void;
  onResumeForehandSession?: () => void;
  onResumeRallySession?: () => void;
  isLoadingVideo: boolean;
  errorMessage: string | null;
  defaultGuideOpen?: boolean;
  viewingDemo: ViewingDemoClip;
  onSelectFile: (file: File) => void;
  onOpenViewingDemo: () => void;
  onDismissError: () => void;
}

type IllustrationPhase = 'tossing_hand' | 'knees';
type ForehandIllustPhase = 'before' | 'contact' | 'after';

export function StartScreen({
  shotType = 'serve',
  onChangeShotType,
  hasExistingServeSession = false,
  hasExistingForehandSession = false,
  hasExistingRallySession = false,
  preferredRallyShotId = null,
  onSelectLibraryShot,
  onResumeServeSession,
  onResumeForehandSession,
  onResumeRallySession,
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
  const [allShotsOpen, setAllShotsOpen] = useState(false);
  const [diagramPct, setDiagramPct] = useState<number>(38);
  const [fhPhase, setFhPhase] = useState<ForehandIllustPhase>('contact');
  const [rallyPreviewFilter, setRallyPreviewFilter] = useState<'all' | 'forehand'>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const isForehand = shotType === 'forehand';
  const isRally = shotType === 'rally';
  const preferredRallyShot = preferredRallyShotId ? getShotDefinitionById(preferredRallyShotId) : null;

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

  const demoReady = !isForehand && !isRally && isGuidedLessonReady(viewingDemo);
  const lessonQuestion = viewingDemo.lessonQuestion ?? DEMO_CARRYOVER_QUESTION;
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  // Serve interactive instructional diagram geometry (pure illustration — never video analysis or Zverev)
  const activePhase: IllustrationPhase = diagramPct <= 50 ? 'tossing_hand' : 'knees';
  const t = Math.max(0, Math.min(1, diagramPct / 100));
  const tossReach = Math.exp(-(((t - 0.28) / 0.28) ** 2));
  const kneeDrive = Math.max(0, Math.min(1, (t - 0.45) / 0.45));
  const kneeFlex =
    Math.max(0, 1 - kneeDrive) * (0.45 + 0.55 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5));

  const hipX = 148;
  const hipY = 128 + kneeFlex * 18 - kneeDrive * 24;
  const shoulderX = hipX + 2 + kneeDrive * 4;
  const shoulderY = hipY - 46;
  const headX = shoulderX + 2;
  const headY = shoulderY - 17;

  const wristX = shoulderX + 24 + tossReach * 16 - kneeDrive * 12;
  const wristY = shoulderY - 8 - tossReach * 48 + kneeDrive * 18;
  const tossElbowX = (shoulderX + wristX) * 0.5 + 3;
  const tossElbowY = (shoulderY + wristY) * 0.5 + 4;

  const rElbowX = shoulderX - 22 - kneeDrive * 4;
  const rElbowY = shoulderY + 10 + kneeDrive * 12;
  const rHandX = rElbowX - 8 + kneeDrive * 14;
  const rHandY = rElbowY - 18 - kneeDrive * 16;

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

  // Forehand illustration positions (pure schematic showing vertical hip guide + player-marked ball)
  const fhHipX = 126;
  const fhBallX = fhPhase === 'before' ? 216 : fhPhase === 'contact' ? 180 : 232;
  const fhBallY = fhPhase === 'before' ? 128 : fhPhase === 'contact' ? 114 : 78;
  const fhRacketX = fhPhase === 'before' ? 88 : fhPhase === 'contact' ? 174 : 158;
  const fhRacketY = fhPhase === 'before' ? 132 : fhPhase === 'contact' ? 114 : 62;
  const fhCaption =
    fhPhase === 'contact'
      ? 'At your mark: you pick the near-contact frame and optionally tap the ball; Replay 360 adds a vertical hip guide so you can compare two swings.'
      : fhPhase === 'before'
        ? 'Before: step backward frame by frame to inspect your preparation and incoming bounce.'
        : 'After: step forward frame by frame to inspect your swing path through the ball.';

  const handleLibraryPick = (shot: TennisShotDefinition) => {
    setAllShotsOpen(false);
    if (onSelectLibraryShot) {
      onSelectLibraryShot(shot);
      return;
    }
    if (shot.guidedMode === 'serve') {
      onChangeShotType?.('serve');
    } else if (shot.guidedMode === 'forehand') {
      onChangeShotType?.('forehand');
    } else {
      onChangeShotType?.('rally');
    }
  };

  return (
    <main className="page-container start-page-showcase">
      <section className="start-layout-workspace" aria-labelledby="start-heading">
        <div className="start-hero-header">
          <div className="start-hero-top-row">
            <div>
              <h1 id="start-heading" className="start-title">
                See your shots, frame by frame.
              </h1>
              <p id="start-mode-lead" className="start-lead">
                {isRally
                  ? 'Play your video and mark each shot you hit.'
                  : isForehand
                    ? 'Where is the ball when you meet it? Mark the near-contact frame yourself and compare two forehands side by side.'
                    : 'Does your serve start the same way each time? Record one serve or three in a single video.'}
              </p>
            </div>

            {/* Compact three-option shot selector + small All shots link right below */}
            <div className="shot-selector-stack">
              <div
                id="shot-type-selector"
                className="shot-mode-switch"
                role="tablist"
                aria-label="Choose tennis review mode"
              >
                <button
                  id="btn-shot-serve"
                  type="button"
                  role="tab"
                  aria-selected={!isForehand && !isRally}
                  className="shot-mode-btn"
                  data-active={!isForehand && !isRally}
                  onClick={() => onChangeShotType?.('serve')}
                >
                  Serve
                </button>
                <button
                  id="btn-shot-forehand"
                  type="button"
                  role="tab"
                  aria-selected={isForehand}
                  className="shot-mode-btn"
                  data-active={isForehand}
                  onClick={() => onChangeShotType?.('forehand')}
                >
                  Forehand
                </button>
                <button
                  id="btn-shot-rally"
                  type="button"
                  role="tab"
                  aria-selected={isRally}
                  className="shot-mode-btn"
                  data-active={isRally}
                  onClick={() => onChangeShotType?.('rally')}
                >
                  Rally
                </button>
              </div>
              <button
                id="btn-open-all-shots"
                type="button"
                className="all-shots-trigger-link"
                aria-expanded={allShotsOpen}
                onClick={() => setAllShotsOpen((v) => !v)}
              >
                {allShotsOpen ? 'Close all shots' : 'All shots'}
              </button>
            </div>
          </div>
        </div>

        {/* Organized All shots library panel (opens cleanly from selector, closes back to what you were doing) */}
        {allShotsOpen && (
          <AllShotsPanel
            mode="homepage"
            selectedShotId={isRally ? preferredRallyShotId : isForehand ? 'forehand' : 'serve'}
            onSelectShot={handleLibraryPick}
            onClose={() => setAllShotsOpen(false)}
          />
        )}

        {/* Balanced two-column athlete workspace */}
        <div className="workspace-split-grid">
          {/* Card 1: Primary personal upload + recording */}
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
            {isRally && preferredRallyShot && (
              <div id="rally-ready-shot-chip" className="rally-ready-chip">
                <span className="badge badge-lime">Ready to mark: {preferredRallyShot.label}</span>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Open a recording to tag and replay it inside your rally.
                </span>
              </div>
            )}

            <div className="start-primary-actions">
              <button
                id="btn-choose-video"
                type="button"
                className="btn btn-primary btn-lg"
                disabled={isLoadingVideo}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={17} />
                <span>
                  {isLoadingVideo
                    ? 'Opening video...'
                    : isRally
                      ? 'Open a rally video'
                      : isForehand
                        ? 'Analyze my forehand'
                        : 'Analyze my serve'}
                </span>
              </button>

              <button
                id="btn-record-video"
                type="button"
                className="btn btn-lg start-record-btn"
                disabled={isLoadingVideo}
                title={
                  isCoarsePointer
                    ? `Open your phone camera to record a ${isRally ? 'rally' : isForehand ? 'forehand' : 'serve'}`
                    : 'Opens your camera on phones (on desktop browsers this opens the file picker)'
                }
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={16} />
                <span>
                  {isRally
                    ? isCoarsePointer
                      ? 'Record a rally'
                      : 'Record a rally (phone)'
                    : isForehand
                      ? isCoarsePointer
                        ? 'Record a forehand'
                        : 'Record a forehand (phone)'
                      : isCoarsePointer
                        ? 'Record a serve'
                        : 'Record a serve (phone)'}
                </span>
              </button>
            </div>

            {!isForehand && !isRally && hasExistingServeSession && onResumeServeSession && (
              <button
                id="btn-resume-serve-session"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                style={{ alignSelf: 'flex-start' }}
                onClick={onResumeServeSession}
              >
                <span>Resume my current serve session</span>
                <ArrowRight size={13} />
              </button>
            )}

            {isForehand && hasExistingForehandSession && onResumeForehandSession && (
              <button
                id="btn-resume-forehand-session"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                style={{ alignSelf: 'flex-start' }}
                onClick={onResumeForehandSession}
              >
                <span>Resume my current forehand review</span>
                <ArrowRight size={13} />
              </button>
            )}

            {isRally && hasExistingRallySession && onResumeRallySession && (
              <button
                id="btn-resume-rally-session"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                style={{ alignSelf: 'flex-start' }}
                onClick={onResumeRallySession}
              >
                <span>Resume my current rally</span>
                <ArrowRight size={13} />
              </button>
            )}

            {/* Compact framing diagram tailored strictly to active mode */}
            <div
              id="start-framing-diagram"
              className="start-framing-strip"
              aria-label="Filming framing guide"
            >
              {isRally ? (
                <svg
                  className="start-framing-svg"
                  viewBox="0 0 260 88"
                  role="img"
                  aria-label="Court view from behind the baseline or side showing a full rally timeline"
                >
                  <rect
                    x="14"
                    y="8"
                    width="232"
                    height="72"
                    rx="6"
                    fill="rgba(16, 20, 25, 0.92)"
                    stroke="rgba(212, 255, 42, 0.45)"
                    strokeWidth="1.2"
                  />
                  {/* Simple schematic court lines */}
                  <polygon
                    points="64,64 196,64 176,20 84,20"
                    fill="none"
                    stroke="rgba(255,255,255,0.24)"
                    strokeWidth="1.3"
                  />
                  <line x1="74" y1="42" x2="186" y2="42" stroke="rgba(255,255,255,0.34)" strokeDasharray="3 2" strokeWidth="1.2" />
                  {/* Player at baseline + marked rally points */}
                  <circle cx="130" cy="58" r="5" fill="#d4ff2a" />
                  <circle cx="98" cy="48" r="3" fill="#38bdf8" />
                  <circle cx="158" cy="52" r="3" fill="#d4ff2a" />
                  <circle cx="134" cy="34" r="3" fill="#e5ecf4" />
                  <text x="24" y="24" fill="#cbd5e1" fontSize="8.5" fontWeight="600" fontFamily="Inter, sans-serif">
                    Baseline or side
                  </text>
                </svg>
              ) : isForehand ? (
                <svg
                  className="start-framing-svg"
                  viewBox="0 0 260 88"
                  role="img"
                  aria-label="Side camera showing player, full forehand swing, bounce, and room around contact"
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
                  {/* Vertical hip reference line */}
                  <line x1="150" y1="16" x2="150" y2="74" stroke="rgba(56,189,248,0.65)" strokeDasharray="3 3" strokeWidth="1.3" />
                  {/* Side-view hitter */}
                  <circle cx="150" cy="30" r="5" fill="#e5ecf4" />
                  <line x1="150" y1="35" x2="150" y2="54" stroke="#e5ecf4" strokeWidth="2.6" strokeLinecap="round" />
                  <line x1="150" y1="40" x2="174" y2="44" stroke="#e5ecf4" strokeWidth="2.3" strokeLinecap="round" />
                  <ellipse cx="183" cy="44" rx="7" ry="4.5" fill="none" stroke="#cbd5e1" strokeWidth="1.6" />
                  <polyline points="150,54 159,64 157,74" fill="none" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" />
                  <polyline points="150,54 142,64 139,74" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
                  {/* Visible tennis ball near contact */}
                  <circle cx="188" cy="43" r="4" fill="#d4ff2a" />
                  <path d="M 232 62 Q 214 76 192 46" fill="none" stroke="rgba(212,255,42,0.45)" strokeDasharray="2.5 2.5" strokeWidth="1.2" />
                  {/* Camera icon */}
                  <rect x="10" y="34" width="24" height="16" rx="3" fill="#1b222c" stroke="#cbd5e1" strokeWidth="1.3" />
                  <polygon points="34,39 42,35 42,49 34,45" fill="#cbd5e1" />
                  <line x1="44" y1="42" x2="82" y2="12" stroke="rgba(212,255,42,0.28)" strokeWidth="1.1" />
                  <line x1="44" y1="42" x2="82" y2="76" stroke="rgba(212,255,42,0.28)" strokeWidth="1.1" />
                  <text x="10" y="65" fill="#cbd5e1" fontSize="8.5" fontWeight="600" fontFamily="Inter, sans-serif">
                    Side view
                  </text>
                </svg>
              ) : (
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
              )}
              <div className="start-framing-copy">
                <strong>
                  {isRally
                    ? 'Any clear court angle'
                    : isForehand
                      ? 'Steady side view'
                      : 'Film from the side'}
                </strong>
                <span>
                  {isRally
                    ? 'Film a point or rally from behind the baseline or the side. Play it back and mark every shot you want to review.'
                    : isForehand
                      ? 'Include your full body, racket swing, bounce if possible, and room in front of your body so the ball is visible near contact.'
                      : 'Move back until your shoes and fully raised tossing hand fit with space above. Drop an MP4, MOV, or WebM clip here.'}
                </span>
              </div>
            </div>

            <div className="start-session-steps" aria-label="How a practice check works">
              {isRally ? (
                <>
                  <div className="start-step-pill">
                    <span className="start-step-num">1</span>
                    <span>Open a rally or point recording</span>
                  </div>
                  <div className="start-step-pill">
                    <span className="start-step-num">2</span>
                    <span>Tap Mark shot as you swing</span>
                  </div>
                  <div className="start-step-pill">
                    <span className="start-step-num">3</span>
                    <span>Filter and replay just the shots you want</span>
                  </div>
                </>
              ) : isForehand ? (
                <>
                  <div className="start-step-pill">
                    <span className="start-step-num">1</span>
                    <span>Open 1 recording (or separate clips)</span>
                  </div>
                  <div className="start-step-pill">
                    <span className="start-step-num">2</span>
                    <span>Mark your reference frame near contact</span>
                  </div>
                  <div className="start-step-pill">
                    <span className="start-step-num">3</span>
                    <span>Hold to compare up to 3 next swings</span>
                  </div>
                </>
              ) : (
                <>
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
                </>
              )}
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

          {/* Card 2: Verified Zverev Guided Demo (Serve only when ready) OR Interactive Mode Illustration */}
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
          ) : isRally ? (
            <section
              id="interactive-how-it-works"
              className="workspace-card workspace-illustration-card"
              aria-label="Schematic rally review preview"
            >
              <div className="workspace-card-head">
                <span className="section-label" style={{ margin: 0 }}>
                  What will I see after I record?
                </span>
                <span className="badge" id="badge-illustration-disclaimer">
                  Illustration · Not a video analysis
                </span>
              </div>

              <div className="rally-illustration-stage">
                <div className="rally-illus-timeline">
                  <div className="rally-illus-track">
                    <span className="rally-illus-dot" style={{ left: '12%' }} data-dim={rallyPreviewFilter === 'forehand'} />
                    <span className="rally-illus-dot rally-illus-dot-fh" style={{ left: '30%' }} />
                    <span className="rally-illus-dot" style={{ left: '52%' }} data-dim={rallyPreviewFilter === 'forehand'} />
                    <span className="rally-illus-dot rally-illus-dot-fh" style={{ left: '71%' }} />
                    <span className="rally-illus-dot" style={{ left: '88%' }} data-dim={rallyPreviewFilter === 'forehand'} />
                  </div>
                </div>
                <div className="rally-illus-rows">
                  {(
                    [
                      { t: '0:02', label: 'Serve', isFh: false },
                      { t: '0:05', label: 'Forehand', isFh: true },
                      { t: '0:08', label: 'Backhand', isFh: false },
                      { t: '0:11', label: 'Forehand', isFh: true },
                      { t: '0:14', label: 'Volley', isFh: false },
                    ] as const
                  )
                    .filter((r) => rallyPreviewFilter === 'all' || r.isFh)
                    .map((row) => (
                      <div key={row.t} className="rally-illus-row" data-highlight={row.isFh}>
                        <span className="mono">{row.t}</span>
                        <span>{row.label}</span>
                      </div>
                    ))}
                </div>
              </div>

              <div className="illustration-controls">
                <div className="illustration-phase-btns" role="group" aria-label="Preview rally filter">
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-active={rallyPreviewFilter === 'all'}
                    onClick={() => setRallyPreviewFilter('all')}
                  >
                    All 5 (example)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-active={rallyPreviewFilter === 'forehand'}
                    onClick={() => setRallyPreviewFilter('forehand')}
                  >
                    Forehand 2
                  </button>
                </div>
              </div>

              <p id="illustration-caption" className="illustration-caption">
                Mark each shot as you watch your point, then filter to replay just your forehands, backhands, or volleys in order.
              </p>
            </section>
          ) : isForehand ? (
            <section
              id="interactive-how-it-works"
              className="workspace-card workspace-illustration-card"
              aria-label="Interactive forehand illustration"
            >
              <div className="workspace-card-head">
                <span className="section-label" style={{ margin: 0 }}>
                  What will I see after I record?
                </span>
                <span className="badge" id="badge-illustration-disclaimer">
                  Illustration · Not a video analysis
                </span>
              </div>

              <div className="illustration-stage-clean">
                <svg
                  className="illustration-svg-tall"
                  viewBox="0 0 280 212"
                  role="img"
                  aria-label="Schematic forehand illustration showing vertical hip guide and player-marked ball point"
                >
                  <line x1="36" y1="196" x2="244" y2="196" stroke="rgba(255,255,255,0.22)" strokeWidth="2" strokeLinecap="round" />
                  <ellipse cx={fhHipX} cy="196" rx="34" ry="4" fill="rgba(0,0,0,0.45)" />
                  {/* Subtle cyan vertical hip-midpoint guide */}
                  <line
                    x1={fhHipX}
                    y1="26"
                    x2={fhHipX}
                    y2="196"
                    stroke="#38bdf8"
                    strokeDasharray="5 4"
                    strokeWidth="2"
                    opacity="0.82"
                  />
                  {/* Legs */}
                  <polyline points={`${fhHipX - 4},134 ${fhHipX - 18},164 ${fhHipX - 24},194`} fill="none" stroke="#64748b" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
                  <polyline points={`${fhHipX + 4},134 ${fhHipX + 20},164 ${fhHipX + 22},194`} fill="none" stroke="#cbd5e1" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
                  {/* Torso & head */}
                  <line x1={fhHipX + 4} y1="86" x2={fhHipX} y2="134" stroke="#e5ecf4" strokeWidth="11" strokeLinecap="round" />
                  <circle cx={fhHipX + 6} cy="69" r="11.5" fill="#e5ecf4" />
                  {/* Hitting arm + racket */}
                  <polyline
                    points={`${fhHipX + 6},94 ${(fhHipX + fhRacketX) / 2},${(94 + fhRacketY) / 2 + 8} ${fhRacketX},${fhRacketY}`}
                    fill="none"
                    stroke="#e5ecf4"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <ellipse
                    cx={fhRacketX + 9}
                    cy={fhRacketY}
                    rx="10"
                    ry="15"
                    fill="rgba(255,255,255,0.05)"
                    stroke="#cbd5e1"
                    strokeWidth="2.4"
                  />
                  {/* Player-marked ball target */}
                  {fhPhase === 'contact' && (
                    <circle
                      cx={fhBallX}
                      cy={fhBallY}
                      r="14"
                      fill="rgba(212,255,42,0.16)"
                      stroke="#d4ff2a"
                      strokeWidth="2.2"
                    />
                  )}
                  <circle cx={fhBallX} cy={fhBallY} r="6.5" fill="#d4ff2a" />
                </svg>
              </div>

              <div className="illustration-controls">
                <div className="illustration-phase-btns" role="group" aria-label="Select forehand illustration phase">
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-active={fhPhase === 'before'}
                    onClick={() => setFhPhase('before')}
                  >
                    Before
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-active={fhPhase === 'contact'}
                    onClick={() => setFhPhase('contact')}
                  >
                    At your mark
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-active={fhPhase === 'after'}
                    onClick={() => setFhPhase('after')}
                  >
                    After
                  </button>
                </div>
              </div>

              <p id="illustration-caption" className="illustration-caption">
                {fhCaption}
              </p>
            </section>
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

              <div className="illustration-stage-clean">
                <svg
                  className="illustration-svg-tall"
                  viewBox="0 0 280 212"
                  role="img"
                  aria-label="Enlarged schematic serve illustration showing tossing hand peak versus upward knee straightening"
                >
                  <line x1="36" y1="196" x2="244" y2="196" stroke="rgba(255,255,255,0.22)" strokeWidth="2" strokeLinecap="round" />
                  <ellipse cx={hipX} cy="196" rx={30 - kneeDrive * 6} ry="4" fill="rgba(0,0,0,0.45)" />
                  <polyline
                    points={`${hipX - 4},${hipY} ${backKneeX},${backKneeY} ${backAnkleX},${footY}`}
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={`${hipX + 4},${hipY} ${frontKneeX},${frontKneeY} ${frontAnkleX},${footY}`}
                    fill="none"
                    stroke={activePhase === 'knees' ? '#38bdf8' : '#cbd5e1'}
                    strokeWidth={activePhase === 'knees' ? '9' : '7.5'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {activePhase === 'knees' && (
                    <g opacity="0.9">
                      <line x1={frontKneeX + 26} y1={frontKneeY + 14} x2={frontKneeX + 26} y2={frontKneeY - 22} stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" />
                      <polyline points={`${frontKneeX + 20},${frontKneeY - 14} ${frontKneeX + 26},${frontKneeY - 22} ${frontKneeX + 32},${frontKneeY - 14}`} fill="none" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                  )}
                  <line x1={shoulderX} y1={shoulderY} x2={hipX} y2={hipY} stroke="#e5ecf4" strokeWidth="11" strokeLinecap="round" />
                  <circle cx={headX} cy={headY} r="11.5" fill="#e5ecf4" />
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
                  <polyline
                    points={`${shoulderX + 4},${shoulderY + 4} ${tossElbowX},${tossElbowY} ${wristX},${wristY}`}
                    fill="none"
                    stroke={activePhase === 'tossing_hand' ? '#d4ff2a' : '#cbd5e1'}
                    strokeWidth={activePhase === 'tossing_hand' ? '7' : '5.5'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {activePhase === 'tossing_hand' && (
                    <circle cx={wristX} cy={wristY} r="14" fill="rgba(212,255,42,0.16)" stroke="#d4ff2a" strokeWidth="2.2" />
                  )}
                  <circle cx={wristX} cy={wristY} r="5" fill={activePhase === 'tossing_hand' ? '#d4ff2a' : '#94a3b8'} />
                  {activePhase === 'knees' && (
                    <circle cx={frontKneeX} cy={frontKneeY} r="14" fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth="2.2" />
                  )}
                  <circle cx={frontKneeX} cy={frontKneeY} r="5" fill={activePhase === 'knees' ? '#38bdf8' : '#94a3b8'} />
                </svg>
              </div>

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

        {/* Zverev lesson belongs strictly in Serve mode, never Forehand */}
        {!isForehand && !isRally && !demoReady && (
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
              <span className="collapsible-trigger-hint">
                {isRally
                  ? 'Behind baseline or side · full court view · steady phone'
                  : isForehand
                    ? 'Side view · full swing & ball visible · 60 fps ideal'
                    : 'Side view · full body · 60 fps ideal'}
              </span>
            </span>
            {guideOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {guideOpen && (
            <div id="filming-guide-panel" className="collapsible-body">
              {isRally ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
                  <p style={{ margin: 0 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>1. Keep yourself in view:</strong>{' '}
                    Mount your phone on the back fence behind the baseline or to the side so you can
                    clearly see each time you swing.
                  </p>
                  <p style={{ margin: 0 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>2. One continuous clip:</strong>{' '}
                    Record a full point or rally without stopping—you can mark every shot you hit
                    and replay just the ones you care about.
                  </p>
                </div>
              ) : isForehand ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
                  <p style={{ margin: 0 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>1. Steady side view:</strong>{' '}
                    Prop your phone on a tripod or fence to the side so your full body, racket swing,
                    and bounce fit without panning.
                  </p>
                  <p style={{ margin: 0 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>2. Space in front of your body:</strong>{' '}
                    Leave extra room in the direction you hit so the ball stays clearly visible near contact.
                  </p>
                  <p style={{ margin: 0 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>3. Same angle for A vs B:</strong>{' '}
                    Keep the phone in the same spot when filming a second swing to compare ball-to-hip spacing fairly.
                  </p>
                </div>
              ) : (
                <FilmingGuide />
              )}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

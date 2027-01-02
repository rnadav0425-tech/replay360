import { Columns2, Film, Layers, PlayCircle, ShieldCheck, Trash2 } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { AppScreen } from '../types/analysis';
import type { ShotType } from '../types/forehand';

interface TopNavProps {
  currentScreen: AppScreen;
  shotType?: ShotType;
  hasVideo: boolean;
  hasAnalysis: boolean;
  hasComparison?: boolean;
  hasConsistency?: boolean;
  hasForehandA?: boolean;
  hasForehandB?: boolean;
  hasRally?: boolean;
  hasActiveSession?: boolean;
  onNavigate: (screen: AppScreen) => void;
  onSelectShotType?: (shot: ShotType) => void;
  onClearSession?: () => void;
}

export function TopNav({
  currentScreen,
  shotType = 'serve',
  hasVideo,
  hasAnalysis,
  hasComparison = false,
  hasConsistency = false,
  hasForehandA = false,
  hasForehandB = false,
  hasRally = false,
  hasActiveSession = false,
  onNavigate,
  onSelectShotType,
  onClearSession,
}: TopNavProps) {
  const isForehandView =
    currentScreen === 'forehand_review' ||
    currentScreen === 'forehand_compare' ||
    (currentScreen === 'start' && shotType === 'forehand');
  const isRallyView =
    currentScreen === 'rally_review' || (currentScreen === 'start' && shotType === 'rally');
  const isServeView = !isForehandView && !isRallyView;

  return (
    <header className="top-nav">
      <div className="top-nav-left">
        <button
          id="nav-brand-home"
          type="button"
          className="brand-button"
          onClick={() => onNavigate('start')}
          aria-label="Replay 360 home"
        >
          <BrandLogo size={28} />
        </button>

        <nav className="nav-tabs" aria-label="Primary workspaces">
          {(hasVideo || hasForehandA || hasRally || hasActiveSession || currentScreen !== 'start') && (
            <button
              id="nav-tab-start"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'start'}
              onClick={() => onNavigate('start')}
            >
              <Film size={14} />
              <span>{isServeView ? 'New Serve' : 'Shots'}</span>
            </button>
          )}

          {isServeView && hasVideo && (
            <button
              id="nav-tab-setup"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'setup'}
              onClick={() => onNavigate('setup')}
            >
              <span>Trim</span>
            </button>
          )}

          {isServeView && hasAnalysis && (
            <button
              id="nav-tab-review"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'review'}
              onClick={() => onNavigate('review')}
            >
              <PlayCircle size={14} />
              <span>Review</span>
              <span className="nav-tab-dot" aria-hidden="true" />
            </button>
          )}

          {isServeView && hasConsistency && (
            <button
              id="nav-tab-consistency"
              type="button"
              className="nav-tab"
              data-active={
                currentScreen === 'consistency' || currentScreen === 'consistency_setup'
              }
              onClick={() => onNavigate('consistency')}
            >
              <Layers size={14} />
              <span>Consistency</span>
            </button>
          )}

          {isServeView && hasComparison && (
            <button
              id="nav-tab-compare"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'compare' || currentScreen === 'compare_setup'}
              onClick={() => onNavigate('compare')}
            >
              <Columns2 size={14} />
              <span>Compare</span>
            </button>
          )}

          {isForehandView && hasForehandA && (
            <button
              id="nav-tab-forehand-review"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'forehand_review'}
              onClick={() => onNavigate('forehand_review')}
            >
              <PlayCircle size={14} />
              <span>Forehand</span>
              <span className="nav-tab-dot" aria-hidden="true" />
            </button>
          )}

          {isForehandView && hasForehandA && hasForehandB && (
            <button
              id="nav-tab-forehand-compare"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'forehand_compare'}
              onClick={() => onNavigate('forehand_compare')}
            >
              <Columns2 size={14} />
              <span>Compare</span>
            </button>
          )}

          {isRallyView && hasRally && (
            <button
              id="nav-tab-rally-review"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'rally_review'}
              onClick={() => onNavigate('rally_review')}
            >
              <PlayCircle size={14} />
              <span>Rally</span>
              <span className="nav-tab-dot" aria-hidden="true" />
            </button>
          )}

          {!isServeView && (hasAnalysis || hasConsistency) && onSelectShotType && (
            <button
              id="nav-tab-return-serve"
              type="button"
              className="nav-tab"
              onClick={() => {
                onSelectShotType('serve');
                onNavigate(hasConsistency ? 'consistency' : 'review');
              }}
            >
              <span>Serve set</span>
            </button>
          )}

          <button
            id="nav-tab-method"
            type="button"
            className="nav-tab"
            data-active={currentScreen === 'method'}
            onClick={() => onNavigate('method')}
          >
            <span>Privacy</span>
          </button>
        </nav>
      </div>

      <div className="top-nav-right">
        {hasActiveSession && onClearSession && (
          <button
            id="btn-clear-session"
            type="button"
            className="btn btn-sm"
            onClick={onClearSession}
            title="Clear all temporary videos and analyses from this session"
          >
            <Trash2 size={13} />
            <span>Clear session</span>
          </button>
        )}
        <div
          className="privacy-indicator"
          title="Video processing stays on your device. Zero video uploads."
        >
          <ShieldCheck size={14} />
          <span>On-Device</span>
        </div>
      </div>
    </header>
  );
}

import { Columns2, Film, Layers, PlayCircle, ShieldCheck, Trash2 } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { AppScreen } from '../types/analysis';

interface TopNavProps {
  currentScreen: AppScreen;
  hasVideo: boolean;
  hasAnalysis: boolean;
  hasComparison?: boolean;
  hasConsistency?: boolean;
  hasActiveSession?: boolean;
  onNavigate: (screen: AppScreen) => void;
  onClearSession?: () => void;
}

export function TopNav({
  currentScreen,
  hasVideo,
  hasAnalysis,
  hasComparison = false,
  hasConsistency = false,
  hasActiveSession = false,
  onNavigate,
  onClearSession,
}: TopNavProps) {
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
          {(hasVideo || hasActiveSession || currentScreen !== 'start') && (
            <button
              id="nav-tab-start"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'start'}
              onClick={() => onNavigate('start')}
            >
              <Film size={14} />
              <span>New Serve</span>
            </button>
          )}

          {hasVideo && (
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

          {hasAnalysis && (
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

          {hasConsistency && (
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

          {hasComparison && (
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

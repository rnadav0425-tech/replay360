import { BookOpen, Film, PlayCircle, ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { AppScreen } from '../types/analysis';

interface TopNavProps {
  currentScreen: AppScreen;
  hasVideo: boolean;
  hasAnalysis: boolean;
  onNavigate: (screen: AppScreen) => void;
}

export function TopNav({
  currentScreen,
  hasVideo,
  hasAnalysis,
  onNavigate,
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
          <button
            id="nav-tab-start"
            type="button"
            className="nav-tab"
            data-active={currentScreen === 'start'}
            onClick={() => onNavigate('start')}
          >
            <Film size={14} />
            <span>Upload</span>
          </button>

          {hasVideo && (
            <button
              id="nav-tab-setup"
              type="button"
              className="nav-tab"
              data-active={currentScreen === 'setup'}
              onClick={() => onNavigate('setup')}
            >
              <span>Trim &amp; Setup</span>
            </button>
          )}

          <button
            id="nav-tab-review"
            type="button"
            className="nav-tab"
            data-active={currentScreen === 'review'}
            disabled={!hasAnalysis}
            onClick={() => onNavigate('review')}
            title={hasAnalysis ? 'Open serve review workspace' : 'Analyze a serve video first'}
          >
            <PlayCircle size={14} />
            <span>Review Lab</span>
            {hasAnalysis && <span className="nav-tab-dot" aria-hidden="true" />}
          </button>

          <button
            id="nav-tab-method"
            type="button"
            className="nav-tab"
            data-active={currentScreen === 'method'}
            onClick={() => onNavigate('method')}
          >
            <BookOpen size={14} />
            <span>Method &amp; Privacy</span>
          </button>
        </nav>
      </div>

      <div className="top-nav-right">
        <div
          className="privacy-indicator"
          title="Video decoding and pose inference run locally in your browser. Zero video uploads."
        >
          <ShieldCheck size={14} />
          <span>On-Device · No Upload</span>
        </div>
      </div>
    </header>
  );
}

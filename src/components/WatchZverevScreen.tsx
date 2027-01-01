import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  Info,
  Lock,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  buildYouTubeEmbedUrl,
  buildYouTubeWatchUrl,
  type ViewingDemoClip,
  type ViewingDemoPrompt,
} from '../analysis/viewingDemoConfig';

interface WatchZverevScreenProps {
  clip: ViewingDemoClip;
  /** Optional override for QA/testing the unavailable-video fallback cleanly */
  simulateUnavailable?: boolean;
  onSelectOwnFile: (file: File) => void;
  onBackHome: () => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function WatchZverevScreen({
  clip,
  simulateUnavailable = false,
  onSelectOwnFile,
  onBackHome,
}: WatchZverevScreenProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const ownFileInputRef = useRef<HTMLInputElement | null>(null);

  const queryUnavailable =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('simulateDemoUnavailable') === '1';

  const [embedUnavailable, setEmbedUnavailable] = useState<boolean>(
    simulateUnavailable || queryUnavailable,
  );
  const [embedNonce, setEmbedNonce] = useState<number>(0);
  const [activePromptId, setActivePromptId] = useState<string | null>(null);
  const [externalTargetSec, setExternalTargetSec] = useState<number | null>(
    clip.verifiedSegment?.startSec ?? null,
  );

  const origin =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : undefined;

  // Keep iframe src stable across replay/prompt clicks so postMessage commands don't race a full reload
  const embedUrl = buildYouTubeEmbedUrl(clip, {
    startSec: clip.verifiedSegment?.startSec ?? null,
    endSec: clip.verifiedSegment?.endSec ?? null,
    autoplay: false,
    origin,
  });

  const externalWatchUrl = buildYouTubeWatchUrl(clip, externalTargetSec);

  const sendYouTubeCommand = (func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return false;
    try {
      win.postMessage(
        JSON.stringify({
          event: 'command',
          func,
          args,
        }),
        'https://www.youtube-nocookie.com',
      );
      return true;
    } catch {
      return false;
    }
  };

  const handleReplay = () => {
    const startSec = clip.verifiedSegment?.startSec ?? 0;
    setActivePromptId(null);
    setExternalTargetSec(startSec);
    if (embedUnavailable) {
      setEmbedUnavailable(false);
      setEmbedNonce((n) => n + 1);
      return;
    }
    const sent = sendYouTubeCommand('seekTo', [startSec, true]);
    if (sent) {
      sendYouTubeCommand('playVideo');
    } else {
      setEmbedNonce((n) => n + 1);
    }
  };

  const handleSelectPrompt = (prompt: ViewingDemoPrompt) => {
    setActivePromptId(prompt.id);
    setExternalTargetSec(prompt.timestampSec);
    if (embedUnavailable) {
      setEmbedUnavailable(false);
      setEmbedNonce((n) => n + 1);
      return;
    }
    const sent = sendYouTubeCommand('seekTo', [prompt.timestampSec, true]);
    if (sent) {
      sendYouTubeCommand('playVideo');
    } else {
      setEmbedNonce((n) => n + 1);
    }
  };

  const handleOwnFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectOwnFile(file);
    }
    e.target.value = '';
  };

  const activePrompt =
    clip.verifiedSegment?.prompts.find((p) => p.id === activePromptId) ?? null;

  return (
    <main className="watch-demo-page">
      <div className="watch-demo-topbar">
        <button
          id="btn-watch-demo-back"
          type="button"
          className="btn btn-sm"
          onClick={onBackHome}
        >
          <ArrowLeft size={14} />
          <span>Home</span>
        </button>

        <div className="watch-demo-badges">
          {clip.isSlowMotion && <span className="badge badge-warn">Slow motion</span>}
          <span className="badge">Viewing only · via YouTube</span>
        </div>

        <button
          id="btn-demo-analyze-own"
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => ownFileInputRef.current?.click()}
        >
          <Upload size={14} />
          <span>Analyze my serve</span>
        </button>
        <input
          ref={ownFileInputRef}
          id="input-demo-own-video"
          type="file"
          accept="video/*,.mp4,.mov,.webm,.m4v"
          style={{ display: 'none' }}
          onChange={handleOwnFileChange}
        />
      </div>

      <div className="watch-demo-layout">
        {/* Dominant single player column */}
        <section className="watch-demo-stage" aria-label={`${clip.playerName} serve player`}>
          <div className="watch-demo-player-frame">
            {embedUnavailable ? (
              <div id="watch-demo-fallback-card" className="watch-demo-fallback" role="alert">
                <AlertCircle size={26} style={{ color: 'var(--status-warn)' }} />
                <h2 className="watch-demo-fallback-title">
                  Embedded YouTube player couldn’t load here
                </h2>
                <p className="watch-demo-fallback-desc">
                  Your browser, network, or YouTube blocked embedded playback in this frame. You can
                  open the verified source directly on YouTube, or upload your own serve for local
                  on-device analysis.
                </p>
                <div className="watch-demo-fallback-actions">
                  <a
                    id="link-fallback-watch-youtube"
                    href={externalWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary"
                  >
                    <ExternalLink size={15} />
                    <span>Watch on YouTube</span>
                  </a>
                  <button
                    id="btn-retry-demo-embed"
                    type="button"
                    className="btn"
                    onClick={() => {
                      setEmbedUnavailable(false);
                      setEmbedNonce((n) => n + 1);
                    }}
                  >
                    <RotateCcw size={14} />
                    <span>Try player again</span>
                  </button>
                </div>
              </div>
            ) : (
              <iframe
                key={`${clip.youtubeVideoId}-${embedNonce}`}
                ref={iframeRef}
                id="zverev-youtube-iframe"
                className="watch-demo-iframe"
                src={embedUrl}
                title={clip.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
                onError={() => setEmbedUnavailable(true)}
              />
            )}
          </div>

          <div className="watch-demo-controls-bar">
            <div className="watch-demo-controls-left">
              <button
                id="btn-demo-replay"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                onClick={handleReplay}
              >
                <RotateCcw size={13} />
                <span>
                  {clip.verifiedSegment ? 'Replay first serve' : 'Replay from start'}
                </span>
              </button>

              <a
                id="link-watch-on-youtube"
                href={externalWatchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                <ExternalLink size={13} />
                <span>Watch on YouTube</span>
              </a>
            </div>

            {!embedUnavailable && (
              <button
                id="btn-demo-report-unavailable"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setEmbedUnavailable(true)}
              >
                Video not playing?
              </button>
            )}
          </div>

          <div className="watch-demo-credit-bar">
            <span>
              <strong>Source:</strong>{' '}
              <a
                href={clip.creatorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="watch-demo-credit-link"
              >
                {clip.creatorName}
              </a>{' '}
              — {clip.title} · Plays via official YouTube player · Not an endorsement.
            </span>
          </div>
        </section>

        {/* Concise side / below guide column */}
        <aside className="watch-demo-aside" aria-label="Serve viewing notes">
          <section className="finding-card">
            <div className="finding-card-top">
              <span className="section-label" style={{ margin: 0 }}>
                {clip.eventLabel}
              </span>
              <span className="badge">Viewing demo</span>
            </div>

            <h1 className="finding-headline">{clip.playerName} — 1st Serve</h1>
            <p className="finding-sub">
              Watch the serve uninterrupted first. Because this footage is recorded in{' '}
              <strong>slow motion</strong> and streams through YouTube, Replay 360 does not run pose
              tracking on it or treat the playback clock as real-time serve timing.
            </p>

            {/* Verified clickable moment prompts OR honest unverified-timestamp notice */}
            {clip.verifiedSegment ? (
              <div className="watch-demo-prompts">
                <div className="section-label">Jump to what’s visible in this serve</div>
                <div className="watch-demo-prompt-list">
                  {clip.verifiedSegment.prompts.map((prompt) => (
                    <button
                      key={prompt.id}
                      id={`btn-demo-prompt-${prompt.id}`}
                      type="button"
                      className="btn btn-sm watch-demo-prompt-btn"
                      data-active={activePromptId === prompt.id}
                      onClick={() => handleSelectPrompt(prompt)}
                    >
                      <Play size={12} />
                      <span>{prompt.label}</span>
                      <span className="mono watch-demo-prompt-time">
                        {formatClock(prompt.timestampSec)}
                      </span>
                    </button>
                  ))}
                </div>
                {activePrompt && (
                  <p id="watch-demo-prompt-explanation" className="watch-demo-prompt-copy">
                    {activePrompt.explanation}
                  </p>
                )}
              </div>
            ) : (
              <div id="watch-demo-unverified-notice" className="alert-box alert-box-info">
                <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <strong style={{ display: 'block', marginBottom: 3 }}>
                    Exact first-serve timestamps not locked in yet
                  </strong>
                  <span>
                    {clip.unverifiedReason} Watch the first-serve delivery for two visual cues: how
                    high his tossing hand reaches and how his knees load and straighten—remembering
                    that every server has their own rhythm and slow motion stretches the clock.
                  </span>
                </div>
              </div>
            )}

            <div className="watch-demo-privacy-box">
              <Lock size={14} style={{ color: 'var(--status-ok)', flexShrink: 0, marginTop: 1 }} />
              <span>
                This clip streams through YouTube only because you tapped Watch. When you choose
                your own serve, your recording stays completely separate and is analyzed privately
                on your device.
              </span>
            </div>

            <button
              id="btn-demo-analyze-own-cta"
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => ownFileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>Analyze my serve</span>
            </button>
          </section>
        </aside>
      </div>
    </main>
  );
}

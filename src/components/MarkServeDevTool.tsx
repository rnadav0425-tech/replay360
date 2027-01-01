import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Eye,
  Flag,
  Play,
  RotateCcw,
} from 'lucide-react';
import type {
  VerifiedViewingSegment,
  ViewingDemoClip,
  ViewingDemoPrompt,
} from '../analysis/viewingDemoConfig';
import {
  createOfficialYouTubePlayer,
  describeYouTubeErrorCode,
  YT_PLAYER_STATE,
  type YouTubePlayerFactory,
  type YTPlayerInstance,
} from '../video/youtubeIframeApi';

interface MarkServeDevToolProps {
  clip: ViewingDemoClip;
  playerFactory?: YouTubePlayerFactory;
  onApplyForPreview: (segment: VerifiedViewingSegment) => void;
  onExit: () => void;
}

function formatSec(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

export function MarkServeDevTool({
  clip,
  playerFactory,
  onApplyForPreview,
  onExit,
}: MarkServeDevToolProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const previewEndRef = useRef<number | null>(null);

  const [ready, setReady] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const [startSec, setStartSec] = useState<number | null>(clip.verifiedSegment?.startSec ?? null);
  const [endSec, setEndSec] = useState<number | null>(clip.verifiedSegment?.endSec ?? null);

  const [includeMoment1, setIncludeMoment1] = useState(true);
  const [moment1Sec, setMoment1Sec] = useState<number | null>(
    clip.verifiedSegment?.prompts[0]?.timestampSec ?? null,
  );
  const [moment1Label, setMoment1Label] = useState(
    clip.verifiedSegment?.prompts[0]?.label ?? 'Watch the tossing hand',
  );
  const [moment1Note, setMoment1Note] = useState(
    clip.verifiedSegment?.prompts[0]?.explanation ??
      'Notice his tossing arm extending smoothly upward in this slow-motion delivery.',
  );

  const [includeMoment2, setIncludeMoment2] = useState(true);
  const [moment2Sec, setMoment2Sec] = useState<number | null>(
    clip.verifiedSegment?.prompts[1]?.timestampSec ?? null,
  );
  const [moment2Label, setMoment2Label] = useState(
    clip.verifiedSegment?.prompts[1]?.label ?? 'Watch the knees',
  );
  const [moment2Note, setMoment2Note] = useState(
    clip.verifiedSegment?.prompts[1]?.explanation ??
      'Notice how his knees load deeply and then drive upward into contact.',
  );

  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let pollId: number | null = null;

    const init = async () => {
      const container = hostRef.current;
      if (!container) return;
      container.innerHTML = '';
      const mount = document.createElement('div');
      mount.style.width = '100%';
      mount.style.height = '100%';
      container.appendChild(mount);

      const origin =
        typeof window !== 'undefined' && window.location.origin.startsWith('http')
          ? window.location.origin
          : undefined;

      const options = {
        videoId: clip.youtubeVideoId,
        host: 'https://www.youtube-nocookie.com',
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          enablejsapi: 1,
          ...(origin ? { origin } : {}),
        },
        events: {
          onReady: ({ target }: { target: YTPlayerInstance }) => {
            if (cancelled) return;
            playerRef.current = target;
            setReady(true);
            setPlayerError(null);

            pollId = window.setInterval(() => {
              if (cancelled || !playerRef.current) return;
              try {
                const t = playerRef.current.getCurrentTime();
                const st = playerRef.current.getPlayerState();
                if (Number.isFinite(t)) {
                  setCurrentTimeSec(t);
                  if (
                    previewEndRef.current !== null &&
                    st === YT_PLAYER_STATE.PLAYING &&
                    t >= previewEndRef.current - 0.05
                  ) {
                    playerRef.current.pauseVideo();
                    previewEndRef.current = null;
                    setPreviewPlaying(false);
                  }
                }
              } catch {
                // Ignore transient poll errors
              }
            }, 100);
          },
          onStateChange: ({ data }: { target: YTPlayerInstance; data: number }) => {
            if (cancelled) return;
            if (data === YT_PLAYER_STATE.PAUSED || data === YT_PLAYER_STATE.ENDED) {
              setPreviewPlaying(false);
            }
          },
          onError: ({ data }: { target: YTPlayerInstance; data: number }) => {
            if (cancelled) return;
            setPlayerError(describeYouTubeErrorCode(data));
          },
        },
      };

      try {
        const inst = playerFactory
          ? playerFactory(mount, options)
          : await createOfficialYouTubePlayer(mount, options, 10_000);
        if (cancelled) {
          inst.destroy();
          return;
        }
        playerRef.current = inst;
      } catch (err) {
        if (cancelled) return;
        setPlayerError(err instanceof Error ? err.message : 'Could not load YouTube player.');
      }
    };

    void init();
    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore destroy failure
      }
      playerRef.current = null;
    };
  }, [clip.youtubeVideoId, playerFactory]);

  const readLiveTime = useCallback((): number => {
    try {
      const t = playerRef.current?.getCurrentTime();
      if (typeof t === 'number' && Number.isFinite(t)) {
        const rounded = Math.round(t * 10) / 10;
        setCurrentTimeSec(rounded);
        return rounded;
      }
    } catch {
      // Fall back to last known time
    }
    return Math.round(currentTimeSec * 10) / 10;
  }, [currentTimeSec]);

  const validRange = startSec !== null && endSec !== null && endSec > startSec + 0.5;

  const buildVerifiedSegment = (): VerifiedViewingSegment | null => {
    if (!validRange || startSec === null || endSec === null) return null;
    const prompts: ViewingDemoPrompt[] = [];
    if (includeMoment1 && moment1Sec !== null && moment1Sec >= startSec && moment1Sec <= endSec) {
      prompts.push({
        id: 'tossing_hand',
        label: moment1Label.trim() || 'Watch the tossing hand',
        timestampSec: moment1Sec,
        explanation: moment1Note.trim(),
      });
    }
    if (includeMoment2 && moment2Sec !== null && moment2Sec >= startSec && moment2Sec <= endSec) {
      prompts.push({
        id: 'knees',
        label: moment2Label.trim() || 'Watch the knees',
        timestampSec: moment2Sec,
        explanation: moment2Note.trim(),
      });
    }
    return { startSec, endSec, prompts };
  };

  const builtSegment = buildVerifiedSegment();
  const configJson = builtSegment
    ? JSON.stringify(
        {
          youtubeVideoId: clip.youtubeVideoId,
          verifiedSegment: builtSegment,
        },
        null,
        2,
      )
    : null;

  const handlePreviewSelection = (customStart?: number) => {
    if (!ready || !playerRef.current || !validRange || startSec === null || endSec === null) return;
    const targetStart = customStart ?? startSec;
    previewEndRef.current = endSec;
    setPreviewPlaying(true);
    playerRef.current.loadVideoById({
      videoId: clip.youtubeVideoId,
      startSeconds: targetStart,
      endSeconds: endSec,
    });
  };

  const handleCopyConfig = async () => {
    if (!configJson) return;
    try {
      await navigator.clipboard.writeText(configJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard fallback: user can select text directly from the preview box
    }
  };

  return (
    <main className="watch-demo-page">
      <div className="watch-demo-topbar">
        <button id="btn-mark-exit" type="button" className="btn btn-sm" onClick={onExit}>
          <ArrowLeft size={14} />
          <span>Exit dev tool</span>
        </button>
        <span className="badge badge-lime">Private Dev Tool · Mark this serve</span>
        <span id="mark-serve-clock" className="badge mono">
          Current time: {formatSec(currentTimeSec)}
        </span>
      </div>

      <div className="watch-demo-layout">
        <section className="watch-demo-stage">
          <div className="watch-demo-player-frame">
            <div ref={hostRef} id="mark-serve-youtube-host" className="watch-demo-iframe" />
          </div>

          {playerError && (
            <div className="alert-box alert-box-error" role="alert">
              <AlertCircle size={16} />
              <span>{playerError}</span>
            </div>
          )}

          <div className="watch-demo-controls-bar">
            <div className="watch-demo-controls-left">
              <button
                id="btn-mark-start"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!ready}
                onClick={() => setStartSec(readLiveTime())}
              >
                <Flag size={13} />
                <span>Mark first-serve start ({formatSec(startSec)})</span>
              </button>
              <button
                id="btn-mark-end"
                type="button"
                className="btn btn-sm btn-secondary-lime"
                disabled={!ready}
                onClick={() => setEndSec(readLiveTime())}
              >
                <Flag size={13} />
                <span>Mark first-serve end ({formatSec(endSec)})</span>
              </button>
            </div>

            <button
              id="btn-preview-marked"
              type="button"
              className="btn btn-sm"
              disabled={!ready || !validRange}
              onClick={() => handlePreviewSelection()}
            >
              {previewPlaying ? <RotateCcw size={13} /> : <Play size={13} />}
              <span>{previewPlaying ? 'Replay selection' : 'Preview marked first serve'}</span>
            </button>
          </div>
        </section>

        <aside className="watch-demo-aside">
          <section className="finding-card">
            <h1 className="finding-headline" style={{ fontSize: 18 }}>
              Mark Alexander Zverev’s 1st serve
            </h1>
            <p className="finding-sub">
              1. Play the YouTube clip and pause just before Zverev’s 1st serve starts → tap{' '}
              <strong>Mark first-serve start</strong>.
              <br />
              2. Pause right after his landing (before the kick serve) → tap{' '}
              <strong>Mark first-serve end</strong>.
              <br />
              3. Optionally mark two visible moments, tap <strong>Preview</strong>, then copy the
              config with one click.
            </p>

            {/* Optional Moment 1 */}
            <div className="mark-moment-box">
              <div className="mark-moment-head">
                <label className="mark-moment-toggle">
                  <input
                    type="checkbox"
                    checked={includeMoment1}
                    onChange={(e) => setIncludeMoment1(e.target.checked)}
                  />
                  <span>Moment 1</span>
                </label>
                <button
                  id="btn-mark-moment-1"
                  type="button"
                  className="btn btn-sm"
                  disabled={!ready || !includeMoment1}
                  onClick={() => setMoment1Sec(readLiveTime())}
                >
                  Mark here ({formatSec(moment1Sec)})
                </button>
              </div>
              {includeMoment1 && (
                <>
                  <input
                    id="input-moment-1-label"
                    type="text"
                    className="mark-text-input"
                    value={moment1Label}
                    onChange={(e) => setMoment1Label(e.target.value)}
                    placeholder="Button label (e.g. Watch the tossing hand)"
                  />
                  <textarea
                    id="input-moment-1-note"
                    className="mark-text-input"
                    rows={2}
                    value={moment1Note}
                    onChange={(e) => setMoment1Note(e.target.value)}
                    placeholder="Short description of what is visible"
                  />
                </>
              )}
            </div>

            {/* Optional Moment 2 */}
            <div className="mark-moment-box">
              <div className="mark-moment-head">
                <label className="mark-moment-toggle">
                  <input
                    type="checkbox"
                    checked={includeMoment2}
                    onChange={(e) => setIncludeMoment2(e.target.checked)}
                  />
                  <span>Moment 2</span>
                </label>
                <button
                  id="btn-mark-moment-2"
                  type="button"
                  className="btn btn-sm"
                  disabled={!ready || !includeMoment2}
                  onClick={() => setMoment2Sec(readLiveTime())}
                >
                  Mark here ({formatSec(moment2Sec)})
                </button>
              </div>
              {includeMoment2 && (
                <>
                  <input
                    id="input-moment-2-label"
                    type="text"
                    className="mark-text-input"
                    value={moment2Label}
                    onChange={(e) => setMoment2Label(e.target.value)}
                    placeholder="Button label (e.g. Watch the knees)"
                  />
                  <textarea
                    id="input-moment-2-note"
                    className="mark-text-input"
                    rows={2}
                    value={moment2Note}
                    onChange={(e) => setMoment2Note(e.target.value)}
                    placeholder="Short description of what is visible"
                  />
                </>
              )}
            </div>

            {configJson && (
              <pre id="mark-serve-config-output" className="mark-config-pre mono">
                {configJson}
              </pre>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                id="btn-copy-marked-config"
                type="button"
                className="btn btn-primary"
                disabled={!configJson}
                onClick={handleCopyConfig}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? 'Configuration copied!' : 'Copy configuration'}</span>
              </button>

              {builtSegment && (
                <button
                  id="btn-apply-marked-session"
                  type="button"
                  className="btn btn-secondary-lime"
                  onClick={() => onApplyForPreview(builtSegment)}
                >
                  <Eye size={15} />
                  <span>Test in Replay360 demo now</span>
                </button>
              )}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

/**
 * Official YouTube IFrame Player API loader and typed adapter.
 * Loads https://www.youtube.com/iframe_api strictly on demand (never on initial page load),
 * cleans up ONLY failed Replay 360-owned script tags so retries work after network recovery,
 * preserves any working shared YouTube script, and enforces strict referrerPolicy.
 */

export const YT_PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  stopVideo?(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  loadVideoById(options: {
    videoId: string;
    startSeconds?: number;
    endSeconds?: number;
  }): void;
  cueVideoById(options: {
    videoId: string;
    startSeconds?: number;
    endSeconds?: number;
  }): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getIframe?(): HTMLIFrameElement;
  destroy(): void;
}

export interface YTPlayerCreateOptions {
  videoId: string;
  host?: string;
  width?: string | number;
  height?: string | number;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YTPlayerInstance }) => void;
    onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
    onError?: (event: { target: YTPlayerInstance; data: number }) => void;
  };
}

export type YouTubePlayerFactory = (
  container: HTMLElement,
  options: YTPlayerCreateOptions,
) => YTPlayerInstance;

interface YTGlobal {
  Player: new (container: HTMLElement, options: YTPlayerCreateOptions) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_API_SCRIPT_SRC = 'https://www.youtube.com/iframe_api';
const OWNED_SCRIPT_ATTR = 'data-replay360-yt-api';

let apiLoadPromise: Promise<YTGlobal> | null = null;

/**
 * Maps official YouTube IFrame Player API error codes to accurate, plain-English explanations.
 * Treats 101/150 (embed restrictions) separately from 153 (missing referrer/client config).
 */
export function describeYouTubeErrorCode(code: number): string {
  switch (code) {
    case 2:
      return 'YouTube reported invalid player parameters (error 2).';
    case 5:
      return 'This browser could not play the embedded YouTube HTML5 stream (error 5).';
    case 100:
      return 'This YouTube video was removed, set to private, or is unavailable (error 100).';
    case 101:
    case 150:
      return 'YouTube reported an embedding or playback restriction for this video (error 150/101).';
    case 153:
      return 'YouTube rejected the embedded player configuration or missing browser referrer (error 153).';
    default:
      return `YouTube reported a playback error (code ${code}).`;
  }
}

/**
 * Lazily loads https://www.youtube.com/iframe_api with an explicit timeout.
 * - Preserves any working shared YouTube script already present on the page.
 * - Removes ONLY a failed script element created by Replay 360 so retries trigger a fresh request.
 * - Restores any previous window.onYouTubeIframeAPIReady handler cleanly on failure/settlement.
 */
export function loadYouTubeIframeApi(timeoutMs: number = 10_000): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser window.'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (apiLoadPromise) {
    return apiLoadPromise;
  }

  apiLoadPromise = new Promise<YTGlobal>((resolve, reject) => {
    let settled = false;
    let ownedScript: HTMLScriptElement | null = null;
    let attachedSharedScript: HTMLScriptElement | null = null;
    const prevReady = window.onYouTubeIframeAPIReady;

    const handleSharedError = () => {
      cleanupAndReject(new Error('Could not reach YouTube to load the embedded player.'));
    };

    const detachListeners = () => {
      if (ownedScript) {
        ownedScript.onerror = null;
      }
      if (attachedSharedScript) {
        attachedSharedScript.removeEventListener('error', handleSharedError);
        attachedSharedScript = null;
      }
    };

    const cleanupAndReject = (err: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      detachListeners();

      // Remove ONLY a failed script element owned by Replay 360 so retry issues a fresh network request.
      if (ownedScript && ownedScript.parentNode) {
        ownedScript.parentNode.removeChild(ownedScript);
        ownedScript = null;
      }
      if (window.onYouTubeIframeAPIReady === readyWrapper) {
        window.onYouTubeIframeAPIReady = prevReady;
      }
      apiLoadPromise = null;
      reject(err);
    };

    const cleanupAndResolve = (yt: YTGlobal) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      detachListeners();
      resolve(yt);
    };

    const timer = window.setTimeout(() => {
      cleanupAndReject(new Error('YouTube player script timed out before becoming ready.'));
    }, timeoutMs);

    const readyWrapper = () => {
      if (typeof prevReady === 'function') {
        try {
          prevReady();
        } catch {
          // Ignore prior callback errors
        }
      }
      if (window.YT && typeof window.YT.Player === 'function') {
        cleanupAndResolve(window.YT);
      } else {
        cleanupAndReject(new Error('YouTube player API loaded without YT.Player.'));
      }
    };

    window.onYouTubeIframeAPIReady = readyWrapper;

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${YT_API_SCRIPT_SRC}"]`,
    );

    if (existingScript) {
      // Preserve existing shared script; listen for failure without injecting duplicates.
      attachedSharedScript = existingScript;
      existingScript.addEventListener('error', handleSharedError, { once: true });
      if (existingScript.getAttribute(OWNED_SCRIPT_ATTR) === '1') {
        ownedScript = existingScript;
      }
    } else {
      const script = document.createElement('script');
      script.src = YT_API_SCRIPT_SRC;
      script.async = true;
      script.setAttribute(OWNED_SCRIPT_ATTR, '1');
      script.onerror = () => {
        cleanupAndReject(new Error('Could not reach YouTube to load the embedded player.'));
      };
      ownedScript = script;
      document.head.appendChild(script);
    }
  });

  return apiLoadPromise;
}

/**
 * Default production factory using the official YouTube IFrame Player API.
 */
export async function createOfficialYouTubePlayer(
  container: HTMLElement,
  options: YTPlayerCreateOptions,
  timeoutMs: number = 10_000,
): Promise<YTPlayerInstance> {
  const yt = await loadYouTubeIframeApi(timeoutMs);
  const instance = new yt.Player(container, options);
  try {
    const iframe = instance.getIframe?.();
    if (iframe) {
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    }
  } catch {
    // Ignore if player has not attached iframe yet
  }
  return instance;
}

/** Test-only helper to reset the cached script promise between unit tests. */
export function resetYouTubeApiLoaderForTest(): void {
  apiLoadPromise = null;
}

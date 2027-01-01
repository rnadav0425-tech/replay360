/**
 * Official YouTube IFrame Player API loader and typed adapter.
 * Loads https://www.youtube.com/iframe_api strictly on demand (never on initial page load),
 * tracks readiness/errors reliably, and supports deterministic test adapters.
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

let apiLoadPromise: Promise<YTGlobal> | null = null;

/**
 * Maps official YouTube IFrame Player API error codes to plain-English explanations.
 */
export function describeYouTubeErrorCode(code: number): string {
  switch (code) {
    case 2:
      return 'The video link parameters were invalid.';
    case 5:
      return 'This browser could not play the YouTube video stream.';
    case 100:
      return 'This YouTube video is private or no longer available.';
    case 101:
    case 150:
      return 'The video owner or YouTube restricted embedded playback on this device.';
    default:
      return `YouTube reported a playback error (code ${code}).`;
  }
}

/**
 * Lazily loads https://www.youtube.com/iframe_api with an explicit timeout so an offline
 * or blocked network never leaves the player stuck loading forever.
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

    const cleanupAndReject = (err: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      apiLoadPromise = null;
      reject(err);
    };

    const cleanupAndResolve = (yt: YTGlobal) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(yt);
    };

    const timer = window.setTimeout(() => {
      cleanupAndReject(new Error('YouTube player script timed out before becoming ready.'));
    }, timeoutMs);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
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

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        cleanupAndReject(new Error('Could not reach YouTube to load the embedded player.'));
      };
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
  return new yt.Player(container, options);
}

/** Test-only helper to reset the cached script promise between unit tests. */
export function resetYouTubeApiLoaderForTest(): void {
  apiLoadPromise = null;
}

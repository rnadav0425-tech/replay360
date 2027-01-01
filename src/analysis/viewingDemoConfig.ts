export interface ViewingDemoPrompt {
  id: 'tossing_hand' | 'knees' | string;
  label: string;
  timestampSec: number;
  explanation: string;
}

export interface VerifiedViewingSegment {
  /** Exact start of the verified first-serve motion in seconds (just before preparation) */
  startSec: number;
  /** Exact end of the verified first-serve motion in seconds (just after landing) */
  endSec: number;
  /** Up to two short prompts verified visually against the actual delivery */
  prompts: ViewingDemoPrompt[];
}

export interface ViewingDemoClip {
  id: string;
  playerName: string;
  youtubeVideoId: string;
  watchUrl: string;
  /**
   * Optional authorized native video URL for inline HTML5 playback when a clip approved
   * for website use is supplied (kept outside the public repository unless redistribution is permitted).
   */
  nativeVideoUrl?: string;
  title: string;
  creatorName: string;
  creatorUrl: string;
  eventLabel: string;
  isSlowMotion: boolean;
  /**
   * Populated ONLY with visually confirmed timestamps from the actual footage.
   * Kept null until confirmed so Replay 360 never guesses timestamps or shows the kick serve.
   */
  verifiedSegment: VerifiedViewingSegment | null;
}

/**
 * Official YouTube viewing-only demo configuration (never downloaded, extracted, or rehosted).
 * Populate verifiedSegment ONLY after visually confirming the exact first-serve start/end
 * timestamps and visible moments in a normal browser using the private /?markServe=1 tool.
 */
export const ZVEREV_VIEWING_DEMO: ViewingDemoClip = {
  id: 'zverev-cincinnati-2014-youtube',
  playerName: 'Alexander Zverev',
  youtubeVideoId: 'FxLdbzwcbDQ',
  watchUrl: 'https://www.youtube.com/watch?v=FxLdbzwcbDQ',
  title: 'Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014',
  creatorName: 'TennisUnleashed',
  creatorUrl: 'https://www.youtube.com/@TennisUnleashed',
  eventLabel: 'Cincinnati 2014 · Slow motion',
  isSlowMotion: true,
  verifiedSegment: null,
};

/**
 * Returns the honest public CTA label:
 * - "Watch Zverev’s first serve" once the first-serve segment is visually verified
 * - "Watch Zverev’s serve footage" while the source contains multiple strokes without verified bounds
 */
export function getViewingDemoCtaLabel(clip: ViewingDemoClip): string {
  return clip.verifiedSegment
    ? 'Watch Zverev’s first serve'
    : 'Watch Zverev’s serve footage';
}

/**
 * Builds an external YouTube watch URL (deep-linking to the verified start timestamp when verified).
 */
export function buildYouTubeWatchUrl(clip: ViewingDemoClip, timestampSec?: number | null): string {
  const target = timestampSec ?? clip.verifiedSegment?.startSec ?? null;
  if (target !== null && target > 0) {
    return `${clip.watchUrl}&t=${Math.floor(target)}s`;
  }
  return clip.watchUrl;
}

/**
 * Checks whether the private development-only "Mark this serve" calibration route is permitted.
 * Never exposed on public production deployments.
 */
export function isLocalMarkServeAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  return import.meta.env.DEV || isLocalHost;
}

export function isMarkServeRouteRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('markServe') === '1' || window.location.hash === '#mark-serve';
}

export interface ViewingDemoPrompt {
  id: 'tossing_hand' | 'knees' | string;
  label: string;
  timestampSec: number;
  explanation: string;
}

export interface VerifiedViewingSegment {
  /** Exact start of the verified first-serve motion in seconds */
  startSec: number;
  /** Exact end of the verified first-serve motion in seconds */
  endSec: number;
  /** Moment prompts verified visually against the actual footage */
  prompts: ViewingDemoPrompt[];
}

export interface ViewingDemoClip {
  id: string;
  playerName: string;
  ctaLabel: string;
  youtubeVideoId: string;
  watchUrl: string;
  title: string;
  creatorName: string;
  creatorUrl: string;
  eventLabel: string;
  isSlowMotion: boolean;
  /**
   * Populated ONLY after the exact first-serve start/end timestamps and camera visibility
   * are visually confirmed in the footage. Kept null until verified so Replay 360 never
   * guesses timestamps or accidentally jumps to the kick serve.
   */
  verifiedSegment: VerifiedViewingSegment | null;
  unverifiedReason?: string;
}

/**
 * Official YouTube viewing-only demo configuration (never downloaded, extracted, or rehosted).
 * YouTube oEmbed confirmed embedding is enabled by TennisUnleashed; exact first-serve segment
 * timestamps remain null until visually confirmed outside the remote sandbox's YouTube bot gate.
 */
export const ZVEREV_VIEWING_DEMO: ViewingDemoClip = {
  id: 'zverev-cincinnati-2014-youtube',
  playerName: 'Alexander Zverev',
  ctaLabel: 'Watch Zverev’s first serve',
  youtubeVideoId: 'FxLdbzwcbDQ',
  watchUrl: 'https://www.youtube.com/watch?v=FxLdbzwcbDQ',
  title: 'Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014',
  creatorName: 'TennisUnleashed',
  creatorUrl: 'https://www.youtube.com/@TennisUnleashed',
  eventLabel: 'Cincinnati 2014 · Slow motion',
  isSlowMotion: true,
  verifiedSegment: null,
  unverifiedReason:
    'This video includes Zverev’s 1st serve, kick serve, and groundstrokes. Automated browser verification hit YouTube’s bot check, so exact first-serve jump timestamps have not been locked in yet—use the player controls to watch the 1st serve portion.',
};

/**
 * Builds the official YouTube privacy-enhanced embed URL loaded ONLY after the visitor clicks Watch.
 * Never passes guessed start/end timestamps when verifiedSegment is null.
 */
export function buildYouTubeEmbedUrl(
  clip: ViewingDemoClip,
  options?: {
    startSec?: number | null;
    endSec?: number | null;
    autoplay?: boolean;
    origin?: string;
  },
): string {
  const params = new URLSearchParams({
    rel: '0',
    playsinline: '1',
    enablejsapi: '1',
    modestbranding: '1',
  });

  const start = options?.startSec ?? clip.verifiedSegment?.startSec ?? null;
  const end = options?.endSec ?? clip.verifiedSegment?.endSec ?? null;
  if (start !== null && start > 0) {
    params.set('start', String(Math.floor(start)));
  }
  if (end !== null && end > (start ?? 0)) {
    params.set('end', String(Math.ceil(end)));
  }
  if (options?.autoplay) {
    params.set('autoplay', '1');
  }
  if (options?.origin && /^https?:\/\//i.test(options.origin)) {
    params.set('origin', options.origin);
  }

  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(clip.youtubeVideoId)}?${params.toString()}`;
}

/**
 * Builds an external YouTube watch URL (preserving the verified first-serve start timestamp when verified).
 */
export function buildYouTubeWatchUrl(clip: ViewingDemoClip, timestampSec?: number | null): string {
  const target = timestampSec ?? clip.verifiedSegment?.startSec ?? null;
  if (target !== null && target > 0) {
    return `${clip.watchUrl}&t=${Math.floor(target)}s`;
  }
  return clip.watchUrl;
}

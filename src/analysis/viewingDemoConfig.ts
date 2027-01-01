import persistedDemoSegment from './verifiedDemoSegment.json';

export type DemoPlaybackSource = 'native' | 'youtube';

export interface ViewingDemoPrompt {
  id: 'tossing_hand' | 'knees' | string;
  label: string;
  timestampSec: number;
  explanation: string;
}

export interface VerifiedViewingSegment {
  /**
   * Exact media source identifier this segment was visually verified against
   * (e.g., "youtube:FxLdbzwcbDQ", "native:https://...", or "local:temp-preview").
   * Prevents YouTube timestamps from ever being reused on a separately trimmed native clip.
   */
  sourceKey: string;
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
   * for website use is supplied (via env config VITE_ZVEREV_NATIVE_VIDEO_URL or local preview).
   */
  nativeVideoUrl?: string;
  /** Optional poster image URL taken from the actual authorized footage when permitted */
  posterUrl?: string;
  /** True ONLY when testing a temporary local file chosen inside the private Mark this serve tool */
  isTemporaryLocalPreview?: boolean;
  title: string;
  creatorName: string;
  creatorUrl: string;
  eventLabel: string;
  isSlowMotion: boolean;
  /**
   * Populated ONLY with visually confirmed timestamps bound to a matching sourceKey.
   * Kept null until confirmed so Replay 360 never guesses timestamps or shows the kick serve.
   */
  verifiedSegment: VerifiedViewingSegment | null;
}

export function getClipSourceKey(clip: ViewingDemoClip, source: DemoPlaybackSource): string {
  if (source === 'native') {
    if (clip.isTemporaryLocalPreview) return 'local:temp-preview';
    return `native:${clip.nativeVideoUrl ?? ''}`;
  }
  return `youtube:${clip.youtubeVideoId}`;
}

/**
 * Validates that a verified segment belongs to the exact active video source, has valid bounds
 * inside the clip's duration (when known), and keeps every prompt inside [startSec, endSec].
 * Returns null if stale, mismatched, or invalid so Replay 360 never applies broken timestamps.
 */
export function validateVerifiedSegment(
  segment: VerifiedViewingSegment | null | undefined,
  expectedSourceKey: string,
  mediaDurationSec?: number | null,
): VerifiedViewingSegment | null {
  if (!segment) return null;
  if (typeof segment.sourceKey !== 'string' || segment.sourceKey !== expectedSourceKey) {
    return null;
  }
  if (!Number.isFinite(segment.startSec) || !Number.isFinite(segment.endSec)) {
    return null;
  }
  if (segment.startSec < 0 || segment.endSec <= segment.startSec + 0.25) {
    return null;
  }
  if (
    typeof mediaDurationSec === 'number' &&
    Number.isFinite(mediaDurationSec) &&
    mediaDurationSec > 0
  ) {
    if (segment.startSec >= mediaDurationSec - 0.1 || segment.endSec > mediaDurationSec + 0.25) {
      return null;
    }
  }
  if (!Array.isArray(segment.prompts) || segment.prompts.length > 2) {
    return null;
  }
  for (const prompt of segment.prompts) {
    if (
      !prompt ||
      typeof prompt.id !== 'string' ||
      !prompt.label?.trim() ||
      !prompt.explanation?.trim() ||
      !Number.isFinite(prompt.timestampSec) ||
      prompt.timestampSec < segment.startSec ||
      prompt.timestampSec > segment.endSec
    ) {
      return null;
    }
  }
  return segment;
}

/**
 * Determines the ordered delivery sources for a viewing demo clip.
 * - Preferred: approved native video URL (works even when YouTube is blocked)
 * - Secondary: official YouTube IFrame Player API (skipped for temporary local file previews)
 */
export function resolveDemoSourceOrder(clip: ViewingDemoClip): DemoPlaybackSource[] {
  const hasNative = Boolean(clip.nativeVideoUrl && clip.nativeVideoUrl.trim().length > 0);
  if (clip.isTemporaryLocalPreview && hasNative) {
    return ['native'];
  }
  if (hasNative && clip.youtubeVideoId) {
    return ['native', 'youtube'];
  }
  if (hasNative) {
    return ['native'];
  }
  return ['youtube'];
}

function readConfiguredNativeVideoUrl(): string | undefined {
  const raw = import.meta.env.VITE_ZVEREV_NATIVE_VIDEO_URL;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

function readConfiguredPosterUrl(): string | undefined {
  const raw = import.meta.env.VITE_ZVEREV_NATIVE_POSTER_URL;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

function readPersistedVerifiedSegment(
  primarySourceKey: string,
): VerifiedViewingSegment | null {
  const envJson = import.meta.env.VITE_ZVEREV_VERIFIED_SEGMENT_JSON;
  if (typeof envJson === 'string' && envJson.trim().length > 0) {
    try {
      const parsed = JSON.parse(envJson) as VerifiedViewingSegment;
      return validateVerifiedSegment(parsed, primarySourceKey);
    } catch {
      return null;
    }
  }

  const fileSegment = (
    persistedDemoSegment as { verifiedSegment?: VerifiedViewingSegment | null }
  ).verifiedSegment;
  return validateVerifiedSegment(fileSegment ?? null, primarySourceKey);
}

const configuredNativeUrl = readConfiguredNativeVideoUrl();
const configuredPosterUrl = readConfiguredPosterUrl();
const defaultPrimarySourceKey = configuredNativeUrl
  ? `native:${configuredNativeUrl}`
  : 'youtube:FxLdbzwcbDQ';

/**
 * Viewing-only Zverev demo configuration.
 * - Preferred delivery: approved native media URL via VITE_ZVEREV_NATIVE_VIDEO_URL (when authorized).
 * - Fallback/secondary delivery: official YouTube IFrame Player API (TennisUnleashed, Cincinnati 2014).
 * - verifiedSegment loads from src/analysis/verifiedDemoSegment.json (or VITE_ZVEREV_VERIFIED_SEGMENT_JSON)
 *   and is automatically invalidated if its sourceKey does not match the active media source.
 */
export const ZVEREV_VIEWING_DEMO: ViewingDemoClip = {
  id: 'zverev-cincinnati-2014-demo',
  playerName: 'Alexander Zverev',
  youtubeVideoId: 'FxLdbzwcbDQ',
  watchUrl: 'https://www.youtube.com/watch?v=FxLdbzwcbDQ',
  nativeVideoUrl: configuredNativeUrl,
  posterUrl: configuredPosterUrl,
  title: 'Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014',
  creatorName: 'TennisUnleashed',
  creatorUrl: 'https://www.youtube.com/@TennisUnleashed',
  eventLabel: 'Cincinnati 2014 · Slow motion',
  isSlowMotion: true,
  verifiedSegment: readPersistedVerifiedSegment(defaultPrimarySourceKey),
};

/**
 * Returns the honest public CTA label:
 * - "Watch Zverev’s first serve" ONLY when a valid verifiedSegment matches the primary source
 * - "Watch Zverev’s serve footage" while the source is unverified / multi-stroke
 */
export function getViewingDemoCtaLabel(clip: ViewingDemoClip): string {
  const sources = resolveDemoSourceOrder(clip);
  const primaryKey = getClipSourceKey(clip, sources[0]);
  const valid = validateVerifiedSegment(clip.verifiedSegment, primaryKey);
  return valid ? 'Watch Zverev’s first serve' : 'Watch Zverev’s serve footage';
}

/**
 * Builds an external YouTube watch URL (deep-linking to the verified YouTube start when valid).
 */
export function buildYouTubeWatchUrl(clip: ViewingDemoClip, timestampSec?: number | null): string {
  const ytKey = getClipSourceKey(clip, 'youtube');
  const validYtSeg = validateVerifiedSegment(clip.verifiedSegment, ytKey);
  const target = timestampSec ?? validYtSeg?.startSec ?? null;
  if (target !== null && target > 0) {
    return `${clip.watchUrl}&t=${Math.floor(target)}s`;
  }
  return clip.watchUrl;
}

/**
 * Checks whether the private development-only "Mark this serve" tool is permitted.
 * Strictly requires a loopback/local host AND an explicit dev/owner enable flag,
 * so a remotely served dev build or public query parameter alone can NEVER expose it.
 */
export function isLocalMarkServeAllowed(options?: {
  hostname?: string;
  isDev?: boolean;
  explicitlyEnabled?: boolean;
}): boolean {
  const host =
    options?.hostname ??
    (typeof window !== 'undefined' ? window.location.hostname : '');
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (!isLocalHost) return false;

  const isDev = options?.isDev ?? Boolean(import.meta.env.DEV);
  const explicitlyEnabled =
    options?.explicitlyEnabled ?? import.meta.env.VITE_ENABLE_MARK_SERVE === 'true';
  return isDev || explicitlyEnabled;
}

export function isMarkServeRouteRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('markServe') === '1' || window.location.hash === '#mark-serve';
}

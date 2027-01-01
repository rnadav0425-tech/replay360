import persistedDemoSegment from './verifiedDemoSegment.json';

export type DemoPlaybackSource = 'native' | 'youtube';

export const DEMO_CARRYOVER_QUESTION =
  'When do my knees start to straighten relative to my tossing hand?';

export interface ViewingDemoPrompt {
  id: 'tossing_hand' | 'knees' | string;
  label: string;
  timestampSec: number;
  explanation: string;
}

export interface VerifiedViewingSegment {
  /**
   * Exact media source identifier this segment was visually verified against,
   * including revision for native assets (e.g., "youtube:FxLdbzwcbDQ" or "native:zverev-cincy-2014@v1").
   */
  sourceKey: string;
  /** Optional stable asset ID matching ViewingDemoClip.nativeAssetId or youtubeVideoId */
  assetId?: string;
  /** Optional revision tag so replacing an MP4 under the same URL invalidates old annotations */
  revision?: string;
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
  /** Stable native asset ID + revision so replacing an MP4 at the same URL never inherits stale timestamps */
  nativeAssetId?: string;
  nativeRevision?: string;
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
   * Separately verified segments keyed by sourceKey so native MP4 and YouTube compilation
   * never share or overwrite each other's timestamps.
   */
  segmentsBySource?: Record<string, VerifiedViewingSegment>;
  /**
   * Legacy single verified segment field (validated strictly against expectedSourceKey).
   */
  verifiedSegment: VerifiedViewingSegment | null;
}

export function getClipSourceKey(clip: ViewingDemoClip, source: DemoPlaybackSource): string {
  if (source === 'native') {
    if (clip.isTemporaryLocalPreview) return 'local:temp-preview';
    if (clip.nativeAssetId) {
      const rev = clip.nativeRevision ? `@${clip.nativeRevision}` : '';
      return `native:${clip.nativeAssetId}${rev}`;
    }
    const rev = clip.nativeRevision ? `@${clip.nativeRevision}` : '';
    return `native:${clip.nativeVideoUrl ?? ''}${rev}`;
  }
  return `youtube:${clip.youtubeVideoId}`;
}

/**
 * Validates that a verified segment belongs to the exact active video source + revision,
 * has valid bounds inside the clip's duration (when known), and keeps every prompt inside [startSec, endSec].
 */
export function validateVerifiedSegment(
  segment: VerifiedViewingSegment | null | undefined,
  expectedSourceKey: string,
  mediaDurationSec?: number | null,
  expectedRevision?: string,
): VerifiedViewingSegment | null {
  if (!segment) return null;
  if (typeof segment.sourceKey !== 'string' || segment.sourceKey !== expectedSourceKey) {
    return null;
  }
  if (expectedRevision && segment.revision && segment.revision !== expectedRevision) {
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
 * Resolves the verified first-serve segment specifically for the requested playback source.
 * Never reuses YouTube compilation timestamps on a native MP4 or vice versa.
 */
export function getVerifiedSegmentForSource(
  clip: ViewingDemoClip,
  source: DemoPlaybackSource,
  mediaDurationSec?: number | null,
): VerifiedViewingSegment | null {
  const expectedKey = getClipSourceKey(clip, source);
  const expectedRev = source === 'native' ? clip.nativeRevision : undefined;
  const fromMap = clip.segmentsBySource?.[expectedKey];
  if (fromMap) {
    return validateVerifiedSegment(fromMap, expectedKey, mediaDurationSec, expectedRev);
  }
  return validateVerifiedSegment(clip.verifiedSegment, expectedKey, mediaDurationSec, expectedRev);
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

function readEnvString(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

function readPersistedSegmentsMap(): Record<string, VerifiedViewingSegment> {
  const map: Record<string, VerifiedViewingSegment> = {};
  const persisted = persistedDemoSegment as {
    segmentsBySource?: Record<string, VerifiedViewingSegment>;
    verifiedSegment?: VerifiedViewingSegment | null;
  };
  if (persisted.segmentsBySource) {
    Object.assign(map, persisted.segmentsBySource);
  }
  if (persisted.verifiedSegment && persisted.verifiedSegment.sourceKey) {
    map[persisted.verifiedSegment.sourceKey] = persisted.verifiedSegment;
  }

  const envJson = readEnvString(import.meta.env.VITE_ZVEREV_VERIFIED_SEGMENT_JSON);
  if (envJson) {
    try {
      const parsed = JSON.parse(envJson) as VerifiedViewingSegment;
      if (parsed && parsed.sourceKey) {
        map[parsed.sourceKey] = parsed;
      }
    } catch {
      // Ignore malformed env JSON
    }
  }
  return map;
}

const configuredNativeUrl = readEnvString(import.meta.env.VITE_ZVEREV_NATIVE_VIDEO_URL);
const configuredNativeAssetId = readEnvString(import.meta.env.VITE_ZVEREV_NATIVE_ASSET_ID);
const configuredNativeRevision = readEnvString(import.meta.env.VITE_ZVEREV_NATIVE_REVISION);
const configuredPosterUrl = readEnvString(import.meta.env.VITE_ZVEREV_NATIVE_POSTER_URL);
const persistedSegmentsMap = readPersistedSegmentsMap();

const defaultBaseClip: ViewingDemoClip = {
  id: 'zverev-cincinnati-2014-demo',
  playerName: 'Alexander Zverev',
  youtubeVideoId: 'FxLdbzwcbDQ',
  watchUrl: 'https://www.youtube.com/watch?v=FxLdbzwcbDQ',
  nativeVideoUrl: configuredNativeUrl,
  nativeAssetId: configuredNativeAssetId,
  nativeRevision: configuredNativeRevision,
  posterUrl: configuredPosterUrl,
  title: 'Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014',
  creatorName: 'TennisUnleashed',
  creatorUrl: 'https://www.youtube.com/@TennisUnleashed',
  eventLabel: 'Cincinnati 2014 · Slow motion',
  isSlowMotion: true,
  segmentsBySource: persistedSegmentsMap,
  verifiedSegment: null,
};

const defaultPrimarySource = resolveDemoSourceOrder(defaultBaseClip)[0];
defaultBaseClip.verifiedSegment = getVerifiedSegmentForSource(defaultBaseClip, defaultPrimarySource);

/**
 * Viewing-only Zverev demo configuration.
 * - Preferred delivery: approved native media URL via VITE_ZVEREV_NATIVE_VIDEO_URL (when authorized).
 * - Secondary delivery: official YouTube IFrame Player API (TennisUnleashed, Cincinnati 2014).
 * - Per-source segments load from src/analysis/verifiedDemoSegment.json (or VITE_ZVEREV_VERIFIED_SEGMENT_JSON)
 *   and are validated against the active sourceKey and revision.
 */
export const ZVEREV_VIEWING_DEMO: ViewingDemoClip = defaultBaseClip;

/**
 * Returns the honest public CTA label:
 * - "Watch Zverev’s first serve" ONLY when a valid verifiedSegment matches the primary source
 * - "Watch Zverev’s serve footage" while the source is unverified / multi-stroke
 */
export function getViewingDemoCtaLabel(clip: ViewingDemoClip): string {
  const sources = resolveDemoSourceOrder(clip);
  const valid = getVerifiedSegmentForSource(clip, sources[0]);
  return valid ? 'Watch Zverev’s first serve' : 'Watch Zverev’s serve footage';
}

/**
 * Builds an external YouTube watch URL (deep-linking to the verified YouTube start when valid).
 */
export function buildYouTubeWatchUrl(clip: ViewingDemoClip, timestampSec?: number | null): string {
  const validYtSeg = getVerifiedSegmentForSource(clip, 'youtube');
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

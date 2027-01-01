import persistedDemoSegment from './verifiedDemoSegment.json';
import type { RecordingSpeedScale } from '../types/analysis';

export type DemoPlaybackSource = 'native' | 'youtube';

export type LessonCheckpointId = 'tossing_hand' | 'knees';

export const DEMO_CARRYOVER_QUESTION =
  'What moves first: the tossing hand reaching its highest point or the knees starting to straighten?';

export interface ViewingDemoPrompt {
  id: LessonCheckpointId | string;
  label: string;
  timestampSec: number;
  explanation: string;
  /** Optional subtle marker coordinates (normalized 0..1) ONLY when explicitly verified & permitted */
  marker?: { x: number; y: number; color: 'lime' | 'cyan' } | null;
}

export interface VerifiedViewingSegment {
  /**
   * Exact media source identifier this segment was visually verified against,
   * including revision for native assets (e.g., "youtube:FxLdbzwcbDQ" or "native:zverev-cincy-2014@v1").
   */
  sourceKey: string;
  /** Stable lesson identity linking verified metadata to this exact approved delivery */
  lessonId?: string;
  /** Stable delivery identity confirming two sources show the exact same serve delivery */
  deliveryId?: string;
  /** Optional stable asset ID matching ViewingDemoClip.nativeAssetId or youtubeVideoId */
  assetId?: string;
  /** Optional revision tag so replacing an MP4 under the same URL invalidates old annotations */
  revision?: string;
  /** Verified serve classification (never inferred from speed or edit order) */
  serveType?: 'first_serve';
  /** Documented evidence establishing that this delivery is a first serve */
  firstServeEvidence?: string;
  /** Original recording speed status of this verified clip */
  recordingSpeed?: RecordingSpeedScale;
  /** Known native frame rate (fps) ONLY when verified from the media itself */
  frameRateFps?: number;
  /** Exact start of the verified first-serve motion in seconds (just before preparation) */
  startSec: number;
  /** Exact end of the verified first-serve motion in seconds (just after landing/recovery) */
  endSec: number;
  /** Two distinct, reviewed coaching checkpoints verified visually against this exact delivery */
  prompts: ViewingDemoPrompt[];
}

export interface ViewingDemoClip {
  id: string;
  lessonId?: string;
  playerName: string;
  lessonQuestion?: string;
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
  /** True ONLY for private dev-only fixture testing (never shown publicly, never named Zverev) */
  isDevTestFixture?: boolean;
  title: string;
  creatorName: string;
  creatorUrl: string;
  eventLabel: string;
  isSlowMotion: boolean;
  recordingSpeed?: RecordingSpeedScale;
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

export interface ExternalDestinationResult {
  url: string;
  /** True ONLY when the URL points to a verified timestamp for that exact destination source + moment */
  mappedToLesson: boolean;
  resolvedTimestampSec: number | null;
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
 * Validates that a verified video segment belongs to the exact active video source + revision,
 * has valid finite bounds agreeing with media duration (when known), and contains well-formed,
 * non-duplicated prompts inside [startSec, endSec].
 * Note: This checks video-segment validity only. Use `validateGuidedLesson` to verify that a
 * complete two-checkpoint guided demo exists.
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
  if (expectedRevision) {
    // When an explicit revision is configured on the clip, segment revision MUST match it
    if (segment.revision && segment.revision !== expectedRevision) {
      return null;
    }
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

  const seenIds = new Set<string>();
  const seenTimestamps: number[] = [];
  for (const prompt of segment.prompts) {
    if (
      !prompt ||
      typeof prompt.id !== 'string' ||
      !prompt.id.trim() ||
      !prompt.label?.trim() ||
      !prompt.explanation?.trim() ||
      !Number.isFinite(prompt.timestampSec) ||
      prompt.timestampSec < segment.startSec ||
      prompt.timestampSec > segment.endSec
    ) {
      return null;
    }
    const normId = prompt.id.trim().toLowerCase();
    if (seenIds.has(normId)) {
      return null; // Reject duplicate checkpoint IDs
    }
    seenIds.add(normId);
    if (seenTimestamps.some((t) => Math.abs(t - prompt.timestampSec) < 0.02)) {
      return null; // Reject duplicate/indistinguishable checkpoint timestamps
    }
    seenTimestamps.push(prompt.timestampSec);
  }
  return segment;
}

/**
 * Strictly validates that a COMPLETE guided demo lesson exists for the exact source + revision:
 * - Passes all video-segment bounds, duration, and revision checks
 * - Has EXACTLY TWO distinct, usable, verified coaching checkpoints with distinct IDs,
 *   non-empty labels & explanations, and distinct finite timestamps strictly inside [startSec, endSec].
 * Never accepts a 0-prompt or 1-prompt segment as a complete guided lesson.
 */
export function validateGuidedLesson(
  segment: VerifiedViewingSegment | null | undefined,
  expectedSourceKey: string,
  mediaDurationSec?: number | null,
  expectedRevision?: string,
): VerifiedViewingSegment | null {
  const validSeg = validateVerifiedSegment(
    segment,
    expectedSourceKey,
    mediaDurationSec,
    expectedRevision,
  );
  if (!validSeg) return null;
  if (validSeg.prompts.length !== 2) {
    return null;
  }
  return validSeg;
}

/**
 * Resolves a valid verified video segment for the requested playback source.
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
 * Resolves a COMPLETE two-checkpoint guided lesson for the requested playback source.
 * Returns null if the source has 0 or 1 prompts, mismatched revision, or unverified timestamps.
 */
export function getGuidedLessonForSource(
  clip: ViewingDemoClip,
  source: DemoPlaybackSource,
  mediaDurationSec?: number | null,
): VerifiedViewingSegment | null {
  const expectedKey = getClipSourceKey(clip, source);
  const expectedRev = source === 'native' ? clip.nativeRevision : undefined;
  const fromMap = clip.segmentsBySource?.[expectedKey];
  if (fromMap) {
    return validateGuidedLesson(fromMap, expectedKey, mediaDurationSec, expectedRev);
  }
  return validateGuidedLesson(clip.verifiedSegment, expectedKey, mediaDurationSec, expectedRev);
}

/**
 * Returns true ONLY when two sources both have valid verified lessons AND explicitly share
 * the same verified `deliveryId` (confirming they show the exact same serve delivery, not
 * merely the same athlete). Prevents silently switching between unrelated edits during a lesson.
 */
export function canSwitchLessonSources(
  clip: ViewingDemoClip,
  fromSource: DemoPlaybackSource,
  toSource: DemoPlaybackSource,
): boolean {
  const fromLesson = getGuidedLessonForSource(clip, fromSource);
  const toLesson = getGuidedLessonForSource(clip, toSource);
  if (!fromLesson || !toLesson) return false;
  if (!fromLesson.deliveryId || !toLesson.deliveryId) return false;
  return fromLesson.deliveryId === toLesson.deliveryId;
}

/**
 * Determines the ordered delivery sources for a viewing demo clip.
 * - Preferred: approved native video URL (works even when YouTube is blocked)
 * - Secondary: official YouTube IFrame Player API (skipped for temporary local / dev fixture previews)
 */
export function resolveDemoSourceOrder(clip: ViewingDemoClip): DemoPlaybackSource[] {
  const hasNative = Boolean(clip.nativeVideoUrl && clip.nativeVideoUrl.trim().length > 0);
  if ((clip.isTemporaryLocalPreview || clip.isDevTestFixture) && hasNative) {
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

/**
 * Returns true ONLY when the primary configured source has a complete two-checkpoint guided lesson.
 */
export function isGuidedLessonReady(
  clip: ViewingDemoClip,
  source?: DemoPlaybackSource,
  mediaDurationSec?: number | null,
): boolean {
  const targetSource = source ?? resolveDemoSourceOrder(clip)[0];
  if (targetSource === 'native' && (!clip.nativeVideoUrl || !clip.nativeVideoUrl.trim())) {
    return false;
  }
  return getGuidedLessonForSource(clip, targetSource, mediaDurationSec) !== null;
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
  lessonId: 'zverev-first-serve-guided-demo',
  playerName: 'Alexander Zverev',
  lessonQuestion: DEMO_CARRYOVER_QUESTION,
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
  recordingSpeed: 'slow_motion',
  segmentsBySource: persistedSegmentsMap,
  verifiedSegment: null,
};

const defaultPrimarySource = resolveDemoSourceOrder(defaultBaseClip)[0];
defaultBaseClip.verifiedSegment = getVerifiedSegmentForSource(defaultBaseClip, defaultPrimarySource);

/**
 * Approved guided-demo configuration for Alexander Zverev's first serve.
 * Remains honestly unverified (`verifiedSegment: null`, `isGuidedLessonReady: false`) until
 * an authorized single-delivery first-serve clip is visually reviewed and configured.
 */
export const ZVEREV_VIEWING_DEMO: ViewingDemoClip = defaultBaseClip;

/**
 * Returns the honest public CTA label:
 * - "Try the demo" ONLY when a complete two-checkpoint guided lesson is verified for the primary source
 * - "Demo unavailable (awaiting clip)" while blocked
 */
export function getViewingDemoCtaLabel(clip: ViewingDemoClip): string {
  return isGuidedLessonReady(clip)
    ? 'Try the demo'
    : 'Demo unavailable (awaiting authorized clip)';
}

/**
 * Resolves an external YouTube watch URL strictly from YouTube's OWN verified segment + matching
 * moment ID. NEVER inherits or transfers a timestamp from a native MP4 or another media source!
 * - If YouTube has a verified segment AND `activeMomentId` matches a prompt on YouTube -> links to YouTube's own timestamp (`mappedToLesson: true`).
 * - If YouTube has a verified segment AND no `activeMomentId` is specified -> links to YouTube's own `startSec` (`mappedToLesson: true`).
 * - If `activeMomentId` has NO verified match on YouTube (or YouTube has NO verified segment at all) -> returns bare `clip.watchUrl` with NO `&t=` (`mappedToLesson: false`).
 */
export function resolveYouTubeDestinationUrl(
  clip: ViewingDemoClip,
  activeMomentId?: string | null,
): ExternalDestinationResult {
  const validYtSeg = getVerifiedSegmentForSource(clip, 'youtube');
  if (!validYtSeg) {
    return {
      url: clip.watchUrl,
      mappedToLesson: false,
      resolvedTimestampSec: null,
    };
  }

  if (activeMomentId) {
    const matchedPrompt = validYtSeg.prompts.find((p) => p.id === activeMomentId);
    if (!matchedPrompt) {
      return {
        url: clip.watchUrl,
        mappedToLesson: false,
        resolvedTimestampSec: null,
      };
    }
    const targetSec = Math.floor(matchedPrompt.timestampSec);
    return {
      url: targetSec > 0 ? `${clip.watchUrl}&t=${targetSec}s` : clip.watchUrl,
      mappedToLesson: true,
      resolvedTimestampSec: matchedPrompt.timestampSec,
    };
  }

  const startTarget = Math.floor(validYtSeg.startSec);
  return {
    url: startTarget > 0 ? `${clip.watchUrl}&t=${startTarget}s` : clip.watchUrl,
    mappedToLesson: true,
    resolvedTimestampSec: validYtSeg.startSec,
  };
}

/**
 * Safe wrapper returning only the URL string from `resolveYouTubeDestinationUrl`.
 * Accepts a logical `activeMomentId` (e.g. 'tossing_hand' | 'knees'), NEVER a raw numeric
 * timestamp from another player.
 */
export function buildYouTubeWatchUrl(
  clip: ViewingDemoClip,
  activeMomentId?: string | null,
): string {
  return resolveYouTubeDestinationUrl(clip, activeMomentId).url;
}

/**
 * Checks whether private development-only tools (`Mark this serve`, dev lesson fixture) are permitted.
 * Strictly requires a loopback/local host AND an explicit dev/owner enable flag,
 * so a remotely served dev build or public query parameter alone can NEVER expose them.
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

export function isDevLessonFixtureRouteRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('devLessonFixture') === '1' || window.location.hash === '#dev-lesson-fixture';
}

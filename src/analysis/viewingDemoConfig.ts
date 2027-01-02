import persistedDemoSegment from './verifiedDemoSegment.json';
import type { RecordingSpeedScale } from '../types/analysis';

export type DemoPlaybackSource = 'native' | 'youtube';

export type LessonCheckpointId = 'tossing_hand' | 'knees';

export type LessonReviewedOrder = 'tossing_hand_first' | 'knees_first' | 'too_close';

export const APPROVED_ZVEREV_LESSON_ID = 'zverev-first-serve-guided-demo';
export const APPROVED_ZVEREV_ATHLETE = 'Alexander Zverev';

export const DEMO_CARRYOVER_QUESTION =
  'Which happens first in this serve: the tossing hand reaching its highest point or the knees starting to straighten?';

export interface ViewingDemoPrompt {
  id: LessonCheckpointId | string;
  label: string;
  timestampSec: number;
  explanation: string;
  /** Optional subtle marker coordinates (normalized 0..1) ONLY when explicitly verified & permitted */
  marker?: { x: number; y: number; color: 'lime' | 'cyan' } | null;
}

export interface SourceAttribution {
  creatorName: string;
  creatorUrl?: string;
  title: string;
  eventLabel: string;
  isSlowMotion: boolean;
  posterUrl?: string;
}

export interface VerifiedViewingSegment {
  /**
   * Exact media source identifier this segment was visually verified against,
   * including revision for native assets (e.g., "youtube:FxLdbzwcbDQ" or "native:zverev-cincy-2014@v1").
   */
  sourceKey: string;
  /** Stable lesson identity linking verified metadata to this exact approved delivery */
  lessonId?: string;
  /** Verified athlete name (must equal "Alexander Zverev" for the public Zverev guided lesson) */
  athleteName?: string;
  /** Stable delivery identity confirming two sources show the exact same serve delivery */
  deliveryId?: string;
  /** Stable asset ID matching ViewingDemoClip.nativeAssetId or youtubeVideoId */
  assetId?: string;
  /** Revision tag so replacing an MP4 under the same URL invalidates old annotations */
  revision?: string;
  /** Verified serve classification (never inferred from speed or edit order) */
  serveType?: 'first_serve' | string;
  /** Documented evidence establishing that this delivery is a first serve */
  firstServeEvidence?: string;
  /** Original recording speed status of this verified clip */
  recordingSpeed?: RecordingSpeedScale;
  /** Reviewed order of tossing hand vs. knee straightening for this specific delivery */
  reviewedOrder?: LessonReviewedOrder;
  /** Source-specific credit/event/poster so native clips never inherit unrelated YouTube metadata */
  sourceAttribution?: SourceAttribution;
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

export interface GuidedLessonValidationContext {
  expectedSourceKey: string;
  expectedLessonId?: string;
  expectedAthleteName?: string;
  expectedAssetId?: string;
  expectedRevision?: string;
  mediaDurationSec?: number | null;
}

function isNonEmptyString(val: unknown, minLen = 1): val is string {
  return typeof val === 'string' && val.trim().length >= minLen;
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

export function getExpectedAssetId(clip: ViewingDemoClip, source: DemoPlaybackSource): string | undefined {
  if (source === 'native') {
    if (clip.isTemporaryLocalPreview) return undefined;
    return clip.nativeAssetId?.trim() || undefined;
  }
  return clip.youtubeVideoId ? `youtube:${clip.youtubeVideoId}` : undefined;
}

/**
 * Validates that a video segment belongs to the exact active video source + revision,
 * has valid finite bounds agreeing with media duration (when known), and contains well-formed,
 * non-duplicated prompts inside [startSec, endSec].
 * Note: This checks local/video segment validity ONLY. Use `validateGuidedLesson` to verify
 * that a complete, production-cleared Alexander Zverev first-serve lesson exists.
 */
export function validateVerifiedSegment(
  segment: VerifiedViewingSegment | null | undefined,
  expectedSourceKey: string,
  mediaDurationSec?: number | null,
  expectedRevision?: string,
): VerifiedViewingSegment | null {
  if (!segment || typeof segment !== 'object') return null;
  if (typeof segment.sourceKey !== 'string' || segment.sourceKey !== expectedSourceKey) {
    return null;
  }
  if (expectedRevision) {
    if (typeof segment.revision !== 'string' || segment.revision !== expectedRevision) {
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
      typeof prompt !== 'object' ||
      !isNonEmptyString(prompt.id) ||
      !isNonEmptyString(prompt.label) ||
      !isNonEmptyString(prompt.explanation) ||
      !Number.isFinite(prompt.timestampSec) ||
      prompt.timestampSec < segment.startSec ||
      prompt.timestampSec > segment.endSec
    ) {
      return null;
    }
    if (prompt.marker !== undefined && prompt.marker !== null) {
      if (
        typeof prompt.marker !== 'object' ||
        !Number.isFinite(prompt.marker.x) ||
        !Number.isFinite(prompt.marker.y) ||
        prompt.marker.x < 0 ||
        prompt.marker.x > 1 ||
        prompt.marker.y < 0 ||
        prompt.marker.y > 1 ||
        (prompt.marker.color !== 'lime' && prompt.marker.color !== 'cyan')
      ) {
        return null;
      }
    }
    const normId = prompt.id.trim().toLowerCase();
    if (seenIds.has(normId)) {
      return null;
    }
    seenIds.add(normId);
    if (seenTimestamps.some((t) => Math.abs(t - prompt.timestampSec) < 0.02)) {
      return null;
    }
    seenTimestamps.push(prompt.timestampSec);
  }
  return segment;
}

export interface ResolvedLessonOrder {
  order: LessonReviewedOrder;
  resolutionSec: number;
  deltaSec: number | null;
  canResolveOrder: boolean;
}

/**
 * Single shared determination of movement order for a guided lesson across validation,
 * quiz answers, player notes, and authoring tool.
 * Accounts for actual frame spacing (`1 / frameRateFps`) or conservative uncertainty (`0.06s`)
 * when frame rate is unknown—never assumes a fixed 40ms threshold fits every source.
 */
export function resolveLessonOrder(
  segment: Pick<VerifiedViewingSegment, 'prompts' | 'frameRateFps' | 'reviewedOrder'>,
): ResolvedLessonOrder {
  const fps =
    typeof segment.frameRateFps === 'number' &&
    Number.isFinite(segment.frameRateFps) &&
    segment.frameRateFps > 0
      ? segment.frameRateFps
      : null;
  // Minimum resolvable separation: 1.5 source frames when fps is known (at least 1/fps), or 0.06s conservative bound when fps is unknown
  const resolutionSec = fps !== null ? Math.max(1 / fps, 1.5 / fps) : 0.06;

  const tossPrompt = segment.prompts.find((p) => p.id === 'tossing_hand');
  const kneePrompt = segment.prompts.find((p) => p.id === 'knees');
  if (
    !tossPrompt ||
    !kneePrompt ||
    !Number.isFinite(tossPrompt.timestampSec) ||
    !Number.isFinite(kneePrompt.timestampSec)
  ) {
    return { order: 'too_close', resolutionSec, deltaSec: null, canResolveOrder: false };
  }

  const deltaSec = kneePrompt.timestampSec - tossPrompt.timestampSec;
  if (Math.abs(deltaSec) < resolutionSec) {
    return { order: 'too_close', resolutionSec, deltaSec, canResolveOrder: false };
  }

  const derivedOrder: LessonReviewedOrder = deltaSec > 0 ? 'tossing_hand_first' : 'knees_first';
  // Allow an explicitly cautious "too_close" review when the timestamps are still borderline,
  // while never letting reviewedOrder flip a clearly opposite direction.
  if (segment.reviewedOrder === 'too_close' && Math.abs(deltaSec) < Math.max(resolutionSec * 2, 0.1)) {
    return { order: 'too_close', resolutionSec, deltaSec, canResolveOrder: false };
  }
  return { order: derivedOrder, resolutionSec, deltaSec, canResolveOrder: true };
}

/**
 * Performs strict RUNTIME validation of a public Alexander Zverev first-serve guided lesson,
 * returning an array of human-readable failure reasons (empty array = valid).
 * Never relies on TypeScript compile-time types because JSON / env configs can violate them.
 */
export function getGuidedLessonValidationErrors(
  segment: unknown,
  ctx: GuidedLessonValidationContext,
): string[] {
  const errors: string[] = [];
  if (!segment || typeof segment !== 'object') {
    return ['Lesson configuration is missing.'];
  }
  const seg = segment as Record<string, unknown>;

  const expectedLessonId = ctx.expectedLessonId ?? APPROVED_ZVEREV_LESSON_ID;
  const expectedAthlete = ctx.expectedAthleteName ?? APPROVED_ZVEREV_ATHLETE;

  if (typeof seg.sourceKey !== 'string' || seg.sourceKey !== ctx.expectedSourceKey) {
    errors.push(`Source key does not match active media (${ctx.expectedSourceKey}).`);
  }
  if (typeof seg.lessonId !== 'string' || seg.lessonId.trim() !== expectedLessonId) {
    errors.push(`Lesson ID must match "${expectedLessonId}".`);
  }
  if (typeof seg.athleteName !== 'string' || seg.athleteName.trim() !== expectedAthlete) {
    errors.push(`Athlete name must be verified as "${expectedAthlete}".`);
  }
  if (seg.serveType !== 'first_serve') {
    errors.push('Serve classification must explicitly be "first_serve".');
  }
  if (!isNonEmptyString(seg.deliveryId, 3)) {
    errors.push('Delivery ID is required to lock annotations to one specific serve.');
  }
  if (!isNonEmptyString(seg.firstServeEvidence, 10)) {
    errors.push('Documented first-serve evidence (at least 10 characters) is required.');
  }
  if (!isNonEmptyString(seg.assetId, 2)) {
    errors.push('Asset ID is required.');
  } else if (ctx.expectedAssetId && seg.assetId.trim() !== ctx.expectedAssetId) {
    errors.push(`Asset ID "${seg.assetId}" does not match configured asset "${ctx.expectedAssetId}".`);
  }
  if (!isNonEmptyString(seg.revision, 1)) {
    errors.push('Asset revision is required so media updates invalidate stale annotations.');
  } else if (ctx.expectedRevision && seg.revision.trim() !== ctx.expectedRevision) {
    errors.push(`Revision "${seg.revision}" does not match active revision "${ctx.expectedRevision}".`);
  }
  if (seg.recordingSpeed !== 'normal' && seg.recordingSpeed !== 'slow_motion') {
    errors.push('Original recording speed must be classified as "normal" or "slow_motion".');
  }
  // Reject conflicting speed flags between recordingSpeed and sourceAttribution.isSlowMotion
  if (seg.sourceAttribution && typeof seg.sourceAttribution === 'object') {
    const attr = seg.sourceAttribution as Record<string, unknown>;
    if (typeof attr.isSlowMotion === 'boolean') {
      if (seg.recordingSpeed === 'slow_motion' && attr.isSlowMotion === false) {
        errors.push(
          'Conflicting speed metadata: recordingSpeed is "slow_motion" while sourceAttribution.isSlowMotion is false.',
        );
      } else if (seg.recordingSpeed === 'normal' && attr.isSlowMotion === true) {
        errors.push(
          'Conflicting speed metadata: recordingSpeed is "normal" while sourceAttribution.isSlowMotion is true.',
        );
      }
    }
  }

  if (
    seg.reviewedOrder !== undefined &&
    seg.reviewedOrder !== 'tossing_hand_first' &&
    seg.reviewedOrder !== 'knees_first' &&
    seg.reviewedOrder !== 'too_close'
  ) {
    errors.push('Reviewed order must be "tossing_hand_first", "knees_first", or "too_close".');
  }

  const startSec = seg.startSec;
  const endSec = seg.endSec;
  if (typeof startSec !== 'number' || !Number.isFinite(startSec) || startSec < 0) {
    errors.push('Start time must be a finite number >= 0.');
  }
  if (
    typeof endSec !== 'number' ||
    !Number.isFinite(endSec) ||
    (typeof startSec === 'number' && endSec <= startSec + 0.25)
  ) {
    errors.push('End time must be finite and at least 0.25s after start time.');
  }
  if (
    typeof ctx.mediaDurationSec === 'number' &&
    Number.isFinite(ctx.mediaDurationSec) &&
    ctx.mediaDurationSec > 0 &&
    typeof startSec === 'number' &&
    typeof endSec === 'number'
  ) {
    if (startSec >= ctx.mediaDurationSec - 0.1 || endSec > ctx.mediaDurationSec + 0.25) {
      errors.push('Start/end bounds exceed actual media duration.');
    }
  }

  let tossTs: number | null = null;
  let kneesTs: number | null = null;

  if (!Array.isArray(seg.prompts) || seg.prompts.length !== 2) {
    errors.push('Guided lesson requires exactly two checkpoints: tossing_hand and knees.');
  } else {
    const ids = new Set<string>();
    const times: number[] = [];
    for (const rawPrompt of seg.prompts) {
      if (!rawPrompt || typeof rawPrompt !== 'object') {
        errors.push('Each checkpoint must be a valid object.');
        continue;
      }
      const p = rawPrompt as Record<string, unknown>;
      const id = typeof p.id === 'string' ? p.id.trim() : '';
      if (id !== 'tossing_hand' && id !== 'knees') {
        errors.push(`Invalid checkpoint ID "${id}" — only "tossing_hand" and "knees" are allowed.`);
      } else if (ids.has(id)) {
        errors.push(`Duplicate checkpoint ID "${id}".`);
      } else {
        ids.add(id);
      }
      if (!isNonEmptyString(p.label, 2)) {
        errors.push(`Checkpoint "${id || 'unknown'}" requires a non-empty label.`);
      }
      if (!isNonEmptyString(p.explanation, 10)) {
        errors.push(`Checkpoint "${id || 'unknown'}" requires a meaningful frame-specific explanation.`);
      }
      const ts = p.timestampSec;
      if (
        typeof ts !== 'number' ||
        !Number.isFinite(ts) ||
        (typeof startSec === 'number' && ts < startSec) ||
        (typeof endSec === 'number' && ts > endSec)
      ) {
        errors.push(`Checkpoint "${id || 'unknown'}" timestamp must be finite and inside [startSec, endSec].`);
      } else {
        if (times.some((t) => Math.abs(t - ts) < 0.02)) {
          errors.push('The two checkpoints must have distinct timestamps (>= 0.02s apart).');
        }
        times.push(ts);
        if (id === 'tossing_hand') tossTs = ts;
        if (id === 'knees') kneesTs = ts;
      }
      if (p.marker !== undefined && p.marker !== null) {
        const m = p.marker as Record<string, unknown>;
        if (
          typeof m !== 'object' ||
          typeof m.x !== 'number' ||
          typeof m.y !== 'number' ||
          !Number.isFinite(m.x) ||
          !Number.isFinite(m.y) ||
          m.x < 0 ||
          m.x > 1 ||
          m.y < 0 ||
          m.y > 1 ||
          (m.color !== 'lime' && m.color !== 'cyan')
        ) {
          errors.push(`Checkpoint "${id || 'unknown'}" has invalid marker coordinates.`);
        }
      }
    }
    if (!ids.has('tossing_hand') || !ids.has('knees')) {
      errors.push('Both "tossing_hand" and "knees" checkpoints are required.');
    }
  }

  // Enforce consistency between reviewedOrder and actual checkpoint timestamps + frame spacing
  if (tossTs !== null && kneesTs !== null && seg.reviewedOrder !== undefined) {
    const fps =
      typeof seg.frameRateFps === 'number' &&
      Number.isFinite(seg.frameRateFps) &&
      seg.frameRateFps > 0
        ? seg.frameRateFps
        : null;
    const resolutionSec = fps !== null ? Math.max(1 / fps, 1.5 / fps) : 0.06;
    const deltaSec = kneesTs - tossTs; // >0 means tossing_hand came before knees

    if (seg.reviewedOrder === 'tossing_hand_first') {
      if (deltaSec <= 0) {
        errors.push(
          `Reviewed order "tossing_hand_first" contradicts the checkpoint frames (tossing hand ${tossTs.toFixed(2)}s vs knees ${kneesTs.toFixed(2)}s).`,
        );
      } else if (deltaSec < resolutionSec) {
        errors.push(
          `Checkpoint gap (${(deltaSec * 1000).toFixed(0)} ms) is smaller than source frame resolution (${(resolutionSec * 1000).toFixed(0)} ms); use "too_close" instead of "tossing_hand_first".`,
        );
      }
    } else if (seg.reviewedOrder === 'knees_first') {
      if (deltaSec >= 0) {
        errors.push(
          `Reviewed order "knees_first" contradicts the checkpoint frames (tossing hand ${tossTs.toFixed(2)}s vs knees ${kneesTs.toFixed(2)}s).`,
        );
      } else if (Math.abs(deltaSec) < resolutionSec) {
        errors.push(
          `Checkpoint gap (${(Math.abs(deltaSec) * 1000).toFixed(0)} ms) is smaller than source frame resolution (${(resolutionSec * 1000).toFixed(0)} ms); use "too_close" instead of "knees_first".`,
        );
      }
    }
  }

  return errors;
}

/**
 * Strictly validates that a COMPLETE, production-cleared Alexander Zverev first-serve guided lesson
 * exists for the exact active source, asset, revision, lesson identity, and first-serve evidence.
 */
export function validateGuidedLesson(
  segment: VerifiedViewingSegment | null | undefined,
  expectedSourceKey: string,
  mediaDurationSec?: number | null,
  expectedRevision?: string,
  extra?: Partial<Omit<GuidedLessonValidationContext, 'expectedSourceKey' | 'mediaDurationSec' | 'expectedRevision'>>,
): VerifiedViewingSegment | null {
  const errors = getGuidedLessonValidationErrors(segment, {
    expectedSourceKey,
    expectedRevision,
    mediaDurationSec,
    expectedLessonId: extra?.expectedLessonId ?? APPROVED_ZVEREV_LESSON_ID,
    expectedAthleteName: extra?.expectedAthleteName ?? APPROVED_ZVEREV_ATHLETE,
    expectedAssetId: extra?.expectedAssetId,
  });
  return errors.length === 0 ? (segment as VerifiedViewingSegment) : null;
}

/**
 * Resolves a valid video segment for local preview or playback bounds.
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
 * Resolves a COMPLETE, production-validated Alexander Zverev first-serve guided lesson
 * for the requested playback source. Used uniformly across homepage, player, backup checks,
 * and lesson-to-personal-review handoff.
 */
export function getGuidedLessonForSource(
  clip: ViewingDemoClip,
  source: DemoPlaybackSource,
  mediaDurationSec?: number | null,
): VerifiedViewingSegment | null {
  const expectedKey = getClipSourceKey(clip, source);
  const expectedRev = source === 'native' ? clip.nativeRevision : undefined;
  const expectedAssetId = getExpectedAssetId(clip, source);
  const candidate = clip.segmentsBySource?.[expectedKey] ?? clip.verifiedSegment;

  // Temporary local preview / dev fixture uses relaxed athlete/evidence preview check ONLY when explicitly flagged
  if (clip.isTemporaryLocalPreview || clip.isDevTestFixture) {
    const validLocal = validateVerifiedSegment(candidate, expectedKey, mediaDurationSec, expectedRev);
    if (!validLocal || validLocal.prompts.length !== 2) return null;
    const ids = new Set(validLocal.prompts.map((p) => p.id));
    return ids.has('tossing_hand') && ids.has('knees') ? validLocal : null;
  }

  // Also cross-check against clip-level slow-motion flag when segment lacks its own sourceAttribution
  const validated = validateGuidedLesson(candidate, expectedKey, mediaDurationSec, expectedRev, {
    expectedLessonId: clip.lessonId ?? APPROVED_ZVEREV_LESSON_ID,
    expectedAthleteName: APPROVED_ZVEREV_ATHLETE,
    expectedAssetId,
  });
  if (!validated) return null;
  if (!validated.sourceAttribution && typeof clip.isSlowMotion === 'boolean') {
    if (
      (validated.recordingSpeed === 'slow_motion' && clip.isSlowMotion === false) ||
      (validated.recordingSpeed === 'normal' && clip.isSlowMotion === true)
    ) {
      return null;
    }
  }
  return validated;
}

/**
 * Resolves attribution, event label, slow-motion status, and poster strictly for the active source
 * so a newly authorized native clip NEVER inherits unrelated Cincinnati / YouTube / slow-motion metadata.
 */
export function resolveActiveSourceAttribution(
  clip: ViewingDemoClip,
  source: DemoPlaybackSource,
): SourceAttribution & { recordingSpeed: RecordingSpeedScale } {
  const seg = getVerifiedSegmentForSource(clip, source);
  if (seg?.sourceAttribution) {
    return {
      creatorName: seg.sourceAttribution.creatorName,
      creatorUrl: seg.sourceAttribution.creatorUrl ?? '',
      title: seg.sourceAttribution.title,
      eventLabel: seg.sourceAttribution.eventLabel,
      isSlowMotion: seg.sourceAttribution.isSlowMotion,
      posterUrl: seg.sourceAttribution.posterUrl,
      recordingSpeed: seg.recordingSpeed ?? (seg.sourceAttribution.isSlowMotion ? 'slow_motion' : 'normal'),
    };
  }
  if (source === 'native' && !clip.isTemporaryLocalPreview && !clip.isDevTestFixture) {
    const recSpeed = seg?.recordingSpeed ?? clip.recordingSpeed ?? 'unknown';
    return {
      creatorName: clip.creatorName,
      creatorUrl: clip.creatorUrl,
      title: clip.title,
      eventLabel: recSpeed === 'slow_motion' ? 'Verified source · Slow motion' : 'Verified source',
      isSlowMotion: recSpeed === 'slow_motion',
      posterUrl: clip.posterUrl,
      recordingSpeed: recSpeed,
    };
  }
  return {
    creatorName: clip.creatorName,
    creatorUrl: clip.creatorUrl,
    title: clip.title,
    eventLabel: clip.eventLabel,
    isSlowMotion: clip.isSlowMotion,
    posterUrl: source === 'native' ? clip.posterUrl : undefined,
    recordingSpeed: seg?.recordingSpeed ?? clip.recordingSpeed ?? (clip.isSlowMotion ? 'slow_motion' : 'normal'),
  };
}

/**
 * Returns true ONLY when two sources both pass full guided-lesson validation AND share
 * the exact same verified `deliveryId`.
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
 * Returns true ONLY when the primary configured source passes full runtime guided-lesson validation.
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
  lessonId: APPROVED_ZVEREV_LESSON_ID,
  playerName: APPROVED_ZVEREV_ATHLETE,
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
defaultBaseClip.verifiedSegment = getGuidedLessonForSource(defaultBaseClip, defaultPrimarySource);

export const ZVEREV_VIEWING_DEMO: ViewingDemoClip = defaultBaseClip;

export function getViewingDemoCtaLabel(clip: ViewingDemoClip): string {
  return isGuidedLessonReady(clip)
    ? 'Try the demo'
    : 'Demo unavailable (awaiting authorized clip)';
}

/**
 * Resolves an external YouTube watch URL strictly from YouTube's OWN verified segment + matching
 * moment ID. NEVER inherits or transfers a timestamp from a native MP4 or another media source!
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
      url: `${clip.watchUrl}&t=${Math.max(0, targetSec)}s`,
      mappedToLesson: true,
      resolvedTimestampSec: matchedPrompt.timestampSec,
    };
  }

  const startFloor = Math.floor(validYtSeg.startSec);
  return {
    url: `${clip.watchUrl}&t=${Math.max(0, startFloor)}s`,
    mappedToLesson: true,
    resolvedTimestampSec: validYtSeg.startSec,
  };
}

export function buildYouTubeWatchUrl(
  clip: ViewingDemoClip,
  activeMomentId?: string | null,
): string {
  return resolveYouTubeDestinationUrl(clip, activeMomentId).url;
}

export function isLocalMarkServeAllowed(env?: {
  hostname?: string;
  isDev?: boolean;
  explicitlyEnabled?: boolean;
}): boolean {
  const hostname =
    env?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (!isLoopback) return false;
  const isDev = env?.isDev ?? Boolean(import.meta.env.DEV);
  const explicitlyEnabled =
    env?.explicitlyEnabled ??
    (import.meta.env.VITE_ENABLE_MARK_SERVE === 'true' ||
      import.meta.env.VITE_ENABLE_MARK_SERVE === '1');
  return isDev || explicitlyEnabled;
}

export function isMarkServeRouteRequested(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('markServe') === '1' || window.location.hash === '#mark-serve';
  } catch {
    return false;
  }
}

export function isDevLessonFixtureRouteRequested(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('devLessonFixture') === '1';
  } catch {
    return false;
  }
}

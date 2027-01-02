import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { runServeAnalysisPipeline } from './analysis/pipeline';
import { analyzeConsistencySet, suggestUnusedTrimWindow } from './analysis/consistencyAnalyzer';
import type { BaselinePracticeSet } from './analysis/practiceSetComparison';
import {
  ACTIVE_VERIFIED_REFERENCE,
  loadValidatedPrecomputedReference,
  type VerifiedReferenceDescriptor,
} from './analysis/precomputedDemo';
import { applyUserEventOverride } from './analysis/serveTimingDetector';
import {
  DEMO_CARRYOVER_QUESTION,
  isGuidedLessonReady,
  isLocalMarkServeAllowed,
  isMarkServeRouteRequested,
  ZVEREV_VIEWING_DEMO,
  type ViewingDemoClip,
} from './analysis/viewingDemoConfig';
const CompareScreen = lazy(() =>
  import('./components/CompareScreen').then((m) => ({ default: m.CompareScreen })),
);
const ConsistencyScreen = lazy(() =>
  import('./components/ConsistencyScreen').then((m) => ({ default: m.ConsistencyScreen })),
);
const ForehandReviewScreen = lazy(() =>
  import('./components/ForehandReviewScreen').then((m) => ({ default: m.ForehandReviewScreen })),
);
const ForehandCompareScreen = lazy(() =>
  import('./components/ForehandCompareScreen').then((m) => ({ default: m.ForehandCompareScreen })),
);
const LocalReferenceViewer = lazy(() =>
  import('./components/LocalReferenceViewer').then((m) => ({ default: m.LocalReferenceViewer })),
);
import type { MarkedServePreviewPayload } from './components/MarkServeDevTool';
const MarkServeDevTool = lazy(() =>
  import('./components/MarkServeDevTool').then((m) => ({ default: m.MarkServeDevTool })),
);
const MethodPrivacyScreen = lazy(() =>
  import('./components/MethodPrivacyScreen').then((m) => ({ default: m.MethodPrivacyScreen })),
);
import { ReviewScreen } from './components/ReviewScreen';
import { SetupScreen } from './components/SetupScreen';
import { StartScreen } from './components/StartScreen';
import { TopNav } from './components/TopNav';
import type { LessonHandoffPayload } from './components/WatchZverevScreen';
const WatchZverevScreen = lazy(() =>
  import('./components/WatchZverevScreen').then((m) => ({ default: m.WatchZverevScreen })),
);
import { releaseVideoObjectUrl } from './privacy/privacyGuard';
import { captureLocalFrameThumbnail } from './video/frameExtractor';
import { getEffectiveSourceFingerprint, loadLocalVideoMetadata } from './video/videoLoader';
import type {
  AnalysisProgress,
  AppScreen,
  AthleteContext,
  DominantHand,
  PracticeServeSlot,
  RecordingSpeedScale,
  ServeResultTag,
  ServeTimingAnalysis,
  TrimWindow,
  VideoMetadata,
} from './types/analysis';
import type { ForehandSwingAttempt, ShotType } from './types/forehand';

const DEFAULT_CONTEXT: AthleteContext = {
  dominantHand: 'right',
  movement: 'tennis_serve',
  recordingSpeed: 'unknown',
  blindValidationMode: false,
};

interface ComparisonTargetState {
  video: VideoMetadata;
  analysis: ServeTimingAnalysis;
}

interface PendingConsistencySlotState {
  slotIndex: 0 | 1 | 2;
  video: VideoMetadata;
  trimWindow: TrimWindow;
  context: AthleteContext;
  /** True when reusing Serve 1's existing objectUrl (so canceling must not revoke Serve 1's video) */
  reusesExistingUrl: boolean;
}

export interface AppProps {
  /** Optional override used in automated tests to exercise verified-reference comparison wiring */
  verifiedReferenceOverride?: VerifiedReferenceDescriptor | null;
  /** Optional override for the viewing-only demo configuration */
  viewingDemoOverride?: ViewingDemoClip;
}

export function App({
  verifiedReferenceOverride,
  viewingDemoOverride = ZVEREV_VIEWING_DEMO,
}: AppProps = {}) {
  const verifiedReference =
    verifiedReferenceOverride !== undefined ? verifiedReferenceOverride : ACTIVE_VERIFIED_REFERENCE;

  const [markServeMode, setMarkServeMode] = useState<boolean>(
    () => isLocalMarkServeAllowed() && isMarkServeRouteRequested(),
  );
  const [sessionDemoPreview, setSessionDemoPreview] =
    useState<MarkedServePreviewPayload | null>(null);
  const tempDemoObjectUrlRef = useRef<string | null>(null);

  const activeViewingDemo: ViewingDemoClip = sessionDemoPreview
    ? sessionDemoPreview.mode === 'local_file' && sessionDemoPreview.localObjectUrl
      ? {
          ...viewingDemoOverride,
          nativeVideoUrl: sessionDemoPreview.localObjectUrl,
          isTemporaryLocalPreview: true,
          isSlowMotion: sessionDemoPreview.isSlowMotion,
          eventLabel: sessionDemoPreview.isSlowMotion
            ? 'Local preview · Slow motion'
            : 'Local preview',
          verifiedSegment: sessionDemoPreview.segment,
        }
      : {
          ...viewingDemoOverride,
          verifiedSegment: sessionDemoPreview.segment,
        }
    : viewingDemoOverride;

  const [screen, setScreen] = useState<AppScreen>('start');
  const [startGuideOpen, setStartGuideOpen] = useState(false);

  // Serve A (primary athlete serve)
  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [trimWindow, setTrimWindow] = useState<TrimWindow>({ startSec: 0, endSec: 0 });
  const [athleteContext, setAthleteContext] = useState<AthleteContext>(DEFAULT_CONTEXT);
  const [analysis, setAnalysis] = useState<ServeTimingAnalysis | null>(null);
  const [primaryResultTag, setPrimaryResultTag] = useState<ServeResultTag | null>(null);
  const [lessonHandoff, setLessonHandoff] = useState<LessonHandoffPayload | null>(null);
  const [watchCheckpointId, setWatchCheckpointId] = useState<string | null>(null);
  const [watchReturnToReview, setWatchReturnToReview] = useState<boolean>(false);

  // 3-Serve Practice Sets (non-destructive First set & optional Next set)
  type PracticeSlotsTuple = [
    PracticeServeSlot | null,
    PracticeServeSlot | null,
    PracticeServeSlot | null,
  ];
  const [firstSetSlots, setFirstSetSlots] = useState<PracticeSlotsTuple>([null, null, null]);
  const [nextSetSlots, setNextSetSlots] = useState<PracticeSlotsTuple | null>(null);
  const [activePracticeSetKey, setActivePracticeSetKey] = useState<'first' | 'next'>('first');
  const activePracticeSetKeyRef = useRef<'first' | 'next'>('first');
  const [baselineCapturedAtIso, setBaselineCapturedAtIso] = useState<string>('');
  const [isSelectingNextSet, setIsSelectingNextSet] = useState(false);
  const isSelectingNextSetRef = useRef(false);

  const practiceSlots: PracticeSlotsTuple =
    activePracticeSetKey === 'next' && nextSetSlots ? nextSetSlots : firstSetSlots;

  const setPracticeSlots = useCallback(
    (updater: PracticeSlotsTuple | ((prev: PracticeSlotsTuple) => PracticeSlotsTuple)) => {
      if (activePracticeSetKeyRef.current === 'next') {
        setNextSetSlots((prev) => {
          const base: PracticeSlotsTuple = prev ?? [null, null, null];
          return typeof updater === 'function' ? updater(base) : updater;
        });
      } else {
        setFirstSetSlots((prev) => (typeof updater === 'function' ? updater(prev) : updater));
      }
    },
    [],
  );

  const baselineSet = useMemo<BaselinePracticeSet | null>(() => {
    if (!nextSetSlots || !firstSetSlots.some((s) => s !== null)) return null;
    return {
      slots: firstSetSlots,
      report: analyzeConsistencySet(firstSetSlots),
      capturedAtIso: baselineCapturedAtIso,
    };
  }, [firstSetSlots, nextSetSlots, baselineCapturedAtIso]);

  // Explicit shot type at entry ('serve' default) + independent Forehand Review session
  const [shotType, setShotType] = useState<ShotType>('serve');
  const [forehandSwingA, setForehandSwingA] = useState<ForehandSwingAttempt | null>(null);
  const [forehandSwingB, setForehandSwingB] = useState<ForehandSwingAttempt | null>(null);
  const [activeForehandLabel, setActiveForehandLabel] = useState<'A' | 'B'>('A');
  const forehandOwnedUrlsRef = useRef<Set<string>>(new Set());
  const forehandLoadSeqRef = useRef(0);
  const [activeReviewSlotIndex, setActiveReviewSlotIndex] = useState<0 | 1 | 2 | null>(null);
  const [compareReturnScreen, setCompareReturnScreen] = useState<'review' | 'consistency'>('review');
  const [restoredReviewState, setRestoredReviewState] = useState<{
    timeSec: number;
    focus: 'timing' | 'toss_peak' | 'leg_extension';
  } | null>(null);
  const latestReviewStateRef = useRef<{
    timeSec: number;
    focus: 'timing' | 'toss_peak' | 'leg_extension';
  } | null>(null);
  const [pendingConsistencySlot, setPendingConsistencySlot] =
    useState<PendingConsistencySlotState | null>(null);
  const [isAnalyzingConsistencySlot, setIsAnalyzingConsistencySlot] = useState(false);
  const [consistencyProgress, setConsistencyProgress] = useState<AnalysisProgress | null>(null);
  const [consistencyError, setConsistencyError] = useState<string | null>(null);

  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [batchStatusLabel, setBatchStatusLabel] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Serve B (committed comparison target)
  const [comparisonTarget, setComparisonTarget] = useState<ComparisonTargetState | null>(null);
  const [comparisonSource, setComparisonSource] = useState<ComparisonTargetState | null>(null);
  const [isPreparingComparison, setIsPreparingComparison] = useState(false);
  const [comparisonProgressText, setComparisonProgressText] = useState<string | null>(null);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  // Serve B independent setup staging (trim + dominant hand + safe cancellation without losing Serve A)
  const [pendingServeBVideo, setPendingServeBVideo] = useState<VideoMetadata | null>(null);
  const [pendingServeBTrim, setPendingServeBTrim] = useState<TrimWindow>({ startSec: 0, endSec: 0 });
  const [pendingServeBContext, setPendingServeBContext] = useState<AthleteContext>(DEFAULT_CONTEXT);
  const [isAnalyzingServeB, setIsAnalyzingServeB] = useState(false);
  const [serveBProgress, setServeBProgress] = useState<AnalysisProgress | null>(null);
  const [serveBError, setServeBError] = useState<string | null>(null);
  const [serveBReturnScreen, setServeBReturnScreen] = useState<'review' | 'compare'>('review');

  const abortControllerRef = useRef<AbortController | null>(null);
  const compareAbortRef = useRef<AbortController | null>(null);
  const consistencyAbortRef = useRef<AbortController | null>(null);
  const currentObjectUrlRef = useRef<string | null>(null);
  const refObjectUrlRef = useRef<string | null>(null);
  const pendingServeBUrlRef = useRef<string | null>(null);
  const consistencyOwnedUrlsRef = useRef<Set<string>>(new Set());
  // Monotonic run guards preventing stale async results from leaking across sessions
  const activeRunIdRef = useRef<number>(0);
  const compareRunIdRef = useRef<number>(0);
  const consistencyRunIdRef = useRef<number>(0);
  // Monotonic per-serve, per-event edit sequence preventing late thumbnails from reversing Undo or overwriting newer edits
  const overrideEditSeqRef = useRef<Record<string, number>>({});

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);

  useEffect(() => {
    const ownedConsistencyUrls = consistencyOwnedUrlsRef.current;
    return () => {
      activeRunIdRef.current += 1;
      compareRunIdRef.current += 1;
      consistencyRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      compareAbortRef.current?.abort();
      consistencyAbortRef.current?.abort();
      releaseVideoObjectUrl(currentObjectUrlRef.current);
      releaseVideoObjectUrl(refObjectUrlRef.current);
      releaseVideoObjectUrl(pendingServeBUrlRef.current);
      releaseVideoObjectUrl(tempDemoObjectUrlRef.current);
      ownedConsistencyUrls.forEach((url) => releaseVideoObjectUrl(url));
      ownedConsistencyUrls.clear();
    };
  }, []);

  const clearPendingServeB = useCallback(() => {
    compareRunIdRef.current += 1;
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    releaseVideoObjectUrl(pendingServeBUrlRef.current);
    pendingServeBUrlRef.current = null;
    setPendingServeBVideo(null);
    setPendingServeBTrim({ startSec: 0, endSec: 0 });
    setPendingServeBContext(DEFAULT_CONTEXT);
    setIsAnalyzingServeB(false);
    setServeBProgress(null);
    setServeBError(null);
  }, []);

  const clearCurrentSession = useCallback(
    (openGuide: boolean = false) => {
      activeRunIdRef.current += 1;
      compareRunIdRef.current += 1;
      consistencyRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      compareAbortRef.current?.abort();
      compareAbortRef.current = null;
      consistencyAbortRef.current?.abort();
      consistencyAbortRef.current = null;
      releaseVideoObjectUrl(currentObjectUrlRef.current);
      currentObjectUrlRef.current = null;
      releaseVideoObjectUrl(refObjectUrlRef.current);
      refObjectUrlRef.current = null;
      releaseVideoObjectUrl(pendingServeBUrlRef.current);
      pendingServeBUrlRef.current = null;
      releaseVideoObjectUrl(tempDemoObjectUrlRef.current);
      tempDemoObjectUrlRef.current = null;
      consistencyOwnedUrlsRef.current.forEach((url) => releaseVideoObjectUrl(url));
      consistencyOwnedUrlsRef.current.clear();
      forehandLoadSeqRef.current += 1;
      forehandOwnedUrlsRef.current.forEach((url) => releaseVideoObjectUrl(url));
      forehandOwnedUrlsRef.current.clear();
      setForehandSwingA(null);
      setForehandSwingB(null);
      setActiveForehandLabel('A');
      setSessionDemoPreview(null);
      setVideo(null);
      setTrimWindow({ startSec: 0, endSec: 0 });
      setAthleteContext(DEFAULT_CONTEXT);
      setAnalysis(null);
      setPrimaryResultTag(null);
      setLessonHandoff(null);
      setWatchCheckpointId(null);
      setWatchReturnToReview(false);
      setFirstSetSlots([null, null, null]);
      setNextSetSlots(null);
      activePracticeSetKeyRef.current = 'first';
      setActivePracticeSetKey('first');
      setBaselineCapturedAtIso('');
      setIsSelectingNextSet(false);
      isSelectingNextSetRef.current = false;
      setActiveReviewSlotIndex(null);
      setPendingConsistencySlot(null);
      setIsAnalyzingConsistencySlot(false);
      setConsistencyProgress(null);
      setConsistencyError(null);
      setComparisonTarget(null);
      setComparisonSource(null);
      setPendingServeBVideo(null);
      setPendingServeBTrim({ startSec: 0, endSec: 0 });
      setPendingServeBContext(DEFAULT_CONTEXT);
      setIsAnalyzingServeB(false);
      setServeBProgress(null);
      setServeBError(null);
      setIsAnalyzing(false);
      setProgress(null);
      setAnalysisError(null);
      setUploadError(null);
      setIsPreparingComparison(false);
      setComparisonProgressText(null);
      setComparisonError(null);
      setStartGuideOpen(openGuide);
      setScreen('start');
    },
    [],
  );

  const executeAnalysis = useCallback(
    async (
      targetVideo: VideoMetadata,
      targetTrim: TrimWindow,
      dominantHand: DominantHand,
      recordingSpeed: RecordingSpeedScale = 'unknown',
    ) => {
      const runId = ++activeRunIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsAnalyzing(true);
      setAnalysisError(null);
      setAnalysis(null);
      setProgress({
        stage: 'loading_model',
        fraction: 0.03,
        currentFrame: 0,
        totalFramesEstimate: 0,
        message: 'Loading pose model on your device...',
      });

      try {
        const result = await runServeAnalysisPipeline({
          video: targetVideo,
          trimWindow: targetTrim,
          dominantHand,
          recordingSpeed,
          signal: controller.signal,
          onProgress: (p) => {
            if (activeRunIdRef.current === runId) {
              setProgress(p);
            }
          },
        });

        if (!controller.signal.aborted && activeRunIdRef.current === runId) {
          setAnalysis(result);
          setActiveReviewSlotIndex(null);
          const finishingNextSet = isSelectingNextSetRef.current;
          if (finishingNextSet) {
            isSelectingNextSetRef.current = false;
            setIsSelectingNextSet(false);
            activePracticeSetKeyRef.current = 'next';
            setActivePracticeSetKey('next');
            setBaselineCapturedAtIso((prev) => prev || new Date().toISOString());
            const slot0: PracticeServeSlot = {
              slotIndex: 0,
              label: 'Serve 1',
              video: { ...targetVideo, displayLabel: 'Serve 1' },
              trimWindow: targetTrim,
              dominantHand,
              recordingSpeed,
              resultTag: null,
              analysis: result,
            };
            setNextSetSlots([slot0, null, null]);
          } else {
            setPracticeSlots((prev) => {
              const slot0: PracticeServeSlot = {
                slotIndex: 0,
                label: 'Serve 1',
                video: { ...targetVideo, displayLabel: 'Serve 1' },
                trimWindow: targetTrim,
                dominantHand,
                recordingSpeed,
                resultTag: prev[0]?.resultTag ?? primaryResultTag,
                analysis: result,
              };
              return [slot0, prev[1], prev[2]];
            });
          }
          setScreen(finishingNextSet ? 'consistency' : 'review');
        }
      } catch (err) {
        if (activeRunIdRef.current !== runId) return;
        if (err instanceof DOMException && err.name === 'AbortError') {
          setAnalysisError('Analysis cancelled. Adjust your clip or tap Analyze serve to run again.');
        } else {
          const msg =
            err instanceof Error
              ? err.message
              : 'Unexpected error while analyzing video frames locally.';
          setAnalysisError(msg);
        }
      } finally {
        if (activeRunIdRef.current === runId) {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          setIsAnalyzing(false);
        }
      }
    },
    [primaryResultTag, setPracticeSlots],
  );

  const handleSelectFile = useCallback(async (file: File) => {
    const loadToken = ++activeRunIdRef.current;
    compareRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setAnalysis(null);
    setPrimaryResultTag(null);
    setActiveReviewSlotIndex(null);
    setComparisonTarget(null);
    setComparisonSource(null);
    releaseVideoObjectUrl(refObjectUrlRef.current);
    refObjectUrlRef.current = null;
    releaseVideoObjectUrl(pendingServeBUrlRef.current);
    pendingServeBUrlRef.current = null;
    setPendingServeBVideo(null);
    setIsAnalyzingServeB(false);
    setServeBProgress(null);
    setServeBError(null);
    setComparisonError(null);
    setUploadError(null);
    setStartGuideOpen(false);
    setIsLoadingVideo(true);

    try {
      const metadata = await loadLocalVideoMetadata(file);
      if (activeRunIdRef.current !== loadToken) {
        releaseVideoObjectUrl(metadata.objectUrl);
        return;
      }

      if (
        currentObjectUrlRef.current &&
        !consistencyOwnedUrlsRef.current.has(currentObjectUrlRef.current)
      ) {
        releaseVideoObjectUrl(currentObjectUrlRef.current);
      }
      currentObjectUrlRef.current = metadata.objectUrl;

      setVideo(metadata);
      setTrimWindow({
        startSec: 0,
        endSec: metadata.durationSec,
      });
      setAthleteContext((prev) => ({
        ...DEFAULT_CONTEXT,
        dominantHand: prev.dominantHand,
      }));
      setScreen('setup');
    } catch (err) {
      if (activeRunIdRef.current !== loadToken) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not read this video file. Please choose a valid MP4, MOV, or WebM video.';
      setUploadError(msg);
      setScreen('start');
    } finally {
      if (activeRunIdRef.current === loadToken) {
        setIsLoadingVideo(false);
      }
    }
  }, []);

  /**
   * Opens independent Serve B setup (separate trim window + separate racket-hand selector)
   * before running pose detection, so Serve B never silently inherits Serve A's handedness
   * or analyzes the entire un-trimmed file. Canceling returns cleanly without touching Serve A.
   */
  const handleSelectComparisonFile = useCallback(
    async (file: File, returnTo: 'review' | 'compare' = 'review') => {
      if (!video || !analysis) return;

      const sessionRunId = activeRunIdRef.current;
      const compareToken = ++compareRunIdRef.current;
      compareAbortRef.current?.abort();
      compareAbortRef.current = null;

      setComparisonError(null);
      setServeBError(null);
      setIsPreparingComparison(true);
      setComparisonProgressText('Opening Serve B on your device...');

      try {
        const baseMeta = await loadLocalVideoMetadata(file);
        if (
          activeRunIdRef.current !== sessionRunId ||
          compareRunIdRef.current !== compareToken
        ) {
          releaseVideoObjectUrl(baseMeta.objectUrl);
          return;
        }

        const serveBMeta: VideoMetadata = {
          ...baseMeta,
          isReferenceClip: false,
          displayLabel: 'Serve B',
        };

        releaseVideoObjectUrl(pendingServeBUrlRef.current);
        pendingServeBUrlRef.current = serveBMeta.objectUrl;

        setPendingServeBVideo(serveBMeta);
        setPendingServeBTrim({ startSec: 0, endSec: serveBMeta.durationSec });
        setPendingServeBContext({
          dominantHand: athleteContext.dominantHand,
          movement: 'tennis_serve',
          recordingSpeed: 'unknown',
          blindValidationMode: false,
        });
        setServeBReturnScreen(returnTo);
        setScreen('compare_setup');
      } catch (err) {
        if (
          activeRunIdRef.current !== sessionRunId ||
          compareRunIdRef.current !== compareToken
        ) {
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not read Serve B video. Please choose a valid MP4, MOV, or WebM clip.';
        setComparisonError(msg);
      } finally {
        if (
          activeRunIdRef.current === sessionRunId &&
          compareRunIdRef.current === compareToken
        ) {
          setIsPreparingComparison(false);
          setComparisonProgressText(null);
        }
      }
    },
    [video, analysis, athleteContext.dominantHand],
  );

  const handleStartServeBAnalysis = useCallback(async () => {
    if (!video || !analysis || !pendingServeBVideo) return;

    const sessionRunId = activeRunIdRef.current;
    const compareToken = ++compareRunIdRef.current;
    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;

    setIsAnalyzingServeB(true);
    setServeBError(null);
    setServeBProgress({
      stage: 'loading_model',
      fraction: 0.03,
      currentFrame: 0,
      totalFramesEstimate: 0,
      message: 'Loading pose model on your device...',
    });

    try {
      const serveBResult = await runServeAnalysisPipeline({
        video: pendingServeBVideo,
        trimWindow: pendingServeBTrim,
        dominantHand: pendingServeBContext.dominantHand,
        recordingSpeed: pendingServeBContext.recordingSpeed ?? 'unknown',
        signal: controller.signal,
        onProgress: (p) => {
          if (
            !controller.signal.aborted &&
            activeRunIdRef.current === sessionRunId &&
            compareRunIdRef.current === compareToken
          ) {
            setServeBProgress(p);
          }
        },
      });

      if (
        controller.signal.aborted ||
        activeRunIdRef.current !== sessionRunId ||
        compareRunIdRef.current !== compareToken
      ) {
        return;
      }

      // Commit Serve B without touching Serve A's video, trim, handedness, or manual overrides
      const committedVideo = pendingServeBVideo;
      releaseVideoObjectUrl(refObjectUrlRef.current);
      refObjectUrlRef.current = committedVideo.objectUrl;
      pendingServeBUrlRef.current = null;

      setComparisonTarget({
        video: committedVideo,
        analysis: serveBResult,
      });
      setPendingServeBVideo(null);
      setServeBProgress(null);
      setServeBError(null);
      setScreen('compare');
    } catch (err) {
      if (
        activeRunIdRef.current !== sessionRunId ||
        compareRunIdRef.current !== compareToken
      ) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        setServeBError('Serve B analysis cancelled. Adjust trim or hand, or cancel back to your first serve.');
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unexpected error while analyzing Serve B frames locally.';
        setServeBError(msg);
      }
    } finally {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
      }
      if (
        activeRunIdRef.current === sessionRunId &&
        compareRunIdRef.current === compareToken
      ) {
        setIsAnalyzingServeB(false);
      }
    }
  }, [
    video,
    analysis,
    pendingServeBVideo,
    pendingServeBTrim,
    pendingServeBContext.dominantHand,
    pendingServeBContext.recordingSpeed,
  ]);

  const handleCancelServeBAnalysis = useCallback(() => {
    compareRunIdRef.current += 1;
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    setIsAnalyzingServeB(false);
    setServeBError('Serve B analysis cancelled. Adjust trim or hand, or cancel back to your first serve.');
  }, []);

  const handleCancelServeBSetup = useCallback(() => {
    clearPendingServeB();
    if (serveBReturnScreen === 'compare' && comparisonTarget) {
      setScreen('compare');
    } else {
      setScreen('review');
    }
  }, [clearPendingServeB, serveBReturnScreen, comparisonTarget]);

  /**
   * Wired handler for ReviewScreen's onCompareWithVerifiedReference.
   * Active ONLY when a verified, authorized, normal-speed reference clip is bundled (hidden when
   * only the YouTube viewing demo is available). Preserves the athlete's current video, trim,
   * dominant hand, and manually corrected frames intact!
   */
  const handleCompareWithVerifiedReference = useCallback(async () => {
    if (!video || !analysis || !verifiedReference) return;

    const sessionRunId = activeRunIdRef.current;
    const compareToken = ++compareRunIdRef.current;
    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;

    setIsPreparingComparison(true);
    setComparisonError(null);
    setComparisonProgressText(`Loading ${verifiedReference.playerName}’s first serve...`);

    try {
      const resp = await fetch(verifiedReference.videoUrl, { signal: controller.signal });
      if (!resp.ok) {
        throw new Error(
          `Could not load ${verifiedReference.playerName}’s reference clip (HTTP ${resp.status}).`,
        );
      }
      const bytes = await resp.arrayBuffer();
      const refFile = new File([bytes], `${verifiedReference.id}.mp4`, { type: 'video/mp4' });
      const baseMeta = await loadLocalVideoMetadata(refFile);

      if (
        controller.signal.aborted ||
        activeRunIdRef.current !== sessionRunId ||
        compareRunIdRef.current !== compareToken
      ) {
        releaseVideoObjectUrl(baseMeta.objectUrl);
        return;
      }

      const refMeta: VideoMetadata = {
        ...baseMeta,
        isReferenceClip: true,
        displayLabel: verifiedReference.playerName,
        subtitle: verifiedReference.subtitle,
        creditLine: verifiedReference.creditLine,
      };
      const refTrim: TrimWindow = { startSec: 0, endSec: refMeta.durationSec };

      let refAnalysis = await loadValidatedPrecomputedReference({
        precomputedUrl: verifiedReference.precomputedUrl,
        videoBytes: bytes,
        trim: refTrim,
        dominantHand: verifiedReference.dominantHand,
        expectedPlayerName: verifiedReference.playerName,
        signal: controller.signal,
      });

      if (!refAnalysis) {
        setComparisonProgressText(`Analyzing ${verifiedReference.playerName} on your device...`);
        refAnalysis = await runServeAnalysisPipeline({
          video: refMeta,
          trimWindow: refTrim,
          dominantHand: verifiedReference.dominantHand,
          signal: controller.signal,
          onProgress: (p) => {
            if (
              !controller.signal.aborted &&
              activeRunIdRef.current === sessionRunId &&
              compareRunIdRef.current === compareToken
            ) {
              setComparisonProgressText(
                p.currentFrame > 0
                  ? `Analyzing ${verifiedReference.playerName} (${p.currentFrame} frames)...`
                  : p.message,
              );
            }
          },
        });
      }

      if (
        controller.signal.aborted ||
        activeRunIdRef.current !== sessionRunId ||
        compareRunIdRef.current !== compareToken
      ) {
        releaseVideoObjectUrl(refMeta.objectUrl);
        return;
      }

      releaseVideoObjectUrl(refObjectUrlRef.current);
      refObjectUrlRef.current = refMeta.objectUrl;
      setComparisonTarget({
        video: refMeta,
        analysis: refAnalysis,
      });
      setScreen('compare');
    } catch (err) {
      if (
        controller.signal.aborted ||
        activeRunIdRef.current !== sessionRunId ||
        compareRunIdRef.current !== compareToken
      ) {
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : `Could not prepare ${verifiedReference.playerName} comparison.`;
      setComparisonError(msg);
    } finally {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
      }
      if (
        activeRunIdRef.current === sessionRunId &&
        compareRunIdRef.current === compareToken
      ) {
        setIsPreparingComparison(false);
        setComparisonProgressText(null);
      }
    }
  }, [video, analysis, verifiedReference]);

  // Changing trim window or dominant hand after a review invalidates stale Serve A results immediately
  const handleChangeTrim = useCallback((next: TrimWindow) => {
    setTrimWindow(next);
    setAnalysis(null);
    setAnalysisError(null);
  }, []);

  const handleChangeContext = useCallback((next: AthleteContext) => {
    setAthleteContext(next);
    setAnalysis(null);
    setAnalysisError(null);
  }, []);

  const handleStartAnalysis = useCallback(async () => {
    if (!video) return;
    setBatchStatusLabel(null);
    await executeAnalysis(
      video,
      trimWindow,
      athleteContext.dominantHand,
      athleteContext.recordingSpeed ?? 'unknown',
    );
  }, [video, trimWindow, athleteContext.dominantHand, athleteContext.recordingSpeed, executeAnalysis]);

  /**
   * Sequentially reviews 1–3 marked serve windows from the SAME continuous recording,
   * reusing one source reference, dominant hand, and recording speed.
   * - 1 window: opens fast single-serve Review directly.
   * - 2–3 windows: runs sequentially with live "Reviewing serve X of N" status,
   *   keeps any completed serves if the athlete cancels, isolates individual serve failures,
   *   and opens the 3-serve Consistency view as soon as done.
   */
  const handleStartMultiServeAnalysis = useCallback(
    async (windows: TrimWindow[]) => {
      if (!video || windows.length === 0) return;

      const dominantHand = athleteContext.dominantHand;
      const recordingSpeed = athleteContext.recordingSpeed ?? 'unknown';

      if (windows.length === 1) {
        setTrimWindow(windows[0]);
        setBatchStatusLabel(null);
        await executeAnalysis(video, windows[0], dominantHand, recordingSpeed);
        return;
      }

      const runId = ++activeRunIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsAnalyzing(true);
      setAnalysisError(null);
      setAnalysis(null);
      setActiveReviewSlotIndex(null);

      const completedSlots: [
        PracticeServeSlot | null,
        PracticeServeSlot | null,
        PracticeServeSlot | null,
      ] = [null, null, null];
      const failedNotes: string[] = [];

      try {
        for (let i = 0; i < Math.min(3, windows.length); i += 1) {
          if (controller.signal.aborted || activeRunIdRef.current !== runId) {
            break;
          }
          const win = windows[i];
          const label = `Reviewing serve ${i + 1} of ${windows.length}`;
          setBatchStatusLabel(label);
          setProgress({
            stage: 'loading_model',
            fraction: i / windows.length,
            currentFrame: 0,
            totalFramesEstimate: 0,
            message: 'Preparing on-device pose model...',
          });

          try {
            const serveResult = await runServeAnalysisPipeline({
              video,
              trimWindow: win,
              dominantHand,
              recordingSpeed,
              signal: controller.signal,
              onProgress: (p) => {
                if (!controller.signal.aborted && activeRunIdRef.current === runId) {
                  setProgress({
                    ...p,
                    fraction: (i + p.fraction) / windows.length,
                  });
                }
              },
            });

            if (controller.signal.aborted || activeRunIdRef.current !== runId) {
              break;
            }

            completedSlots[i] = {
              slotIndex: i as 0 | 1 | 2,
              label: `Serve ${i + 1}`,
              video: { ...video, displayLabel: `Serve ${i + 1}` },
              trimWindow: win,
              dominantHand,
              recordingSpeed,
              resultTag: null,
              analysis: serveResult,
            };
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              break;
            }
            const msg = err instanceof Error ? err.message : 'could not decode this serve window';
            failedNotes.push(`Serve ${i + 1}: ${msg}`);
          }
        }

        if (activeRunIdRef.current !== runId) return;

        const firstDone = completedSlots.find((s): s is PracticeServeSlot => s !== null);
        const doneCount = completedSlots.filter(Boolean).length;

        if (doneCount >= 1 && firstDone) {
          const finishingNextSet = isSelectingNextSetRef.current;
          if (finishingNextSet) {
            isSelectingNextSetRef.current = false;
            setIsSelectingNextSet(false);
            activePracticeSetKeyRef.current = 'next';
            setActivePracticeSetKey('next');
            setBaselineCapturedAtIso((prev) => prev || new Date().toISOString());
            setNextSetSlots(completedSlots);
          } else {
            setPracticeSlots(completedSlots);
          }
          setTrimWindow(firstDone.trimWindow);
          setAnalysis(firstDone.analysis);
          if (failedNotes.length > 0) {
            setAnalysisError(`Completed ${doneCount} of ${windows.length} serves (${failedNotes.join('; ')}).`);
          }
          setScreen(doneCount >= 2 || finishingNextSet ? 'consistency' : 'review');
        } else if (controller.signal.aborted) {
          setAnalysisError('Analysis cancelled before any serve completed. You can retry anytime.');
        } else {
          setAnalysisError(
            failedNotes.length > 0
              ? `Could not analyze the selected serves (${failedNotes.join('; ')}).`
              : 'Could not analyze the selected serves.',
          );
        }
      } finally {
        if (activeRunIdRef.current === runId) {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          setIsAnalyzing(false);
          setBatchStatusLabel(null);
        }
      }
    },
    [video, athleteContext.dominantHand, athleteContext.recordingSpeed, executeAnalysis, setPracticeSlots],
  );

  const handleCancelAnalysis = useCallback(() => {
    // Abort current pipeline without bumping activeRunIdRef if a multi-serve batch already completed >= 1 serve,
    // so completed serves are preserved cleanly; bump activeRunIdRef on single-serve cancel.
    if (batchStatusLabel) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      return;
    }
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsAnalyzing(false);
    setBatchStatusLabel(null);
    setAnalysisError('Analysis cancelled. Adjust your clip or tap Analyze serve to run again.');
  }, [batchStatusLabel]);

  const handleOverrideEvent = useCallback(
    async (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => {
      const slotIdx = activeReviewSlotIndex;
      const effectiveSlot: 0 | 1 | 2 = slotIdx ?? 0;
      const sessionRunId = activeRunIdRef.current;
      const editKey = `slot:${effectiveSlot}:${target}`;
      const editId = (overrideEditSeqRef.current[editKey] ?? 0) + 1;
      overrideEditSeqRef.current[editKey] = editId;

      const targetSlot = slotIdx !== null ? practiceSlots[slotIdx] : practiceSlots[0];
      const targetAnalysisId =
        slotIdx !== null ? targetSlot?.analysis.analysisId ?? null : analysis?.analysisId ?? null;
      const sourceVideoUrl =
        slotIdx !== null ? targetSlot?.video.objectUrl ?? null : video?.objectUrl ?? null;

      // Immediately apply the user correction (or Undo when timestampSec === null)
      if (slotIdx !== null) {
        setPracticeSlots((prev) => {
          const current = prev[slotIdx];
          if (!current) return prev;
          const updatedAnalysis = applyUserEventOverride(current.analysis, target, timestampSec);
          const next = [...prev] as [
            PracticeServeSlot | null,
            PracticeServeSlot | null,
            PracticeServeSlot | null,
          ];
          next[slotIdx] = { ...current, analysis: updatedAnalysis };
          return next;
        });
        if (slotIdx === 0) {
          setAnalysis((prev) =>
            prev && (!targetAnalysisId || prev.analysisId === targetAnalysisId)
              ? applyUserEventOverride(prev, target, timestampSec)
              : prev,
          );
        }
      } else {
        setAnalysis((prev) => {
          if (!prev) return prev;
          return applyUserEventOverride(prev, target, timestampSec);
        });
        setPracticeSlots((prev) => {
          const slot0 = prev[0];
          if (!slot0) return prev;
          if (targetAnalysisId && slot0.analysis.analysisId !== targetAnalysisId) return prev;
          return [
            { ...slot0, analysis: applyUserEventOverride(slot0.analysis, target, timestampSec) },
            prev[1],
            prev[2],
          ];
        });
      }

      if (targetAnalysisId) {
        setComparisonSource((prev) =>
          prev && prev.analysis.analysisId === targetAnalysisId
            ? { ...prev, analysis: applyUserEventOverride(prev.analysis, target, timestampSec) }
            : prev,
        );
      }

      if (timestampSec === null || !sourceVideoUrl || !targetAnalysisId) {
        return;
      }

      const thumb = await captureLocalFrameThumbnail(sourceVideoUrl, timestampSec);
      if (!thumb) return;

      // Reject late thumbnails if the session reset, clip changed, or a newer edit/Undo occurred on this event
      if (
        activeRunIdRef.current !== sessionRunId ||
        overrideEditSeqRef.current[editKey] !== editId
      ) {
        return;
      }

      const attachThumbIfStillCurrent = (prevAnalysis: ServeTimingAnalysis): ServeTimingAnalysis => {
        if (prevAnalysis.analysisId !== targetAnalysisId) return prevAnalysis;
        const currentEvent =
          target === 'toss_peak' ? prevAnalysis.tossWristPeak : prevAnalysis.legExtensionOnset;
        if (currentEvent.origin !== 'user_adjusted' || currentEvent.timestampSec !== timestampSec) {
          return prevAnalysis;
        }
        return applyUserEventOverride(prevAnalysis, target, timestampSec, thumb);
      };

      setPracticeSlots((prev) => {
        const current = prev[effectiveSlot];
        if (
          !current ||
          current.video.objectUrl !== sourceVideoUrl ||
          current.analysis.analysisId !== targetAnalysisId
        ) {
          return prev;
        }
        const updated = attachThumbIfStillCurrent(current.analysis);
        if (updated === current.analysis) return prev;
        const next = [...prev] as [
          PracticeServeSlot | null,
          PracticeServeSlot | null,
          PracticeServeSlot | null,
        ];
        next[effectiveSlot] = { ...current, analysis: updated };
        return next;
      });

      if (effectiveSlot === 0 && currentObjectUrlRef.current === sourceVideoUrl) {
        setAnalysis((prev) => (prev ? attachThumbIfStillCurrent(prev) : prev));
      }

      setComparisonSource((prev) => {
        if (!prev || prev.analysis.analysisId !== targetAnalysisId) return prev;
        const updated = attachThumbIfStillCurrent(prev.analysis);
        return updated === prev.analysis ? prev : { ...prev, analysis: updated };
      });
    },
    [video, analysis, activeReviewSlotIndex, practiceSlots, setPracticeSlots],
  );

  // ==================== 3-SERVE "CHECK MY CONSISTENCY" WORKFLOW ====================
  const handleOpenConsistency = useCallback(() => {
    if (video && analysis) {
      setPracticeSlots((prev) => {
        if (prev[0]) return prev;
        const slot0: PracticeServeSlot = {
          slotIndex: 0,
          label: 'Serve 1',
          video: { ...video, displayLabel: 'Serve 1' },
          trimWindow,
          dominantHand: athleteContext.dominantHand,
          recordingSpeed: athleteContext.recordingSpeed ?? analysis.recordingSpeed ?? 'unknown',
          resultTag: primaryResultTag,
          analysis,
        };
        return [slot0, prev[1], prev[2]];
      });
    }
    setActiveReviewSlotIndex(null);
    setScreen('consistency');
  }, [video, analysis, trimWindow, athleteContext, primaryResultTag, setPracticeSlots]);

  const handleUpdateResultTag = useCallback(
    (slotIndex: 0 | 1 | 2, tag: ServeResultTag | null) => {
      if (slotIndex === 0) {
        setPrimaryResultTag(tag);
      }
      setPracticeSlots((prev) => {
        const target = prev[slotIndex];
        if (!target) return prev;
        const next = [...prev] as [
          PracticeServeSlot | null,
          PracticeServeSlot | null,
          PracticeServeSlot | null,
        ];
        next[slotIndex] = { ...target, resultTag: tag };
        return next;
      });
    },
    [setPracticeSlots],
  );

  /**
   * Explicitly confirms the original recording speed for ONE recording source (matching
   * sourceFingerprint across all windows cut from that recording) without re-running
   * MediaPipe pose detection or changing unrelated videos.
   */
  const handleConfirmSourceRecordingSpeed = useCallback(
    (sourceFingerprint: string, nextSpeed: RecordingSpeedScale) => {
      setPracticeSlots((prev) =>
        prev.map((slot) => {
          if (!slot) return null;
          if (getEffectiveSourceFingerprint(slot.video) !== sourceFingerprint) return slot;
          return {
            ...slot,
            recordingSpeed: nextSpeed,
            analysis: { ...slot.analysis, recordingSpeed: nextSpeed },
          };
        }) as [PracticeServeSlot | null, PracticeServeSlot | null, PracticeServeSlot | null],
      );
      if (video && getEffectiveSourceFingerprint(video) === sourceFingerprint) {
        setAthleteContext((prev) => ({ ...prev, recordingSpeed: nextSpeed }));
        setAnalysis((prev) => (prev ? { ...prev, recordingSpeed: nextSpeed } : prev));
      }
      setComparisonTarget((prev) => {
        if (!prev || getEffectiveSourceFingerprint(prev.video) !== sourceFingerprint) return prev;
        return {
          ...prev,
          analysis: { ...prev.analysis, recordingSpeed: nextSpeed },
        };
      });
    },
    [video, setPracticeSlots],
  );

  const clearPendingConsistencySlot = useCallback(() => {
    consistencyRunIdRef.current += 1;
    consistencyAbortRef.current?.abort();
    consistencyAbortRef.current = null;
    setPendingConsistencySlot((prev) => {
      if (prev && !prev.reusesExistingUrl) {
        consistencyOwnedUrlsRef.current.delete(prev.video.objectUrl);
        releaseVideoObjectUrl(prev.video.objectUrl);
      }
      return null;
    });
    setIsAnalyzingConsistencySlot(false);
    setConsistencyProgress(null);
    setConsistencyError(null);
  }, []);

  const handleAddConsistencySlotFile = useCallback(
    async (slotIndex: 0 | 1 | 2, file: File) => {
      const token = ++consistencyRunIdRef.current;
      consistencyAbortRef.current?.abort();
      consistencyAbortRef.current = null;
      setConsistencyError(null);

      try {
        const meta = await loadLocalVideoMetadata(file);
        if (consistencyRunIdRef.current !== token) {
          releaseVideoObjectUrl(meta.objectUrl);
          return;
        }
        consistencyOwnedUrlsRef.current.add(meta.objectUrl);
        setPendingConsistencySlot({
          slotIndex,
          video: { ...meta, displayLabel: `Serve ${slotIndex + 1}` },
          trimWindow: { startSec: 0, endSec: meta.durationSec },
          context: {
            dominantHand: athleteContext.dominantHand,
            movement: 'tennis_serve',
            recordingSpeed: 'unknown',
            blindValidationMode: false,
          },
          reusesExistingUrl: false,
        });
        setScreen('consistency_setup');
      } catch (err) {
        if (consistencyRunIdRef.current !== token) return;
        setConsistencyError(
          err instanceof Error ? err.message : 'Could not open this video file.',
        );
      }
    },
    [athleteContext.dominantHand],
  );

  const handleAddConsistencySlotExistingVideo = useCallback(
    (slotIndex: 0 | 1 | 2) => {
      const baseVideo = practiceSlots[0]?.video ?? video;
      if (!baseVideo) return;
      const baseFp = getEffectiveSourceFingerprint(baseVideo);
      const otherUsedWindows = practiceSlots
        .filter(
          (s): s is PracticeServeSlot =>
            s !== null &&
            s.slotIndex !== slotIndex &&
            getEffectiveSourceFingerprint(s.video) === baseFp,
        )
        .map((s) => s.trimWindow);
      const suggestedTrim = suggestUnusedTrimWindow(baseVideo.durationSec, otherUsedWindows);
      setConsistencyError(null);
      setPendingConsistencySlot({
        slotIndex,
        video: { ...baseVideo, displayLabel: `Serve ${slotIndex + 1}` },
        trimWindow: suggestedTrim,
        context: {
          dominantHand: athleteContext.dominantHand,
          movement: 'tennis_serve',
          recordingSpeed:
            practiceSlots[0]?.recordingSpeed ?? athleteContext.recordingSpeed ?? 'unknown',
          blindValidationMode: false,
        },
        reusesExistingUrl: true,
      });
      setScreen('consistency_setup');
    },
    [practiceSlots, video, athleteContext.dominantHand, athleteContext.recordingSpeed],
  );

  const handleStartConsistencySlotAnalysis = useCallback(async () => {
    if (!pendingConsistencySlot) return;
    const { slotIndex, video: slotVideo, trimWindow: slotTrim, context } = pendingConsistencySlot;
    const token = ++consistencyRunIdRef.current;
    consistencyAbortRef.current?.abort();
    const controller = new AbortController();
    consistencyAbortRef.current = controller;

    setIsAnalyzingConsistencySlot(true);
    setConsistencyError(null);
    setConsistencyProgress({
      stage: 'loading_model',
      fraction: 0.03,
      currentFrame: 0,
      totalFramesEstimate: 0,
      message: `Reviewing serve ${slotIndex + 1} of 3...`,
    });

    try {
      const slotAnalysis = await runServeAnalysisPipeline({
        video: slotVideo,
        trimWindow: slotTrim,
        dominantHand: context.dominantHand,
        recordingSpeed: context.recordingSpeed ?? 'unknown',
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted && consistencyRunIdRef.current === token) {
            setConsistencyProgress({
              ...p,
              message: `Reviewing serve ${slotIndex + 1} of 3 — ${p.message}`,
            });
          }
        },
      });

      if (controller.signal.aborted || consistencyRunIdRef.current !== token) return;

      // Clear old resultTag whenever replacing a slot with a different video or trim window;
      // only keep the tag if the athlete re-ran the exact same attempt.
      const prevSlot = practiceSlots[slotIndex];
      const isSameAttempt =
        prevSlot !== null &&
        getEffectiveSourceFingerprint(prevSlot.video) ===
          getEffectiveSourceFingerprint(slotVideo) &&
        Math.abs(prevSlot.trimWindow.startSec - slotTrim.startSec) <= 0.15 &&
        Math.abs(prevSlot.trimWindow.endSec - slotTrim.endSec) <= 0.15;
      const nextResultTag = isSameAttempt ? prevSlot.resultTag : null;

      const committedSlot: PracticeServeSlot = {
        slotIndex,
        label: `Serve ${slotIndex + 1}`,
        video: { ...slotVideo, displayLabel: `Serve ${slotIndex + 1}` },
        trimWindow: slotTrim,
        dominantHand: context.dominantHand,
        recordingSpeed: context.recordingSpeed ?? 'unknown',
        resultTag: nextResultTag,
        analysis: slotAnalysis,
      };

      setPracticeSlots((prev) => {
        const next = [...prev] as [
          PracticeServeSlot | null,
          PracticeServeSlot | null,
          PracticeServeSlot | null,
        ];
        next[slotIndex] = committedSlot;
        return next;
      });
      if (slotIndex === 0) {
        setVideo(committedSlot.video);
        setTrimWindow(committedSlot.trimWindow);
        setAnalysis(committedSlot.analysis);
        setPrimaryResultTag(nextResultTag);
      }
      setPendingConsistencySlot(null);
      setConsistencyProgress(null);
      setConsistencyError(null);
      setScreen('consistency');
    } catch (err) {
      if (consistencyRunIdRef.current !== token) return;
      if (err instanceof DOMException && err.name === 'AbortError') {
        setConsistencyError('Cancelled. Your completed serves were preserved.');
      } else {
        setConsistencyError(
          err instanceof Error ? err.message : 'Could not analyze this serve.',
        );
      }
    } finally {
      if (consistencyRunIdRef.current === token) {
        if (consistencyAbortRef.current === controller) {
          consistencyAbortRef.current = null;
        }
        setIsAnalyzingConsistencySlot(false);
      }
    }
  }, [pendingConsistencySlot, practiceSlots, setPracticeSlots]);

  const handleCancelConsistencySlotAnalysis = useCallback(() => {
    consistencyRunIdRef.current += 1;
    consistencyAbortRef.current?.abort();
    consistencyAbortRef.current = null;
    setIsAnalyzingConsistencySlot(false);
    setConsistencyError('Cancelled. Your completed serves were preserved.');
  }, []);

  const handleCancelConsistencySlotSetup = useCallback(() => {
    clearPendingConsistencySlot();
    setScreen('consistency');
  }, [clearPendingConsistencySlot]);

  const handleInspectConsistencySlot = useCallback(
    (slotIndex: 0 | 1 | 2) => {
      if (!practiceSlots[slotIndex]) return;
      setRestoredReviewState(null);
      setActiveReviewSlotIndex(slotIndex);
      setScreen('review');
    },
    [practiceSlots],
  );

  const handleCompareConsistencySlots = useCallback(
    (slotIndexA: 0 | 1 | 2, slotIndexB: 0 | 1 | 2) => {
      const slotA = practiceSlots[slotIndexA];
      const slotB = practiceSlots[slotIndexB];
      if (!slotA || !slotB) return;
      setCompareReturnScreen('consistency');
      setComparisonSource({ video: slotA.video, analysis: slotA.analysis });
      setComparisonTarget({ video: slotB.video, analysis: slotB.analysis });
      setScreen('compare');
    },
    [practiceSlots],
  );

  /**
   * Keeps First set (and any existing Next set) intact in this private session and opens a new
   * recording (1–3 serves) for Next set without revoking existing review media references.
   */
  const handleStartNextSetFromFile = useCallback(
    async (file: File) => {
      [...firstSetSlots, ...(nextSetSlots ?? [])].forEach((s) => {
        if (s?.video.objectUrl) {
          consistencyOwnedUrlsRef.current.add(s.video.objectUrl);
        }
      });
      setConsistencyError(null);
      isSelectingNextSetRef.current = true;
      setIsSelectingNextSet(true);
      await handleSelectFile(file);
    },
    [firstSetSlots, nextSetSlots, handleSelectFile],
  );

  const handleCancelNextSetSetup = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    isSelectingNextSetRef.current = false;
    setIsSelectingNextSet(false);
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    const currentVisible =
      activePracticeSetKeyRef.current === 'next' && nextSetSlots ? nextSetSlots : firstSetSlots;
    const firstSlot = currentVisible.find((s): s is PracticeServeSlot => s !== null);
    if (firstSlot) {
      setVideo(firstSlot.video);
      setTrimWindow(firstSlot.trimWindow);
      setAnalysis(firstSlot.analysis);
    }
    setScreen('consistency');
  }, [firstSetSlots, nextSetSlots]);

  const handleCompareBaselineVsNext = useCallback(
    (baselineSlot: PracticeServeSlot, nextSlot: PracticeServeSlot) => {
      setCompareReturnScreen('consistency');
      setComparisonSource({
        video: { ...baselineSlot.video, displayLabel: `First set · ${baselineSlot.label}` },
        analysis: baselineSlot.analysis,
      });
      setComparisonTarget({
        video: { ...nextSlot.video, displayLabel: `Next set · ${nextSlot.label}` },
        analysis: nextSlot.analysis,
      });
      setScreen('compare');
    },
    [],
  );

  const handleSwitchPracticeSet = useCallback(
    (targetSet: 'first' | 'next') => {
      if (targetSet === 'next' && !nextSetSlots) return;
      activePracticeSetKeyRef.current = targetSet;
      setActivePracticeSetKey(targetSet);
      const targetSlots = targetSet === 'next' && nextSetSlots ? nextSetSlots : firstSetSlots;
      const first = targetSlots.find((s): s is PracticeServeSlot => s !== null);
      if (first) {
        setVideo(first.video);
        setTrimWindow(first.trimWindow);
        setAnalysis(first.analysis);
      }
      setActiveReviewSlotIndex(null);
      setScreen('consistency');
    },
    [firstSetSlots, nextSetSlots],
  );

  const handleRemoveNextSet = useCallback(() => {
    setNextSetSlots(null);
    activePracticeSetKeyRef.current = 'first';
    setActivePracticeSetKey('first');
    const first = firstSetSlots.find((s): s is PracticeServeSlot => s !== null);
    if (first) {
      setVideo(first.video);
      setTrimWindow(first.trimWindow);
      setAnalysis(first.analysis);
    }
    setActiveReviewSlotIndex(null);
    setScreen('consistency');
  }, [firstSetSlots]);

  const handleCancelComparison = useCallback(() => {
    compareRunIdRef.current += 1;
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    setIsPreparingComparison(false);
    setComparisonProgressText(null);
  }, []);

  const handleNavigate = useCallback(
    (nextScreen: AppScreen) => {
      if (isAnalyzing && nextScreen !== 'setup') {
        activeRunIdRef.current += 1;
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        setIsAnalyzing(false);
      }
      if (isPreparingComparison && nextScreen !== 'review') {
        compareRunIdRef.current += 1;
        compareAbortRef.current?.abort();
        compareAbortRef.current = null;
        setIsPreparingComparison(false);
        setComparisonProgressText(null);
      }
      if (screen === 'compare_setup' && nextScreen !== 'compare_setup') {
        clearPendingServeB();
      }
      if (screen === 'consistency_setup' && nextScreen !== 'consistency_setup') {
        clearPendingConsistencySlot();
      }

      if (nextScreen === 'review' && !analysis) return;
      if (nextScreen === 'consistency' && !practiceSlots.some(Boolean)) return;
      if (nextScreen === 'compare' && (!analysis || !video || !comparisonTarget)) return;
      if (nextScreen === 'forehand_review' && !forehandSwingA) return;
      if (nextScreen === 'forehand_compare' && (!forehandSwingA || !forehandSwingB)) return;
      if (nextScreen === 'setup' && !video) {
        setScreen('start');
        return;
      }
      if (nextScreen === 'review') {
        setActiveReviewSlotIndex(null);
      }
      if (nextScreen === 'forehand_review') {
        setActiveForehandLabel('A');
      }
      setScreen(nextScreen);
    },
    [
      screen,
      analysis,
      video,
      practiceSlots,
      comparisonTarget,
      forehandSwingA,
      forehandSwingB,
      isAnalyzing,
      isPreparingComparison,
      clearPendingServeB,
      clearPendingConsistencySlot,
    ],
  );

  const handleChangeShotType = useCallback(
    (nextShot: ShotType) => {
      if (isAnalyzing) {
        activeRunIdRef.current += 1;
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        setIsAnalyzing(false);
        setProgress(null);
      }
      setUploadError(null);
      setShotType(nextShot);
    },
    [isAnalyzing],
  );

  const handleSelectForehandFile = useCallback(
    async (file: File, targetLabel: 'A' | 'B' = 'A') => {
      const seq = ++forehandLoadSeqRef.current;
      setUploadError(null);
      setIsLoadingVideo(true);

      try {
        const meta = await loadLocalVideoMetadata(file);
        if (forehandLoadSeqRef.current !== seq) {
          releaseVideoObjectUrl(meta.objectUrl);
          return;
        }
        forehandOwnedUrlsRef.current.add(meta.objectUrl);
        const startSec = 0;
        const endSec = Math.max(0.2, meta.durationSec);
        const midSec = Number(((startSec + endSec) / 2).toFixed(3));
        const newSwing: ForehandSwingAttempt = {
          id: `fh-${targetLabel}-${Date.now()}-${seq}`,
          shotType: 'forehand',
          label: targetLabel,
          video: { ...meta, displayLabel: `Forehand ${targetLabel}` },
          trimWindow: { startSec, endSec },
          dominantHand:
            targetLabel === 'B' && forehandSwingA
              ? forehandSwingA.dominantHand
              : athleteContext.dominantHand,
          hittingDirection:
            targetLabel === 'B' && forehandSwingA
              ? forehandSwingA.hittingDirection
              : 'left_to_right',
          directionConfirmed: targetLabel === 'B' && forehandSwingA ? forehandSwingA.directionConfirmed : false,
          isMirrored: targetLabel === 'B' && forehandSwingA ? forehandSwingA.isMirrored : false,
          recordingSpeed: 'unknown',
          contactMark: {
            kind: 'single_frame',
            timestampSec: midSec,
            intervalEndSec: null,
            isApproximate: false,
            provenance: 'user_marked',
            ballPoint: null,
            thumbnailDataUrl: null,
          },
          poseSnapshot: {
            available: false,
            status: 'skipped_manual_only',
            poseTimestampSec: null,
            timeDeltaFromMarkMs: null,
            hipMidpointNormX: null,
            hipMidpointNormY: null,
            torsoHeightNorm: null,
            hipVisibility: 0,
            hittingWristBefore: null,
            hittingWristAtMark: null,
            hittingWristAfter: null,
            reasonIfUnavailable: 'Mark near contact to check the vertical hip guide.',
          },
          resultTag: null,
          isMyReference: false,
        };

        setShotType('forehand');
        if (targetLabel === 'A') {
          setForehandSwingA(newSwing);
          setActiveForehandLabel('A');
        } else {
          setForehandSwingB(newSwing);
          setActiveForehandLabel('B');
        }
        setScreen('forehand_review');
      } catch (err) {
        if (forehandLoadSeqRef.current !== seq) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not read this video file. Please choose a valid MP4, MOV, or WebM video.';
        setUploadError(msg);
        if (targetLabel === 'A') {
          setScreen('start');
        }
      } finally {
        if (forehandLoadSeqRef.current === seq) {
          setIsLoadingVideo(false);
        }
      }
    },
    [athleteContext.dominantHand, forehandSwingA],
  );

  const handlePickSecondForehandFromSameVideo = useCallback(() => {
    if (!forehandSwingA) return;
    const dur = forehandSwingA.video.durationSec;
    // Start Swing B cleanly after Swing A's window if room exists, otherwise earlier half
    const afterAStart = Math.min(Math.max(0, forehandSwingA.trimWindow.endSec), Math.max(0, dur - 2.0));
    const useAfter = dur - forehandSwingA.trimWindow.endSec >= 1.2;
    const startSec = useAfter ? Number(afterAStart.toFixed(2)) : 0;
    const endSec = useAfter ? Number(Math.min(dur, startSec + 3.0).toFixed(2)) : Number(Math.min(dur, Math.max(1.5, forehandSwingA.trimWindow.startSec)).toFixed(2));
    const midSec = Number(((startSec + endSec) / 2).toFixed(3));
    const swingB: ForehandSwingAttempt = {
      id: `fh-B-same-${Date.now()}`,
      shotType: 'forehand',
      label: 'B',
      video: { ...forehandSwingA.video, displayLabel: 'Forehand B' },
      trimWindow: { startSec, endSec: Math.max(startSec + 0.4, endSec) },
      dominantHand: forehandSwingA.dominantHand,
      hittingDirection: forehandSwingA.hittingDirection,
      directionConfirmed: forehandSwingA.directionConfirmed,
      isMirrored: forehandSwingA.isMirrored,
      recordingSpeed: forehandSwingA.recordingSpeed,
      contactMark: {
        kind: 'single_frame',
        timestampSec: midSec,
        intervalEndSec: null,
        isApproximate: false,
        provenance: 'user_marked',
        ballPoint: null,
        thumbnailDataUrl: null,
      },
      poseSnapshot: {
        available: false,
        status: 'skipped_manual_only',
        poseTimestampSec: null,
        timeDeltaFromMarkMs: null,
        hipMidpointNormX: null,
        hipMidpointNormY: null,
        torsoHeightNorm: null,
        hipVisibility: 0,
        hittingWristBefore: null,
        hittingWristAtMark: null,
        hittingWristAfter: null,
        reasonIfUnavailable: 'Mark near contact on Swing B to check the vertical hip guide.',
      },
      resultTag: null,
      isMyReference: false,
    };
    setForehandSwingB(swingB);
    setActiveForehandLabel('B');
    setScreen('forehand_review');
  }, [forehandSwingA]);

  const hasComparisonReady = Boolean(
    (comparisonSource ?? (video && analysis ? { video, analysis } : null)) && comparisonTarget,
  );
  const hasConsistencySet = practiceSlots.some(Boolean);
  const hasActiveSession = Boolean(
    video || analysis || hasConsistencySet || forehandSwingA || sessionDemoPreview,
  );

  const activeReviewSlot =
    activeReviewSlotIndex !== null ? practiceSlots[activeReviewSlotIndex] : null;
  const displayedReviewVideo = activeReviewSlot?.video ?? video;
  const displayedReviewAnalysis = activeReviewSlot?.analysis ?? analysis;
  const displayedReviewResultTag =
    activeReviewSlot !== null ? activeReviewSlot.resultTag : primaryResultTag;

  const compareLeftVideo = comparisonSource?.video ?? video;
  const compareLeftAnalysis = comparisonSource?.analysis ?? analysis;

  return (
    <div className="app-shell">
      <TopNav
        currentScreen={screen}
        shotType={shotType}
        hasVideo={Boolean(video)}
        hasAnalysis={Boolean(analysis)}
        hasConsistency={hasConsistencySet}
        hasComparison={hasComparisonReady}
        hasForehandA={Boolean(forehandSwingA)}
        hasForehandB={Boolean(forehandSwingB)}
        hasActiveSession={hasActiveSession}
        onNavigate={handleNavigate}
        onSelectShotType={handleChangeShotType}
        onClearSession={() => clearCurrentSession(false)}
      />

      {markServeMode ? (
        <Suspense fallback={<main className="page-container">Loading local calibration tool...</main>}>
          <MarkServeDevTool
            clip={activeViewingDemo}
            onApplyForPreview={(payload) => {
              if (
                tempDemoObjectUrlRef.current &&
                tempDemoObjectUrlRef.current !== payload.localObjectUrl
              ) {
                releaseVideoObjectUrl(tempDemoObjectUrlRef.current);
              }
              tempDemoObjectUrlRef.current = payload.localObjectUrl ?? null;
              setSessionDemoPreview(payload);
              setMarkServeMode(false);
              setScreen('watch_demo');
            }}
            onExit={() => {
              setMarkServeMode(false);
              setScreen('start');
            }}
          />
        </Suspense>
      ) : (
        <>
          {screen === 'start' && (
            <StartScreen
              key={startGuideOpen ? 'start-guide-open' : 'start-default'}
              shotType={shotType}
              onChangeShotType={handleChangeShotType}
              hasExistingServeSession={Boolean(analysis || hasConsistencySet)}
              hasExistingForehandSession={Boolean(forehandSwingA)}
              onResumeServeSession={() => {
                setShotType('serve');
                setScreen(hasConsistencySet ? 'consistency' : 'review');
              }}
              onResumeForehandSession={() => {
                setShotType('forehand');
                setScreen(forehandSwingA && forehandSwingB ? 'forehand_compare' : 'forehand_review');
              }}
              isLoadingVideo={isLoadingVideo}
              errorMessage={uploadError}
              defaultGuideOpen={startGuideOpen}
              viewingDemo={activeViewingDemo}
              onSelectFile={(file) => {
                if (shotType === 'forehand') {
                  void handleSelectForehandFile(file, 'A');
                  return;
                }
                setLessonHandoff(null);
                setWatchReturnToReview(false);
                void handleSelectFile(file);
              }}
              onOpenViewingDemo={() => {
                setWatchCheckpointId(null);
                setWatchReturnToReview(false);
                setScreen('watch_demo');
              }}
              onDismissError={() => setUploadError(null)}
            />
          )}

          {screen === 'watch_demo' && (
            <Suspense
              fallback={
                <main className="page-container" style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  Loading lesson…
                </main>
              }
            >
              <WatchZverevScreen
                clip={activeViewingDemo}
                initialCheckpointId={watchCheckpointId}
                returnToReviewLabel={watchReturnToReview && analysis ? 'Back to my serve' : null}
                onSelectOwnFile={(file, handoff) => {
                  setLessonHandoff(
                    handoff ?? {
                      question: DEMO_CARRYOVER_QUESTION,
                      focusCheckpoint: null,
                      fromGuidedDemo: isGuidedLessonReady(activeViewingDemo),
                    },
                  );
                  setWatchReturnToReview(false);
                  void handleSelectFile(file);
                }}
                onBackHome={() => {
                  if (watchReturnToReview && analysis) {
                    setWatchReturnToReview(false);
                    setScreen('review');
                  } else {
                    setScreen('start');
                  }
                }}
              />
            </Suspense>
          )}

          {screen === 'local_reference' && (
            <Suspense
              fallback={
                <main className="page-container" style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  Loading viewer…
                </main>
              }
            >
              <LocalReferenceViewer
                onSelectOwnServe={(file) => {
                  setLessonHandoff(null);
                  void handleSelectFile(file);
                }}
                onBack={() => setScreen('method')}
              />
            </Suspense>
          )}
        </>
      )}

      {screen === 'setup' && video && (
        <SetupScreen
          mode="primary"
          slotLabel={isSelectingNextSet ? 'Next set' : undefined}
          video={video}
          trimWindow={trimWindow}
          athleteContext={athleteContext}
          isAnalyzing={isAnalyzing}
          progress={progress}
          batchStatusLabel={batchStatusLabel}
          analysisError={analysisError}
          onChangeTrim={handleChangeTrim}
          onChangeContext={handleChangeContext}
          onStartAnalysis={handleStartAnalysis}
          onStartMultiServeAnalysis={handleStartMultiServeAnalysis}
          onCancelAnalysis={handleCancelAnalysis}
          onRemoveVideo={
            isSelectingNextSet ? handleCancelNextSetSetup : () => clearCurrentSession(false)
          }
        />
      )}

      {screen === 'compare_setup' && pendingServeBVideo && (
        <SetupScreen
          key={pendingServeBVideo.objectUrl}
          mode="serve_b"
          video={pendingServeBVideo}
          trimWindow={pendingServeBTrim}
          athleteContext={pendingServeBContext}
          isAnalyzing={isAnalyzingServeB}
          progress={serveBProgress}
          analysisError={serveBError}
          onChangeTrim={setPendingServeBTrim}
          onChangeContext={setPendingServeBContext}
          onStartAnalysis={handleStartServeBAnalysis}
          onCancelAnalysis={handleCancelServeBAnalysis}
          onRemoveVideo={handleCancelServeBSetup}
        />
      )}

      {screen === 'consistency_setup' && pendingConsistencySlot && (
        <SetupScreen
          key={`slot-${pendingConsistencySlot.slotIndex}-${pendingConsistencySlot.video.objectUrl}`}
          mode="consistency_slot"
          slotLabel={`Serve ${pendingConsistencySlot.slotIndex + 1} of 3`}
          video={pendingConsistencySlot.video}
          trimWindow={pendingConsistencySlot.trimWindow}
          athleteContext={pendingConsistencySlot.context}
          existingUsedWindows={practiceSlots
            .filter(
              (s): s is PracticeServeSlot =>
                s !== null &&
                s.slotIndex !== pendingConsistencySlot.slotIndex &&
                getEffectiveSourceFingerprint(s.video) ===
                  getEffectiveSourceFingerprint(pendingConsistencySlot.video),
            )
            .map((s) => ({
              label: s.label,
              startSec: s.trimWindow.startSec,
              endSec: s.trimWindow.endSec,
            }))}
          isAnalyzing={isAnalyzingConsistencySlot}
          progress={consistencyProgress}
          analysisError={consistencyError}
          onChangeTrim={(nextTrim) =>
            setPendingConsistencySlot((prev) => (prev ? { ...prev, trimWindow: nextTrim } : prev))
          }
          onChangeContext={(nextCtx) =>
            setPendingConsistencySlot((prev) => (prev ? { ...prev, context: nextCtx } : prev))
          }
          onStartAnalysis={handleStartConsistencySlotAnalysis}
          onCancelAnalysis={handleCancelConsistencySlotAnalysis}
          onRemoveVideo={handleCancelConsistencySlotSetup}
        />
      )}

      {screen === 'review' && displayedReviewVideo && displayedReviewAnalysis && (
        <ReviewScreen
          key={displayedReviewAnalysis.analysisId}
          video={displayedReviewVideo}
          analysis={displayedReviewAnalysis}
          blindValidationInitial={
            activeReviewSlotIndex === null && Boolean(athleteContext.blindValidationMode)
          }
          verifiedReference={verifiedReference}
          resultTag={displayedReviewResultTag}
          onChangeResultTag={(tag) => {
            const targetIdx = activeReviewSlotIndex ?? 0;
            handleUpdateResultTag(targetIdx, tag);
          }}
          onOpenConsistency={handleOpenConsistency}
          onConfirmNormalSpeed={() =>
            handleConfirmSourceRecordingSpeed(
              getEffectiveSourceFingerprint(displayedReviewVideo),
              'normal',
            )
          }
          activeServeLabel={activeReviewSlot ? activeReviewSlot.label : undefined}
          initialTimeSec={restoredReviewState?.timeSec ?? null}
          initialFocus={restoredReviewState?.focus ?? null}
          onReviewStateChange={(st) => {
            latestReviewStateRef.current = st;
          }}
          carryoverQuestion={lessonHandoff?.question ?? null}
          initialFocusCheckpoint={lessonHandoff?.focusCheckpoint ?? null}
          onLookBackAtLesson={
            lessonHandoff?.fromGuidedDemo && isGuidedLessonReady(activeViewingDemo)
              ? (checkpointId) => {
                  setWatchCheckpointId(checkpointId);
                  setWatchReturnToReview(true);
                  setScreen('watch_demo');
                }
              : undefined
          }
          onTryAnotherServe={(file) => {
            setLessonHandoff(null);
            setRestoredReviewState(null);
            setPracticeSlots([null, null, null]);
            void handleSelectFile(file);
          }}
          onOverrideEvent={handleOverrideEvent}
          onSelectComparisonFile={(file) => {
            setCompareReturnScreen('review');
            setComparisonSource(null);
            void handleSelectComparisonFile(file, 'review');
          }}
          onCompareWithVerifiedReference={
            verifiedReference
              ? () => {
                  setCompareReturnScreen('review');
                  void handleCompareWithVerifiedReference();
                }
              : undefined
          }
          isPreparingComparison={isPreparingComparison}
          comparisonProgressText={comparisonProgressText}
          comparisonError={comparisonError}
          onCancelComparison={handleCancelComparison}
          onRetryAnalysis={() => {
            setScreen('setup');
            void handleStartAnalysis();
          }}
          onRetrim={() => setScreen('setup')}
          onShowFilmingGuide={() => {
            setStartGuideOpen(true);
            setScreen('start');
          }}
          onNewVideo={() => clearCurrentSession(false)}
        />
      )}

      {screen === 'consistency' && (
        <Suspense
          fallback={
            <main className="page-container" style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Loading practice set…
            </main>
          }
        >
          <ConsistencyScreen
            slots={practiceSlots}
            baselineSet={baselineSet}
            nextSetSlots={nextSetSlots}
            activeSetKey={activePracticeSetKey}
            errorMessage={consistencyError}
            canReuseServe1Video={Boolean(practiceSlots[0]?.video ?? video)}
            onAddSlotFromFile={(slotIdx, file) => void handleAddConsistencySlotFile(slotIdx, file)}
            onAddSlotFromExistingVideo={handleAddConsistencySlotExistingVideo}
            onInspectSlot={handleInspectConsistencySlot}
            onUpdateResultTag={handleUpdateResultTag}
            onCompareSlots={handleCompareConsistencySlots}
            onConfirmSourceSpeed={handleConfirmSourceRecordingSpeed}
            onStartNextSetFromFile={(file) => void handleStartNextSetFromFile(file)}
            onCompareBaselineVsNext={handleCompareBaselineVsNext}
            onSwitchPracticeSet={handleSwitchPracticeSet}
            onRemoveNextSet={handleRemoveNextSet}
            onBackToReview={() => {
              setActiveReviewSlotIndex(null);
              setScreen('review');
            }}
          />
        </Suspense>
      )}

      {screen === 'compare' && compareLeftVideo && compareLeftAnalysis && comparisonTarget && (
        <Suspense
          fallback={
            <main className="page-container" style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Loading comparison…
            </main>
          }
        >
          <CompareScreen
            userVideo={compareLeftVideo}
            userAnalysis={compareLeftAnalysis}
            referenceVideo={comparisonTarget.video}
            referenceAnalysis={comparisonTarget.analysis}
            onOverrideUserEvent={handleOverrideEvent}
            onSelectComparisonFile={(file) => {
              void handleSelectComparisonFile(file, 'compare');
            }}
            isPreparingComparison={isPreparingComparison}
            onAdjustTrim={() => setScreen('setup')}
            onInspectSeparately={() => {
              if (compareReturnScreen === 'review' && latestReviewStateRef.current) {
                setRestoredReviewState({ ...latestReviewStateRef.current });
              }
              setScreen(compareReturnScreen);
            }}
            onBackToReview={() => {
              if (compareReturnScreen === 'review' && latestReviewStateRef.current) {
                setRestoredReviewState({ ...latestReviewStateRef.current });
              }
              setScreen(compareReturnScreen);
            }}
          />
        </Suspense>
      )}

      {screen === 'forehand_review' && (activeForehandLabel === 'B' ? forehandSwingB : forehandSwingA) && (
        <Suspense
          fallback={
            <main className="page-container" style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Loading forehand review…
            </main>
          }
        >
          <ForehandReviewScreen
            key={(activeForehandLabel === 'B' ? forehandSwingB : forehandSwingA)!.id}
            swing={(activeForehandLabel === 'B' ? forehandSwingB : forehandSwingA)!}
            hasSecondSwing={Boolean(forehandSwingA && forehandSwingB)}
            isMarkingSecondSwing={activeForehandLabel === 'B'}
            onUpdateSwing={(updated) => {
              if (activeForehandLabel === 'B') {
                setForehandSwingB(updated);
              } else {
                setForehandSwingA(updated);
              }
            }}
            onCompareAnotherFromFile={(file) => void handleSelectForehandFile(file, 'B')}
            onCompareAnotherFromSameVideo={handlePickSecondForehandFromSameVideo}
            onOpenCompare={() => {
              if (forehandSwingA && forehandSwingB) {
                setScreen('forehand_compare');
              }
            }}
            onCancelSecondSwing={() => {
              setActiveForehandLabel('A');
              setScreen('forehand_review');
            }}
            onNewVideo={() => {
              setShotType('forehand');
              setScreen('start');
            }}
          />
        </Suspense>
      )}

      {screen === 'forehand_compare' && forehandSwingA && forehandSwingB && (
        <Suspense
          fallback={
            <main className="page-container" style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Loading forehand comparison…
            </main>
          }
        >
          <ForehandCompareScreen
            key={`${forehandSwingA.id}-${forehandSwingB.id}`}
            swingA={forehandSwingA}
            swingB={forehandSwingB}
            onUpdateSwingA={(updated) => setForehandSwingA(updated)}
            onUpdateSwingB={(updated) => setForehandSwingB(updated)}
            onEditSwingA={() => {
              setActiveForehandLabel('A');
              setScreen('forehand_review');
            }}
            onEditSwingB={() => {
              setActiveForehandLabel('B');
              setScreen('forehand_review');
            }}
            onReplaceSwingBFromFile={(file) => void handleSelectForehandFile(file, 'B')}
            onNewVideo={() => {
              setShotType('forehand');
              setScreen('start');
            }}
          />
        </Suspense>
      )}

      {screen === 'method' && (
        <Suspense
          fallback={
            <main className="page-container" style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Loading method & privacy…
            </main>
          }
        >
          <MethodPrivacyScreen onOpenLocalReference={() => setScreen('local_reference')} />
        </Suspense>
      )}
    </div>
  );
}

export default App;


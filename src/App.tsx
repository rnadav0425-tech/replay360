import { useCallback, useEffect, useRef, useState } from 'react';
import { runServeAnalysisPipeline } from './analysis/pipeline';
import {
  ACTIVE_VERIFIED_REFERENCE,
  loadValidatedPrecomputedReference,
  type VerifiedReferenceDescriptor,
} from './analysis/precomputedDemo';
import { applyUserEventOverride } from './analysis/serveTimingDetector';
import {
  isLocalMarkServeAllowed,
  isMarkServeRouteRequested,
  ZVEREV_VIEWING_DEMO,
  type ViewingDemoClip,
} from './analysis/viewingDemoConfig';
import { CompareScreen } from './components/CompareScreen';
import {
  MarkServeDevTool,
  type MarkedServePreviewPayload,
} from './components/MarkServeDevTool';
import { MethodPrivacyScreen } from './components/MethodPrivacyScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { SetupScreen } from './components/SetupScreen';
import { StartScreen } from './components/StartScreen';
import { TopNav } from './components/TopNav';
import { WatchZverevScreen } from './components/WatchZverevScreen';
import { releaseVideoObjectUrl } from './privacy/privacyGuard';
import { captureLocalFrameThumbnail } from './video/frameExtractor';
import { loadLocalVideoMetadata } from './video/videoLoader';
import type {
  AnalysisProgress,
  AppScreen,
  AthleteContext,
  DominantHand,
  ServeTimingAnalysis,
  TrimWindow,
  VideoMetadata,
} from './types/analysis';

const DEFAULT_CONTEXT: AthleteContext = {
  dominantHand: 'right',
  movement: 'tennis_serve',
  blindValidationMode: false,
};

interface ComparisonTargetState {
  video: VideoMetadata;
  analysis: ServeTimingAnalysis;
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

  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Serve B (committed comparison target)
  const [comparisonTarget, setComparisonTarget] = useState<ComparisonTargetState | null>(null);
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
  const currentObjectUrlRef = useRef<string | null>(null);
  const refObjectUrlRef = useRef<string | null>(null);
  const pendingServeBUrlRef = useRef<string | null>(null);
  // Monotonic run guards preventing stale async results from leaking across sessions
  const activeRunIdRef = useRef<number>(0);
  const compareRunIdRef = useRef<number>(0);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);

  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1;
      compareRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      compareAbortRef.current?.abort();
      releaseVideoObjectUrl(currentObjectUrlRef.current);
      releaseVideoObjectUrl(refObjectUrlRef.current);
      releaseVideoObjectUrl(pendingServeBUrlRef.current);
      releaseVideoObjectUrl(tempDemoObjectUrlRef.current);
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
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      compareAbortRef.current?.abort();
      compareAbortRef.current = null;
      releaseVideoObjectUrl(currentObjectUrlRef.current);
      currentObjectUrlRef.current = null;
      releaseVideoObjectUrl(refObjectUrlRef.current);
      refObjectUrlRef.current = null;
      releaseVideoObjectUrl(pendingServeBUrlRef.current);
      pendingServeBUrlRef.current = null;
      releaseVideoObjectUrl(tempDemoObjectUrlRef.current);
      tempDemoObjectUrlRef.current = null;
      setSessionDemoPreview(null);
      setVideo(null);
      setTrimWindow({ startSec: 0, endSec: 0 });
      setAthleteContext(DEFAULT_CONTEXT);
      setAnalysis(null);
      setComparisonTarget(null);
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
    async (targetVideo: VideoMetadata, targetTrim: TrimWindow, dominantHand: DominantHand) => {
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
          signal: controller.signal,
          onProgress: (p) => {
            if (activeRunIdRef.current === runId) {
              setProgress(p);
            }
          },
        });

        if (!controller.signal.aborted && activeRunIdRef.current === runId) {
          setAnalysis(result);
          setScreen('review');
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
    [],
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
    setComparisonTarget(null);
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

      releaseVideoObjectUrl(currentObjectUrlRef.current);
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
  }, [video, analysis, pendingServeBVideo, pendingServeBTrim, pendingServeBContext.dominantHand]);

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
    await executeAnalysis(video, trimWindow, athleteContext.dominantHand);
  }, [video, trimWindow, athleteContext.dominantHand, executeAnalysis]);

  const handleCancelAnalysis = useCallback(() => {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsAnalyzing(false);
    setAnalysisError('Analysis cancelled. Adjust your clip or tap Analyze serve to run again.');
  }, []);

  const handleOverrideEvent = useCallback(
    async (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => {
      setAnalysis((prev) => {
        if (!prev) return prev;
        return applyUserEventOverride(prev, target, timestampSec);
      });

      if (timestampSec !== null && video) {
        const currentUrl = video.objectUrl;
        const thumb = await captureLocalFrameThumbnail(currentUrl, timestampSec);
        if (thumb && currentObjectUrlRef.current === currentUrl) {
          setAnalysis((prev) => {
            if (!prev) return prev;
            const currentEvent =
              target === 'toss_peak' ? prev.tossWristPeak : prev.legExtensionOnset;
            if (currentEvent.timestampSec !== timestampSec) return prev;
            return applyUserEventOverride(prev, target, timestampSec, thumb);
          });
        }
      }
    },
    [video],
  );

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

      if (nextScreen === 'review' && !analysis) return;
      if (nextScreen === 'compare' && (!analysis || !video || !comparisonTarget)) return;
      if (nextScreen === 'setup' && !video) {
        setScreen('start');
        return;
      }
      setScreen(nextScreen);
    },
    [
      screen,
      analysis,
      video,
      comparisonTarget,
      isAnalyzing,
      isPreparingComparison,
      clearPendingServeB,
    ],
  );

  const hasComparisonReady = Boolean(video && analysis && comparisonTarget);

  return (
    <div className="app-shell">
      <TopNav
        currentScreen={screen}
        hasVideo={Boolean(video)}
        hasAnalysis={Boolean(analysis)}
        hasComparison={hasComparisonReady}
        onNavigate={handleNavigate}
      />

      {markServeMode ? (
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
      ) : (
        <>
          {screen === 'start' && (
            <StartScreen
              key={startGuideOpen ? 'start-guide-open' : 'start-default'}
              isLoadingVideo={isLoadingVideo}
              errorMessage={uploadError}
              defaultGuideOpen={startGuideOpen}
              viewingDemo={activeViewingDemo}
              onSelectFile={handleSelectFile}
              onOpenViewingDemo={() => setScreen('watch_demo')}
              onDismissError={() => setUploadError(null)}
            />
          )}

          {screen === 'watch_demo' && (
            <WatchZverevScreen
              clip={activeViewingDemo}
              onSelectOwnFile={handleSelectFile}
              onBackHome={() => setScreen('start')}
            />
          )}
        </>
      )}

      {screen === 'setup' && video && (
        <SetupScreen
          mode="primary"
          video={video}
          trimWindow={trimWindow}
          athleteContext={athleteContext}
          isAnalyzing={isAnalyzing}
          progress={progress}
          analysisError={analysisError}
          onChangeTrim={handleChangeTrim}
          onChangeContext={handleChangeContext}
          onStartAnalysis={handleStartAnalysis}
          onCancelAnalysis={handleCancelAnalysis}
          onRemoveVideo={() => clearCurrentSession(false)}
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

      {screen === 'review' && video && analysis && (
        <ReviewScreen
          key={analysis.analysisId}
          video={video}
          analysis={analysis}
          blindValidationInitial={Boolean(athleteContext.blindValidationMode)}
          verifiedReference={verifiedReference}
          onOverrideEvent={handleOverrideEvent}
          onSelectComparisonFile={(file) => {
            void handleSelectComparisonFile(file, 'review');
          }}
          onCompareWithVerifiedReference={
            verifiedReference ? () => void handleCompareWithVerifiedReference() : undefined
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

      {screen === 'compare' && video && analysis && comparisonTarget && (
        <CompareScreen
          userVideo={video}
          userAnalysis={analysis}
          referenceVideo={comparisonTarget.video}
          referenceAnalysis={comparisonTarget.analysis}
          onOverrideUserEvent={handleOverrideEvent}
          onSelectComparisonFile={(file) => {
            void handleSelectComparisonFile(file, 'compare');
          }}
          isPreparingComparison={isPreparingComparison}
          onAdjustTrim={() => setScreen('setup')}
          onInspectSeparately={() => setScreen('review')}
          onBackToReview={() => setScreen('review')}
        />
      )}

      {screen === 'method' && <MethodPrivacyScreen />}
    </div>
  );
}

export default App;

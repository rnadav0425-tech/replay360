import { useCallback, useEffect, useRef, useState } from 'react';
import { runServeAnalysisPipeline } from './analysis/pipeline';
import {
  ACTIVE_VERIFIED_REFERENCE,
  loadValidatedPrecomputedReference,
} from './analysis/precomputedDemo';
import { applyUserEventOverride } from './analysis/serveTimingDetector';
import { CompareScreen } from './components/CompareScreen';
import { MethodPrivacyScreen } from './components/MethodPrivacyScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { SetupScreen } from './components/SetupScreen';
import { StartScreen } from './components/StartScreen';
import { TopNav } from './components/TopNav';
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

export function App() {
  const [screen, setScreen] = useState<AppScreen>('start');
  const [startGuideOpen, setStartGuideOpen] = useState(false);
  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [trimWindow, setTrimWindow] = useState<TrimWindow>({ startSec: 0, endSec: 0 });
  const [athleteContext, setAthleteContext] = useState<AthleteContext>(DEFAULT_CONTEXT);
  const [analysis, setAnalysis] = useState<ServeTimingAnalysis | null>(null);

  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [isLoadingReference, setIsLoadingReference] = useState(false);
  const [referenceLoadingText, setReferenceLoadingText] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [comparisonTarget, setComparisonTarget] = useState<ComparisonTargetState | null>(null);
  const [isPreparingComparison, setIsPreparingComparison] = useState(false);
  const [comparisonProgressText, setComparisonProgressText] = useState<string | null>(null);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const compareAbortRef = useRef<AbortController | null>(null);
  const currentObjectUrlRef = useRef<string | null>(null);
  const refObjectUrlRef = useRef<string | null>(null);
  // Monotonic run guard preventing stale async results or rapid re-runs from leaking across sessions
  const activeRunIdRef = useRef<number>(0);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);

  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      compareAbortRef.current?.abort();
      releaseVideoObjectUrl(currentObjectUrlRef.current);
      releaseVideoObjectUrl(refObjectUrlRef.current);
    };
  }, []);

  const clearCurrentSession = useCallback((openGuide: boolean = false) => {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    releaseVideoObjectUrl(currentObjectUrlRef.current);
    currentObjectUrlRef.current = null;
    releaseVideoObjectUrl(refObjectUrlRef.current);
    refObjectUrlRef.current = null;
    setVideo(null);
    setTrimWindow({ startSec: 0, endSec: 0 });
    setAthleteContext(DEFAULT_CONTEXT);
    setAnalysis(null);
    setComparisonTarget(null);
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setUploadError(null);
    setIsLoadingReference(false);
    setReferenceLoadingText(null);
    setIsPreparingComparison(false);
    setComparisonProgressText(null);
    setComparisonError(null);
    setStartGuideOpen(openGuide);
    setScreen('start');
  }, []);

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
   * Loads and analyzes a verified bundled reference clip (active ONLY when ACTIVE_VERIFIED_REFERENCE
   * is configured with a verified, rights-cleared first-serve clip).
   */
  const handleWatchVerifiedReference = useCallback(async () => {
    const refDesc = ACTIVE_VERIFIED_REFERENCE;
    if (!refDesc) return;

    const loadToken = ++activeRunIdRef.current;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;

    setIsLoadingReference(true);
    setReferenceLoadingText(`Loading ${refDesc.playerName}’s first serve...`);
    setUploadError(null);

    try {
      const resp = await fetch(refDesc.videoUrl, { signal: controller.signal });
      if (!resp.ok) {
        throw new Error(`Could not load reference clip (HTTP ${resp.status}).`);
      }
      const bytes = await resp.arrayBuffer();
      const refFile = new File([bytes], `${refDesc.id}.mp4`, { type: 'video/mp4' });
      const baseMeta = await loadLocalVideoMetadata(refFile);

      if (controller.signal.aborted || activeRunIdRef.current !== loadToken) {
        releaseVideoObjectUrl(baseMeta.objectUrl);
        return;
      }

      const refMeta: VideoMetadata = {
        ...baseMeta,
        isReferenceClip: true,
        displayLabel: refDesc.playerName,
        subtitle: refDesc.subtitle,
        creditLine: refDesc.creditLine,
      };
      const refTrim: TrimWindow = { startSec: 0, endSec: refMeta.durationSec };

      let refAnalysis = await loadValidatedPrecomputedReference({
        precomputedUrl: refDesc.precomputedUrl,
        videoBytes: bytes,
        trim: refTrim,
        dominantHand: refDesc.dominantHand,
        expectedPlayerName: refDesc.playerName,
        signal: controller.signal,
      });

      if (!refAnalysis) {
        setReferenceLoadingText(`Analyzing ${refDesc.playerName} on your device...`);
        refAnalysis = await runServeAnalysisPipeline({
          video: refMeta,
          trimWindow: refTrim,
          dominantHand: refDesc.dominantHand,
          signal: controller.signal,
          onProgress: (p) => {
            if (!controller.signal.aborted && activeRunIdRef.current === loadToken) {
              setReferenceLoadingText(
                p.currentFrame > 0
                  ? `Analyzing ${refDesc.playerName} (${p.currentFrame} frames)...`
                  : p.message,
              );
            }
          },
        });
      }

      if (controller.signal.aborted || activeRunIdRef.current !== loadToken) {
        releaseVideoObjectUrl(refMeta.objectUrl);
        return;
      }

      releaseVideoObjectUrl(currentObjectUrlRef.current);
      currentObjectUrlRef.current = refMeta.objectUrl;
      setVideo(refMeta);
      setTrimWindow(refTrim);
      setAthleteContext({
        dominantHand: refDesc.dominantHand,
        movement: 'tennis_serve',
        blindValidationMode: false,
      });
      setAnalysis(refAnalysis);
      setScreen('review');
    } catch (err) {
      if (controller.signal.aborted || activeRunIdRef.current !== loadToken) return;
      const msg =
        err instanceof Error ? err.message : 'Could not open reference serve clip.';
      setUploadError(msg);
    } finally {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
      }
      if (activeRunIdRef.current === loadToken) {
        setIsLoadingReference(false);
        setReferenceLoadingText(null);
      }
    }
  }, []);

  /**
   * Lets an athlete choose ANY second local video file for synchronized comparison against
   * their analyzed serve. Always runs live on-device tracking and never uploads footage.
   */
  const handleSelectComparisonFile = useCallback(
    async (file: File) => {
      if (!video || !analysis) return;

      const sessionRunId = activeRunIdRef.current;
      compareAbortRef.current?.abort();
      const controller = new AbortController();
      compareAbortRef.current = controller;

      setIsPreparingComparison(true);
      setComparisonError(null);
      setComparisonProgressText('Loading second serve on your device...');

      try {
        const baseMeta = await loadLocalVideoMetadata(file);
        if (controller.signal.aborted || activeRunIdRef.current !== sessionRunId) {
          releaseVideoObjectUrl(baseMeta.objectUrl);
          return;
        }

        const secondMeta: VideoMetadata = {
          ...baseMeta,
          isReferenceClip: false,
          displayLabel: 'Second serve',
        };
        const secondTrim: TrimWindow = { startSec: 0, endSec: secondMeta.durationSec };

        setComparisonProgressText('Analyzing second serve on your device...');
        const secondResult = await runServeAnalysisPipeline({
          video: secondMeta,
          trimWindow: secondTrim,
          dominantHand: athleteContext.dominantHand,
          signal: controller.signal,
          onProgress: (p) => {
            if (!controller.signal.aborted && activeRunIdRef.current === sessionRunId) {
              setComparisonProgressText(
                p.currentFrame > 0
                  ? `Analyzing second serve (${p.currentFrame} frames)...`
                  : p.message,
              );
            }
          },
        });

        if (controller.signal.aborted || activeRunIdRef.current !== sessionRunId) {
          releaseVideoObjectUrl(secondMeta.objectUrl);
          return;
        }

        // If user was watching a verified reference clip and chose their own serve to compare,
        // place "Your serve" on the left and the reference player on the right!
        if (video.isReferenceClip) {
          const userMeta: VideoMetadata = {
            ...baseMeta,
            isReferenceClip: false,
            displayLabel: 'Your serve',
          };
          const prevRefVideo = video;
          const prevRefAnalysis = analysis;

          releaseVideoObjectUrl(refObjectUrlRef.current);
          refObjectUrlRef.current = prevRefVideo.objectUrl;
          currentObjectUrlRef.current = userMeta.objectUrl;

          setVideo(userMeta);
          setTrimWindow(secondTrim);
          setAnalysis(secondResult);
          setComparisonTarget({
            video: prevRefVideo,
            analysis: prevRefAnalysis,
          });
          setScreen('compare');
          return;
        }

        releaseVideoObjectUrl(refObjectUrlRef.current);
        refObjectUrlRef.current = secondMeta.objectUrl;
        setComparisonTarget({
          video: secondMeta,
          analysis: secondResult,
        });
        setScreen('compare');
      } catch (err) {
        if (controller.signal.aborted || activeRunIdRef.current !== sessionRunId) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not analyze this comparison video. Please choose a valid MP4, MOV, or WebM clip.';
        setComparisonError(msg);
      } finally {
        if (compareAbortRef.current === controller) {
          compareAbortRef.current = null;
        }
        if (activeRunIdRef.current === sessionRunId) {
          setIsPreparingComparison(false);
          setComparisonProgressText(null);
        }
      }
    },
    [video, analysis, athleteContext.dominantHand],
  );

  // Changing trim window or dominant hand after a review invalidates stale results immediately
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
        compareAbortRef.current?.abort();
        compareAbortRef.current = null;
        setIsPreparingComparison(false);
        setComparisonProgressText(null);
      }

      if (nextScreen === 'review' && !analysis) return;
      if (nextScreen === 'compare' && (!analysis || !video || !comparisonTarget)) return;
      if (nextScreen === 'setup' && !video) {
        setScreen('start');
        return;
      }
      setScreen(nextScreen);
    },
    [analysis, video, comparisonTarget, isAnalyzing, isPreparingComparison],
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

      {screen === 'start' && (
        <StartScreen
          key={startGuideOpen ? 'start-guide-open' : 'start-default'}
          isLoadingVideo={isLoadingVideo}
          errorMessage={uploadError}
          defaultGuideOpen={startGuideOpen}
          verifiedReference={ACTIVE_VERIFIED_REFERENCE}
          isLoadingReference={isLoadingReference}
          referenceLoadingText={referenceLoadingText}
          onSelectFile={handleSelectFile}
          onWatchVerifiedReference={
            ACTIVE_VERIFIED_REFERENCE ? () => void handleWatchVerifiedReference() : undefined
          }
          onDismissError={() => setUploadError(null)}
        />
      )}

      {screen === 'setup' && video && (
        <SetupScreen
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

      {screen === 'review' && video && analysis && (
        <ReviewScreen
          key={analysis.analysisId}
          video={video}
          analysis={analysis}
          blindValidationInitial={Boolean(athleteContext.blindValidationMode)}
          verifiedReference={ACTIVE_VERIFIED_REFERENCE}
          onOverrideEvent={handleOverrideEvent}
          onSelectComparisonFile={handleSelectComparisonFile}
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
          onSelectComparisonFile={handleSelectComparisonFile}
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

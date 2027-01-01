import { useCallback, useEffect, useRef, useState } from 'react';
import { runServeAnalysisPipeline } from './analysis/pipeline';
import { applyUserEventOverride } from './analysis/serveTimingDetector';
import { MethodPrivacyScreen } from './components/MethodPrivacyScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { SetupScreen } from './components/SetupScreen';
import {
  FEATURED_PLAYER_NAME,
  SAMPLE_SERVE_ATTRIBUTION,
  SAMPLE_SERVE_URL,
  StartScreen,
} from './components/StartScreen';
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

export function App() {
  const [screen, setScreen] = useState<AppScreen>('start');
  const [startGuideOpen, setStartGuideOpen] = useState(false);
  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [trimWindow, setTrimWindow] = useState<TrimWindow>({ startSec: 0, endSec: 0 });
  const [athleteContext, setAthleteContext] = useState<AthleteContext>(DEFAULT_CONTEXT);
  const [analysis, setAnalysis] = useState<ServeTimingAnalysis | null>(null);

  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const currentObjectUrlRef = useRef<string | null>(null);
  // Monotonic run guard preventing stale async results or rapid re-runs from leaking across sessions
  const activeRunIdRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      releaseVideoObjectUrl(currentObjectUrlRef.current);
    };
  }, []);

  const clearCurrentSession = useCallback((openGuide: boolean = false) => {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    releaseVideoObjectUrl(currentObjectUrlRef.current);
    currentObjectUrlRef.current = null;
    setVideo(null);
    setTrimWindow({ startSec: 0, endSec: 0 });
    setAthleteContext(DEFAULT_CONTEXT);
    setAnalysis(null);
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setUploadError(null);
    setIsLoadingSample(false);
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
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setAnalysis(null);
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
   * Loads the cleared sample serve clip as a real File and sends it through the exact same
   * on-device metadata loader + MediaPipe pose analysis pipeline as a user-selected video.
   */
  const handleTrySampleServe = useCallback(async () => {
    const loadToken = ++activeRunIdRef.current;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setAnalysis(null);
    setUploadError(null);
    setStartGuideOpen(false);
    setIsLoadingSample(true);

    try {
      const response = await fetch(SAMPLE_SERVE_URL);
      if (!response.ok) {
        throw new Error(`Could not load the sample serve clip (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      const sampleFile = new File([blob], 'pro-serve-zarina-diyas-wimbledon.mp4', {
        type: blob.type || 'video/mp4',
      });

      const baseMeta = await loadLocalVideoMetadata(sampleFile);
      if (activeRunIdRef.current !== loadToken) {
        releaseVideoObjectUrl(baseMeta.objectUrl);
        return;
      }

      const metadata: VideoMetadata = {
        ...baseMeta,
        isBundledSample: true,
        samplePlayerName: FEATURED_PLAYER_NAME,
        sampleAttribution: SAMPLE_SERVE_ATTRIBUTION,
      };
      const nextTrim: TrimWindow = {
        startSec: 0,
        endSec: metadata.durationSec,
      };

      releaseVideoObjectUrl(currentObjectUrlRef.current);
      currentObjectUrlRef.current = metadata.objectUrl;

      setVideo(metadata);
      setTrimWindow(nextTrim);
      setAthleteContext({
        dominantHand: 'right',
        movement: 'tennis_serve',
        blindValidationMode: false,
      });
      setIsLoadingSample(false);
      setScreen('setup');

      // Run the exact same on-device MediaPipe pipeline immediately
      await executeAnalysis(metadata, nextTrim, 'right');
    } catch (err) {
      if (activeRunIdRef.current !== loadToken) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not load the sample serve clip. You can still choose your own video above.';
      setUploadError(msg);
      setIsLoadingSample(false);
      setScreen('start');
    }
  }, [executeAnalysis]);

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

  const handleNavigate = useCallback(
    (nextScreen: AppScreen) => {
      if (isAnalyzing && nextScreen !== 'setup') {
        activeRunIdRef.current += 1;
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        setIsAnalyzing(false);
      }

      if (nextScreen === 'review' && !analysis) return;
      if (nextScreen === 'setup' && !video) {
        setScreen('start');
        return;
      }
      setScreen(nextScreen);
    },
    [analysis, video, isAnalyzing],
  );

  return (
    <div className="app-shell">
      <TopNav
        currentScreen={screen}
        hasVideo={Boolean(video)}
        hasAnalysis={Boolean(analysis)}
        onNavigate={handleNavigate}
      />

      {screen === 'start' && (
        <StartScreen
          key={startGuideOpen ? 'start-guide-open' : 'start-default'}
          isLoadingVideo={isLoadingVideo}
          isLoadingSample={isLoadingSample}
          errorMessage={uploadError}
          defaultGuideOpen={startGuideOpen}
          onSelectFile={handleSelectFile}
          onTrySampleServe={handleTrySampleServe}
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
          onOverrideEvent={handleOverrideEvent}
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

      {screen === 'method' && <MethodPrivacyScreen />}
    </div>
  );
}

export default App;

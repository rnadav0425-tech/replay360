import { useCallback, useEffect, useRef, useState } from 'react';
import { runServeAnalysisPipeline } from './analysis/pipeline';
import { applyUserEventOverride } from './analysis/serveTimingDetector';
import { MethodPrivacyScreen } from './components/MethodPrivacyScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { SetupScreen } from './components/SetupScreen';
import { StartScreen } from './components/StartScreen';
import { TopNav } from './components/TopNav';
import { releaseVideoObjectUrl } from './privacy/privacyGuard';
import { loadLocalVideoMetadata } from './video/videoLoader';
import type {
  AnalysisProgress,
  AppScreen,
  AthleteContext,
  ServeTimingAnalysis,
  TrimWindow,
  VideoMetadata,
} from './types/analysis';

const DEFAULT_CONTEXT: AthleteContext = {
  dominantHand: 'right',
  movement: 'tennis_serve',
  userNote: '',
};

export function App() {
  const [screen, setScreen] = useState<AppScreen>('start');
  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [trimWindow, setTrimWindow] = useState<TrimWindow>({ startSec: 0, endSec: 0 });
  const [athleteContext, setAthleteContext] = useState<AthleteContext>(DEFAULT_CONTEXT);
  const [analysis, setAnalysis] = useState<ServeTimingAnalysis | null>(null);

  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const currentObjectUrlRef = useRef<string | null>(null);

  // Clean up object URL and any active analysis on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      releaseVideoObjectUrl(currentObjectUrlRef.current);
    };
  }, []);

  const clearCurrentSession = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    releaseVideoObjectUrl(currentObjectUrlRef.current);
    currentObjectUrlRef.current = null;
    setVideo(null);
    setAnalysis(null);
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setUploadError(null);
    setScreen('start');
  }, []);

  const handleSelectFile = useCallback(async (file: File) => {
    // Abort any running analysis and clear previous results immediately
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setAnalysis(null);
    setUploadError(null);
    setIsLoadingVideo(true);

    try {
      const metadata = await loadLocalVideoMetadata(file);
      // Release old object URL once the new one succeeds
      releaseVideoObjectUrl(currentObjectUrlRef.current);
      currentObjectUrlRef.current = metadata.objectUrl;

      setVideo(metadata);
      setTrimWindow({
        startSec: 0,
        endSec: metadata.durationSec,
      });
      setScreen('setup');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not read this video file. Please choose a valid MP4, MOV, or WebM video.';
      setUploadError(msg);
      setScreen('start');
    } finally {
      setIsLoadingVideo(false);
    }
  }, []);

  const handleStartAnalysis = useCallback(async () => {
    if (!video) return;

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
      message: 'Preparing local MediaPipe Pose Landmarker...',
    });

    try {
      const result = await runServeAnalysisPipeline({
        video,
        trimWindow,
        dominantHand: athleteContext.dominantHand,
        signal: controller.signal,
        onProgress: setProgress,
      });

      if (!controller.signal.aborted) {
        setAnalysis(result);
        setScreen('review');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setAnalysisError('Analysis was cancelled. Adjust your trim or parameters to run again.');
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unexpected error while analyzing video frames locally.';
        setAnalysisError(msg);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsAnalyzing(false);
    }
  }, [video, trimWindow, athleteContext.dominantHand]);

  const handleCancelAnalysis = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleOverrideEvent = useCallback(
    (target: 'toss_peak' | 'leg_extension', timestampSec: number | null) => {
      setAnalysis((prev) => {
        if (!prev) return prev;
        return applyUserEventOverride(prev, target, timestampSec);
      });
    },
    [],
  );

  const handleNavigate = useCallback(
    (nextScreen: AppScreen) => {
      if (nextScreen === 'review' && !analysis) return;
      if (nextScreen === 'setup' && !video) {
        setScreen('start');
        return;
      }
      setScreen(nextScreen);
    },
    [analysis, video],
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
          isLoadingVideo={isLoadingVideo}
          errorMessage={uploadError}
          onSelectFile={handleSelectFile}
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
          onChangeTrim={setTrimWindow}
          onChangeContext={setAthleteContext}
          onStartAnalysis={handleStartAnalysis}
          onCancelAnalysis={handleCancelAnalysis}
          onRemoveVideo={clearCurrentSession}
        />
      )}

      {screen === 'review' && video && analysis && (
        <ReviewScreen
          video={video}
          athleteContext={athleteContext}
          analysis={analysis}
          onOverrideEvent={handleOverrideEvent}
          onRetrim={() => setScreen('setup')}
          onNewVideo={clearCurrentSession}
        />
      )}

      {screen === 'method' && <MethodPrivacyScreen />}
    </div>
  );
}

export default App;

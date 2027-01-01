import { useCallback, useEffect, useRef, useState } from 'react';
import { runServeAnalysisPipeline } from './analysis/pipeline';
import {
  buildDemoSettingsFingerprint,
  computeBufferSha256Hex,
  loadValidatedPrecomputedDemo,
  PRECOMPUTED_DEMO_SCHEMA_VERSION,
  PRO_REFERENCE_CLIP_URL,
  SAMPLE_PLAYER_CLIP_URL,
  type PrecomputedDemoBundle,
} from './analysis/precomputedDemo';
import { applyUserEventOverride, DETECTOR_VERSION } from './analysis/serveTimingDetector';
import { CompareScreen } from './components/CompareScreen';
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
import { POSE_MODEL_SHA256 } from './pose/poseEngine';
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

interface ReferenceComparisonState {
  video: VideoMetadata;
  analysis: ServeTimingAnalysis;
  /** Strictly separates pre-analyzed demo data from live on-device analyses so demo results are never reused for athlete uploads. */
  source: 'precomputed_demo' | 'live_on_device';
}

export function App() {
  const [screen, setScreen] = useState<AppScreen>('start');
  const [startGuideOpen, setStartGuideOpen] = useState(false);
  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [trimWindow, setTrimWindow] = useState<TrimWindow>({ startSec: 0, endSec: 0 });
  const [athleteContext, setAthleteContext] = useState<AthleteContext>(DEFAULT_CONTEXT);
  const [analysis, setAnalysis] = useState<ServeTimingAnalysis | null>(null);

  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [isLoadingComparisonDemo, setIsLoadingComparisonDemo] = useState(false);
  const [demoLoadingText, setDemoLoadingText] = useState<string | null>(null);
  const [isDemoComparison, setIsDemoComparison] = useState(false);
  const [isPrecomputedDemo, setIsPrecomputedDemo] = useState(false);
  const [isRerunningDemo, setIsRerunningDemo] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [referenceComparison, setReferenceComparison] =
    useState<ReferenceComparisonState | null>(null);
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
    setVideo(null);
    setTrimWindow({ startSec: 0, endSec: 0 });
    setAthleteContext(DEFAULT_CONTEXT);
    setAnalysis(null);
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setUploadError(null);
    setIsDemoComparison(false);
    setIsPrecomputedDemo(false);
    setIsLoadingComparisonDemo(false);
    setDemoLoadingText(null);
    setIsRerunningDemo(false);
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
      setIsDemoComparison(false);
      setIsPrecomputedDemo(false);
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
    setUploadError(null);
    setIsDemoComparison(false);
    setIsPrecomputedDemo(false);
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
   * One-click "Try a comparison" demo pairing the cleared side-view practice clip ("Sample player")
   * with the temporary professional reference clip ("Zarina Diyas").
   * Uses validated precomputed-demo.json ONLY for the demo (auto-invalidating on any video, model,
   * detector, or settings mismatch), and supports live re-analysis via "Run analysis again".
   */
  const handleTryComparisonDemo = useCallback(async (forceLiveReanalysis: boolean = false) => {
    const loadToken = ++activeRunIdRef.current;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;

    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);
    setUploadError(null);
    setStartGuideOpen(false);
    if (forceLiveReanalysis) {
      setIsRerunningDemo(true);
    } else {
      setIsLoadingComparisonDemo(true);
    }
    setDemoLoadingText('Loading demo serves...');

    try {
      const [sampleResp, proResp] = await Promise.all([
        fetch(SAMPLE_PLAYER_CLIP_URL, { signal: controller.signal }),
        fetch(PRO_REFERENCE_CLIP_URL, { signal: controller.signal }),
      ]);
      if (!sampleResp.ok) {
        throw new Error(`Could not load sample clip (HTTP ${sampleResp.status}).`);
      }
      if (!proResp.ok) {
        throw new Error(`Could not load reference clip (HTTP ${proResp.status}).`);
      }

      const [sampleBytes, proBytes] = await Promise.all([
        sampleResp.arrayBuffer(),
        proResp.arrayBuffer(),
      ]);

      const sampleFile = new File([sampleBytes], 'sample-serve-side-view.mp4', {
        type: 'video/mp4',
      });
      const proFile = new File([proBytes], 'pro-serve-zarina-diyas-wimbledon.mp4', {
        type: 'video/mp4',
      });

      const [baseSampleMeta, baseProMeta] = await Promise.all([
        loadLocalVideoMetadata(sampleFile),
        loadLocalVideoMetadata(proFile),
      ]);

      if (controller.signal.aborted || activeRunIdRef.current !== loadToken) {
        releaseVideoObjectUrl(baseSampleMeta.objectUrl);
        releaseVideoObjectUrl(baseProMeta.objectUrl);
        return;
      }

      const sampleMeta: VideoMetadata = {
        ...baseSampleMeta,
        isBundledSample: true,
        samplePlayerName: 'Sample player',
      };
      const proMeta: VideoMetadata = {
        ...baseProMeta,
        isBundledSample: true,
        samplePlayerName: FEATURED_PLAYER_NAME,
        sampleAttribution: SAMPLE_SERVE_ATTRIBUTION,
      };
      const sampleTrim: TrimWindow = { startSec: 0, endSec: sampleMeta.durationSec };
      const proTrim: TrimWindow = { startSec: 0, endSec: proMeta.durationSec };

      let sampleAnalysisResult: ServeTimingAnalysis | null = null;
      let proAnalysisResult: ServeTimingAnalysis | null = null;
      let usedPrecomputed = false;

      if (!forceLiveReanalysis) {
        const validated = await loadValidatedPrecomputedDemo({
          sampleBytes,
          proBytes,
          sampleTrim,
          sampleHand: 'right',
          proTrim,
          proHand: 'right',
          signal: controller.signal,
        });
        if (validated) {
          sampleAnalysisResult = validated.sampleAnalysis;
          proAnalysisResult = validated.proAnalysis;
          usedPrecomputed = true;
        }
      }

      if (!sampleAnalysisResult || !proAnalysisResult) {
        setDemoLoadingText('Analyzing Sample player on your device...');
        sampleAnalysisResult = await runServeAnalysisPipeline({
          video: sampleMeta,
          trimWindow: sampleTrim,
          dominantHand: 'right',
          signal: controller.signal,
          onProgress: (p) => {
            if (!controller.signal.aborted && activeRunIdRef.current === loadToken) {
              setDemoLoadingText(
                p.currentFrame > 0
                  ? `Analyzing Sample player (${p.currentFrame} frames)...`
                  : 'Analyzing Sample player...',
              );
            }
          },
        });

        if (controller.signal.aborted || activeRunIdRef.current !== loadToken) {
          releaseVideoObjectUrl(sampleMeta.objectUrl);
          releaseVideoObjectUrl(proMeta.objectUrl);
          return;
        }

        setDemoLoadingText(`Analyzing ${FEATURED_PLAYER_NAME} on your device...`);
        proAnalysisResult = await runServeAnalysisPipeline({
          video: proMeta,
          trimWindow: proTrim,
          dominantHand: 'right',
          signal: controller.signal,
          onProgress: (p) => {
            if (!controller.signal.aborted && activeRunIdRef.current === loadToken) {
              setDemoLoadingText(
                p.currentFrame > 0
                  ? `Analyzing ${FEATURED_PLAYER_NAME} (${p.currentFrame} frames)...`
                  : `Analyzing ${FEATURED_PLAYER_NAME}...`,
              );
            }
          },
        });

        // Optional build-time capture hook used only when explicitly requested via ?captureDemoBundle=1
        if (
          typeof window !== 'undefined' &&
          new URLSearchParams(window.location.search).get('captureDemoBundle') === '1'
        ) {
          const [sampleVideoSha256, proVideoSha256] = await Promise.all([
            computeBufferSha256Hex(sampleBytes),
            computeBufferSha256Hex(proBytes),
          ]);
          const stripThumbnails = (a: ServeTimingAnalysis): ServeTimingAnalysis => ({
            ...a,
            tossWristPeak: { ...a.tossWristPeak, thumbnailDataUrl: null },
            legExtensionOnset: { ...a.legExtensionOnset, thumbnailDataUrl: null },
            autoTossWristPeak: { ...a.autoTossWristPeak, thumbnailDataUrl: null },
            autoLegExtensionOnset: { ...a.autoLegExtensionOnset, thumbnailDataUrl: null },
          });
          const captured: PrecomputedDemoBundle = {
            schemaVersion: PRECOMPUTED_DEMO_SCHEMA_VERSION,
            generatedAtIso: new Date().toISOString(),
            detectorVersion: DETECTOR_VERSION,
            modelSha256: POSE_MODEL_SHA256,
            sampleVideoSha256,
            proVideoSha256,
            settingsFingerprint: buildDemoSettingsFingerprint({
              sampleTrim,
              sampleHand: 'right',
              proTrim,
              proHand: 'right',
            }),
            sampleAnalysis: stripThumbnails(sampleAnalysisResult),
            proAnalysis: stripThumbnails(proAnalysisResult),
          };
          (window as unknown as { __r360CapturedDemoBundle?: PrecomputedDemoBundle }).__r360CapturedDemoBundle =
            captured;
        }
      }

      if (controller.signal.aborted || activeRunIdRef.current !== loadToken) {
        releaseVideoObjectUrl(sampleMeta.objectUrl);
        releaseVideoObjectUrl(proMeta.objectUrl);
        return;
      }

      releaseVideoObjectUrl(currentObjectUrlRef.current);
      currentObjectUrlRef.current = sampleMeta.objectUrl;
      releaseVideoObjectUrl(refObjectUrlRef.current);
      refObjectUrlRef.current = proMeta.objectUrl;

      setVideo(sampleMeta);
      setTrimWindow(sampleTrim);
      setAthleteContext({
        dominantHand: 'right',
        movement: 'tennis_serve',
        blindValidationMode: false,
      });
      setAnalysis(sampleAnalysisResult);
      setReferenceComparison({
        video: proMeta,
        analysis: proAnalysisResult,
        source: usedPrecomputed ? 'precomputed_demo' : 'live_on_device',
      });
      setIsDemoComparison(true);
      setIsPrecomputedDemo(usedPrecomputed);
      setScreen('compare');
    } catch (err) {
      if (controller.signal.aborted || activeRunIdRef.current !== loadToken) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not open the comparison example. You can still analyze your own serve.';
      setUploadError(msg);
      if (!forceLiveReanalysis) {
        setScreen('start');
      }
    } finally {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
      }
      if (activeRunIdRef.current === loadToken) {
        setIsLoadingComparisonDemo(false);
        setIsRerunningDemo(false);
        setDemoLoadingText(null);
      }
    }
  }, []);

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

  /**
   * Opens synchronized comparison for an athlete's OWN uploaded serve.
   * NEVER reuses precomputed demo results—always requires a live on-device analysis of the
   * reference clip in this session.
   */
  const handleCompareWithPro = useCallback(async () => {
    if (!video || !analysis || video.isBundledSample) return;

    if (referenceComparison && referenceComparison.source === 'live_on_device') {
      setComparisonError(null);
      setIsDemoComparison(false);
      setIsPrecomputedDemo(false);
      setScreen('compare');
      return;
    }

    const sessionRunId = activeRunIdRef.current;
    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;

    setIsPreparingComparison(true);
    setComparisonError(null);
    setComparisonProgressText(`Analyzing ${FEATURED_PLAYER_NAME}’ serve on your device...`);

    try {
      const response = await fetch(SAMPLE_SERVE_URL, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Could not load ${FEATURED_PLAYER_NAME}’ serve (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      const refFile = new File([blob], 'pro-serve-zarina-diyas-wimbledon.mp4', {
        type: blob.type || 'video/mp4',
      });

      const baseMeta = await loadLocalVideoMetadata(refFile);
      if (controller.signal.aborted || activeRunIdRef.current !== sessionRunId) {
        releaseVideoObjectUrl(baseMeta.objectUrl);
        return;
      }

      const refMeta: VideoMetadata = {
        ...baseMeta,
        isBundledSample: true,
        samplePlayerName: FEATURED_PLAYER_NAME,
        sampleAttribution: SAMPLE_SERVE_ATTRIBUTION,
      };
      const refTrim: TrimWindow = { startSec: 0, endSec: refMeta.durationSec };

      const refResult = await runServeAnalysisPipeline({
        video: refMeta,
        trimWindow: refTrim,
        dominantHand: 'right',
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted && activeRunIdRef.current === sessionRunId) {
            setComparisonProgressText(
              p.currentFrame > 0
                ? `Analyzing ${FEATURED_PLAYER_NAME}’ serve (${p.currentFrame} frames)...`
                : p.message,
            );
          }
        },
      });

      if (controller.signal.aborted || activeRunIdRef.current !== sessionRunId) {
        releaseVideoObjectUrl(refMeta.objectUrl);
        return;
      }

      releaseVideoObjectUrl(refObjectUrlRef.current);
      refObjectUrlRef.current = refMeta.objectUrl;
      setReferenceComparison({
        video: refMeta,
        analysis: refResult,
        source: 'live_on_device',
      });
      setIsDemoComparison(false);
      setIsPrecomputedDemo(false);
      setScreen('compare');
    } catch (err) {
      if (controller.signal.aborted || activeRunIdRef.current !== sessionRunId) return;
      const msg =
        err instanceof Error
          ? err.message
          : `Could not prepare ${FEATURED_PLAYER_NAME}’ serve for comparison.`;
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
  }, [video, analysis, referenceComparison]);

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
      if (nextScreen === 'compare' && (!analysis || !video || !referenceComparison)) return;
      if (nextScreen === 'setup' && !video) {
        setScreen('start');
        return;
      }
      setScreen(nextScreen);
    },
    [analysis, video, referenceComparison, isAnalyzing, isPreparingComparison],
  );

  const hasComparisonReady = Boolean(video && analysis && referenceComparison);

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
          isLoadingComparison={isLoadingComparisonDemo}
          comparisonLoadingText={demoLoadingText}
          errorMessage={uploadError}
          defaultGuideOpen={startGuideOpen}
          onSelectFile={handleSelectFile}
          onTryComparisonDemo={() => {
            void handleTryComparisonDemo(false);
          }}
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
          onCompareWithPro={video.isBundledSample ? undefined : handleCompareWithPro}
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

      {screen === 'compare' && video && analysis && referenceComparison && (
        <CompareScreen
          userVideo={video}
          userAnalysis={analysis}
          referenceVideo={referenceComparison.video}
          referenceAnalysis={referenceComparison.analysis}
          referencePlayerName={FEATURED_PLAYER_NAME}
          isDemoComparison={isDemoComparison}
          isPrecomputedDemo={isDemoComparison && isPrecomputedDemo}
          isRerunningDemo={isRerunningDemo}
          rerunDemoProgressText={demoLoadingText}
          onRerunDemoLive={
            isDemoComparison
              ? () => {
                  void handleTryComparisonDemo(true);
                }
              : undefined
          }
          onOverrideUserEvent={handleOverrideEvent}
          onAdjustTrim={isDemoComparison ? undefined : () => setScreen('setup')}
          onInspectSeparately={() => setScreen('review')}
          onBackToReview={() => setScreen(isDemoComparison ? 'start' : 'review')}
          onAnalyzeOwnServe={() => clearCurrentSession(false)}
        />
      )}

      {screen === 'method' && <MethodPrivacyScreen />}
    </div>
  );
}

export default App;

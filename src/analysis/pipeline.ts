import { analyzeServeTiming, type RawPoseObservation } from './serveTimingDetector';
import { createPoseEngine, type PoseEngineConfig } from '../pose/poseEngine';
import { extractVideoFrames } from '../video/frameExtractor';
import type {
  AnalysisProgress,
  DominantHand,
  ServeTimingAnalysis,
  TrimWindow,
  VideoMetadata,
} from '../types/analysis';

export interface RunServeAnalysisParams {
  video: VideoMetadata;
  trimWindow: TrimWindow;
  dominantHand: DominantHand;
  signal?: AbortSignal;
  poseConfig?: PoseEngineConfig;
  onProgress?: (progress: AnalysisProgress) => void;
}

/**
 * End-to-end local browser analysis pipeline:
 * 1. Initialize self-hosted MediaPipe Pose Landmarker (no external network requests).
 * 2. Decode real frames across the trimmed serve window with actual video timestamps.
 * 3. Run real pose inference on each decoded frame.
 * 4. Compute smoothed trajectories, toss wrist peak, leg extension onset, and timing uncertainty.
 */
export async function runServeAnalysisPipeline(
  params: RunServeAnalysisParams,
): Promise<ServeTimingAnalysis> {
  const { video, trimWindow, dominantHand, signal, poseConfig, onProgress } = params;

  onProgress?.({
    stage: 'loading_model',
    fraction: 0.05,
    currentFrame: 0,
    totalFramesEstimate: 0,
    message: 'Initializing local MediaPipe Pose Landmarker (WASM)...',
  });

  const poseEngine = await createPoseEngine(poseConfig);
  const observations: RawPoseObservation[] = [];

  try {
    await extractVideoFrames({
      objectUrl: video.objectUrl,
      trimWindow,
      signal,
      onReset: () => {
        observations.length = 0;
      },
      onFrame: ({ canvas, actualTimestampSec, sampleIndex, estimatedTotalSamples }) => {
        const landmarks = poseEngine.detectFrame(canvas, actualTimestampSec * 1000);
        observations.push({
          timestampSec: actualTimestampSec,
          landmarks,
        });

        const fraction =
          0.12 + 0.8 * Math.min(1, (sampleIndex + 1) / Math.max(1, estimatedTotalSamples));
        onProgress?.({
          stage: 'extracting_frames',
          fraction,
          currentFrame: sampleIndex + 1,
          totalFramesEstimate: estimatedTotalSamples,
          message: `Analyzing frame ${sampleIndex + 1} of ~${estimatedTotalSamples} (${actualTimestampSec.toFixed(2)}s)...`,
        });
      },
    });

    if (signal?.aborted) {
      throw new DOMException('Analysis cancelled by user.', 'AbortError');
    }

    onProgress?.({
      stage: 'computing_timing',
      fraction: 0.96,
      currentFrame: observations.length,
      totalFramesEstimate: observations.length,
      message: 'Computing VFR-smoothed trajectories and timing relationship...',
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand,
      aspectRatio: video.aspectRatio,
      trimWindow,
      delegateUsed: poseEngine.delegateUsed,
      modelName: poseEngine.modelName,
    });

    onProgress?.({
      stage: 'computing_timing',
      fraction: 1,
      currentFrame: observations.length,
      totalFramesEstimate: observations.length,
      message: 'Analysis complete.',
    });

    return result;
  } finally {
    poseEngine.close();
  }
}

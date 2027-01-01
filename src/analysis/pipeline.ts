import { analyzeServeTiming, type RawPoseObservation } from './serveTimingDetector';
import type { PoseEngineConfig, PoseEngineInstance } from '../pose/poseEngine';
import {
  captureLocalFrameThumbnail,
  extractVideoFrames,
} from '../video/frameExtractor';
import type {
  AnalysisProgress,
  DominantHand,
  RecordingSpeedScale,
  ServeTimingAnalysis,
  TrimWindow,
  VideoMetadata,
} from '../types/analysis';

export interface RunServeAnalysisParams {
  video: VideoMetadata;
  trimWindow: TrimWindow;
  dominantHand: DominantHand;
  recordingSpeed?: RecordingSpeedScale;
  signal?: AbortSignal;
  poseConfig?: PoseEngineConfig;
  onProgress?: (progress: AnalysisProgress) => void;
}

/**
 * End-to-end local browser analysis pipeline:
 * 1. Dynamically load and initialize self-hosted MediaPipe Pose Landmarker (zero external network requests).
 * 2. Decode unique frames across the trimmed serve window using genuine presentation timestamps
 *    (resetting both observations AND the pose tracker if fallback decoding triggers).
 * 3. Compute gap-aware smoothed trajectories, independent per-leg knee curves, and timing order.
 * 4. Extract real local frame thumbnails for detected moments so the athlete can visually verify.
 */
export async function runServeAnalysisPipeline(
  params: RunServeAnalysisParams,
): Promise<ServeTimingAnalysis> {
  const {
    video,
    trimWindow,
    dominantHand,
    recordingSpeed = 'unknown',
    signal,
    poseConfig,
    onProgress,
  } = params;

  onProgress?.({
    stage: 'loading_model',
    fraction: 0.06,
    currentFrame: 0,
    totalFramesEstimate: 0,
    message: 'Preparing on-device pose model...',
  });

  const { createPoseEngine } = await import('../pose/poseEngine');

  // Always start each video analysis with a fresh MediaPipe temporal tracker so sequential clips
  // in the same tab (e.g. a user serve followed by a comparison serve) stay 100% deterministic.
  let poseEngine: PoseEngineInstance = await createPoseEngine({
    ...poseConfig,
    forceFreshInstance: true,
  });
  const observations: RawPoseObservation[] = [];
  let savedPreviousAttempt: RawPoseObservation[] | null = null;

  try {
    onProgress?.({
      stage: 'extracting_frames',
      fraction: 0.12,
      currentFrame: 0,
      totalFramesEstimate: 0,
      message: 'Reading selected video window...',
    });

    const extractionSummary = await extractVideoFrames({
      objectUrl: video.objectUrl,
      trimWindow,
      signal,
      onReset: async () => {
        // Snapshot the first attempt before clearing so a failed or weaker fallback can restore
        // the exact matching observations atomically (or stay strictly paired with Attempt 2).
        if (observations.length > 0 && savedPreviousAttempt === null) {
          savedPreviousAttempt = observations.slice();
        }
        // Reset BOTH collected observations AND the MediaPipe VIDEO temporal tracker
        observations.length = 0;
        poseEngine.close();
        poseEngine = await createPoseEngine({ ...poseConfig, forceFreshInstance: true });
      },
      onRestorePreviousAttempt: () => {
        if (!savedPreviousAttempt || savedPreviousAttempt.length === 0) {
          return false;
        }
        observations.splice(0, observations.length, ...savedPreviousAttempt);
        savedPreviousAttempt = null;
        return true;
      },
      onFrame: ({ canvas, actualTimestampSec, sampleIndex, estimatedTotalSamples }) => {
        const landmarks = poseEngine.detectFrame(canvas, actualTimestampSec * 1000);
        observations.push({
          timestampSec: actualTimestampSec,
          landmarks,
        });

        const fraction =
          0.14 + 0.72 * Math.min(1, (sampleIndex + 1) / Math.max(1, estimatedTotalSamples));
        onProgress?.({
          stage: 'extracting_frames',
          fraction,
          currentFrame: sampleIndex + 1,
          totalFramesEstimate: estimatedTotalSamples,
          message: `Measuring motion · frame ${sampleIndex + 1} (${actualTimestampSec.toFixed(2)}s)`,
        });
      },
    });

    if (signal?.aborted) {
      throw new DOMException('Analysis cancelled by user.', 'AbortError');
    }

    onProgress?.({
      stage: 'computing_timing',
      fraction: 0.9,
      currentFrame: observations.length,
      totalFramesEstimate: observations.length,
      message: 'Measuring tossing hand and knee checkpoints...',
    });

    const result = analyzeServeTiming({
      observations,
      dominantHand,
      aspectRatio: video.aspectRatio,
      trimWindow,
      delegateUsed: poseEngine.delegateUsed,
      modelName: poseEngine.modelName,
      extractionMeta: extractionSummary,
    });
    result.recordingSpeed = recordingSpeed;

    // Extract real local video thumbnails for detected moments (non-blocking if a browser rejects seek)
    if (!signal?.aborted) {
      onProgress?.({
        stage: 'computing_timing',
        fraction: 0.95,
        currentFrame: observations.length,
        totalFramesEstimate: observations.length,
        message: 'Preparing evidence frames...',
      });
      const [tossThumb, legThumb] = await Promise.all([
        result.tossWristPeak.detected && result.tossWristPeak.timestampSec !== null
          ? captureLocalFrameThumbnail(video.objectUrl, result.tossWristPeak.timestampSec)
          : Promise.resolve(null),
        result.legExtensionOnset.detected && result.legExtensionOnset.timestampSec !== null
          ? captureLocalFrameThumbnail(video.objectUrl, result.legExtensionOnset.timestampSec)
          : Promise.resolve(null),
      ]);

      if (tossThumb) {
        result.tossWristPeak = { ...result.tossWristPeak, thumbnailDataUrl: tossThumb };
        result.autoTossWristPeak = { ...result.autoTossWristPeak, thumbnailDataUrl: tossThumb };
      }
      if (legThumb) {
        result.legExtensionOnset = { ...result.legExtensionOnset, thumbnailDataUrl: legThumb };
        result.autoLegExtensionOnset = { ...result.autoLegExtensionOnset, thumbnailDataUrl: legThumb };
      }
    }

    onProgress?.({
      stage: 'computing_timing',
      fraction: 1,
      currentFrame: observations.length,
      totalFramesEstimate: observations.length,
      message: 'Ready to review.',
    });

    return result;
  } finally {
    poseEngine.close();
  }
}

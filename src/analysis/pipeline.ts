import { analyzeServeTiming, type RawPoseObservation } from './serveTimingDetector';
import type { PoseEngineConfig, PoseEngineInstance } from '../pose/poseEngine';
import {
  captureLocalFrameThumbnailsBatch,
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
 * 1. Dynamically load and reuse the pooled self-hosted MediaPipe Pose Landmarker (avoids rebuilding
 *    XNNPACK on Serve 2 / Serve 3 while jumping its monotonic video clock cleanly between clips).
 * 2. Decode unique frames across the trimmed serve window using genuine presentation timestamps
 *    (resetting both observations AND the pose tracker if fallback decoding triggers).
 * 3. Compute gap-aware smoothed trajectories, independent per-leg knee curves, and timing order.
 * 4. Extract local evidence frame thumbnails through a single shared video decoder.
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

  const tTotalStart = performance.now();

  onProgress?.({
    stage: 'loading_model',
    fraction: 0.06,
    currentFrame: 0,
    totalFramesEstimate: 0,
    message: 'Preparing on-device pose model...',
  });

  const tModelStart = performance.now();
  const { createPoseEngine } = await import('../pose/poseEngine');

  // Reuse pooled PoseLandmarker across serves in the same tab (advances monotonic timestamp offset
  // cleanly so sequential serves stay deterministic without rebuilding XNNPACK or re-pinging init).
  let poseEngine: PoseEngineInstance = await createPoseEngine(poseConfig);
  const modelInitMs = Math.round(performance.now() - tModelStart);

  const observations: RawPoseObservation[] = [];
  let savedPreviousAttempt: RawPoseObservation[] | null = null;
  let poseInferenceMsAccum = 0;

  try {
    onProgress?.({
      stage: 'extracting_frames',
      fraction: 0.12,
      currentFrame: 0,
      totalFramesEstimate: 0,
      message: 'Reading selected video window...',
    });

    const tExtractStart = performance.now();
    const extractionSummary = await extractVideoFrames({
      objectUrl: video.objectUrl,
      trimWindow,
      signal,
      onReset: async () => {
        if (observations.length > 0 && savedPreviousAttempt === null) {
          savedPreviousAttempt = observations.slice();
        }
        observations.length = 0;
        poseInferenceMsAccum = 0;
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
        const tInferStart = performance.now();
        const landmarks = poseEngine.detectFrame(canvas, actualTimestampSec * 1000);
        poseInferenceMsAccum += performance.now() - tInferStart;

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
    const totalExtractLoopMs = performance.now() - tExtractStart;
    const poseInferenceMs = Math.round(poseInferenceMsAccum);
    const decodingAndSeekMs = Math.max(0, Math.round(totalExtractLoopMs - poseInferenceMsAccum));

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

    const tAnalysisStart = performance.now();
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
    const analysisMs = Math.round(performance.now() - tAnalysisStart);

    // Extract both evidence thumbnails through ONE shared decoder
    const tThumbStart = performance.now();
    if (!signal?.aborted) {
      onProgress?.({
        stage: 'computing_timing',
        fraction: 0.95,
        currentFrame: observations.length,
        totalFramesEstimate: observations.length,
        message: 'Preparing evidence frames...',
      });
      const [tossThumb, legThumb] = await captureLocalFrameThumbnailsBatch(video.objectUrl, [
        result.tossWristPeak.detected ? result.tossWristPeak.timestampSec : null,
        result.legExtensionOnset.detected ? result.legExtensionOnset.timestampSec : null,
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
    const thumbnailMs = Math.round(performance.now() - tThumbStart);
    const totalMs = Math.round(performance.now() - tTotalStart);

    result.stageTimingsMs = {
      modelInitMs,
      decodingAndSeekMs,
      poseInferenceMs,
      analysisMs,
      thumbnailMs,
      totalMs,
    };

    if (typeof window !== 'undefined') {
      const w = window as unknown as {
        __replay360StageTimings?: Array<NonNullable<ServeTimingAnalysis['stageTimingsMs']>>;
      };
      if (!Array.isArray(w.__replay360StageTimings)) {
        w.__replay360StageTimings = [];
      }
      w.__replay360StageTimings.push(result.stageTimingsMs);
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

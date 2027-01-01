import { describe, expect, it } from 'vitest';
import {
  compareFrameSignatures,
  evaluateExtractionCoverage,
  orchestrateFrameExtraction,
  type FrameExtractionSummary,
} from '../src/video/frameExtractor';

function makeSummary(
  overrides: Partial<FrameExtractionSummary> & Pick<FrameExtractionSummary, 'extractionMethod'>,
): FrameExtractionSummary {
  return {
    requestedSampleCount: 10,
    uniqueDecodedFrameCount: 6,
    duplicateFramesSkipped: 0,
    coveredSpanSec: 1.8,
    largestInteriorGapMs: 40,
    timestampPrecision:
      overrides.extractionMethod === 'paused_seek_pts' ||
      overrides.extractionMethod === 'decoupled_rvfc' ||
      overrides.extractionMethod === 'rvfc_sequential'
        ? 'exact_media_time'
        : 'approximate_seek',
    decodingIncomplete: false,
    ...overrides,
  };
}

describe('Frame pixel deduplication signatures', () => {
  it('returns 0 difference for identical frame signatures', () => {
    const a = new Uint8Array(256).fill(120);
    const b = new Uint8Array(256).fill(120);
    expect(compareFrameSignatures(a, b)).toBe(0);
  });

  it('returns positive difference when decoded frame pixels change', () => {
    const a = new Uint8Array(256).fill(40);
    const b = new Uint8Array(256).fill(40);
    for (let i = 0; i < 50; i++) {
      b[i] = 210;
    }
    expect(compareFrameSignatures(a, b)).toBeGreaterThan(25);
  });
});

describe('Coverage quality gate & automatic retry regression tests', () => {
  it('rejects a 2.52s run that reached the end with only 20 frames and a 360 ms interior gap', () => {
    const cov = evaluateExtractionCoverage(
      {
        uniqueDecodedFrameCount: 20,
        coveredSpanSec: 2.48,
        largestInteriorGapMs: 360,
        decodingIncomplete: false,
      },
      2.52,
    );
    expect(cov.acceptable).toBe(false);
    expect(cov.hasLargeInteriorGap).toBe(true);
  });

  it('rejects a 2.52s run that reached the end with only 12 frames and a 480 ms interior gap', () => {
    const cov = evaluateExtractionCoverage(
      {
        uniqueDecodedFrameCount: 12,
        coveredSpanSec: 2.48,
        largestInteriorGapMs: 480,
        decodingIncomplete: false,
      },
      2.52,
    );
    expect(cov.acceptable).toBe(false);
    expect(cov.hasLargeInteriorGap).toBe(true);
  });

  it('accepts full 63-frame 25 fps coverage with 40 ms frame spacing', () => {
    const cov = evaluateExtractionCoverage(
      {
        uniqueDecodedFrameCount: 63,
        coveredSpanSec: 2.48,
        largestInteriorGapMs: 40,
        decodingIncomplete: false,
      },
      2.52,
    );
    expect(cov.acceptable).toBe(true);
    expect(cov.hasLargeInteriorGap).toBe(false);
  });

  it('automatically retries with fallback when primary reaches the end but has a 480 ms interior gap', async () => {
    const collectedFrames: number[] = [];
    let resetCount = 0;

    const summary = await orchestrateFrameExtraction(
      {
        objectUrl: 'blob:test',
        trimWindow: { startSec: 0, endSec: 2.52 },
        onReset: () => {
          resetCount += 1;
          collectedFrames.length = 0;
        },
        onFrame: ({ actualTimestampSec }) => {
          collectedFrames.push(actualTimestampSec);
        },
      },
      {
        supportsRVFC: true,
        runPrimary: async (opts) => {
          // Simulates slow-device run: 12 frames reaching 2.48s with a 480ms hole in the middle
          const pts = [0, 0.2, 0.4, 0.88, 1.1, 1.32, 1.54, 1.76, 1.98, 2.2, 2.34, 2.48];
          for (let i = 0; i < pts.length; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: pts[i],
              sampleIndex: i,
              estimatedTotalSamples: 63,
            });
          }
          return makeSummary({
            extractionMethod: 'paused_seek_pts',
            uniqueDecodedFrameCount: pts.length,
            coveredSpanSec: 2.48,
            largestInteriorGapMs: 480,
            decodingIncomplete: false,
          });
        },
        runFallback: async (opts) => {
          for (let i = 0; i < 63; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: Number((i * 0.04).toFixed(3)),
              sampleIndex: i,
              estimatedTotalSamples: 63,
            });
          }
          return makeSummary({
            extractionMethod: 'decoupled_rvfc',
            uniqueDecodedFrameCount: 63,
            coveredSpanSec: 2.48,
            largestInteriorGapMs: 40,
            decodingIncomplete: false,
          });
        },
      },
    );

    expect(resetCount).toBe(1);
    expect(summary.extractionMethod).toBe('decoupled_rvfc');
    expect(summary.uniqueDecodedFrameCount).toBe(63);
    expect(summary.largestInteriorGapMs).toBe(40);
    expect(collectedFrames.length).toBe(63);
  });

  it('never pairs Attempt 1 frame counts with an emptied buffer when Attempt 2 fails without restore', async () => {
    const collectedFrames: number[] = [];

    await expect(
      orchestrateFrameExtraction(
        {
          objectUrl: 'blob:test',
          trimWindow: { startSec: 0, endSec: 2 },
          onReset: () => {
            collectedFrames.length = 0;
          },
          onFrame: ({ actualTimestampSec }) => {
            collectedFrames.push(actualTimestampSec);
          },
        },
        {
          supportsRVFC: true,
          runPrimary: async (opts) => {
            for (let i = 0; i < 6; i++) {
              await opts.onFrame({
                canvas: {} as HTMLCanvasElement,
                actualTimestampSec: i * 0.04,
                sampleIndex: i,
                estimatedTotalSamples: 50,
              });
            }
            return makeSummary({
              extractionMethod: 'paused_seek_pts',
              uniqueDecodedFrameCount: 6,
              coveredSpanSec: 0.2,
              largestInteriorGapMs: 40,
              decodingIncomplete: true,
            });
          },
          runFallback: async () => {
            throw new Error('Fallback playback stalled');
          },
        },
      ),
    ).rejects.toThrow(/Fallback playback stalled/i);

    expect(collectedFrames.length).toBe(0);
  });

  it('atomically restores Attempt 1 observations and summary when fallback throws and restore hook succeeds', async () => {
    const collectedFrames: number[] = [];
    let savedAttempt1: number[] | null = null;

    const summary = await orchestrateFrameExtraction(
      {
        objectUrl: 'blob:test',
        trimWindow: { startSec: 0, endSec: 2 },
        onReset: () => {
          savedAttempt1 = collectedFrames.slice();
          collectedFrames.length = 0;
        },
        onRestorePreviousAttempt: () => {
          if (!savedAttempt1) return false;
          collectedFrames.splice(0, collectedFrames.length, ...savedAttempt1);
          savedAttempt1 = null;
          return true;
        },
        onFrame: ({ actualTimestampSec }) => {
          collectedFrames.push(actualTimestampSec);
        },
      },
      {
        supportsRVFC: true,
        runPrimary: async (opts) => {
          for (let i = 0; i < 6; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: i * 0.04,
              sampleIndex: i,
              estimatedTotalSamples: 50,
            });
          }
          return makeSummary({
            extractionMethod: 'paused_seek_pts',
            uniqueDecodedFrameCount: 6,
            coveredSpanSec: 0.2,
            largestInteriorGapMs: 40,
            decodingIncomplete: true,
          });
        },
        runFallback: async () => {
          throw new Error('Non-playable stream');
        },
      },
    );

    expect(summary.extractionMethod).toBe('paused_seek_pts');
    expect(summary.uniqueDecodedFrameCount).toBe(6);
    expect(collectedFrames.length).toBe(summary.uniqueDecodedFrameCount);
  });

  it('never returns Attempt 1 frame count paired with Attempt 2 observations when fallback yields fewer frames without restore', async () => {
    const collectedFrames: string[] = [];

    const summary = await orchestrateFrameExtraction(
      {
        objectUrl: 'blob:test',
        trimWindow: { startSec: 0, endSec: 2 },
        onReset: () => {
          collectedFrames.length = 0;
        },
        onFrame: ({ actualTimestampSec }) => {
          collectedFrames.push(`t=${actualTimestampSec.toFixed(2)}`);
        },
      },
      {
        supportsRVFC: true,
        runPrimary: async (opts) => {
          for (let i = 0; i < 6; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: i * 0.04,
              sampleIndex: i,
              estimatedTotalSamples: 50,
            });
          }
          return makeSummary({
            extractionMethod: 'paused_seek_pts',
            uniqueDecodedFrameCount: 6,
            coveredSpanSec: 0.2,
            largestInteriorGapMs: 40,
            decodingIncomplete: true,
          });
        },
        runFallback: async (opts) => {
          for (let i = 0; i < 4; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: i * 0.1,
              sampleIndex: i,
              estimatedTotalSamples: 10,
            });
          }
          return makeSummary({
            extractionMethod: 'decoupled_rvfc',
            uniqueDecodedFrameCount: 4,
            coveredSpanSec: 0.3,
            largestInteriorGapMs: 100,
            decodingIncomplete: true,
          });
        },
      },
    );

    expect(summary.extractionMethod).toBe('decoupled_rvfc');
    expect(summary.uniqueDecodedFrameCount).toBe(4);
    expect(collectedFrames.length).toBe(4);
  });
});

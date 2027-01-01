import { describe, expect, it } from 'vitest';
import {
  compareFrameSignatures,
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
    timestampPrecision:
      overrides.extractionMethod === 'rvfc_sequential' ? 'exact_media_time' : 'approximate_seek',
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

describe('Retry attempt isolation regression tests', () => {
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
          runRVFC: async (opts) => {
            for (let i = 0; i < 6; i++) {
              await opts.onFrame({
                canvas: {} as HTMLCanvasElement,
                actualTimestampSec: i * 0.04,
                sampleIndex: i,
                estimatedTotalSamples: 50,
              });
            }
            return makeSummary({
              extractionMethod: 'rvfc_sequential',
              uniqueDecodedFrameCount: 6,
              decodingIncomplete: true,
            });
          },
          runSeekFallback: async () => {
            throw new Error('Seek timed out at 0.00s.');
          },
        },
      ),
    ).rejects.toThrow(/Seek timed out/i);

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
        runRVFC: async (opts) => {
          for (let i = 0; i < 6; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: i * 0.04,
              sampleIndex: i,
              estimatedTotalSamples: 50,
            });
          }
          return makeSummary({
            extractionMethod: 'rvfc_sequential',
            uniqueDecodedFrameCount: 6,
            decodingIncomplete: true,
          });
        },
        runSeekFallback: async () => {
          throw new Error('Non-seekable stream');
        },
      },
    );

    expect(summary.extractionMethod).toBe('rvfc_sequential');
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
        runRVFC: async (opts) => {
          for (let i = 0; i < 6; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: i * 0.04,
              sampleIndex: i,
              estimatedTotalSamples: 50,
            });
          }
          return makeSummary({
            extractionMethod: 'rvfc_sequential',
            uniqueDecodedFrameCount: 6,
            decodingIncomplete: true,
          });
        },
        runSeekFallback: async (opts) => {
          for (let i = 0; i < 4; i++) {
            await opts.onFrame({
              canvas: {} as HTMLCanvasElement,
              actualTimestampSec: i * 0.1,
              sampleIndex: i,
              estimatedTotalSamples: 10,
            });
          }
          return makeSummary({
            extractionMethod: 'seek_dedup',
            uniqueDecodedFrameCount: 4,
            decodingIncomplete: true,
          });
        },
      },
    );

    // Must match Attempt 2 (seek_dedup, 4 frames) — NEVER Attempt 1's 6 frames!
    expect(summary.extractionMethod).toBe('seek_dedup');
    expect(summary.uniqueDecodedFrameCount).toBe(4);
    expect(collectedFrames.length).toBe(4);
  });
});

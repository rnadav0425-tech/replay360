import { describe, expect, it } from 'vitest';
import {
  computeMedian,
  computeTimeDerivative,
  smoothTimeSeriesGaussian,
} from '../src/measurements/filtering';

describe('VFR time-domain filtering', () => {
  it('preserves null gaps instead of fabricating missing samples', () => {
    const samples = [
      { timestampSec: 0.0, value: 0.2, weight: 1 },
      { timestampSec: 0.03, value: null, weight: 0 },
      { timestampSec: 0.07, value: 0.4, weight: 1 },
    ];
    const smoothed = smoothTimeSeriesGaussian(samples, 0.04, 0.12);
    expect(smoothed[0]).not.toBeNull();
    expect(smoothed[1]).toBeNull();
    expect(smoothed[2]).not.toBeNull();
  });

  it('computes accurate time derivatives on variable frame-rate timestamps', () => {
    // Linear ramp v(t) = 100 * t sampled at irregular intervals
    const timestamps = [0.0, 0.016, 0.055, 0.071, 0.14, 0.175];
    const values = timestamps.map((t) => 100 * t);
    const deriv = computeTimeDerivative(timestamps, values);

    for (const d of deriv) {
      expect(d).not.toBeNull();
      expect(d!).toBeCloseTo(100, 3);
    }
  });

  it('computes exact medians for odd and even arrays', () => {
    expect(computeMedian([])).toBeNull();
    expect(computeMedian([33, 16, 50])).toBe(33);
    expect(computeMedian([10, 20, 30, 40])).toBe(25);
  });

  it('never smooths across an occlusion gap larger than maxGapSec', () => {
    const samples = [
      { timestampSec: 0.0, value: 0.2, weight: 1 },
      { timestampSec: 0.03, value: 0.2, weight: 1 },
      // 0.30s occlusion gap
      { timestampSec: 0.33, value: 0.8, weight: 1 },
      { timestampSec: 0.36, value: 0.8, weight: 1 },
    ];
    const smoothed = smoothTimeSeriesGaussian(samples, 0.08, 0.4, 0.14);
    expect(smoothed[1]!).toBeCloseTo(0.2, 5);
    expect(smoothed[2]!).toBeCloseTo(0.8, 5);
  });
});

/**
 * Time-aware smoothing and differentiation utilities for non-uniform (VFR) video timestamps.
 * Never assumes a constant frame rate.
 */

export interface TimedScalarSample {
  timestampSec: number;
  value: number | null;
  weight?: number;
}

/**
 * Computes a time-domain Gaussian-smoothed series weighted by landmark reliability.
 * Gaps where `value === null` are preserved as `null` instead of fabricating points.
 */
export function smoothTimeSeriesGaussian(
  samples: ReadonlyArray<TimedScalarSample>,
  sigmaSec: number = 0.04,
  windowRadiusSec: number = 0.12,
): Array<number | null> {
  if (samples.length === 0) return [];
  const twoSigmaSq = 2 * sigmaSec * sigmaSec;

  return samples.map((target, idx) => {
    if (target.value === null || !Number.isFinite(target.value)) {
      return null;
    }

    let weightedSum = 0;
    let totalWeight = 0;

    // Expand left from idx while within windowRadiusSec
    for (let j = idx; j >= 0; j--) {
      const dt = target.timestampSec - samples[j].timestampSec;
      if (dt > windowRadiusSec) break;
      const val = samples[j].value;
      if (val === null || !Number.isFinite(val)) continue;
      const w = Math.exp(-(dt * dt) / twoSigmaSq) * Math.max(0.05, samples[j].weight ?? 1);
      weightedSum += val * w;
      totalWeight += w;
    }

    // Expand right from idx + 1 while within windowRadiusSec
    for (let j = idx + 1; j < samples.length; j++) {
      const dt = samples[j].timestampSec - target.timestampSec;
      if (dt > windowRadiusSec) break;
      const val = samples[j].value;
      if (val === null || !Number.isFinite(val)) continue;
      const w = Math.exp(-(dt * dt) / twoSigmaSq) * Math.max(0.05, samples[j].weight ?? 1);
      weightedSum += val * w;
      totalWeight += w;
    }

    if (totalWeight <= 0) return target.value;
    return weightedSum / totalWeight;
  });
}

/**
 * Computes first derivative dv/dt using actual irregular timestamps.
 * Uses central differences when both neighbors exist, falling back to one-sided differences.
 */
export function computeTimeDerivative(
  timestampsSec: ReadonlyArray<number>,
  values: ReadonlyArray<number | null>,
): Array<number | null> {
  const n = values.length;
  if (n === 0) return [];

  const result: Array<number | null> = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    const curr = values[i];
    if (curr === null || !Number.isFinite(curr)) continue;

    // Find closest valid predecessor and successor within 1-2 indices
    let prevIdx = -1;
    for (let p = i - 1; p >= Math.max(0, i - 2); p--) {
      if (values[p] !== null && Number.isFinite(values[p]!)) {
        prevIdx = p;
        break;
      }
    }

    let nextIdx = -1;
    for (let q = i + 1; q <= Math.min(n - 1, i + 2); q++) {
      if (values[q] !== null && Number.isFinite(values[q]!)) {
        nextIdx = q;
        break;
      }
    }

    if (prevIdx !== -1 && nextIdx !== -1) {
      const dt = timestampsSec[nextIdx] - timestampsSec[prevIdx];
      if (dt > 1e-5) {
        result[i] = (values[nextIdx]! - values[prevIdx]!) / dt;
      }
    } else if (nextIdx !== -1) {
      const dt = timestampsSec[nextIdx] - timestampsSec[i];
      if (dt > 1e-5) {
        result[i] = (values[nextIdx]! - curr) / dt;
      }
    } else if (prevIdx !== -1) {
      const dt = timestampsSec[i] - timestampsSec[prevIdx];
      if (dt > 1e-5) {
        result[i] = (curr - values[prevIdx]!) / dt;
      }
    }
  }

  return result;
}

export function computeMedian(values: ReadonlyArray<number>): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

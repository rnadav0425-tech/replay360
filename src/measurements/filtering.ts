/**
 * Time-aware, gap-breaking signal filtering and differentiation utilities for
 * non-uniform (VFR) video timestamps.
 *
 * Design principles:
 * 1. Never assume a constant frame rate.
 * 2. Never smooth, interpolate, or differentiate across long missing/occluded gaps.
 * 3. Suppress isolated single-frame tracking spikes via a short local median filter
 *    before Gaussian smoothing.
 */

export interface TimedScalarSample {
  timestampSec: number;
  value: number | null;
  weight?: number;
}

export interface ContiguousSegment {
  /** Indices into the original sample array that have finite non-null values */
  indices: number[];
}

export const DEFAULT_MAX_CONTINUOUS_GAP_SEC = 0.14;

/**
 * Splits a timed scalar series into contiguous valid segments where every consecutive
 * pair of valid samples is separated by at most `maxGapSec`.
 */
export function findContiguousSegments(
  timestampsSec: ReadonlyArray<number>,
  values: ReadonlyArray<number | null>,
  maxGapSec: number = DEFAULT_MAX_CONTINUOUS_GAP_SEC,
): ContiguousSegment[] {
  const segments: ContiguousSegment[] = [];
  let current: number[] = [];

  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    if (val === null || !Number.isFinite(val)) {
      continue;
    }

    if (current.length === 0) {
      current.push(i);
      continue;
    }

    const prevIdx = current[current.length - 1];
    const dt = timestampsSec[i] - timestampsSec[prevIdx];
    if (dt > maxGapSec) {
      segments.push({ indices: current });
      current = [i];
    } else {
      current.push(i);
    }
  }

  if (current.length > 0) {
    segments.push({ indices: current });
  }

  return segments;
}

/**
 * Applies a 3-point local median pre-filter within contiguous valid segments to suppress
 * isolated single-frame landmark glitches without blurring real multi-frame movement or
 * bridging occlusion gaps.
 */
export function medianPreFilterSeries(
  timestampsSec: ReadonlyArray<number>,
  values: ReadonlyArray<number | null>,
  maxGapSec: number = DEFAULT_MAX_CONTINUOUS_GAP_SEC,
): Array<number | null> {
  const out: Array<number | null> = values.map((v) =>
    v !== null && Number.isFinite(v) ? v : null,
  );
  const segments = findContiguousSegments(timestampsSec, values, maxGapSec);

  for (const seg of segments) {
    if (seg.indices.length < 3) continue;
    for (let k = 1; k < seg.indices.length - 1; k++) {
      const iPrev = seg.indices[k - 1];
      const iCurr = seg.indices[k];
      const iNext = seg.indices[k + 1];
      const triple = [values[iPrev]!, values[iCurr]!, values[iNext]!].sort((a, b) => a - b);
      out[iCurr] = triple[1];
    }
  }

  return out;
}

/**
 * Computes a time-domain Gaussian-smoothed series weighted by landmark reliability.
 * Strictly breaks kernel accumulation at gaps exceeding `maxGapSec` so samples on opposite
 * sides of an occlusion never bleed into each other. Preserves `null` gaps.
 */
export function smoothTimeSeriesGaussian(
  samples: ReadonlyArray<TimedScalarSample>,
  sigmaSec: number = 0.04,
  windowRadiusSec: number = 0.12,
  maxGapSec: number = DEFAULT_MAX_CONTINUOUS_GAP_SEC,
): Array<number | null> {
  if (samples.length === 0) return [];
  const twoSigmaSq = 2 * sigmaSec * sigmaSec;
  const timestamps = samples.map((s) => s.timestampSec);
  const rawValues = samples.map((s) => s.value);
  const segments = findContiguousSegments(timestamps, rawValues, maxGapSec);

  const output: Array<number | null> = new Array(samples.length).fill(null);

  for (const seg of segments) {
    const idxs = seg.indices;
    for (let a = 0; a < idxs.length; a++) {
      const targetIdx = idxs[a];
      const targetTime = samples[targetIdx].timestampSec;

      let weightedSum = 0;
      let totalWeight = 0;

      // Expand left strictly within this contiguous segment
      for (let b = a; b >= 0; b--) {
        const j = idxs[b];
        const dt = targetTime - samples[j].timestampSec;
        if (dt > windowRadiusSec) break;
        const val = samples[j].value!;
        const w = Math.exp(-(dt * dt) / twoSigmaSq) * Math.max(0.05, samples[j].weight ?? 1);
        weightedSum += val * w;
        totalWeight += w;
      }

      // Expand right strictly within this contiguous segment
      for (let b = a + 1; b < idxs.length; b++) {
        const j = idxs[b];
        const dt = samples[j].timestampSec - targetTime;
        if (dt > windowRadiusSec) break;
        const val = samples[j].value!;
        const w = Math.exp(-(dt * dt) / twoSigmaSq) * Math.max(0.05, samples[j].weight ?? 1);
        weightedSum += val * w;
        totalWeight += w;
      }

      output[targetIdx] = totalWeight > 0 ? weightedSum / totalWeight : samples[targetIdx].value;
    }
  }

  return output;
}

/**
 * Computes first derivative dv/dt using actual irregular timestamps strictly within
 * contiguous valid segments (never differentiating across occlusion gaps > maxGapSec).
 */
export function computeTimeDerivative(
  timestampsSec: ReadonlyArray<number>,
  values: ReadonlyArray<number | null>,
  maxGapSec: number = DEFAULT_MAX_CONTINUOUS_GAP_SEC,
): Array<number | null> {
  const n = values.length;
  if (n === 0) return [];

  const result: Array<number | null> = new Array(n).fill(null);
  const segments = findContiguousSegments(timestampsSec, values, maxGapSec);

  for (const seg of segments) {
    const idxs = seg.indices;
    if (idxs.length < 2) continue;

    for (let k = 0; k < idxs.length; k++) {
      const i = idxs[k];
      if (k > 0 && k < idxs.length - 1) {
        const iPrev = idxs[k - 1];
        const iNext = idxs[k + 1];
        const dt = timestampsSec[iNext] - timestampsSec[iPrev];
        if (dt > 1e-5) {
          result[i] = (values[iNext]! - values[iPrev]!) / dt;
        }
      } else if (k === 0) {
        const iNext = idxs[1];
        const dt = timestampsSec[iNext] - timestampsSec[i];
        if (dt > 1e-5) {
          result[i] = (values[iNext]! - values[i]!) / dt;
        }
      } else {
        const iPrev = idxs[k - 1];
        const dt = timestampsSec[i] - timestampsSec[iPrev];
        if (dt > 1e-5) {
          result[i] = (values[i]! - values[iPrev]!) / dt;
        }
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

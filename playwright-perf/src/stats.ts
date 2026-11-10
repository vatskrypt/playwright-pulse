/**
 * @file src/stats.ts
 * Statistical utility functions for metric calculation.
 *
 * CORE RULE:
 * Every function returns `{ value, n }` (sample count) so sample size is always transparent.
 * Percentile functions evaluate confidence flags (P95 low-confidence if n < 20; P99 if n < 100).
 */

export interface StatResult {
  value: number | null;
  n: number;
}

export interface PercentileResult extends StatResult {
  percentile: number;
  confidence: 'high' | 'low';
}

function cleanNumbers(values: (number | null | undefined)[]): number[] {
  return values.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v)).sort((a, b) => a - b);
}

/**
 * Returns the minimum value in a sample along with sample count n.
 */
export function min(values: (number | null | undefined)[]): StatResult {
  const sorted = cleanNumbers(values);
  if (sorted.length === 0) {
    return { value: null, n: 0 };
  }
  return { value: sorted[0], n: sorted.length };
}

/**
 * Returns the maximum value in a sample along with sample count n.
 */
export function max(values: (number | null | undefined)[]): StatResult {
  const sorted = cleanNumbers(values);
  if (sorted.length === 0) {
    return { value: null, n: 0 };
  }
  return { value: sorted[sorted.length - 1], n: sorted.length };
}

/**
 * Calculates the arithmetic mean along with sample count n.
 */
export function mean(values: (number | null | undefined)[]): StatResult {
  const sorted = cleanNumbers(values);
  if (sorted.length === 0) {
    return { value: null, n: 0 };
  }
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  return { value: Number((sum / sorted.length).toFixed(4)), n: sorted.length };
}

/**
 * Calculates the median (50th percentile) along with sample count n.
 */
export function median(values: (number | null | undefined)[]): StatResult {
  const sorted = cleanNumbers(values);
  if (sorted.length === 0) {
    return { value: null, n: 0 };
  }
  const mid = Math.floor(sorted.length / 2);
  const med = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return { value: Number(med.toFixed(4)), n: sorted.length };
}

/**
 * Calculates any given percentile (0–100) using nearest-rank or linear interpolation.
 * Flags confidence as 'low' for P95 when n < 20, or for P99 when n < 100.
 */
export function percentile(values: (number | null | undefined)[], p: number): PercentileResult {
  const sorted = cleanNumbers(values);
  const n = sorted.length;

  if (n === 0) {
    return { value: null, n: 0, percentile: p, confidence: 'low' };
  }

  // Linear interpolation for percentile rank
  const index = (p / 100) * (n - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;

  const value =
    lower === upper
      ? sorted[lower]
      : sorted[lower] * (1 - weight) + sorted[upper] * weight;

  let confidence: 'high' | 'low' = 'high';
  if (p >= 99 && n < 100) {
    confidence = 'low';
  } else if (p >= 95 && n < 20) {
    confidence = 'low';
  }

  return {
    value: Number(value.toFixed(4)),
    n,
    percentile: p,
    confidence,
  };
}

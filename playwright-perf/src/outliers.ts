export interface OutlierLabel { index: number; value: number; method: 'median-absolute-deviation'; threshold: number; }

/** Labels (never removes) robust outliers within one already-compatible sample group. */
export function labelOutliers(values: number[], minimumSamples = 5, threshold = 3.5): OutlierLabel[] {
  if (values.length < minimumSamples) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const deviations = sorted.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
  const mad = deviations[Math.floor(deviations.length / 2)];
  if (!Number.isFinite(mad) || mad === 0) return [];
  return values.flatMap((value, index) => {
    const score = 0.6745 * Math.abs(value - median) / mad;
    return score > threshold ? [{ index, value, method: 'median-absolute-deviation' as const, threshold }] : [];
  });
}

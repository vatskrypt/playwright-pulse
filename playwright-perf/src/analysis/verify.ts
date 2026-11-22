/**
 * @file src/analysis/verify.ts
 * Verify-loop comparison against previous Fix baselines.
 */
import type { Fix } from './buildFixes.ts';

export interface FixBaselineEntry {
  fixId: string;
  culpritLabel: string;
  metric: Fix['metric'];
  metricValueMs: number;
  timestamp: string;
  batchId?: string;
  mode?: 'public' | 'auth';
  browser?: string;
  profileFingerprint?: string;
  throttling?: unknown;
  cacheMode?: 'cold' | 'warm';
  unit?: string;
  accepted?: boolean;
}

export type RegressionClassification = 'regression' | 'improvement' | 'no-significant-change' | 'insufficient-evidence' | 'no-compatible-baseline';
export interface RegressionComparison {
  classification: RegressionClassification;
  currentBatchId: string;
  baselineBatchId: string | null;
  metric: Fix['metric'];
  currentMedian: number | null;
  baselineMedian: number | null;
  absoluteDifference: number | null;
  relativeDifference: number | null;
  threshold: number;
  reason?: string;
}

export interface BaselineIdentity {
  pageId: string; fixId?: string; mode: 'public' | 'auth'; browser: string; profileFingerprint: string;
  throttling: string; cacheMode: 'cold' | 'warm'; metric: Fix['metric']; unit: string;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((k) => `${JSON.stringify(k)}:${stable(record[k])}`).join(',')}}`;
}

export function selectPreviousAcceptedBaseline(entries: FixBaselineEntry[], identity: BaselineIdentity, currentBatchId: string): FixBaselineEntry | null {
  const matches = entries.filter((entry) => entry.accepted === true && entry.batchId && entry.batchId !== currentBatchId && entry.fixId === (identity.fixId ?? identity.metric) && entry.mode === identity.mode && entry.browser === identity.browser && entry.profileFingerprint === identity.profileFingerprint && entry.cacheMode === identity.cacheMode && entry.unit === identity.unit && stable(entry.throttling) === identity.throttling);
  return matches.sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0] ?? null;
}

export function compareAcceptedBaseline(current: { batchId: string; median: number | null; sampleCount: number; confidence: 'insufficient-data' | 'low' | 'moderate' | 'high' }, baseline: FixBaselineEntry | null, identity: BaselineIdentity, threshold = 0.05): RegressionComparison {
  if (!baseline) return { classification: 'no-compatible-baseline', currentBatchId: current.batchId, baselineBatchId: null, metric: identity.metric, currentMedian: current.median, baselineMedian: null, absoluteDifference: null, relativeDifference: null, threshold, reason: 'no accepted compatible baseline' };
  if (current.median === null || current.sampleCount < 2 || current.confidence === 'insufficient-data') return { classification: 'insufficient-evidence', currentBatchId: current.batchId, baselineBatchId: baseline.batchId ?? null, metric: identity.metric, currentMedian: current.median, baselineMedian: baseline.metricValueMs, absoluteDifference: null, relativeDifference: null, threshold, reason: 'current sample is insufficient' };
  const diff = current.median - baseline.metricValueMs;
  const relative = baseline.metricValueMs === 0 ? null : diff / baseline.metricValueMs;
  if (relative === null || Math.abs(relative) < threshold) return { classification: 'no-significant-change', currentBatchId: current.batchId, baselineBatchId: baseline.batchId ?? null, metric: identity.metric, currentMedian: current.median, baselineMedian: baseline.metricValueMs, absoluteDifference: diff, relativeDifference: relative, threshold };
  const lowerIsBetter = identity.metric !== 'CLS';
  const worse = lowerIsBetter ? diff > 0 : diff < 0;
  return { classification: worse ? 'regression' : 'improvement', currentBatchId: current.batchId, baselineBatchId: baseline.batchId ?? null, metric: identity.metric, currentMedian: current.median, baselineMedian: baseline.metricValueMs, absoluteDifference: diff, relativeDifference: relative, threshold };
}

export interface FixComparisonResult {
  fixId: string;
  status: 'fixed' | 'improved' | 'unchanged' | 'regressed';
  deltaMs: number;
}

export function compareToBaseline(
  previous: FixBaselineEntry[],
  currentFixes: Fix[],
  currentMetricValues: Partial<Record<Fix['metric'], number | null>>
): FixComparisonResult[] {
  const currentIds = new Set(currentFixes.map((f) => f.id));

  return previous.map((prev) => {
    const stillPresent = currentIds.has(prev.fixId);
    const curVal = currentMetricValues[prev.metric];

    if (!stillPresent) {
      const deltaMs =
        typeof curVal === 'number' ? Math.max(0, Math.round(prev.metricValueMs - curVal)) : prev.metricValueMs;
      return { fixId: prev.fixId, status: 'fixed', deltaMs };
    }

    if (typeof curVal !== 'number') {
      return { fixId: prev.fixId, status: 'unchanged', deltaMs: 0 };
    }

    const diff = Math.round(prev.metricValueMs - curVal);
    if (diff > 20) {
      return { fixId: prev.fixId, status: 'improved', deltaMs: diff };
    }
    if (diff < -20) {
      return { fixId: prev.fixId, status: 'regressed', deltaMs: diff };
    }
    return { fixId: prev.fixId, status: 'unchanged', deltaMs: diff };
  });
}

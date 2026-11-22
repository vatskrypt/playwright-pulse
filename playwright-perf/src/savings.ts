import { percentile } from './stats.ts';

export type SavingsMethod = 'measured' | 'upper-bound' | 'estimate' | 'not-quantified';
export type SavingsStatus = 'verified' | 'simulated' | 'inconclusive' | 'regression' | 'invalid' | 'not-quantifiable';
export interface SavingsResult {
  findingId: string;
  experimentId?: string;
  method: SavingsMethod;
  metric: string;
  unit: 'ms' | 'bytes' | 'score';
  baselineMedian?: number;
  interventionMedian?: number;
  difference?: number;
  percentChange?: number;
  sampleCount?: { baseline: number; intervention: number };
  uncertainty?: { p25?: number; p75?: number; iqr?: number };
  evidenceRefs: string[];
  assumptions: string[];
  limitations: string[];
  status: SavingsStatus;
}

export function compareSavings(input: {
  findingId: string; experimentId: string; metric: string; unit: SavingsResult['unit'];
  baseline: number[]; intervention: number[]; evidenceRefs: string[]; method?: Exclude<SavingsMethod, 'not-quantified'>;
  minSamples?: number; assumptions?: string[]; limitations?: string[];
}): SavingsResult {
  const base = input.baseline.filter(Number.isFinite).sort((a, b) => a - b);
  const variant = input.intervention.filter(Number.isFinite).sort((a, b) => a - b);
  const common = { findingId: input.findingId, experimentId: input.experimentId, metric: input.metric, unit: input.unit, evidenceRefs: input.evidenceRefs, assumptions: input.assumptions ?? [], limitations: input.limitations ?? [] };
  if (!input.evidenceRefs.length || !base.length || !variant.length) return { ...common, method: 'not-quantified', status: 'not-quantifiable', limitations: [...(input.limitations ?? []), 'Missing evidence or metric samples'] };
  const minSamples = input.minSamples ?? 3;
  const baselineMedian = percentile(base, 50).value;
  const interventionMedian = percentile(variant, 50).value;
  if (baselineMedian === null || interventionMedian === null || base.length < minSamples || variant.length < minSamples) return { ...common, method: input.method ?? 'estimate', baselineMedian: baselineMedian ?? undefined, interventionMedian: interventionMedian ?? undefined, sampleCount: { baseline: base.length, intervention: variant.length }, status: 'inconclusive', limitations: [...(input.limitations ?? []), `Requires at least ${minSamples} valid samples per phase`] };
  const difference = baselineMedian - interventionMedian;
  const percentChange = baselineMedian === 0 ? undefined : (difference / baselineMedian) * 100;
  const p25 = percentile(variant, 25).value ?? undefined;
  const p75 = percentile(variant, 75).value ?? undefined;
  const status: SavingsStatus = difference < 0 ? 'regression' : input.method === 'measured' ? 'verified' : 'simulated';
  return { ...common, method: input.method ?? 'estimate', baselineMedian, interventionMedian, difference, percentChange, sampleCount: { baseline: base.length, intervention: variant.length }, uncertainty: { p25, p75, iqr: p25 !== undefined && p75 !== undefined ? p75 - p25 : undefined }, status };
}

import type { RunResult } from '../results.ts';

export interface AggregationIdentity {
  pageId: string;
  mode: 'public' | 'auth';
  browser: string;
  profileFingerprint: string;
  throttling: string;
  cacheMode: 'cold' | 'warm';
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(',')}}`;
}

export function getAggregationIdentity(run: RunResult): AggregationIdentity {
  if (!run.pageId || !run.mode || !run.browser || !run.profileFingerprint) throw new Error('Aggregation identity is incomplete');
  const cacheMode = run.cacheMode ?? (run.warmCache ? 'warm' : undefined);
  if (!cacheMode) throw new Error(`Aggregation identity missing cache mode for ${run.runId ?? run.pageId}`);
  const throttling = stable({ applied: Boolean(run.throttling?.applied), profile: run.throttling?.profile ?? null });
  return { pageId: run.pageId, mode: run.mode, browser: run.browser, profileFingerprint: run.profileFingerprint, throttling, cacheMode };
}

export function aggregationIdentityKey(identity: AggregationIdentity): string {
  return stable(identity);
}

export function assertSameAggregationIdentity(runs: RunResult[]): AggregationIdentity {
  if (runs.length === 0) throw new Error('aggregateRuns requires at least one RunResult');
  const first = getAggregationIdentity(runs[0]);
  const key = aggregationIdentityKey(first);
  for (const run of runs) {
    if (!run.batchId) throw new Error('Aggregation identity missing batch ID');
    if (aggregationIdentityKey(getAggregationIdentity(run)) !== key) throw new Error('Cannot aggregate runs with different aggregation identities');
    if (run.batchId !== runs[0].batchId) throw new Error('Cannot aggregate runs from different batches');
  }
  const ids = runs.map((run) => run.runId).filter((id): id is string => Boolean(id));
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate run identity in aggregate');
  return first;
}

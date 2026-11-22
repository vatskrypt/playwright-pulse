import type { RunResult } from '../results.ts';
export interface ObservationRecord { observationId: string; batchId: string | null; runId: string | null; pageId: string; mode: string | null; browser: string; profileFingerprint: string | null; throttlingProfile?: string; cacheMode?: string; frameId: string; collector: string; metric: string; }
export function buildObservationIndex(runs: RunResult[]): ObservationRecord[] {
  const out: ObservationRecord[] = [];
  for (const run of runs) {
    const evidence: Record<string, unknown> = run.evidence ? (run.evidence as unknown as Record<string, unknown>) : {};
    for (const collector of ['loaf', 'resources', 'cssCoverage', 'domStats', 'fonts', 'vitalsAttribution']) {
      if (evidence[collector] !== undefined) out.push({
        observationId: `${run.runId || run.timestamp}:${collector}`,
        batchId: run.batchId || null, runId: run.runId || null, pageId: run.pageId,
        mode: run.mode || null, browser: run.browser, profileFingerprint: run.profileFingerprint || null,
        throttlingProfile: run.throttling?.profile ? JSON.stringify(run.throttling.profile) : undefined,
        cacheMode: run.cacheMode,
        frameId: 'main', collector, metric: collector,
      });
    }
  }
  return out;
}
export function resolveObservation(index: ObservationRecord[], ref: string, expected?: Partial<ObservationRecord>): ObservationRecord | null {
  return index.find(o => o.collector === ref && (!expected || Object.entries(expected).every(([key, value]) => value === undefined || o[key as keyof ObservationRecord] === value))) || null;
}

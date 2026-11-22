/** Typed, local-first contract for controlled replay experiments. */
export type InterventionType = 'server-wait' | 'resource-size' | 'stylesheet' | 'script-delivery' | 'connection';
export type ExperimentStatus = 'planned' | 'running' | 'verified' | 'simulated' | 'invalid' | 'inconclusive';

export interface ExperimentDefinition {
  experimentId: string;
  findingId: string;
  pageId: string;
  variant: string;
  browser: string;
  profileFingerprint: string;
  intervention: { type: InterventionType; target: string; hypothesis: string };
  metric: string;
  workload: { seed: string; viewport: { width: number; height: number }; cacheMode: string; interactionSequence?: string[] };
  iterations: number;
  warmupRuns: number;
  fixtureOnly: boolean;
}

export interface ExperimentRunRecord {
  experimentId: string;
  phase: 'baseline' | 'intervention';
  runId: string;
  profileFingerprint: string;
  intercepted: boolean;
  responseChanged: boolean;
  functionalValidation: 'passed' | 'failed' | 'not-run';
  metricValue: number | null;
  errors: string[];
}

export interface PersistedExperiment {
  schemaVersion: 1;
  definition: ExperimentDefinition;
  records: ExperimentRunRecord[];
  status: 'verified' | 'simulated' | 'inconclusive' | 'invalid';
  createdAt: string;
}

export function validatePersistedExperiment(value: unknown): value is PersistedExperiment {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<PersistedExperiment>;
  return v.schemaVersion === 1 && Boolean(v.definition?.experimentId) && Boolean(v.definition?.findingId) && Array.isArray(v.records) && typeof v.status === 'string';
}

export async function persistExperimentArtifact(filePath: string, artifact: PersistedExperiment & { savings?: unknown }): Promise<void> {
  const fs = await import('node:fs/promises');
  const path = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(path, JSON.stringify(artifact, null, 2), 'utf8');
  await fs.rename(path, filePath);
}

export function makeExperimentId(findingId: string, target: string): string {
  const slug = `${findingId}:${target}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `exp-${slug}`;
}

export function validateExperimentPair(definition: ExperimentDefinition, records: ExperimentRunRecord[]): string[] {
  const errors: string[] = [];
  if (!definition.fixtureOnly) errors.push('production experiments are disabled in the initial runner');
  if (definition.iterations < 1 || definition.warmupRuns < 0) errors.push('invalid iteration or warm-up configuration');
  const phases = new Set(records.map((r) => r.phase));
  if (!phases.has('baseline')) errors.push('missing baseline records');
  if (!phases.has('intervention')) errors.push('missing intervention records');
  for (const record of records) {
    if (record.experimentId !== definition.experimentId) errors.push(`record ${record.runId} belongs to another experiment`);
    if (record.profileFingerprint !== definition.profileFingerprint) errors.push(`record ${record.runId} has an incompatible profile`);
    if (record.phase === 'intervention' && !record.intercepted) errors.push(`record ${record.runId} did not confirm route interception`);
    if (record.functionalValidation === 'failed') errors.push(`record ${record.runId} failed functional validation`);
    if (record.metricValue !== null && !Number.isFinite(record.metricValue)) errors.push(`record ${record.runId} has an invalid metric`);
  }
  return [...new Set(errors)];
}

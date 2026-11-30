import fs from 'node:fs';
import path from 'node:path';

export type BatchState = 'passed' | 'failed' | 'incomplete' | 'skipped' | 'not-run';
export type Category = 'probe' | 'elements' | 'performance' | 'accessibility';
export interface BatchStep {
  category: Category;
  projects: string[];
  requiredProjects: string[];
  projectResults: Record<string, { expected: number; passed: number; failed: number; skipped: number; interrupted: number; authenticationSkips?: number }>;
  expected: number;
  discovered: number;
  passed: number;
  failed: number;
  skipped: number;
  interrupted: number;
  exitCode: number | null;
  state: BatchState;
  authenticationSkips?: number;
}
export interface RunManifest {
  schemaVersion: 1;
  batchId: string;
  startedAt: string;
  endedAt: string | null;
  gitCommit: string | null;
  referenceProfile: { project: 'chromium'; cpuRate: number; network: unknown; cacheMode: 'cold' };
  steps: BatchStep[];
  missingResults: string[];
  invalidResults: string[];
  authenticationSkips: number;
  aggregationExitCode: number | null;
  validationErrors: string[];
  coverageGaps: string[];
  state: BatchState;
  scheduling?: { policy: 'round-robin'; seed: number; runs: number };
  warmup?: { runsPerPage: number; excludedFromSamples: true; failures: string[] };
  environmentMetadata?: { captured: boolean; unsupportedFields: string[] };
  quickPerformance?: boolean;
}

export function classifyStep(step: BatchStep): BatchState {
  if (step.discovered !== step.expected) return 'incomplete';
  if (Object.values(step.projectResults).reduce((sum, r) => sum + r.expected, 0) !== step.discovered) return 'incomplete';
  for (const project of step.requiredProjects) {
    const r = step.projectResults[project];
    if (!r || r.expected === 0) return 'incomplete';
    if (r.failed > 0) return 'failed';
    const authenticationSkips = r.authenticationSkips ?? 0;
    if (r.skipped > authenticationSkips) return 'skipped';
    if (r.interrupted > 0) return 'incomplete';
    if (r.passed + authenticationSkips !== r.expected) return 'incomplete';
  }
  return 'passed';
}

export function validateResult(record: any, expected: { batchId: string; pageId: string; url: string; browser: string; category: Category; runNumber?: number }): string[] {
  const errors: string[] = [];
  if (record?.batchId !== expected.batchId) errors.push('wrong batch ID');
  if (record?.runId === undefined || typeof record.runId !== 'string' || !record.runId) errors.push('missing run ID');
  if ((record?.pageId ?? record?.page) !== expected.pageId) errors.push('wrong page ID');
  if (record?.browser !== expected.browser) errors.push('wrong browser project');
  if (record?.url !== expected.url) errors.push('wrong page URL');
  if (expected.runNumber !== undefined && record?.runNumber !== expected.runNumber) errors.push('wrong run number');
  if (expected.category === 'performance') {
    if (record?.warmCache === true || record?.cacheMode === 'warm') errors.push('warm-cache run in cold batch');
    if (record?.throttling?.applied !== (expected.browser === 'chromium')) errors.push('wrong throttling profile');
    const vitals = record?.metrics?.webVitals;
    for (const name of ['lcp', 'inp', 'cls', 'fcp', 'ttfb']) {
      const metric = vitals?.[name];
      if (!metric || !['measured', 'unavailable', 'not_measured', 'unsupported', 'failed', 'skipped', 'invalid'].includes(metric.status)) { errors.push(`missing ${name} status`); continue; }
      if (metric.status === 'measured') {
        if (typeof metric.value !== 'number' || !Number.isFinite(metric.value) || metric.value < 0) errors.push(`invalid ${name} value`);
        if (metric.value === 0 && name !== 'cls' && name !== 'inp') errors.push(`implausible zero ${name}`);
      } else if (metric.value !== null) errors.push(`${name} must be null when ${metric.status}`);
    }
    if (record?.evidence && (record.evidence.pageId !== expected.pageId || record.evidence.runId !== record.runId)) errors.push('evidence identity mismatch');
  }
  if (expected.category === 'elements') {
    if (!['passed', 'failed', 'auth_expired'].includes(record?.status)) {
      errors.push(`element result ${record?.status ?? 'missing status'}`);
    }
  }
  return errors;
}

export function collectBatchResults(root: string, manifest: RunManifest, pages: Array<{id: string; url: string; mode: string}>, elementPages: Array<{id: string; url: string; mode: string}>, runs: number): void {
  const seen = new Set<string>();
  const check = (category: Category, page: {id: string; url: string; mode: string}, browser: string, runNumber?: number) => {
    const dir = path.join(root, 'results', page.mode, page.id, browser);
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')) : [];
    const matching: any[] = [];
    for (const file of files) {
      try {
        const value = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        if (value.batchId === manifest.batchId && (category === 'performance' ? !file.startsWith('a11y-') && !file.startsWith('elements-') : category === 'accessibility' ? file.startsWith('a11y-') : file.startsWith('elements-')) && (runNumber === undefined || value.runNumber === runNumber)) matching.push(value);
      } catch { /* Legacy files cannot be attributed to this batch; the expected current file will be reported missing. */ }
    }
    const label = `${category}/${page.mode}/${page.id}/${browser}${runNumber ? `/${runNumber}` : ''}`;
    if (matching.length !== 1) { manifest.missingResults.push(`${label}: expected 1 result, found ${matching.length}`); return; }
    const result = matching[0];
    if (seen.has(result.runId)) manifest.invalidResults.push(`${label}: duplicate run ID ${result.runId}`);
    seen.add(result.runId);
    for (const error of validateResult(result, { batchId: manifest.batchId, pageId: page.id, url: page.url, browser, category, runNumber })) manifest.invalidResults.push(`${label}: ${error}`);
  };
  const covered = (category: Category, browser: string) => {
    const step = manifest.steps.find(s => s.category === category);
    const r = step?.projectResults?.[browser];
    const authenticationSkips = r?.authenticationSkips ?? 0;
    return !!r && r.passed + authenticationSkips === r.expected && r.failed === 0 && r.skipped === authenticationSkips && r.interrupted === 0;
  };
  for (const page of elementPages) for (const browser of ['chromium', 'firefox', 'webkit']) if (covered('elements', browser)) check('elements', page, browser);
  for (const page of pages) {
    for (const browser of ['chromium', 'firefox', 'webkit']) {
      if (covered('accessibility', browser)) check('accessibility', page, browser);
    }
    for (const browser of ['chromium', 'chromium-unthrottled', 'firefox', 'webkit']) if (covered('performance', browser)) for (let n = 1; n <= runs; n++) check('performance', page, browser, n);
  }
  for (const browser of ['chromium', 'firefox', 'webkit']) {
    if (!covered('probe', browser)) continue;
    const file = path.join(root, 'results', 'capabilities', `${browser}.json`);
    try { const record = JSON.parse(fs.readFileSync(file, 'utf8')); if (record.batchId !== manifest.batchId || record.browser !== browser) manifest.invalidResults.push(`probe/${browser}: wrong batch or browser`); }
    catch { manifest.missingResults.push(`probe/${browser}: missing or invalid result`); }
  }
}

export function assessManifest(manifest: RunManifest): BatchState {
  if (manifest.steps.some(s => s.state === 'failed')) return 'failed';
  if (manifest.steps.some(s => s.state === 'skipped')) return 'skipped';
  // Coverage gaps are explicit, reviewable exclusions for optional projects.
  // Required-project failures are still rejected by classifyStep/assertPublishable.
  if (manifest.steps.some(s => s.state !== 'passed' || classifyStep(s) !== 'passed') || manifest.missingResults.length || manifest.invalidResults.length || manifest.validationErrors.length) return 'incomplete';
  return 'passed';
}

export function assertPublishable(manifest: RunManifest, index: any): void {
  const categories = manifest.steps.map(s => s.category).sort().join(',');
  const expectedCategories = manifest.quickPerformance ? 'accessibility,performance' : 'accessibility,elements,performance,probe';
  if (manifest.state !== 'passed' || assessManifest(manifest) !== 'passed' || !manifest.endedAt || manifest.aggregationExitCode !== 0 || categories !== expectedCategories || manifest.steps.some(s => s.state !== 'passed' || classifyStep(s) !== 'passed')) throw new Error(`Batch ${manifest.batchId} is not publishable (${manifest.state})`);
  for (const step of manifest.steps) for (const project of step.projects.filter(p => !step.requiredProjects.includes(p))) {
    const r = step.projectResults[project];
    if (!r) throw new Error(`Missing optional project result: ${step.category}/${project}`);
    if ((r.passed !== r.expected || r.failed || r.skipped || r.interrupted) && !manifest.coverageGaps.some(g => g.startsWith(`${step.category}/${project}:`))) throw new Error(`Missing coverage gap: ${step.category}/${project}`);
  }
  if (index?.sample === true || index?.batchId !== manifest.batchId) throw new Error('Dashboard index does not belong to the validated batch');
  if (manifest.missingResults.length || manifest.invalidResults.length || manifest.validationErrors.length) throw new Error('Batch has result validation errors');
}

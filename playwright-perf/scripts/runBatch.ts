import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { getAllPageDefinitions, getAllPages, getActivePages, getSettings } from '../src/config.ts';
import { assessManifest, classifyStep, collectBatchResults, type BatchStep, type Category, type RunManifest } from '../src/batchIntegrity.ts';
import { enumerateCoverageMatrix, validateCoverageSelection } from '../src/coverageMatrix.ts';
import { assertProductionExecutionAllowed } from '../src/productionGuard.ts';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const discoveryOnly = process.argv.includes('--discovery-only');
const unknownArgs = process.argv.slice(2).filter((arg) => arg.startsWith('--') && arg !== '--discovery-only');
if (unknownArgs.length) throw new Error(`Unsupported runBatch argument(s): ${unknownArgs.join(', ')}`);
const batchId = `batch-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
const batchDir = path.join(root, 'results', 'batches', batchId);
fs.mkdirSync(batchDir, { recursive: true });
const settings = getSettings();
const runs = process.env.RUNS ? Number(process.env.RUNS) : settings.runs || 5;
if (!Number.isInteger(runs) || runs < 1) throw new Error('RUNS must be a positive integer');
const allProjects = ['chromium', 'chromium-unthrottled', 'firefox', 'webkit'] as const;
const requestedProjects = (process.env.PROJECTS ?? allProjects.join(','))
  .split(',').map((project) => project.trim()).filter(Boolean);
if (!requestedProjects.length || requestedProjects.some((project) => !(allProjects as readonly string[]).includes(project))) {
  throw new Error(`PROJECTS must contain only: ${allProjects.join(', ')}`);
}
const projectsFor = (category: Category): string[] => category === 'performance'
  ? requestedProjects.filter((project) => project !== 'chromium-unthrottled' || requestedProjects.length > 1)
  : requestedProjects.filter((project) => project !== 'chromium-unthrottled');
if (['probe', 'elements', 'performance', 'accessibility'].some((category) => projectsFor(category as Category).length === 0)) {
  throw new Error('PROJECTS must include chromium for required page coverage');
}
const primaryPages = getActivePages().filter(p => p.enabled !== false);
if (primaryPages.length === 0) throw new Error('No pages match the explicit PAGE/MODE selection; refusing to run an unscoped batch');
if (!discoveryOnly) for (const page of primaryPages) assertProductionExecutionAllowed(page.url);
const matrix = enumerateCoverageMatrix();
if (process.env.MODE?.trim().toLowerCase() === 'all') {
  for (const page of primaryPages) validateCoverageSelection(matrix, [page.id], page.mode ?? (page.requiresAuth ? 'auth' : 'public'), requestedProjects);
} else if (process.env.PAGE || process.env.MODE) {
  const selectedMode = primaryPages[0].mode ?? (primaryPages[0].requiresAuth ? 'auth' : 'public');
  validateCoverageSelection(matrix, primaryPages.map(p => p.id), selectedMode, requestedProjects);
} else {
  for (const page of primaryPages) validateCoverageSelection(matrix, [page.id], page.mode ?? (page.requiresAuth ? 'auth' : 'public'), requestedProjects);
}
const elementSpecFiles = fs.readdirSync(path.join(root, 'tests', 'elements'))
  .filter((f) => f.endsWith('.spec.ts'));
const hasElementSpec = (id: string, mode: string) =>
  elementSpecFiles.some((f) => f.endsWith(`-${id}.${mode}.spec.ts`) || f === `${id}.${mode}.spec.ts`);
const elementPages = primaryPages
  .map(p => ({ id: p.id, mode: p.mode ?? (p.requiresAuth ? 'auth' : 'public'), url: p.url }))
  .filter(p => hasElementSpec(p.id, p.mode));
// The unfiltered element suite discovers the explicit spec files in tests/elements (*.spec.ts),
// where 3 pages have both auth + public specs and 3 have single specs (total 9 spec files).
// When unscoped (no PAGE or MODE filter), the expected count is the number of element spec files.
const elementSpecFilesCount = elementSpecFiles.length;
const elementTargetCount = process.env.PAGE || process.env.MODE
  ? elementPages.length
  : elementSpecFilesCount;
const definitions: Array<{ category: Category; target: string; projects: string[]; expected: number }> = [
  { category: 'probe', target: 'tests/capabilities.spec.ts', projects: projectsFor('probe'), expected: projectsFor('probe').length },
  { category: 'elements', target: 'tests/elements', projects: projectsFor('elements'), expected: elementTargetCount * projectsFor('elements').length },
  { category: 'performance', target: 'tests/performance.spec.ts', projects: projectsFor('performance'), expected: primaryPages.length * runs * projectsFor('performance').length },
  { category: 'accessibility', target: 'tests/accessibility.spec.ts', projects: projectsFor('accessibility'), expected: primaryPages.length * projectsFor('accessibility').length },
].filter((definition): definition is { category: Category; target: string; projects: string[]; expected: number } =>
  process.env.QUICK_PERF !== '1' || definition.category === 'performance' || definition.category === 'accessibility'
);
const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
const manifest: RunManifest = {
  schemaVersion: 1, batchId, startedAt: new Date().toISOString(), endedAt: null,
  gitCommit: git.status === 0 ? git.stdout.trim() : null,
  referenceProfile: { project: 'chromium', cpuRate: settings.throttling?.cpuThrottlingRate || 4, network: settings.throttling?.network || null, cacheMode: 'cold' },
  steps: definitions.map(d => ({
    category: d.category,
    projects: d.projects,
    requiredProjects: d.category === 'performance' && d.projects.includes('chromium-unthrottled')
      ? ['chromium', 'chromium-unthrottled']
      : ['chromium'],
    projectResults: {},
    expected: d.expected,
    discovered: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    interrupted: 0,
    exitCode: null,
    state: 'not-run'
  })),
  missingResults: [], invalidResults: [], authenticationSkips: 0, aggregationExitCode: null, validationErrors: [], coverageGaps: [], state: 'not-run',
  scheduling: { policy: 'round-robin', seed: Number(process.env.PERF_SCHEDULE_SEED || 0), runs },
  warmup: { runsPerPage: Math.max(0, Number(process.env.WARMUP_RUNS ?? 1)), excludedFromSamples: true, failures: [] },
  environmentMetadata: { captured: true, unsupportedFields: ['systemCpuUtilization', 'processCpuUtilization'] },
  quickPerformance: process.env.QUICK_PERF === '1',
};
const manifestPath = path.join(batchDir, 'run-manifest.json');
const dashboardDir = path.join(root, 'reports', 'dashboard');
const dashboardBackup = path.join(batchDir, 'previous-dashboard');
let aggregationStarted = false;
const save = () => fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
save();
const env = { ...process.env, PULSE_BATCH_ID: batchId, WARM_CACHE: '0' };
const commandArgs = (d: typeof definitions[number]) => {
  const args = ['test', d.target, ...d.projects.map(p => `--project=${p}`)];
  if (d.category === 'elements' && (process.env.PAGE || process.env.MODE) && elementPages.length > 0) {
    const scope = elementPages.map(p => `${p.id} (${p.mode})`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    args.push('--grep', scope);
  }
  return args;
};

try {
  // Discover every category before any live test starts.
  for (let i = 0; i < definitions.length; i++) {
    const d = definitions[i], step = manifest.steps[i];
    console.log(`[Batch] Discovering ${d.category} (${i + 1}/${definitions.length})...`);
    const listing = spawnSync(process.execPath, [cli, ...commandArgs(d), '--list'], { cwd: root, env, encoding: 'utf8' });
    fs.writeFileSync(path.join(batchDir, `${d.category}-list.log`), `${listing.stdout}\n${listing.stderr}`);
    const count = /Total:\s*(\d+)\s+tests?/.exec(listing.stdout)?.[1];
    step.discovered = count ? Number(count) : 0;
    for (const project of d.projects) {
      const expected = listing.stdout.split(/\r?\n/).filter(line => line.startsWith(`  [${project}] `)).length;
      step.projectResults[project] = { expected, passed: 0, failed: 0, skipped: 0, interrupted: 0, authenticationSkips: 0 };
    }
    if (listing.status !== 0 || step.discovered !== step.expected) {
      step.state = 'incomplete';
      manifest.validationErrors.push(`${d.category}: discovered ${step.discovered}, expected ${step.expected}; list exit ${listing.status}`);
    }
    save();
    console.log(`[Batch] ${d.category} discovery: ${step.discovered} test(s) scheduled.`);
  }
  if (manifest.validationErrors.length) throw new Error('Discovery did not match expected coverage');
  if (discoveryOnly) {
    manifest.endedAt = new Date().toISOString();
    manifest.state = 'not-run';
    save();
    console.log(`[Discovery only] No browsers were launched and no performance results were collected.`);
    console.log(`[Discovery only] Pages: ${primaryPages.map((page) => `${page.id} (${page.mode ?? (page.requiresAuth ? 'auth' : 'public')}) ${page.url}`).join('; ')}`);
    console.log(`[Discovery only] Projects: ${definitions.map((definition) => `${definition.category}=${definition.projects.join(',')}`).join('; ')}`);
    console.log(`[Discovery only] Intended interactions: page-dependent element checks only; no performance interaction is executed.`);
    console.log(`[Discovery only] Manifest (enumeration record, not a collected batch): ${manifestPath}`);
    process.exit(0);
  }

  for (let i = 0; i < definitions.length; i++) {
    const d = definitions[i], step: BatchStep = manifest.steps[i];
    const reportFile = path.join(batchDir, `${d.category}-report.json`);
    console.log(`[Batch] Starting ${d.category} (${i + 1}/${definitions.length}); output will be captured in ${path.relative(root, path.join(batchDir, `${d.category}.log`))}.`);
    const execution = spawnSync(process.execPath, [cli, ...commandArgs(d), '--reporter=line,json'], {
      cwd: root,
      env: { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: reportFile },
      stdio: 'inherit',
      shell: false,
    });
    fs.writeFileSync(path.join(batchDir, `${d.category}.log`), `Playwright JSON report: ${reportFile}\nExit code: ${execution.status ?? 1}\n`);
    step.exitCode = execution.status ?? 1;
    try {
      const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      step.passed = Number(report.stats?.expected ?? 0);
      step.failed = Number(report.stats?.unexpected ?? 0) + Number(report.stats?.flaky ?? 0);
      step.skipped = Number(report.stats?.skipped ?? 0);
      const countMatchingTests = (suite: any, matches: (test: any) => boolean): number =>
        (suite.specs || []).reduce((n: number, spec: any) => n + (spec.tests || []).filter(matches).length, 0) +
        (suite.suites || []).reduce((n: number, child: any) => n + countMatchingTests(child, matches), 0);
      step.interrupted = Number(report.stats?.interrupted ?? (report.suites || []).reduce((n: number, suite: any) => n + countMatchingTests(suite, t => t.results?.some((r: any) => r.status === 'interrupted')), 0));
      const isAuthenticationSkip = (t: any): boolean => t.results?.some((r: any) => r.status === 'skipped') && /auth|session|storageState/i.test(JSON.stringify(t.annotations || []) + JSON.stringify(t.results || []));
      const countAuthSkips = (suite: any): number => countMatchingTests(suite, isAuthenticationSkip);
      const authenticationSkips = (report.suites || []).reduce((n: number, suite: any) => n + countAuthSkips(suite), 0);
      step.authenticationSkips = authenticationSkips;
      manifest.authenticationSkips += authenticationSkips;
      const recordProjects = (suite: any): void => {
        for (const spec of suite.specs || []) for (const t of spec.tests || []) {
          const project = step.projectResults[t.projectName];
          if (!project) { manifest.validationErrors.push(`${d.category}: unexpected project ${t.projectName}`); continue; }
          if (t.status === 'skipped') {
            project.skipped++;
            if (isAuthenticationSkip(t)) project.authenticationSkips = (project.authenticationSkips ?? 0) + 1;
          }
          else if (t.status === 'unexpected' || t.status === 'flaky') project.failed++;
          else if (t.results?.some((r: any) => r.status === 'interrupted')) project.interrupted++;
          else if (t.status === 'expected' && t.results?.some((r: any) => r.status === 'passed')) project.passed++;
        }
        for (const child of suite.suites || []) recordProjects(child);
      };
      for (const suite of report.suites || []) recordProjects(suite);
    } catch { manifest.validationErrors.push(`${d.category}: missing or invalid Playwright JSON report`); }
    step.state = classifyStep(step);
    for (const project of step.projects.filter(p => !step.requiredProjects.includes(p))) {
      const r = step.projectResults[project];
      if (r.passed !== r.expected || r.failed || r.skipped || r.interrupted) manifest.coverageGaps.push(`${d.category}/${project}: passed ${r.passed}/${r.expected}, failed ${r.failed}, skipped ${r.skipped}`);
    }
    save();
    console.log(`[Batch] Finished ${d.category}: ${step.state} (passed=${step.passed}, failed=${step.failed}, skipped=${step.skipped}, exit=${step.exitCode}).`);
    if (step.state !== 'passed') throw new Error(`${d.category} ${step.state}: passed=${step.passed}, failed=${step.failed}, skipped=${step.skipped}, exit=${step.exitCode}`);
  }

  collectBatchResults(root, manifest, primaryPages.map(p => ({ id: p.id, url: p.url, mode: p.mode || (p.requiresAuth ? 'auth' : 'public') })), elementPages, runs);
  if (manifest.missingResults.length || manifest.invalidResults.length) {
    const details = [
      ...manifest.missingResults.map((m) => `missing: ${m}`),
      ...manifest.invalidResults.map((i) => `invalid: ${i}`),
    ].join('; ');
    throw new Error(`Result integrity validation failed (${details})`);
  }
  if (fs.existsSync(dashboardDir)) fs.cpSync(dashboardDir, dashboardBackup, { recursive: true });
  aggregationStarted = true;
  const report = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'report'], { cwd: root, env: { ...env, PULSE_COVERAGE_GAPS: manifest.coverageGaps.map(g => g.split(':')[0]).join(',') }, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 16 * 1024 * 1024 });
  manifest.aggregationExitCode = report.status ?? 1;
  fs.writeFileSync(path.join(batchDir, 'aggregate.log'), `${report.stdout}\n${report.stderr}`);
  if (report.status !== 0) throw new Error(`Aggregation failed with exit ${report.status}`);
  const index = JSON.parse(fs.readFileSync(path.join(root, 'reports', 'dashboard', 'index.json'), 'utf8'));
  if (index.batchId !== batchId) throw new Error('Aggregated index has a different batch ID');
  manifest.endedAt = new Date().toISOString();
  manifest.state = assessManifest(manifest);
  if (manifest.state !== 'passed') throw new Error(`Batch state ${manifest.state}`);
  save();
  fs.writeFileSync(path.join(root, 'reports', 'dashboard', 'run-manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(root, 'results', 'current-batch-id.txt'), batchId, 'utf8');
  // Clean up transient dashboard backup on successful pass to avoid unbounded batch size
  if (fs.existsSync(dashboardBackup)) {
    try { fs.rmSync(dashboardBackup, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  console.log(`[Batch] Passed ${batchId}; manifest: ${manifestPath}`);
} catch (error) {
  if (aggregationStarted) {
    try {
      if (fs.existsSync(dashboardDir)) fs.rmSync(dashboardDir, { recursive: true, force: true });
      if (fs.existsSync(dashboardBackup)) fs.cpSync(dashboardBackup, dashboardDir, { recursive: true });
    } catch (restoreError) { manifest.validationErrors.push(`Could not restore prior dashboard: ${String(restoreError)}`); }
  }
  manifest.validationErrors.push(String(error instanceof Error ? error.message : error));
  manifest.endedAt = new Date().toISOString();
  manifest.state = assessManifest(manifest);
  if (manifest.state === 'passed') manifest.state = 'incomplete';
  save();
  console.error(`[Batch] ${manifest.state}: ${manifest.validationErrors.join('; ')}. Manifest: ${manifestPath}`);
  process.exitCode = 1;
}

/**
 * @file scripts/analyze.ts
 * Regenerates results/<page>/<browser>/fixes.json from existing run JSONs (no browser needed).
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RunResult } from '../src/results.ts';
import { aggregateRuns } from '../src/analysis/aggregate.ts';
import { buildFixes, type ReplayResult } from '../src/analysis/buildFixes.ts';
import type { FixBaselineEntry } from '../src/analysis/verify.ts';
import { buildObservationIndex } from '../src/analysis/observationIndex.ts';
import type { SavingsResult } from '../src/savings.ts';
import { assessManifest, type RunManifest } from '../src/batchIntegrity.ts';
import { getPreviousAcceptedHistory } from '../src/acceptedHistory.ts';
import { compareAcceptedBaseline, type RegressionComparison } from '../src/analysis/verify.ts';

function findRunFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'fixes.json' && f !== 'fixes.history.json')
    .sort()
    .map((f) => path.join(dir, f));
}

function findResultDirectories(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    const files = entries.filter((e) => e.isFile() && e.name.endsWith('.json') && !['fixes.json', 'fixes.history.json', 'analysis-exclusions.json'].includes(e.name));
    if (files.length > 0) found.push(dir);
    for (const entry of entries) if (entry.isDirectory() && !['replay', 'capabilities'].includes(entry.name)) walk(path.join(dir, entry.name));
  };
  walk(root);
  return found;
}

function findSavingsResults(root: string): SavingsResult[] {
  const out: SavingsResult[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      if (!entry.name.endsWith('.json') || !entry.name.startsWith('experiment-')) continue;
      try {
        const value = JSON.parse(fs.readFileSync(file, 'utf-8')) as { savings?: SavingsResult };
        if (value.savings?.findingId && Array.isArray(value.savings.evidenceRefs)) out.push(value.savings);
      } catch { /* reported by experiment runner; never used as evidence */ }
    }
  };
  walk(root);
  return out;
}

type Exclusion = { file: string; reason: string; schema?: string };

function loadPerformanceRuns(files: string[]): { runs: RunResult[]; exclusions: Exclusion[] } {
  const runs: RunResult[] = [];
  const exclusions: Exclusion[] = [];
  for (const file of files) {
    let value: unknown;
    try { value = JSON.parse(fs.readFileSync(file, 'utf-8')); }
    catch { exclusions.push({ file, reason: 'malformed-json' }); continue; }
    const obj = value && typeof value === 'object' ? value as Record<string, unknown> : null;
    if (!obj || typeof obj.pageId !== 'string') {
      exclusions.push({ file, reason: 'not-a-performance-result' });
      continue;
    }
    if (!obj.metrics || typeof obj.metrics !== 'object') {
      exclusions.push({ file, reason: 'incomplete-result: missing metrics', schema: typeof obj.schemaVersion === 'string' ? obj.schemaVersion : undefined });
      continue;
    }
    runs.push(obj as unknown as RunResult);
  }
  return { runs, exclusions };
}

export function resolveResultsRoot(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  return path.resolve(env.PLAYWRIGHT_RESULTS_ROOT?.trim() || env.PULSE_RESULTS_ROOT?.trim() || path.join(cwd, 'results'));
}

export function analyzeResults(): void {
  const resultsRoot = resolveResultsRoot(process.env);
  if (!fs.existsSync(resultsRoot) || !fs.statSync(resultsRoot).isDirectory()) throw new Error(`Configured results root is missing: ${resultsRoot}`);

  let generated = 0;
  const persistedSavings = findSavingsResults(resultsRoot);
  let discovered = 0;
  let valid = 0;
  let excluded = 0;
  const batches = new Set<string>();
  const pages = new Set<string>();
  const profiles = new Set<string>();

  for (const bPath of findResultDirectories(resultsRoot)) {
    const pagePath = bPath;
    const replayDir = path.join(resultsRoot, 'replay');
    const replayResults: ReplayResult[] = [];
    if (fs.existsSync(replayDir)) {
      for (const f of findRunFiles(replayDir)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(f, 'utf-8'));
          if (Array.isArray(parsed)) replayResults.push(...parsed);
          else if (parsed && parsed.fixKey) replayResults.push(parsed);
        } catch {
          // ignore malformed replay file
        }
      }
    }

    {
      // An explicit batch must be discoverable even when older files are no longer
      // among the ten newest files in a page/browser directory. The batch filter
      // below performs the identity check; slicing first could silently discard it.
      const selectedBatch = process.env.PULSE_BATCH_ID?.trim();
      if (selectedBatch) {
        const manifestPath = path.join(resultsRoot, 'batches', selectedBatch, 'run-manifest.json');
        if (!fs.existsSync(manifestPath)) throw new Error(`Selected batch manifest is missing: ${selectedBatch}`);
        let manifest: RunManifest;
        try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as RunManifest; }
        catch { throw new Error(`Selected batch manifest is malformed: ${selectedBatch}`); }
        if (manifest.batchId !== selectedBatch || manifest.state !== 'passed' || assessManifest(manifest) !== 'passed') {
          throw new Error(`Selected batch is not validated: ${selectedBatch}`);
        }
      }
      const runFiles = selectedBatch ? findRunFiles(bPath) : findRunFiles(bPath).slice(-10);
      discovered += runFiles.length;
      const loaded = loadPerformanceRuns(runFiles);
      const runs = selectedBatch ? loaded.runs.filter((run) => run.batchId === selectedBatch) : loaded.runs;
      if (selectedBatch && loaded.runs.length > 0 && runs.length === 0) loaded.exclusions.push({ file: bPath, reason: `cross-batch-result: expected ${selectedBatch}` });
      // Explicit current-batch analysis must not rewrite unrelated historical
      // directories with analysis-exclusions.json. Only persist exclusions for
      // directories that actually contain a run from the selected batch.
      const relevantToSelectedBatch = !selectedBatch || loaded.runs.some((run) => run.batchId === selectedBatch);
      valid += runs.length; excluded += loaded.exclusions.length;
      if (loaded.exclusions.length > 0 && relevantToSelectedBatch) {
        fs.writeFileSync(path.join(bPath, 'analysis-exclusions.json'), JSON.stringify({ generatedAt: new Date().toISOString(), exclusions: loaded.exclusions }, null, 2));
        console.warn(`[analyze] ${path.relative(resultsRoot, bPath)}: excluded ${loaded.exclusions.length} incompatible file(s)`);
      }
      if (runs.length === 0) continue;
      for (const run of runs) { pages.add(`${run.pageId}:${run.mode ?? 'unknown'}`); profiles.add(`${run.browser}:${run.profileFingerprint ?? run.throttling?.applied ?? 'unknown'}`); if (run.batchId) batches.add(run.batchId); }

      const batchesForArtifact = new Set(runs.map((run) => run.batchId).filter((v): v is string => typeof v === 'string'));
      const modesForArtifact = new Set(runs.map((run) => run.mode ?? 'unknown'));
      const browsersForArtifact = new Set(runs.map((run) => run.browser));
      const profilesForArtifact = new Set(runs.map((run) => run.profileFingerprint));
      if (selectedBatch && (batchesForArtifact.size !== 1 || modesForArtifact.size !== 1 || browsersForArtifact.size !== 1 || profilesForArtifact.size !== 1 || [...profilesForArtifact][0] == null)) throw new Error(`Analysis identity incomplete or contradictory for ${path.relative(resultsRoot, bPath)}`);
      const agg = aggregateRuns(runs);
      const compatibleSavings = persistedSavings.filter((s) => s.evidenceRefs.some((ref) => ref.includes(agg.pageId)) || s.findingId.startsWith(`${agg.pageId}:`));
      const report = buildFixes(agg, replayResults, buildObservationIndex(runs), compatibleSavings);
      type RegressionOutput = { status: 'unavailable'; reason: string } | RegressionComparison[];
      const serializedReport: typeof report & { batchId: string | null; mode: string | null; profileFingerprint: string | null; regressions: RegressionOutput } = {
        ...report,
        batchId: [...batchesForArtifact][0] ?? null,
        mode: [...modesForArtifact][0] ?? null,
        profileFingerprint: [...profilesForArtifact][0] ?? null,
        regressions: { status: 'unavailable', reason: process.env.PULSE_ACCEPTED_HISTORY_ROOT ? 'accepted history comparison unavailable for this artifact identity' : 'accepted history not configured' },
      };
      const current = runs[0];
      const historyRoot = process.env.PULSE_ACCEPTED_HISTORY_ROOT;
      if (historyRoot && current && serializedReport.batchId && current.mode && current.profileFingerprint && current.cacheMode) {
        const identity = { pageId: current.pageId, mode: current.mode, browser: current.browser, profileFingerprint: current.profileFingerprint, throttling: JSON.stringify({ applied: Boolean(current.throttling?.applied), profile: current.throttling?.profile ?? null }), cacheMode: current.cacheMode } as const;
        const baseline = getPreviousAcceptedHistory(historyRoot, identity, serializedReport.batchId);
        const median = agg.vitals.fcp.median;
        serializedReport.regressions = [compareAcceptedBaseline({ batchId: serializedReport.batchId, median, sampleCount: agg.vitals.fcp.sampleCount ?? 0, confidence: agg.vitals.fcp.confidence ?? 'insufficient-data' }, baseline ? { fixId: 'FCP', culpritLabel: 'aggregate', metric: 'FCP', metricValueMs: baseline.metricValue, timestamp: baseline.acceptedAt, batchId: baseline.batchId, accepted: true, mode: baseline.mode, browser: baseline.browser, profileFingerprint: baseline.profileFingerprint, throttling: baseline.throttling, cacheMode: baseline.cacheMode, unit: baseline.unit } : null, { pageId: current.pageId, mode: current.mode, browser: current.browser, profileFingerprint: current.profileFingerprint, throttling: identity.throttling, cacheMode: current.cacheMode, metric: 'FCP', unit: 'ms' })];
      }

      const fixesPath = path.join(bPath, 'fixes.json');
      fs.writeFileSync(fixesPath, JSON.stringify(serializedReport, null, 2));

      // Append to fixes.history.json
      const historyPath = path.join(bPath, 'fixes.history.json');
      let history: FixBaselineEntry[] = [];
      if (fs.existsSync(historyPath)) {
        try {
          history = JSON.parse(fs.readFileSync(historyPath, 'utf-8'));
        } catch {
          history = [];
        }
      }
      const now = new Date().toISOString();
      for (const fix of report.topFive) {
        const val =
          fix.metric === 'INP'
            ? agg.vitals.inp.median
            : fix.metric === 'LCP'
              ? agg.vitals.lcp.median
              : fix.metric === 'TTFB'
                ? agg.vitals.ttfb.median
                : agg.vitals.fcp.median;
        if (typeof val === 'number') {
          history.push({
            fixId: fix.id,
            culpritLabel: fix.culprit.label,
            metric: fix.metric,
            metricValueMs: val,
            timestamp: now,
          });
        }
      }
      fs.writeFileSync(historyPath, JSON.stringify(history.slice(-100), null, 2));
      generated += 1;
    }
  }

  console.log(`Discovered ${discovered} files; valid performance runs ${valid}; excluded ${excluded}; batches ${batches.size}; pages/variants ${pages.size}; profiles ${profiles.size}; fixes written ${generated}.`);
  if (valid === 0) console.log('No eligible performance runs discovered; no-data analysis outcome.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) analyzeResults();

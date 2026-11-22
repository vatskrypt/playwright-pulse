/** Build an isolated, diagnostics-gated dashboard directory for distribution. */
import fs from 'node:fs';
import path from 'node:path';
import { runEnrichment } from './enrichAggregate.ts';
import { assertPublishable, assessManifest, type RunManifest } from '../src/batchIntegrity.ts';
import { validateDiagnostics } from '../src/diagnosticsPublishing.ts';
import { assertExportPrivacy, sanitizePrivacyError } from '../src/privacy.ts';

type Options = { batchId: string; resultsRoot: string; dashboardRoot: string; output: string; historical: boolean };

function arg(name: string): string | undefined { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }
function copyTree(source: string, destination: string): void { fs.cpSync(source, destination, { recursive: true }); }
function findAnalysis(root: string, pageId: string, batchId: string): string | undefined {
  const found: string[] = [];
  const walk = (dir: string) => { if (!fs.existsSync(dir)) return; for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walk(file); else if (entry.name === 'fixes.json') { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); if (v.pageId === pageId && v.batchId === batchId) found.push(file); } catch { /* reported as missing/invalid by the gate */ } } } };
  walk(root); return found.length === 1 ? found[0] : undefined;
}

export function prepareDashboard(options: Options): { batchId: string; output: string; pages: number; outcomes: Array<{ pageId: string; status: string; reasons: string[] }> } {
  const manifestPath = path.join(options.resultsRoot, 'batches', options.batchId, 'run-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RunManifest;
  const index = JSON.parse(fs.readFileSync(path.join(options.dashboardRoot, 'index.json'), 'utf8')) as { batchId?: string; pages?: Array<{ id: string; requiresAuth?: boolean }> };
  if (index.batchId !== options.batchId) throw new Error(`Dashboard index batch mismatch: expected ${options.batchId}`);
  assertPublishable(manifest, index);
  if (fs.existsSync(options.output)) fs.rmSync(options.output, { recursive: true, force: true });
  copyTree(options.dashboardRoot, options.output);
  fs.copyFileSync(manifestPath, path.join(options.output, 'run-manifest.json'));
  const outcomes: Array<{ pageId: string; status: string; reasons: string[] }> = [];
  for (const page of index.pages ?? []) {
    const source = path.join(options.dashboardRoot, 'pages', `${page.id}.json`);
    const output = path.join(options.output, 'pages', `${page.id}.json`);
    const analysis = findAnalysis(options.resultsRoot, page.id, options.batchId);
    if (!analysis) {
      // If scoped to a specific page or if historical, record as metrics-only instead of failing the pipeline
      outcomes.push({
        pageId: page.id,
        status: 'metrics-only',
        reasons: options.historical
          ? ['historical batch: no analysis artifact']
          : [`scoped batch: no analysis artifact for ${page.id} in batch ${options.batchId}`],
      });
      continue;
    }
    const rawAnalysis = JSON.parse(fs.readFileSync(analysis, 'utf8')) as { browser?: string; profileFingerprint?: string | null; mode?: 'public' | 'auth' };
    const mode = rawAnalysis.mode ?? (page.requiresAuth ? 'auth' : 'public');
    try { assertExportPrivacy(rawAnalysis, mode); } catch (error) { throw new Error(sanitizePrivacyError(error)); }
    const report = rawAnalysis;
    const analysisValue = JSON.parse(fs.readFileSync(analysis, 'utf8')) as { topFive?: Array<{ evidence?: { references?: Array<Record<string, unknown>> } }>; more?: Array<{ evidence?: { references?: Array<Record<string, unknown>> } }> };
    const observations = [...(analysisValue.topFive ?? []), ...(analysisValue.more ?? [])].flatMap((f) => f.evidence?.references ?? []).filter((r) => typeof r.observationId === 'string').map((r) => ({ observationId: String(r.observationId), batchId: String(r.batchId ?? options.batchId), runId: String(r.runId ?? r.observationId), pageId: String(r.pageId ?? page.id), mode: (r.mode ?? mode) as 'public' | 'auth', browser: String(r.browser ?? report.browser ?? 'chromium'), profileFingerprint: (r.profileFingerprint ?? report.profileFingerprint ?? null) as string | null, frameId: String(r.frameId ?? 'main'), collector: String(r.collector ?? 'diagnostics'), metric: String(r.metric ?? 'unknown') }));
    const result = runEnrichment({ aggregateFile: source, analysisFile: analysis, outputFile: output, batchId: options.batchId, pageId: page.id, mode, browser: report.browser ?? 'chromium', profileFingerprint: report.profileFingerprint ?? null, batchQuality: assessManifest(manifest), observations });
    if (result.status === 'invalid' || result.status === 'missing') throw new Error(`${page.id}: ${result.status} (${result.reasons.join(', ')})`);
    const enriched = JSON.parse(fs.readFileSync(output, 'utf8')) as { diagnostics?: Parameters<typeof validateDiagnostics>[0] };
    try { assertExportPrivacy(enriched, mode); } catch (error) { throw new Error(sanitizePrivacyError(error)); }
    if (enriched.diagnostics) { const validation = validateDiagnostics(enriched.diagnostics, observations); if (validation.kind === 'invalid-identity' || validation.kind === 'invalid-savings' || validation.kind === 'invalid-batch') throw new Error(`${page.id}: diagnostics ${validation.kind}`); }
    outcomes.push({ pageId: page.id, status: result.status, reasons: result.reasons });
  }
  fs.writeFileSync(path.join(options.output, 'preparation-report.json'), JSON.stringify({ batchId: options.batchId, outcomes }, null, 2));
  return { batchId: options.batchId, output: options.output, pages: outcomes.length, outcomes };
}

if (process.argv[1]?.endsWith('prepareDashboard.ts')) {
  const batchId = arg('--batch'); const resultsRoot = arg('--results-root') ?? path.resolve('results'); const dashboardRoot = arg('--dashboard-root') ?? path.resolve('reports/dashboard'); const output = arg('--output');
  if (!batchId || !output) throw new Error('Usage: prepareDashboard.ts --batch <id> --output <dir> [--results-root <dir>] [--dashboard-root <dir>] [--historical]');
  const report = prepareDashboard({ batchId, resultsRoot, dashboardRoot, output, historical: process.argv.includes('--historical') });
  console.log(JSON.stringify(report));
}

import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runEnrichment } from '../../playwright-perf/scripts/enrichAggregate.ts';
import { publishBatch, type PublishTransport } from '../scripts/publishBatch.ts';

test('CLI-enriched page survives publisher preflight and Vite loading', async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-handoff-'));
  const staged = path.join(root, 'pages');
  fs.mkdirSync(path.join(root, 'history'), { recursive: true });
  fs.mkdirSync(staged, { recursive: true });
  try {
    const aggregate = path.join(root, 'aggregate.json');
    const analysis = path.join(root, 'fixes.json');
    const enriched = path.join(staged, 'p1.json');
    const observation = { observationId: 'o1', batchId: 'b1', runId: 'r1', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', frameId: 'main', collector: 'vitalsAttribution', metric: 'LCP' };
    fs.writeFileSync(aggregate, JSON.stringify({ schemaVersion: 2, pageId: 'p1', pageName: 'Fixture', url: 'https://fixture.test', requiresAuth: false, browsers: {}, metrics: { LCP: 100 } }));
    fs.writeFileSync(analysis, JSON.stringify({ pageId: 'p1', batchId: 'b1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', topFive: [{ id: 'f1', metric: 'LCP', status: 'actionable', attribution: { confidence: 'high' }, culprit: { label: 'hero.css' }, evidence: { references: [observation] } }] }));
    const result = runEnrichment({ aggregateFile: aggregate, analysisFile: analysis, outputFile: enriched, batchId: 'b1', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', batchQuality: 'passed', observations: [observation] });
    expect(result.status).toBe('attached');
    const pageBytes = fs.readFileSync(enriched);
    fs.writeFileSync(path.join(root, 'history', 'p1.json'), JSON.stringify({ schemaVersion: 2, pageId: 'p1', points: [] }));
    fs.writeFileSync(path.join(root, 'index.json'), JSON.stringify({ schemaVersion: 2, batchId: 'b1', generatedAt: '2026-01-01T00:00:00Z', pages: [{ id: 'p1', name: 'Fixture', url: 'https://fixture.test', requiresAuth: false }], browsers: ['chromium'] }));
    fs.writeFileSync(path.join(root, 'run-manifest.json'), JSON.stringify({ schemaVersion: 1, batchId: 'b1', startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', gitCommit: null, referenceProfile: { project: 'chromium', cpuRate: 4, network: null, cacheMode: 'cold' }, steps: ['probe', 'elements', 'performance', 'accessibility'].map((category) => ({ category, projects: ['chromium'], requiredProjects: ['chromium'], projectResults: { chromium: { expected: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0 } }, expected: 1, discovered: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0, exitCode: 0, state: 'passed' })), missingResults: [], invalidResults: [], authenticationSkips: 0, aggregationExitCode: 0, validationErrors: [], coverageGaps: [], state: 'passed' }));
    let payload: Record<string, unknown> | undefined;
    const transport: PublishTransport = { from(table) { return { async upsert(row) { if (table === 'monitor_snapshots') payload = row as Record<string, unknown>; return { error: null }; } }; }, storage: { from() { return { async upload() { return { error: null }; } }; } } };
    await publishBatch(root, transport);
    expect(JSON.stringify(payload)).toContain('f1');
    expect(fs.readFileSync(enriched)).toEqual(pageBytes);

    await page.route('**supabase.co/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.route('**/data/index.json', (route) => route.fulfill({ contentType: 'application/json', body: fs.readFileSync(path.join(root, 'index.json'), 'utf8') }));
    await page.route('**/data/pages/p1.json', (route) => route.fulfill({ contentType: 'application/json', body: pageBytes }));
    await page.route('**/data/history/p1.json', (route) => route.fulfill({ contentType: 'application/json', body: fs.readFileSync(path.join(root, 'history', 'p1.json'), 'utf8') }));
    await page.goto('/loader-fixture.html?localOnly=1');
    await expect(page.getByTestId('loader-result')).toContainText('"batchId":"b1"');
    await expect(page.getByTestId('loader-result')).toContainText('"findingIds":["f1"]');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

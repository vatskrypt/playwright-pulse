import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

test('prepare:dashboard produces an isolated enriched publisher directory', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-dashboard-'));
  const results = path.join(root, 'results');
  const batch = path.join(results, 'batches', 'b1');
  const dashboard = path.join(root, 'dashboard');
  const output = path.join(root, 'prepared');
  fs.mkdirSync(path.join(batch, 'analysis'), { recursive: true });
  fs.mkdirSync(path.join(dashboard, 'pages'), { recursive: true });
  fs.mkdirSync(path.join(dashboard, 'history'), { recursive: true });
  const step = (category: string) => ({ category, projects: ['chromium'], requiredProjects: ['chromium'], projectResults: { chromium: { expected: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0 } }, expected: 1, discovered: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0, exitCode: 0, state: 'passed' });
  fs.writeFileSync(path.join(batch, 'run-manifest.json'), JSON.stringify({ schemaVersion: 1, batchId: 'b1', startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', gitCommit: null, referenceProfile: { project: 'chromium', cpuRate: 4, network: null, cacheMode: 'cold' }, steps: ['probe', 'elements', 'performance', 'accessibility'].map(step), missingResults: [], invalidResults: [], authenticationSkips: 0, aggregationExitCode: 0, validationErrors: [], coverageGaps: [], state: 'passed' }));
  const observation = { observationId: 'o1', batchId: 'b1', runId: 'r1', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', frameId: 'main', collector: 'vitalsAttribution', metric: 'LCP' };
  fs.writeFileSync(path.join(batch, 'analysis', 'fixes.json'), JSON.stringify({ pageId: 'p1', batchId: 'b1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', topFive: [{ id: 'f1', metric: 'LCP', status: 'actionable', attribution: { confidence: 'high' }, culprit: { label: 'hero.css' }, evidence: { references: [observation] } }] }));
  fs.writeFileSync(path.join(dashboard, 'index.json'), JSON.stringify({ schemaVersion: 2, batchId: 'b1', generatedAt: '2026-01-01T00:01:00Z', pages: [{ id: 'p1', name: 'Fixture', url: 'https://fixture.test', requiresAuth: false }], browsers: ['chromium'] }));
  fs.writeFileSync(path.join(dashboard, 'pages', 'p1.json'), JSON.stringify({ schemaVersion: 2, pageId: 'p1', pageName: 'Fixture', url: 'https://fixture.test', requiresAuth: false, browsers: {}, metrics: { LCP: 100 } }));
  fs.writeFileSync(path.join(dashboard, 'history', 'p1.json'), JSON.stringify({ schemaVersion: 2, pageId: 'p1', points: [] }));
  const original = fs.readFileSync(path.join(dashboard, 'pages', 'p1.json'), 'utf8');
  try {
    execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/prepareDashboard.ts', '--batch', 'b1', '--output', output, '--results-root', results, '--dashboard-root', dashboard], { cwd: path.resolve(process.cwd()), stdio: 'pipe' });
    const prepared = JSON.parse(fs.readFileSync(path.join(output, 'pages', 'p1.json'), 'utf8'));
    assert.equal(prepared.metrics.LCP, 100);
    assert.equal(prepared.diagnostics.batchId, 'b1');
    assert.equal(prepared.diagnostics.findings[0].id, 'f1');
    assert.equal(prepared.diagnostics.findings[0].evidence[0].observationId, 'o1');
    assert.equal(fs.readFileSync(path.join(dashboard, 'pages', 'p1.json'), 'utf8'), original);
    assert.equal(JSON.parse(fs.readFileSync(path.join(output, 'preparation-report.json'), 'utf8')).outcomes[0].status, 'attached');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

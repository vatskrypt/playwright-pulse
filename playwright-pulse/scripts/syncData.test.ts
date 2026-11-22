import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncDashboardData } from './syncData.ts';

test('configurable sync copies an isolated prepared directory and preserves bytes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-data-')); const source = path.join(root, 'source'); const destination = path.join(root, 'dest');
  fs.mkdirSync(path.join(source, 'pages'), { recursive: true }); fs.mkdirSync(path.join(source, 'history'), { recursive: true }); fs.mkdirSync(destination, { recursive: true });
  const step = (category: string) => ({ category, projects: ['chromium'], requiredProjects: ['chromium'], projectResults: { chromium: { expected: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0 } }, expected: 1, discovered: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0, exitCode: 0, state: 'passed' });
  const manifest = { schemaVersion: 1, batchId: 'b1', startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', gitCommit: null, referenceProfile: { project: 'chromium', cpuRate: 4, network: null, cacheMode: 'cold' }, steps: ['probe', 'elements', 'performance', 'accessibility'].map(step), missingResults: [], invalidResults: [], authenticationSkips: 0, aggregationExitCode: 0, validationErrors: [], coverageGaps: [], state: 'passed' };
  fs.writeFileSync(path.join(source, 'run-manifest.json'), JSON.stringify(manifest)); fs.writeFileSync(path.join(source, 'index.json'), JSON.stringify({ schemaVersion: 2, batchId: 'b1', generatedAt: manifest.endedAt, pages: [{ id: 'p1' }], browsers: ['chromium'] }));
  fs.writeFileSync(path.join(source, 'pages', 'p1.json'), '{"pageId":"p1","metrics":{"LCP":100}}'); fs.writeFileSync(path.join(source, 'history', 'p1.json'), '{"pageId":"p1","points":[]}');
  fs.writeFileSync(path.join(destination, 'old.json'), 'last-good');
  try { syncDashboardData(source, destination); assert.equal(fs.readFileSync(path.join(destination, 'pages', 'p1.json'), 'utf8'), '{"pageId":"p1","metrics":{"LCP":100}}'); assert.throws(() => syncDashboardData(source, source), /overlap/); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

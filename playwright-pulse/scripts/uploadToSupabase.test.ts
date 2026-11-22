import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { uploadPrepared } from './uploadToSupabase.ts';
import type { PublishTransport } from './publishBatch.ts';

function fixture(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-prepared-')); fs.mkdirSync(path.join(d, 'pages')); fs.mkdirSync(path.join(d, 'history'));
  const step = (category: string) => ({ category, projects: ['chromium'], requiredProjects: ['chromium'], projectResults: { chromium: { expected: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0 } }, expected: 1, discovered: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0, exitCode: 0, state: 'passed' });
  const manifest = { schemaVersion: 1, batchId: 'b1', startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', gitCommit: null, referenceProfile: { project: 'chromium', cpuRate: 4, network: null, cacheMode: 'cold' }, steps: ['probe', 'elements', 'performance', 'accessibility'].map(step), missingResults: [], invalidResults: [], authenticationSkips: 0, aggregationExitCode: 0, validationErrors: [], coverageGaps: [], state: 'passed' };
  const ref = { observationId: 'o1', batchId: 'b1', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', frameId: 'main', metric: 'LCP' };
  const page = { schemaVersion: 2, pageId: 'p1', browsers: {}, metrics: { LCP: 100 }, diagnostics: { schemaVersion: 1, batchId: 'b1', batchQuality: 'passed', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', measuredAt: '2026-01-01T00:00:00Z', sampleCount: 1, findings: [{ id: 'f1', rank: 1, status: 'actionable', metric: 'LCP', culprit: 'hero.css', confidence: 'high', evidence: [ref] }], coverageGaps: [], missingDataReasons: [], analysisExclusions: [] } };
  fs.writeFileSync(path.join(d, 'run-manifest.json'), JSON.stringify(manifest)); fs.writeFileSync(path.join(d, 'index.json'), JSON.stringify({ schemaVersion: 2, batchId: 'b1', generatedAt: manifest.endedAt, pages: [{ id: 'p1' }], browsers: ['chromium'] })); fs.writeFileSync(path.join(d, 'pages', 'p1.json'), JSON.stringify(page)); fs.writeFileSync(path.join(d, 'history', 'p1.json'), JSON.stringify({ pageId: 'p1', points: [] })); fs.writeFileSync(path.join(d, 'preparation-report.json'), JSON.stringify({ batchId: 'b1', outcomes: [{ pageId: 'p1', status: 'attached', reasons: [] }] })); return d;
}

test('explicit prepared source reaches mocked uploader transport', async () => {
  const dir = fixture(); const calls: string[] = []; let snapshot: unknown;
  const transport: PublishTransport = { from(table) { return { async upsert(row) { calls.push(table); if (table === 'monitor_snapshots') snapshot = row; return { error: null }; } }; }, storage: { from() { return { async upload() { calls.push('asset'); return { error: null }; } }; } } };
  try { const result = await uploadPrepared(dir, transport); assert.equal(result.batchId, 'b1'); assert.deepEqual(calls, ['monitor_batches', 'monitor_snapshots']); assert.match(JSON.stringify(snapshot), /f1/); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('missing or failed preparation report blocks transport', async () => {
  const dir = fixture(); const calls: string[] = []; const transport: PublishTransport = { from() { return { async upsert() { calls.push('write'); return { error: null }; } }; }, storage: { from() { return { async upload() { calls.push('write'); return { error: null }; } }; } } };
  try { fs.rmSync(path.join(dir, 'preparation-report.json')); await assert.rejects(uploadPrepared(dir, transport)); assert.deepEqual(calls, []); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

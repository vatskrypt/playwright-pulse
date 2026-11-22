import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishBatch, type PublishTransport } from './publishBatch.ts';
import type { RunManifest } from '../../playwright-perf/src/batchIntegrity.ts';

function fixture(state: 'passed' | 'incomplete' = 'passed') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-publish-'));
  fs.mkdirSync(path.join(dir, 'pages'));
  fs.mkdirSync(path.join(dir, 'history'));
  const step = (category: 'probe' | 'elements' | 'performance' | 'accessibility') => ({ category,
    projects: ['chromium'], requiredProjects: ['chromium'],
    projectResults: { chromium: { expected: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0 } },
    expected: 1, discovered: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0, exitCode: 0, state: 'passed' as const });
  const manifest: RunManifest = { schemaVersion: 1, batchId: 'batch-fixture', startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', gitCommit: null,
    referenceProfile: { project: 'chromium', cpuRate: 4, network: null, cacheMode: 'cold' },
    steps: [step('probe'), step('elements'), step('performance'), step('accessibility')], missingResults: [], invalidResults: [],
    authenticationSkips: 0, aggregationExitCode: 0, validationErrors: [], coverageGaps: [], state };
  fs.writeFileSync(path.join(dir, 'run-manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ batchId: 'batch-fixture', schemaVersion: 2, generatedAt: manifest.endedAt, pages: [{ id: 'page-a' }] }));
  fs.writeFileSync(path.join(dir, 'pages', 'page-a.json'), JSON.stringify({ pageId: 'page-a' }));
  fs.writeFileSync(path.join(dir, 'history', 'page-a.json'), JSON.stringify({ pageId: 'page-a' }));
  return { dir, manifest };
}
function mock(failTable?: string) {
  const calls: string[] = [];
  const transport: PublishTransport = {
    from(table) { return { async upsert() { calls.push(table); return { error: table === failTable ? { message: 'fixture failure' } : null }; } }; },
    storage: { from(bucket) { return { async upload() { calls.push(bucket); return { error: null }; } }; } },
  };
  return { transport, calls };
}
test('invalid manifest produces zero transport writes', async () => {
  const { dir } = fixture('incomplete'); const { transport, calls } = mock();
  try { await assert.rejects(publishBatch(dir, transport)); assert.deepEqual(calls, []); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('valid manifest archives before replacing latest', async () => {
  const { dir } = fixture(); const { transport, calls } = mock();
  try { assert.equal((await publishBatch(dir, transport)).batchId, 'batch-fixture'); assert.deepEqual(calls, ['monitor_batches', 'monitor_snapshots']); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('archive failure never writes latest', async () => {
  const { dir } = fixture(); const { transport, calls } = mock('monitor_batches');
  try { await assert.rejects(publishBatch(dir, transport), /Batch archive failed/); assert.deepEqual(calls, ['monitor_batches']); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('missing page file produces zero transport writes', async () => {
  const { dir } = fixture(); const { transport, calls } = mock();
  try { fs.rmSync(path.join(dir, 'pages', 'page-a.json')); await assert.rejects(publishBatch(dir, transport)); assert.deepEqual(calls, []); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

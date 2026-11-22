import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promoteAcceptedHistory, getPreviousAcceptedHistory, type AcceptedHistoryEntry } from '../../src/acceptedHistory.ts';
import type { RunManifest } from '../../src/batchIntegrity.ts';

const manifest = (batchId: string): RunManifest => ({ schemaVersion: 1, batchId, startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', gitCommit: null, referenceProfile: { project: 'chromium', cpuRate: 4, network: null, cacheMode: 'cold' }, steps: ['probe', 'elements', 'performance', 'accessibility'].map((category) => ({ category: category as never, projects: ['chromium'], requiredProjects: ['chromium'], projectResults: { chromium: { expected: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0 } }, expected: 1, discovered: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0, exitCode: 0, state: 'passed' })), missingResults: [], invalidResults: [], authenticationSkips: 0, aggregationExitCode: 0, validationErrors: [], coverageGaps: [], state: 'passed' });
const entry = (batchId: string, pageId = 'vest-fire'): AcceptedHistoryEntry => ({ schemaVersion: 1, entryId: `${batchId}-${pageId}`, batchId, accepted: true, acceptedAt: '2026-01-01T00:02:00Z', pageId, mode: 'public', browser: 'chromium', profileFingerprint: 'fp', throttling: '{"applied":true}', cacheMode: 'cold', artifactPath: 'artifact.json', aggregateSchemaVersion: 1, metric: 'FCP', metricValue: 1000, unit: 'ms', observationScope: 'main', privacy: 'public' });

test('accepted histories are independent and compatible baseline retrieval is exact', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'accepted-history-')); const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'accepted-artifacts-')); fs.writeFileSync(path.join(artifacts, 'artifact.json'), '{}');
  try {
    promoteAcceptedHistory(entry('b1'), { root, manifest: manifest('b1'), artifactRoot: artifacts });
    promoteAcceptedHistory(entry('b2'), { root, manifest: manifest('b2'), artifactRoot: artifacts });
    const baseline = getPreviousAcceptedHistory(root, entry('b2'), 'b2');
    assert.equal(baseline?.batchId, 'b1');
    assert.equal(getPreviousAcceptedHistory(root, { ...entry('b2'), profileFingerprint: 'other' }, 'b2'), null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(artifacts, { recursive: true, force: true }); }
});

test('failed batches and conflicting duplicates fail without replacing history', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'accepted-history-')); const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'accepted-artifacts-')); fs.writeFileSync(path.join(artifacts, 'artifact.json'), '{}');
  try {
    promoteAcceptedHistory(entry('b1'), { root, manifest: manifest('b1'), artifactRoot: artifacts });
    assert.throws(() => promoteAcceptedHistory({ ...entry('b1'), acceptedAt: '2026-01-02T00:00:00Z' }, { root, manifest: manifest('b1'), artifactRoot: artifacts }));
    const failed = manifest('bad'); failed.state = 'failed'; assert.throws(() => promoteAcceptedHistory(entry('bad'), { root, manifest: failed, artifactRoot: artifacts }));
    assert.equal(getPreviousAcceptedHistory(root, entry('b1'), 'new')?.batchId, 'b1');
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(artifacts, { recursive: true, force: true }); }
});

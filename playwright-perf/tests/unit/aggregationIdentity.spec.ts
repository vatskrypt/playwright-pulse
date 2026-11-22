import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateRuns } from '../../src/analysis/aggregate.ts';
import type { RunResult } from '../../src/results.ts';

function run(overrides: Partial<RunResult> = {}): RunResult {
  return { pageId: 'p', pageName: 'P', url: 'https://example.test', browser: 'chromium', browserVersion: '1', batchId: 'b1', mode: 'public', profileFingerprint: 'fp', cacheMode: 'cold', runNumber: 1, runCount: 1, timestamp: new Date().toISOString(), throttling: { applied: true, profile: { cpuRate: 4, network: '3g' } }, settingsSnapshot: {} as RunResult['settingsSnapshot'], metrics: {}, ...overrides };
}

test('same complete identity and batch aggregate', () => assert.equal(aggregateRuns([run(), run({ runId: 'r2', runNumber: 2 })]).runCount, 2));
for (const [name, change] of Object.entries({
  page: { pageId: 'other' }, mode: { mode: 'auth' as const }, browser: { browser: 'firefox' }, profile: { profileFingerprint: 'other' },
  throttling: { throttling: { applied: true, profile: { cpuRate: 6, network: '3g' } } }, cache: { cacheMode: 'warm' as const }, batch: { batchId: 'b2' },
})) test(`rejects identity difference: ${name}`, () => assert.throws(() => aggregateRuns([run(), run({ runId: 'r2', ...change })])));

test('missing identity fails closed', () => assert.throws(() => aggregateRuns([run({ profileFingerprint: undefined })])));
test('duplicate run identity fails closed', () => assert.throws(() => aggregateRuns([run({ runId: 'same' }), run({ runId: 'same', runNumber: 2 })])));

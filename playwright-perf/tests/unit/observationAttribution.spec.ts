import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveObservation, type ObservationRecord } from '../../src/analysis/observationIndex.ts';

const base: ObservationRecord = {
  observationId: 'run-1:resources', batchId: 'batch-current', runId: 'run-1', pageId: 'vest-call',
  mode: 'public', browser: 'chromium', profileFingerprint: 'profile-a', throttlingProfile: '{"cpuRate":4}',
  cacheMode: 'cold', frameId: 'main', collector: 'resources', metric: 'resources',
};

test('observation resolution requires the selected batch and full execution identity', () => {
  assert.ok(resolveObservation([base], 'waterfall', { batchId: 'batch-current' }) === null);
  assert.ok(resolveObservation([base], 'resources', { batchId: 'batch-old' }) === null);
  assert.ok(resolveObservation([base], 'resources', { pageId: 'vest-folio' }) === null);
  assert.ok(resolveObservation([base], 'resources', { browser: 'firefox' }) === null);
  assert.equal(resolveObservation([base], 'resources', {
    batchId: 'batch-current', pageId: 'vest-call', mode: 'public', browser: 'chromium',
    profileFingerprint: 'profile-a', throttlingProfile: '{"cpuRate":4}', cacheMode: 'cold',
  })?.observationId, 'run-1:resources');
});

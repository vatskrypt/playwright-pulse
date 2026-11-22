import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProfileComparison } from './profileComparison';
import type { MonitorAcceptedReport } from '../types/monitor';

const item = (pageId: string, batchId: string, browser: 'chromium' | 'firefox', value: number | null): MonitorAcceptedReport => ({
  identity: { pageId, mode: 'public', browser, profileFingerprint: `${browser}-profile`, batchId, measuredAt: '2026-01-01T00:00:00Z', reportPath: `pages/${batchId}.json`, diagnostics: 'available' },
  report: { pageId, schemaVersion: 2, browsers: { [browser]: { browser, vitals: { fcp: { status: value === null ? 'unavailable' : 'measured', median: value, unit: 'ms' } } } } } as unknown as MonitorAcceptedReport['report'],
});

test('compares same-page accepted reports without changing their identities', () => {
  const result = buildProfileComparison('vest-fire', [item('vest-fire', 'a', 'chromium', 100), item('vest-fire', 'b', 'firefox', 200)], 'a', 'b');
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].identity.batchId, 'a');
  assert.equal(result.entries[1].identity.batchId, 'b');
  assert.equal(result.entries[0].metrics.fcp.difference, 100);
});

test('rejects cross-page comparison and preserves unavailable metrics', () => {
  assert.equal(buildProfileComparison('vest-fire', [item('vest-call', 'a', 'chromium', 100), item('vest-call', 'b', 'firefox', 200)]).entries.length, 0);
  const result = buildProfileComparison('vest-fire', [item('vest-fire', 'a', 'chromium', null), item('vest-fire', 'b', 'firefox', 200)]);
  assert.equal(result.entries[0].metrics.fcp.status, 'unavailable');
  assert.equal(result.entries[0].metrics.fcp.difference, null);
});

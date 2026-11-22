import test from 'node:test';
import assert from 'node:assert/strict';
import { compareAcceptedBaseline, selectPreviousAcceptedBaseline, type BaselineIdentity, type FixBaselineEntry } from '../../src/analysis/verify.ts';

const identity: BaselineIdentity = { fixId: 'fcp-fix', pageId: 'vest-call', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', throttling: '{"applied":true}', cacheMode: 'cold', metric: 'FCP', unit: 'ms' };
const entry = (overrides: Partial<FixBaselineEntry> = {}): FixBaselineEntry => ({ fixId: 'fcp-fix', culpritLabel: 'hero', metric: 'FCP', metricValueMs: 1000, timestamp: '2026-01-01T00:00:00Z', batchId: 'old', accepted: true, mode: 'public', browser: 'chromium', profileFingerprint: 'fp', throttling: { applied: true }, cacheMode: 'cold', unit: 'ms', ...overrides });

test('selects the previous accepted baseline with exact identity', () => {
  const selected = selectPreviousAcceptedBaseline([entry({ batchId: 'wrong-browser', browser: 'firefox', timestamp: '2026-02-01T00:00:00Z' }), entry()], identity, 'current');
  assert.equal(selected?.batchId, 'old');
});

test('classifies compatible regression and improvement', () => {
  const baseline = entry();
  assert.equal(compareAcceptedBaseline({ batchId: 'current', median: 1100, sampleCount: 3, confidence: 'moderate' }, baseline, identity).classification, 'regression');
  assert.equal(compareAcceptedBaseline({ batchId: 'current', median: 900, sampleCount: 3, confidence: 'moderate' }, baseline, identity).classification, 'improvement');
});

test('fails closed for missing baseline or insufficient evidence', () => {
  assert.equal(compareAcceptedBaseline({ batchId: 'current', median: 1000, sampleCount: 3, confidence: 'moderate' }, null, identity).classification, 'no-compatible-baseline');
  assert.equal(compareAcceptedBaseline({ batchId: 'current', median: 1000, sampleCount: 1, confidence: 'insufficient-data' }, entry(), identity).classification, 'insufficient-evidence');
});

test('legacy records without acceptance identity do not qualify', () => {
  assert.equal(selectPreviousAcceptedBaseline([entry({ accepted: undefined, profileFingerprint: undefined })], identity, 'current'), null);
});

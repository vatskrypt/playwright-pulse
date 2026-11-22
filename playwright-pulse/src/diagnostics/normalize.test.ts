import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDiagnostics } from './normalize';

test('normalizes backend findings and preserves ranking, evidence, and savings method', () => {
  const page = normalizeDiagnostics({ pageId: 'vest-call', pageName: 'VestCall', mode: 'auth', browser: 'chromium', profileFingerprint: 'p1', batchId: 'b1', generatedAt: new Date().toISOString(), metrics: { lcp: { median: 2800, status: 'measured' }, inp: { status: 'unavailable', reason: 'No Event Timing' } }, topFive: [{ id: 'f1', title: 'Slow request', metric: 'LCP', culprit: { label: 'app.js' }, status: 'actionable', attribution: { confidence: 'high' }, evidenceRef: 'run=r1', savings: { ms: 120, method: 'estimate' } }] });
  assert.equal(page.variant, 'auth'); assert.equal(page.metrics.LCP.value, 2800); assert.equal(page.metrics.INP.availability, 'unavailable'); assert.equal(page.findings[0].rank, 1); assert.equal(page.findings[0].savings.method, 'estimate');
});

test('does not substitute missing metrics or unsupported legacy savings', () => {
  const page = normalizeDiagnostics({ pageId: 'p', mode: 'public', browser: 'firefox', metrics: { lcp: null }, findings: [{ id: 'legacy', savings: { ms: 60, method: 'legacy' } }] });
  assert.equal(page.variant, 'public'); assert.equal(page.metrics.LCP.value, null); assert.equal(page.metrics.LCP.availability, 'not_measured'); assert.equal(page.findings[0].savings.value, null); assert.equal(page.findings[0].savings.method, 'not-quantified');
});

test('keeps profile identity and marks stale data', () => {
  const page = normalizeDiagnostics({ pageId: 'p', browser: 'webkit', profileFingerprint: 'fp', generatedAt: '2020-01-01T00:00:00Z' });
  assert.equal(page.profileFingerprint, 'fp'); assert.equal(page.freshness, 'stale');
});

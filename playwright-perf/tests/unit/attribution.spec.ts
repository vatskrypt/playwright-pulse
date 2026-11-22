import { test, expect } from '@playwright/test';
import { confidenceForEvidence, dedupeEvidence, evidenceKey, unavailableAttribution } from '../../src/analysis/attribution.ts';

const base = { batchId: 'b1', runId: 'r1', pageId: 'vest-call', mode: 'public', browser: 'chromium', profileFingerprint: 'p1', frameId: 'main', collector: 'web-vitals', metric: 'LCP' };

test('evidence identity is stable and deduplicates repeated observations', () => {
  expect(evidenceKey(base)).toContain('b1|r1|vest-call');
  expect(dedupeEvidence([base, { ...base }, { ...base, runId: 'r2' }])).toHaveLength(2);
});

test('confidence reflects direct, repeated, frame-supported evidence', () => {
  expect(confidenceForEvidence({ sampleCount: 5, occurrenceCount: 3, directlyObserved: true, frameSupported: true })).toBe('high');
  expect(confidenceForEvidence({ sampleCount: 1, occurrenceCount: 1, directlyObserved: true, frameSupported: true })).toBe('medium');
  expect(confidenceForEvidence({ sampleCount: 5, occurrenceCount: 5, directlyObserved: false, frameSupported: true })).toBe('low');
});

test('unsupported attribution remains explicit and contains no invented culprit', () => {
  expect(unavailableAttribution('child-frame script source unavailable')).toEqual({ status: 'unavailable', reason: 'child-frame script source unavailable', evidence: null });
});

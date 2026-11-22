import { test, expect } from '@playwright/test';
import { compareSavings } from '../../src/savings.ts';

const base = { findingId: 'f1', experimentId: 'e1', metric: 'LCP', unit: 'ms' as const, evidenceRefs: ['run:r1'], method: 'estimate' as const };

test('calculates metric-specific savings and uncertainty', () => {
  const result = compareSavings({ ...base, baseline: [1000, 1100, 1200], intervention: [800, 900, 1000] });
  expect(result.baselineMedian).toBe(1100);
  expect(result.interventionMedian).toBe(900);
  expect(result.difference).toBe(200);
  expect(result.status).toBe('simulated');
  expect(result.sampleCount).toEqual({ baseline: 3, intervention: 3 });
});

test('preserves regressions instead of clamping them to zero', () => {
  const result = compareSavings({ ...base, baseline: [900, 900, 900], intervention: [1000, 1000, 1000] });
  expect(result.difference).toBe(-100);
  expect(result.status).toBe('regression');
});

test('marks missing evidence and insufficient samples unquantified', () => {
  expect(compareSavings({ ...base, evidenceRefs: [], baseline: [1, 2, 3], intervention: [1, 2, 3] }).status).toBe('not-quantifiable');
  expect(compareSavings({ ...base, baseline: [1], intervention: [1] }).status).toBe('inconclusive');
});

test('does not combine unrelated metrics', () => {
  const lcp = compareSavings({ ...base, baseline: [1000, 1000, 1000], intervention: [900, 900, 900] });
  const cls = compareSavings({ ...base, metric: 'CLS', unit: 'score', baseline: [0.2, 0.2, 0.2], intervention: [0.1, 0.1, 0.1] });
  expect(lcp.unit).toBe('ms');
  expect(cls.unit).toBe('score');
  expect(lcp.difference).not.toBe(cls.difference);
});

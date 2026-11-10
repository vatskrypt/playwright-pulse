/**
 * @file tests/stats.spec.ts
 * Unit tests for statistical calculations and confidence thresholds in src/stats.ts.
 */

import { test, expect } from '@playwright/test';
import { min, max, mean, median, percentile } from '../src/stats.ts';

test.describe('Statistical utilities (src/stats.ts)', () => {
  test('handles empty or all-null arrays gracefully', () => {
    expect(min([])).toEqual({ value: null, n: 0 });
    expect(max([])).toEqual({ value: null, n: 0 });
    expect(mean([])).toEqual({ value: null, n: 0 });
    expect(median([])).toEqual({ value: null, n: 0 });
    expect(percentile([], 95)).toEqual({ value: null, n: 0, percentile: 95, confidence: 'low' });

    const nullArray = [null, undefined, NaN];
    expect(min(nullArray)).toEqual({ value: null, n: 0 });
    expect(max(nullArray)).toEqual({ value: null, n: 0 });
    expect(mean(nullArray)).toEqual({ value: null, n: 0 });
    expect(median(nullArray)).toEqual({ value: null, n: 0 });
  });

  test('calculates min, max, mean, median correctly with odd sample size', () => {
    const samples = [10, 5, 20, 15, 30]; // sorted: [5, 10, 15, 20, 30]
    expect(min(samples)).toEqual({ value: 5, n: 5 });
    expect(max(samples)).toEqual({ value: 30, n: 5 });
    expect(mean(samples)).toEqual({ value: 16, n: 5 });
    expect(median(samples)).toEqual({ value: 15, n: 5 });
  });

  test('calculates median correctly with even sample size', () => {
    const samples = [10, 20, 30, 40]; // sorted: [10, 20, 30, 40], mid: (20 + 30) / 2 = 25
    expect(median(samples)).toEqual({ value: 25, n: 4 });
  });

  test('calculates percentiles and flags low confidence for small sample sizes', () => {
    // n = 10 (< 20): P95 should be flagged as 'low' confidence
    const smallSample = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const p95Small = percentile(smallSample, 95);
    expect(p95Small.n).toBe(10);
    expect(p95Small.confidence).toBe('low');

    // n = 25 (>= 20, < 100): P95 is 'high' confidence, but P99 is 'low' confidence
    const midSample = Array.from({ length: 25 }, (_, i) => i + 1);
    const p95Mid = percentile(midSample, 95);
    expect(p95Mid.n).toBe(25);
    expect(p95Mid.confidence).toBe('high');

    const p99Mid = percentile(midSample, 99);
    expect(p99Mid.n).toBe(25);
    expect(p99Mid.confidence).toBe('low');

    // n = 100 (>= 100): P99 is 'high' confidence
    const largeSample = Array.from({ length: 100 }, (_, i) => i + 1);
    const p99Large = percentile(largeSample, 99);
    expect(p99Large.n).toBe(100);
    expect(p99Large.confidence).toBe('high');
  });

  test('filters out null, undefined, and NaN values from calculations', () => {
    const mixed = [10, null, 20, undefined, 30, NaN];
    expect(min(mixed)).toEqual({ value: 10, n: 3 });
    expect(max(mixed)).toEqual({ value: 30, n: 3 });
    expect(mean(mixed)).toEqual({ value: 20, n: 3 });
    expect(median(mixed)).toEqual({ value: 20, n: 3 });
  });
});

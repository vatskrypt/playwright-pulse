import { test, expect } from '@playwright/test';
import { schedulePerformanceRuns, sampleClassification } from '../../src/performanceScheduling.ts';

test('interleaves pages deterministically and preserves repetition counts', () => {
  const pages = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const runs = schedulePerformanceRuns(pages, 3, 0);
  expect(runs.map(r => r.pageId)).toEqual(['a', 'b', 'c', 'b', 'c', 'a', 'c', 'a', 'b']);
  expect(runs.filter(r => r.pageId === 'a').map(r => r.runNumber)).toEqual([1, 2, 3]);
  expect(schedulePerformanceRuns(pages, 3, 0).map(r => r.pageId)).toEqual(runs.map(r => r.pageId));
});

test('classifies sample sizes honestly', () => {
  expect(sampleClassification(0)).toBe('not-measured');
  expect(sampleClassification(1)).toBe('preliminary');
  expect(sampleClassification(5)).toBe('limited-sample');
  expect(sampleClassification(10)).toBe('larger-sample');
});

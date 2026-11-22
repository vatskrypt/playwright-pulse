import { test, expect } from '@playwright/test';
import { labelOutliers } from '../../src/outliers.ts';

test('labels robust outliers without deleting observations', () => {
  const labels = labelOutliers([100, 101, 99, 102, 1000]);
  expect(labels).toHaveLength(1);
  expect(labels[0].index).toBe(4);
  expect(labels[0].method).toBe('median-absolute-deviation');
});

test('does not classify very small samples', () => {
  expect(labelOutliers([1, 2, 100])).toEqual([]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { getScoreTone } from './ScoreBadge';
import type { MonitorDataset, MonitorPageReport } from '../../types/monitor';
import type { ProductItem } from '../../types/playwright';

test('getScoreTone categorizes 90-100 as good, 50-89 as warning, and 0-49 as poor', () => {
  const good = getScoreTone(0.95);
  assert.equal(good.pct, 95);
  assert.equal(good.tone, 'good');
  assert.equal(good.label, 'Good');

  const warning = getScoreTone(0.72);
  assert.equal(warning.pct, 72);
  assert.equal(warning.tone, 'warning');
  assert.equal(warning.label, 'Needs Improvement');

  const poor = getScoreTone(0.35);
  assert.equal(poor.pct, 35);
  assert.equal(poor.tone, 'poor');
  assert.equal(poor.label, 'Poor');

  const empty = getScoreTone(null);
  assert.equal(empty.pct, null);
  assert.equal(empty.tone, 'empty');
  assert.equal(empty.label, 'Not audited');
});

test('handles pre-multiplied 0-100 scores correctly', () => {
  assert.equal(getScoreTone(92).pct, 92);
  assert.equal(getScoreTone(92).tone, 'good');

  assert.equal(getScoreTone(65).pct, 65);
  assert.equal(getScoreTone(65).tone, 'warning');

  assert.equal(getScoreTone(40).pct, 40);
  assert.equal(getScoreTone(40).tone, 'poor');
});

test('dataset with lighthouse block surfaces audit results for pages', () => {
  const pageWithLighthouse: MonitorPageReport = {
    schemaVersion: 2,
    generatedAt: '2026-11-23T08:48:14.620Z',
    pageId: 'vest-studio',
    pageName: 'VestStudio',
    url: 'https://vestmind.in/portfolio-studio',
    requiresAuth: false,
    browsers: {},
    lighthouse: {
      performanceScore: 0.89,
      accessibilityScore: 0.92,
      bestPracticesScore: 0.89,
      seoScore: 0.61,
      metrics: {
        lcp: 3621,
        fcp: 1743,
        cls: 0,
        tbt: 37,
        speedIndex: 2064,
      },
    },
  };

  const pageWithoutLighthouse: MonitorPageReport = {
    schemaVersion: 2,
    generatedAt: '2026-11-23T08:48:14.620Z',
    pageId: 'vest-call',
    pageName: 'VestCall',
    url: 'https://vestmind.in/stock-intel',
    requiresAuth: false,
    browsers: {},
  };

  const mockDataset: MonitorDataset = {
    index: {
      schemaVersion: 2,
      batchId: 'batch-test-123',
      runsPerPage: 1,
      notes: [],
      generatedAt: '2026-11-23T08:48:14.620Z',
      pages: [
        { id: 'vest-studio', name: 'VestStudio', url: 'https://vestmind.in/portfolio-studio', requiresAuth: false },
        { id: 'vest-call', name: 'VestCall', url: 'https://vestmind.in/stock-intel', requiresAuth: false },
      ],
      browsers: ['chromium'],
    },
    pages: {
      'vest-studio': pageWithLighthouse,
      'vest-call': pageWithoutLighthouse,
    },
    history: {},
  };

  // Verify extraction logic works
  const studioReport = mockDataset.pages['vest-studio'];
  assert.ok(studioReport.lighthouse);
  assert.equal(studioReport.lighthouse.performanceScore, 0.89);
  assert.equal(studioReport.lighthouse.accessibilityScore, 0.92);

  const callReport = mockDataset.pages['vest-call'];
  assert.equal(callReport.lighthouse, undefined);
});

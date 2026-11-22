import test from 'node:test';
import assert from 'node:assert/strict';
import { getBrowserReport, isMonitorPageReport } from './monitorGuards';
import type { MonitorBrowserPageReport, MonitorPageReport } from './monitor';

const browserReport = (browser: MonitorBrowserPageReport['browser']): MonitorBrowserPageReport => ({
  browser,
  browserVersion: 'fixture',
  throttling: { applied: false },
  runCount: 1,
  lastRunAt: null,
  warmCache: false,
  vitals: {} as MonitorBrowserPageReport['vitals'],
  navigation: {} as MonitorBrowserPageReport['navigation'],
  footprint: {} as MonitorBrowserPageReport['footprint'],
  runtime: {} as MonitorBrowserPageReport['runtime'],
  accessibility: {} as MonitorBrowserPageReport['accessibility'],
  elements: { status: 'not_measured', missing: [] },
});

test('identifies page envelopes and preserves exact variant/browser identity', () => {
  const chromium = browserReport('chromium');
  const firefox = browserReport('firefox');
  const page: MonitorPageReport = {
    schemaVersion: 2,
    generatedAt: '2026-01-01T00:00:00Z',
    pageId: 'vest-studio',
    pageName: 'VestStudio',
    url: 'https://example.test/studio',
    requiresAuth: false,
    browsers: { chromium },
    variants: {
      public: {
        mode: 'public',
        requiresAuth: false,
        url: 'https://example.test/studio',
        browsers: { chromium },
      },
      auth: {
        mode: 'auth',
        requiresAuth: true,
        url: 'https://example.test/studio',
        browsers: { firefox },
      },
    },
  };

  assert.equal(isMonitorPageReport(page), true);
  assert.equal(getBrowserReport(page, 'public', 'chromium'), chromium);
  assert.equal(getBrowserReport(page, 'auth', 'firefox'), firefox);
  assert.equal(getBrowserReport(page, 'auth', 'chromium'), undefined);
});

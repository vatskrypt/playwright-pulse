/**
 * @file tests/aggregator.spec.ts
 * Verification spec for Phase 7: Aggregator, Fallback Logic, and Reporting.
 */

import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { runAggregation } from '../scripts/aggregate.ts';
import { generateReports } from '../scripts/renderReport.ts';
import os from 'node:os';

test.describe('Phase 7: Aggregator and Reporting Engine', () => {
  let fixtureRoot: string;
  let previousCwd: string;
  let previousResultsRoot: string | undefined;
  let previousDashboardRoot: string | undefined;
  let previousBatchId: string | undefined;
  let previousMode: string | undefined;

  test.beforeAll(() => {
    previousCwd = process.cwd();
    previousResultsRoot = process.env.PULSE_RESULTS_ROOT;
    previousDashboardRoot = process.env.PULSE_DASHBOARD_OUTPUT_DIR;
    previousBatchId = process.env.PULSE_BATCH_ID;
    previousMode = process.env.MODE;
    fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-aggregator-fixture-'));
    const pages = [
      ['vest-home', 'VestMind Home', 'public'],
      ['vest-call', 'VestCall', 'public'],
      ['vest-folio', 'VestFolio', 'public'],
      ['vest-fire', 'VestFire', 'public'],
      ['vest-studio', 'VestStudio', 'auth'],
    ] as const;
    for (const [pageId, pageName, mode] of pages) {
      const dir = path.join(fixtureRoot, 'results', mode, pageId, 'chromium');
      fs.mkdirSync(dir, { recursive: true });
      const run = {
        schemaVersion: 2, batchId: 'synthetic-aggregator-batch', runId: `run-${pageId}`,
        pageId, pageName, url: `https://fixture.test/${pageId}`, mode, browser: 'chromium', browserVersion: 'test',
        profileFingerprint: `fixture-${pageId}`, cacheMode: 'cold', runNumber: 1, runCount: 1,
        timestamp: '2026-01-01T00:00:00.000Z', throttling: { applied: true, profile: { cpuRate: 4, network: 'fixture' } },
        settingsSnapshot: {}, metrics: { navigationTiming: { totalNavigationTimeMs: { value: 100, unit: 'ms', status: 'measured' }, segments: Object.fromEntries(['prefetchQueue', 'redirect', 'dns', 'tcpConnect', 'tls', 'serverWait', 'contentDownload', 'domProcessing', 'loadEvent'].map((key) => [key, { duration: { value: 1, unit: 'ms', status: 'measured' }, percentage: { value: 1, unit: '%', status: 'measured' } }])), milestones: { ttfb: { duration: { value: 1, unit: 'ms', status: 'measured' } }, domInteractive: { duration: { value: 1, unit: 'ms', status: 'measured' } }, domContentLoaded: { duration: { value: 1, unit: 'ms', status: 'measured' } }, firstPaint: { duration: { value: 1, unit: 'ms', status: 'measured' } }, layoutAndPaint: { duration: { value: 1, unit: 'ms', status: 'measured' } }, cdpLayoutDurationMs: { value: 1, unit: 'ms', status: 'measured' } } }, webVitals: {} },
      };
      fs.writeFileSync(path.join(dir, '2026-01-01T00-00-00.000Z.json'), JSON.stringify(run));
    }
    process.env.PULSE_RESULTS_ROOT = fixtureRoot;
    process.env.PULSE_DASHBOARD_OUTPUT_DIR = path.join(fixtureRoot, 'dashboard');
    delete process.env.PULSE_BATCH_ID;
    delete process.env.MODE;
    process.chdir(fixtureRoot);
  });

  test.afterAll(() => {
    process.chdir(previousCwd);
    if (previousResultsRoot === undefined) delete process.env.PULSE_RESULTS_ROOT; else process.env.PULSE_RESULTS_ROOT = previousResultsRoot;
    if (previousDashboardRoot === undefined) delete process.env.PULSE_DASHBOARD_OUTPUT_DIR; else process.env.PULSE_DASHBOARD_OUTPUT_DIR = previousDashboardRoot;
    if (previousBatchId === undefined) delete process.env.PULSE_BATCH_ID; else process.env.PULSE_BATCH_ID = previousBatchId;
    if (previousMode === undefined) delete process.env.MODE; else process.env.MODE = previousMode;
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  });

  test('executes aggregation and produces reports/aggregated.json with strict schema', async () => {
    const report = await runAggregation();

    expect(report).toBeDefined();
    expect(typeof report.generatedAt).toBe('string');
    expect(report.capabilities).toBeDefined();
    expect(Array.isArray(report.pages)).toBe(true);
    expect(report.pages.length).toBeGreaterThanOrEqual(5);

    const aggregatedJsonPath = path.resolve(process.cwd(), 'reports', 'aggregated.json');
    expect(fs.existsSync(aggregatedJsonPath)).toBe(true);
  });

  test('enforces AGENTS.md Rule 3 fallback behavior strictly', async () => {
    const report = await runAggregation();

    for (const page of report.pages) {
      const chromium = page.browsers.chromium;
      const firefox = page.browsers.firefox;

      // 1. Rule 3: Fallback ONLY for status === 'unavailable'
      if (firefox) {
        for (const [metricKey, metric] of Object.entries(firefox.metrics)) {
          if (metric.status === 'unavailable') {
            if (chromium && chromium.metrics[metricKey]?.status === 'measured') {
              expect(metric.fallback).toBeDefined();
              expect(metric.fallback?.marker).toContain('†chromium');
              expect(metric.fallback?.value).toBe(chromium.metrics[metricKey].median);

              // Fallback value must NEVER be mixed into the browser's own min/max stats
              expect(metric.min).toBeNull();
              expect(metric.max).toBeNull();

              // Fallback value must NEVER be mixed into previous-batch deltas
              expect(metric.previousBatch.delta).toBeNull();
            }
          } else if (metric.status === 'not_measured') {
            // Rule: "not_measured" values are NEVER filled by fallback
            expect(metric.fallback).toBeUndefined();
          }
        }
      }

      // 2. Cross-browser table delta check: deltas use ONLY genuinely measured values
      for (const row of page.crossBrowserTable) {
        const ffCell = row.comparisons.firefox;
        if (ffCell && ffCell.status === 'unavailable') {
          expect(ffCell.deltaVsChromium).toBeNull();
          expect(ffCell.deltaPercentVsChromium).toBeNull();
          expect(ffCell.directionVsChromium).toBe('n/a');
        }
      }
    }
  });

  test('selected current batch excludes older page results', async () => {
    const oldDir = path.join(fixtureRoot, 'results', 'public', 'vest-call', 'chromium');
    fs.mkdirSync(oldDir, { recursive: true });
    fs.writeFileSync(path.join(oldDir, '2025-01-01T00-00-00.000Z.json'), JSON.stringify({
      schemaVersion: 2, batchId: 'older-batch', runId: 'old-call', pageId: 'vest-call', pageName: 'VestCall',
      url: 'https://fixture.test/vest-call', mode: 'public', browser: 'chromium', browserVersion: 'test',
      profileFingerprint: 'old-profile', cacheMode: 'cold', runNumber: 1, runCount: 1,
      timestamp: '2025-01-01T00:00:00.000Z', throttling: { applied: true, profile: { cpuRate: 4, network: 'fixture' } },
      settingsSnapshot: {}, metrics: { navigationTiming: { totalNavigationTimeMs: { value: 999, unit: 'ms', status: 'measured' }, segments: Object.fromEntries(['prefetchQueue', 'redirect', 'dns', 'tcpConnect', 'tls', 'serverWait', 'contentDownload', 'domProcessing', 'loadEvent'].map((key) => [key, { duration: { value: 1, unit: 'ms', status: 'measured' }, percentage: { value: 1, unit: '%', status: 'measured' } }])), milestones: { ttfb: { duration: { value: 1, unit: 'ms', status: 'measured' } }, domInteractive: { duration: { value: 1, unit: 'ms', status: 'measured' } }, domContentLoaded: { duration: { value: 1, unit: 'ms', status: 'measured' } }, firstPaint: { duration: { value: 1, unit: 'ms', status: 'measured' } }, layoutAndPaint: { duration: { value: 1, unit: 'ms', status: 'measured' } }, cdpLayoutDurationMs: { value: 1, unit: 'ms', status: 'measured' } } }, webVitals: {} },
    }));
    const prior = process.env.PULSE_BATCH_ID;
    process.env.PULSE_BATCH_ID = 'synthetic-aggregator-batch';
    try {
      const report = await runAggregation();
      expect(report.pages.map((page) => page.pageId)).not.toContain('vest-call');
      expect(report.pages.map((page) => page.pageId)).toContain('vest-fire');
    } finally {
      if (prior === undefined) delete process.env.PULSE_BATCH_ID; else process.env.PULSE_BATCH_ID = prior;
    }
  });

  test('renders summary.md and summary.html containing legend, capabilities, and tables', async () => {
    const { mdPath, htmlPath } = generateReports();

    expect(fs.existsSync(mdPath)).toBe(true);
    expect(fs.existsSync(htmlPath)).toBe(true);

    const mdContent = fs.readFileSync(mdPath, 'utf-8');
    const htmlContent = fs.readFileSync(htmlPath, 'utf-8');

    // 1. Markdown content assertions
    expect(mdContent).toContain('# Playwright Web Performance & Accessibility Suite');
    expect(mdContent).toContain('†chromium');
    expect(mdContent).toContain('Runtime Browser Capabilities Matrix');
    expect(mdContent).toContain('Cross-Browser Comparison vs Chromium Reference');
    expect(mdContent).toContain('VestStudio');
    expect(mdContent).toContain('VestFire');

    // 2. HTML content assertions
    expect(htmlContent).toContain('<!DOCTYPE html>');
    expect(htmlContent).toContain('Playwright Web Performance');
    expect(htmlContent).toContain('†chromium');
    expect(htmlContent).toContain('table');
  });
});

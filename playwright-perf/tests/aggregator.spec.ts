/**
 * @file tests/aggregator.spec.ts
 * Verification spec for Phase 7: Aggregator, Fallback Logic, and Reporting.
 */

import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { runAggregation } from '../scripts/aggregate.ts';
import { generateReports } from '../scripts/renderReport.ts';

test.describe('Phase 7: Aggregator and Reporting Engine', () => {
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

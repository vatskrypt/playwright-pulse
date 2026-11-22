/**
 * @file tests/replay.spec.ts
 * Savings-by-replay project: tests fix variants via page.route() against a session baseline
 * using the same CDP throttling as the reference 'chromium' project.
 */
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { getActivePages, getSettings } from '../src/config.ts';
import { emulateNetworkConditions, setCPUThrottlingRate } from '../src/cdp.ts';
import { percentile, summarizeNumbers } from '../src/analysis/aggregate.ts';
import type { FixesReport, ReplayResult } from '../src/analysis/buildFixes.ts';
import { assertProductionExecutionAllowed } from '../src/productionGuard.ts';

const settings = getSettings();
const activePages = getActivePages();
const REPLAY_RUNS = process.env.REPLAY_RUNS ? parseInt(process.env.REPLAY_RUNS, 10) : 7;

async function measureVariant(
  browser: import('@playwright/test').Browser,
  url: string,
  setupRoute?: (page: import('@playwright/test').Page) => Promise<void>
): Promise<{ fcp: number | null; ttfb: number | null }> {
  assertProductionExecutionAllowed(url);
  const context = await browser.newContext({ viewport: settings.viewport, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await emulateNetworkConditions(context, page, 'chromium', settings.throttling?.network);
  await setCPUThrottlingRate(context, page, 'chromium', settings.throttling?.cpuThrottlingRate || 4);

  if (setupRoute) await setupRoute(page);

  const res = await page.goto(url, { waitUntil: 'load', timeout: settings.timeouts.navigationMs || 30000 });
  if (!res || res.status() >= 400) {
    await context.close();
    return { fcp: null, ttfb: null };
  }

  const timings = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const fcpEntry = performance.getEntriesByName('first-contentful-paint')[0];
    return {
      ttfb: nav ? Math.round(nav.responseStart) : null,
      fcp: fcpEntry ? Math.round(fcpEntry.startTime) : null,
    };
  });

  await context.close();
  return timings;
}

for (const pageConfig of activePages) {
  test.describe(`[${pageConfig.id}] Savings Replay`, () => {
    test('measure replay variants against baseline', async ({ browser }) => {
      const fixesPath = path.resolve(process.cwd(), 'results', pageConfig.id, 'chromium', 'fixes.json');
      if (!fs.existsSync(fixesPath)) {
        test.skip(true, `No fixes.json found for ${pageConfig.id}; run performance + analyze first.`);
        return;
      }

      const fixesReport = JSON.parse(fs.readFileSync(fixesPath, 'utf-8')) as FixesReport;
      if (fixesReport.topFive.length === 0) {
        test.skip(true, `No top fixes to replay for ${pageConfig.id}.`);
        return;
      }

      // Measure session baseline
      const baseFcps: number[] = [];
      const baseTtfbs: number[] = [];
      for (let i = 0; i < REPLAY_RUNS; i += 1) {
        const m = await measureVariant(browser, pageConfig.url);
        if (m.fcp !== null) baseFcps.push(m.fcp);
        if (m.ttfb !== null) baseTtfbs.push(m.ttfb);
      }

      const baseFcpMed = summarizeNumbers(baseFcps).median;
      const baseTtfbMed = summarizeNumbers(baseTtfbs).median;
      const replayResults: ReplayResult[] = [];

      for (const fix of fixesReport.topFive) {
        if (fix.category === 'render-blocking' && fix.culprit.url && baseFcpMed !== null) {
          const varFcps: number[] = [];
          for (let i = 0; i < REPLAY_RUNS; i += 1) {
            const m = await measureVariant(browser, pageConfig.url, async (page) => {
              await page.route(pageConfig.url, async (route) => {
                const resp = await route.fetch();
                const html = await resp.text();
                const rewritten = html.replace(
                  new RegExp(`<link([^>]*href=["'][^"']*${fix.culprit.url!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^"']*["'][^>]*)>`, 'gi'),
                  '<link$1 media="print" onload="this.media=\'all\'">'
                );
                await route.fulfill({ response: resp, body: rewritten });
              });
            });
            if (m.fcp !== null) varFcps.push(m.fcp);
          }

          const varMed = summarizeNumbers(varFcps).median;
          if (varMed !== null) {
            const diffs = baseFcps.slice(0, varFcps.length).map((b, idx) => b - varFcps[idx]).sort((a, b) => a - b);
            const lowMs = Math.round(percentile(diffs, 25) ?? 0);
            const highMs = Math.round(percentile(diffs, 75) ?? 0);
            const savingMs = Math.min(Math.max(0, Math.round(baseFcpMed - varMed)), Math.round(baseFcpMed));
            replayResults.push({
              fixKey: fix.id,
              metric: 'FCP',
              baselineMedianMs: Math.round(baseFcpMed),
              variantMedianMs: Math.round(varMed),
              savingMs,
              lowMs,
              highMs,
              runs: varFcps.length,
              confidence: lowMs <= 0 ? 'low' : varFcps.length >= 7 ? 'high' : 'medium',
            });
          }
        } else if (fix.category === 'server' && baseTtfbMed !== null) {
          // Zero server delay: serve cached HTML immediately
          const ctx = await browser.newContext({ viewport: settings.viewport, ignoreHTTPSErrors: true });
          const p = await ctx.newPage();
          assertProductionExecutionAllowed(pageConfig.url);
          const resp = await p.goto(pageConfig.url, { waitUntil: 'domcontentloaded' });
          const cachedBody = resp ? await resp.text() : '';
          await ctx.close();

          if (cachedBody) {
            const varTtfbs: number[] = [];
            for (let i = 0; i < REPLAY_RUNS; i += 1) {
              const m = await measureVariant(browser, pageConfig.url, async (page) => {
                await page.route(pageConfig.url, async (route) => {
                  await route.fulfill({ status: 200, contentType: 'text/html', body: cachedBody });
                });
              });
              if (m.ttfb !== null) varTtfbs.push(m.ttfb);
            }
            const varMed = summarizeNumbers(varTtfbs).median;
            if (varMed !== null) {
              const diffs = baseTtfbs.slice(0, varTtfbs.length).map((b, idx) => b - varTtfbs[idx]).sort((a, b) => a - b);
              const lowMs = Math.round(percentile(diffs, 25) ?? 0);
              const highMs = Math.round(percentile(diffs, 75) ?? 0);
              const savingMs = Math.min(Math.max(0, Math.round(baseTtfbMed - varMed)), Math.round(baseTtfbMed));
              replayResults.push({
                fixKey: fix.id,
                metric: 'TTFB',
                baselineMedianMs: Math.round(baseTtfbMed),
                variantMedianMs: Math.round(varMed),
                savingMs,
                lowMs,
                highMs,
                runs: varTtfbs.length,
                confidence: lowMs <= 0 ? 'low' : varTtfbs.length >= 7 ? 'high' : 'medium',
              });
            }
          }
        }
      }

      const replayDir = path.resolve(process.cwd(), 'results', pageConfig.id, 'replay');
      fs.mkdirSync(replayDir, { recursive: true });
      const outPath = path.join(replayDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(outPath, JSON.stringify(replayResults, null, 2));
      expect(fs.existsSync(outPath)).toBe(true);
    });
  });
}

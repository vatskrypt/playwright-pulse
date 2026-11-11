/**
 * @file tests/performance.spec.ts
 * Performance benchmark specification for Navigation Timing, Core Web Vitals,
 * Network Resource Footprint, and Runtime/API Health.
 *
 * Runs N cold runs per page across projects (chromium, chromium-unthrottled, firefox, webkit).
 * Supports optional warm-cache mode via WARM_CACHE=1 (or WARM_CACHE=true), which primes the
 * browser context cache before measuring on a fresh tab in the same context, labels the run JSON
 * with warmCache: true / cacheMode: "warm", and keeps it excluded from cold-cache comparisons.
 *
 * Measurement order per run (AGENTS.md contract):
 * load -> wait idle -> read LCP -> run interactions -> read INP and CLS.
 * (LCP stops being observed at first user input).
 */

import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../src/fixtures.ts';
import { getSettings, getActivePages, checkAuthStatePreflight } from '../src/config.ts';
import { resultsDir } from '../src/modeStorage.ts';
import { emulateNetworkConditions, setCPUThrottlingRate } from '../src/cdp.ts';
import { collectNavigationTiming } from '../src/collectors/navigationTiming.ts';
import { injectWebVitals, readLCP, collectRemainingWebVitals } from '../src/collectors/webVitals.ts';
import { createNetworkCollector } from '../src/collectors/network.ts';
import { createRuntimeCollector } from '../src/collectors/runtime.ts';
import { runInteractions } from '../src/interactions.ts';
import { saveRunResult, type RunResult } from '../src/results.ts';
import { verifyPageMode } from '../src/authVerify.ts';

const settings = getSettings();
const activePages = getActivePages();
const TOTAL_RUNS = process.env.RUNS ? parseInt(process.env.RUNS, 10) : settings.runs || 5;
const IS_WARM_CACHE =
  process.env.WARM_CACHE === '1' || process.env.WARM_CACHE?.toLowerCase() === 'true';

for (const pageConfig of activePages) {
  const modeLabel = IS_WARM_CACHE ? 'WARM-CACHE' : 'cold load';
  test.describe(`[${pageConfig.id}] Performance Benchmark (${modeLabel})`, () => {
    // Generate tests for run 1 to N
    for (let runIndex = 1; runIndex <= TOTAL_RUNS; runIndex++) {
      test(`run #${runIndex} of ${TOTAL_RUNS} - ${modeLabel} navigation timing & web vitals`, async ({
        benchmarkContext,
        browserName,
      }, testInfo) => {
        const { context, page: initialPage, throttling } = benchmarkContext;
        const browserVersion = context.browser()?.version() || 'unknown';
        const timestamp = new Date().toISOString();

        // 1. Auth guard & preflight for protected pages
        let authJson: any = null;
        if (pageConfig.requiresAuth) {
          const preflight = checkAuthStatePreflight(pageConfig, testInfo.project.name);
          if (preflight.shouldSkip) {
            test.skip(
              true,
              preflight.skipReason ||
                `[${testInfo.project.name}] Skipped "${pageConfig.name}"`
            );
            return;
          }
          authJson = preflight.authStateJson;

          if (Array.isArray(authJson?.cookies) && authJson.cookies.length > 0) {
            await context.addCookies(authJson.cookies);
          }
        }

        const applyAuthLocalStorage = async (targetPage: typeof initialPage) => {
          if (Array.isArray(authJson?.origins)) {
            for (const origin of authJson.origins) {
              if (Array.isArray(origin.localStorage) && origin.localStorage.length > 0) {
                await targetPage.addInitScript((items) => {
                  for (const item of items) {
                    try {
                      window.localStorage.setItem(item.name, item.value);
                    } catch {
                      // Ignore origin restrictions before navigation
                    }
                  }
                }, origin.localStorage);
              }
            }
          }
        };

        let page = initialPage;

        // 2. Optional Warm-Cache Priming Step (when WARM_CACHE=1)
        // Loads the target URL once in the context to populate the browser's HTTP cache,
        // then opens a clean tab in the same context so all PerformanceObservers and collectors
        // start fresh against the warmed cache.
        if (IS_WARM_CACHE) {
          await applyAuthLocalStorage(initialPage);
          await initialPage.goto(pageConfig.url, {
            waitUntil: 'load',
            timeout: settings.timeouts.navigationMs || 30000,
          });
          await initialPage.waitForTimeout(500);
          await initialPage.close().catch(() => {});

          page = await context.newPage();
          if (testInfo.project.name === 'chromium') {
            await emulateNetworkConditions(
              context,
              page,
              browserName,
              settings.throttling?.network
            );
            await setCPUThrottlingRate(
              context,
              page,
              browserName,
              settings.throttling?.cpuThrottlingRate || 4
            );
          }
        }

        await applyAuthLocalStorage(page);

        // 3. Inject web-vitals bundle via addInitScript before navigation
        await injectWebVitals(page);

        // 4. Initialize and start Network and Runtime Collectors before navigation
        const slowThreshold = settings.slowRequestMs || (settings as any).slowRequestThresholdMs || 1000;
        const networkCollector = await createNetworkCollector(
          context,
          page,
          browserName,
          browserVersion,
          slowThreshold,
          {
            runNumber: runIndex,
            runCount: TOTAL_RUNS,
            timestamp,
          }
        );
        const runtimeCollector = await createRuntimeCollector(page);

        await Promise.all([networkCollector.start(), runtimeCollector.start()]);

        // 5. Navigate waiting strictly for 'load' event
        const navResponse = await page.goto(pageConfig.url, {
          waitUntil: 'load',
          timeout: settings.timeouts.navigationMs || 30000,
        });

        // 5b. Verify loaded page matches expected mode (public vs auth)
        const activeMode = pageConfig.mode || (pageConfig.requiresAuth ? 'auth' : 'public');
        const modeVerif = await verifyPageMode(page, context, activeMode);
        if (!modeVerif.verified) {
          test.info().annotations.push({
            type: 'auth-verification-failure',
            description: `[${browserName}] ${modeVerif.reason || 'Mode verification failed'}`,
          });
          if (modeVerif.status === 'auth_expired') {
            test.skip(true, `[${browserName}] Auth expired on "${pageConfig.name}". Session token rejected.`);
            return;
          }
        }

        // 6. Wait idle to allow initial paint / LCP candidates to settle
        await page.waitForTimeout(1000);

        // 7. Read LCP BEFORE interactions (LCP observation stops upon first user input)
        const lcpMetric = await readLCP(page, browserName, browserVersion);

        // 8. Collect Navigation Timing
        const navigationTiming = await collectNavigationTiming(context, page, browserName);

        // 8a. Attach primary HTML document request details (for TTFB Server Wait attribution)
        if (navResponse) {
          try {
            const rawHeaders = navResponse.headers();
            const safeHeaderKeys = [
              'server',
              'cache-control',
              'cf-cache-status',
              'x-vercel-cache',
              'x-cache',
              'content-type',
              'content-encoding',
              'age',
            ];
            const filteredHeaders: Record<string, string> = {};
            for (const k of safeHeaderKeys) {
              if (rawHeaders[k]) filteredHeaders[k] = rawHeaders[k];
            }

            let transferSize: number | null = null;
            let bodySize: number | null = null;
            try {
              const sizes = await navResponse.request().sizes();
              const resHdr = sizes.responseHeadersSize >= 0 ? sizes.responseHeadersSize : null;
              const resBody = sizes.responseBodySize >= 0 ? sizes.responseBodySize : null;
              bodySize = resBody;
              if (resHdr !== null || resBody !== null) {
                transferSize = (resHdr ?? 0) + (resBody ?? 0);
              }
            } catch {
              // Ignore unavailable sizes
            }

            navigationTiming.documentRequest = {
              url: navResponse.url(),
              method: navResponse.request().method() || 'GET',
              status: navResponse.status(),
              statusText: navResponse.statusText() || undefined,
              transferSize,
              bodySize,
              headers: Object.keys(filteredHeaders).length > 0 ? filteredHeaders : undefined,
            };
          } catch {
            // Non-fatal
          }
        }

        // 8b. Capture clean initial-viewport screenshot on final cold run (after LCP & nav timings are read)
        if (!IS_WARM_CACHE && runIndex === TOTAL_RUNS && lcpMetric.status === 'measured') {
          try {
            const lcpShotDir = resultsDir(pageConfig.id, testInfo.project.name, pageConfig.mode);
            fs.mkdirSync(lcpShotDir, { recursive: true });
            const lcpShotPath = path.join(lcpShotDir, 'lcp-paint.png');
            await page.screenshot({ path: lcpShotPath, fullPage: false, animations: 'disabled' });
            const relPath = `lcp-paint/${pageConfig.id}-${testInfo.project.name}.png`;
            if (lcpMetric.lcpAttribution) {
              lcpMetric.lcpAttribution.screenshotRelPath = relPath;
            } else {
              lcpMetric.lcpAttribution = { screenshotRelPath: relPath };
            }
          } catch {
            // Non-fatal: screenshot capture must never fail performance measurements
          }
        }

        // 9. Run scripted user interactions (for INP and interaction-triggered layout shifts)
        const hasInteractions = Array.isArray(pageConfig.interactions) && pageConfig.interactions.length > 0;
        if (hasInteractions) {
          await runInteractions(page, pageConfig.interactions);
        }

        // Settle brief delay for Event Timing API dispatch and final layout shifts
        await page.waitForTimeout(500);

        // 10. Collect remaining Core Web Vitals (INP, CLS, FCP, TTFB)
        const webVitals = await collectRemainingWebVitals(page, browserName, browserVersion, {
          lcpMetric,
          hasInteractions,
        });

        // 11. Finalize Network and Runtime Collectors
        const [networkFootprint, runtimeHealth] = await Promise.all([
          networkCollector.finish(),
          runtimeCollector.finish(),
        ]);

        // 12. Persist raw run result (explicitly labeled warmCache / cacheMode)
        const runResult: RunResult = {
          pageId: pageConfig.id,
          mode: pageConfig.mode,
          pageName: pageConfig.name,
          url: pageConfig.url,
          browser: testInfo.project.name,
          browserVersion,
          runNumber: runIndex,
          runCount: TOTAL_RUNS,
          timestamp,
          warmCache: IS_WARM_CACHE,
          cacheMode: IS_WARM_CACHE ? 'warm' : 'cold',
          throttling,
          settingsSnapshot: settings,
          metrics: {
            navigationTiming,
            webVitals,
            networkFootprint,
            runtimeHealth,
          },
        };

        const savedPath = saveRunResult(runResult);
        expect(fs.existsSync(savedPath)).toBe(true);

        // Integrity checks
        expect(navigationTiming.totalNavigationTimeMs.status).toBe('measured');
        expect(navigationTiming.totalNavigationTimeMs.value).toBeGreaterThan(0);
        expect(networkFootprint.totalRequests.status).toBe('measured');
        expect(networkFootprint.totalRequests.value).toBeGreaterThan(0);
        expect(runtimeHealth.apiCalls.totalCalls.status).toBe('measured');

        // Verify non-overlapping segments sum to approximately 100% (or positive value within 105% ceiling)
        const segmentSum = Object.values(navigationTiming.segments).reduce(
          (sum, seg) => sum + (seg.percentage.value || 0),
          0
        );
        expect(segmentSum).toBeGreaterThan(0);
        expect(segmentSum).toBeLessThanOrEqual(105);
      });
    }
  });
}

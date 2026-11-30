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
import { injectWebVitals, readLCP, waitForLcpObservation, collectRemainingWebVitals } from '../src/collectors/webVitals.ts';
import { createNetworkCollector } from '../src/collectors/network.ts';
import { createRuntimeCollector } from '../src/collectors/runtime.ts';
import { prepareEvidenceCollectors, collectAllEvidence } from '../src/collectors/evidence/index.ts';
import { runInteractions } from '../src/interactions.ts';
import { saveRunResult, type RunResult } from '../src/results.ts';
import { verifyPageMode } from '../src/authVerify.ts';
import { schedulePerformanceRuns } from '../src/performanceScheduling.ts';
import { captureRunEnvironment } from '../src/environment.ts';
import { createProfileFingerprint } from '../src/profileFingerprint.ts';
import { collectFrameEvidence } from '../src/frameEvidence.ts';
import { enableDeterministicVestCall, VESTCALL_FIXTURE } from '../src/deterministicVestCall.ts';
import { createLifecycleRecorder, runBoundedPhase } from '../src/lifecycle.ts';
import { injectInteractionEventObserver } from '../src/collectors/interactionEvents.ts';
import { assertProductionExecutionAllowed } from '../src/productionGuard.ts';

const settings = getSettings();
const activePages = getActivePages();
const TOTAL_RUNS = process.env.RUNS ? parseInt(process.env.RUNS, 10) : settings.runs || 5;
const IS_WARM_CACHE =
  process.env.WARM_CACHE === '1' || process.env.WARM_CACHE?.toLowerCase() === 'true';
const SCHEDULE_SEED = Number(process.env.PERF_SCHEDULE_SEED || 0);
const WARMUP_RUNS = Math.max(0, Number(process.env.WARMUP_RUNS ?? 0));
const scheduledRuns = schedulePerformanceRuns(activePages, TOTAL_RUNS, SCHEDULE_SEED);

for (const scheduled of scheduledRuns) {
  const pageConfig = scheduled.page;
  const pageMode = pageConfig.mode ?? (pageConfig.requiresAuth ? 'auth' : 'public');
  const modeLabel = IS_WARM_CACHE ? 'WARM-CACHE' : 'cold load';
  test.describe(`[${pageConfig.id}] (${pageMode}) Performance Benchmark (${modeLabel})`, () => {
      const runIndex = scheduled.runNumber;
      test(`run #${runIndex} of ${TOTAL_RUNS} - ${modeLabel} navigation timing & web vitals`, async ({
        benchmarkContext, browser,
        browserName,
      }, testInfo) => {
        assertProductionExecutionAllowed(pageConfig.url);
        const { context, page: initialPage, throttling } = benchmarkContext;
        const browserVersion = context.browser()?.version() || 'unknown';
        const timestamp = new Date().toISOString();
        const lifecycle = createLifecycleRecorder();
        const endSetup = lifecycle.start('setup'); endSetup();

        // Warm-ups are isolated and intentionally never persisted as measurements.
        for (let warmup = 0; warmup < WARMUP_RUNS; warmup++) {
          const warmContext = await browser.newContext({ viewport: settings.viewport, ignoreHTTPSErrors: true });
          const warmPage = await warmContext.newPage();
          try {
            if (testInfo.project.name === 'chromium') {
              await emulateNetworkConditions(warmContext, warmPage, browserName, settings.throttling?.network);
              await setCPUThrottlingRate(warmContext, warmPage, browserName, settings.throttling?.cpuThrottlingRate || 4);
            }
            await warmPage.goto(pageConfig.url, { waitUntil: 'load', timeout: settings.timeouts.navigationMs || 30000 });
          } finally {
            await warmContext.close().catch(() => {});
          }
        }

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
        await injectInteractionEventObserver(page);
        const deterministicMode = process.env.PULSE_VESTCALL_DETERMINISTIC === '1' && pageConfig.id === 'vest-call';
        if (deterministicMode) await enableDeterministicVestCall(page, VESTCALL_FIXTURE);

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
        const evidenceSession = await prepareEvidenceCollectors(page, browserName);

        await Promise.all([networkCollector.start(), runtimeCollector.start()]);

        // 5. Navigate waiting strictly for 'load' event
        const endNavigation = lifecycle.start('navigation');
        const navResponse = await page.goto(pageConfig.url, {
          waitUntil: 'load',
          timeout: settings.timeouts.navigationMs || 30000,
        });
        endNavigation();

        const readinessPhase = lifecycle.start('readiness');
        const readiness = await runBoundedPhase('document-ready-state', Math.max(250, settings.timeouts.navigationMs || 30000), async () => {
          await page.waitForFunction(() => document.readyState === 'complete' || document.readyState === 'interactive', undefined, { timeout: Math.max(250, settings.timeouts.navigationMs || 30000) });
        });
        readinessPhase(readiness.evidence.outcome, readiness.evidence.reason);
        if (readiness.evidence.outcome !== 'completed') {
          throw new Error(`Application readiness failed: ${readiness.evidence.reason}`);
        }

        // 5b. Verify loaded page matches expected mode (public vs auth)
        const activeMode = pageConfig.mode || (pageConfig.requiresAuth ? 'auth' : 'public');
        const modeVerif = await verifyPageMode(page, context, activeMode);
        if (!modeVerif.verified) {
          test.info().annotations.push({
            type: 'auth-verification-failure',
            description: `[${browserName}] ${modeVerif.reason || 'Mode verification failed'}`,
          });
          test.skip(true, `[${browserName}] Auth verification failed on "${pageConfig.name}": ${modeVerif.reason || modeVerif.status}`);
          return;
        }

        // 6. Observe initial-load LCP with a bounded deadline before any input.
        const lcpDeadlineMs = Math.max(250, Math.min(10000, Number(process.env.LCP_OBSERVATION_DEADLINE_MS || 3000)));
        await waitForLcpObservation(page, lcpDeadlineMs);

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

        // 8b. Clean initial-viewport screenshot (disabled for size optimization; re-enable via ENABLE_SCREENSHOTS=1)
        if (process.env.ENABLE_SCREENSHOTS === '1' && !IS_WARM_CACHE && runIndex === TOTAL_RUNS && lcpMetric.status === 'measured') {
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
        const configuredInteractions = process.env.INCLUDE_INP === '0' ? [] : (pageConfig.interactions ?? []);
        const hasInteractions = configuredInteractions.length > 0;
        const endInteractions = lifecycle.start('interactions');
        const interactionRun = hasInteractions ? await runInteractions(
          page,
          configuredInteractions.map((step) => ({
            ...step,
            pageId: step.pageId || pageConfig.id,
            mode: step.mode || (activeMode as 'public' | 'auth'),
          }))
        ) : { executedCount: 0, steps: [], results: [] };
        endInteractions();
        const interactionResults = interactionRun.results.map(r => ({ ...r, pageId: pageConfig.id, mode: activeMode as 'public' | 'auth', browser: testInfo.project.name }));

        // Bounded settling for Event Timing dispatch and final layout shifts.
        const settlingPhase = lifecycle.start('settling');
        const settling = await runBoundedPhase('bounded-observation-window', 500, () => page.waitForTimeout(500));
        settlingPhase(settling.evidence.outcome, settling.evidence.reason);

        // 10. Collect remaining Core Web Vitals (INP, CLS, FCP, TTFB)
        const endMetrics = lifecycle.start('metrics');
        const webVitals = await collectRemainingWebVitals(page, browserName, browserVersion, {
          lcpMetric,
          hasInteractions,
        });
        // Some Chromium versions expose Event Timing entries but web-vitals' INP
        // callback does not flush before the bounded observation window ends.
        // Successful scripted interactions are still valid page-level evidence;
        // use the worst observed Event Timing duration as the conservative INP
        // fallback instead of publishing an empty page metric.
        if (webVitals.inp.value === null && interactionResults.length > 0) {
          const observedInp = interactionResults
            .map((result) => result.observedInp)
            .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
          if (observedInp.length > 0) {
            const pageInp = Math.max(...observedInp);
            webVitals.inp = {
              value: pageInp,
              unit: 'ms',
              status: 'measured',
              rating: pageInp <= 200 ? 'good' : pageInp <= 500 ? 'needs-improvement' : 'poor',
            };
          }
        }
        endMetrics();

        // 11. Finalize Network and Runtime Collectors
        const [networkFootprint, runtimeHealth, evidence] = await Promise.all([
          networkCollector.finish(),
          runtimeCollector.finish(),
          collectAllEvidence(context, page, browserName, evidenceSession, {
            cpuRate: throttling.applied ? (settings.throttling?.cpuThrottlingRate ?? 4) : null,
            network: throttling.applied ? settings.throttling?.network : null,
          }),
        ]);

        if (pageConfig.requiresAuth) {
          const finalAuth = await verifyPageMode(page, context, 'auth');
          if (!finalAuth.verified) {
            test.info().annotations.push({ type: 'auth-expired-during-run', description: `[${browserName}] ${finalAuth.reason || 'Authenticated UI verification failed before persistence'}` });
            test.skip(true, `[${browserName}] Authenticated session was not valid at persistence time.`);
            return;
          }
        }

        // 12. Persist raw run result (explicitly labeled warmCache / cacheMode)
        const runResult: RunResult = {
          schemaVersion: 2,
          batchId: process.env.PULSE_BATCH_ID,
          runId: `${testInfo.project.name}-${pageConfig.id}-${pageMode}-${runIndex}-${timestamp}`,
          pageId: pageConfig.id,
          mode: pageMode,
          pageName: pageConfig.name,
          url: pageConfig.url,
          browser: testInfo.project.name,
          browserVersion,
          runNumber: runIndex,
          runCount: TOTAL_RUNS,
          timestamp,
          environment: captureRunEnvironment(),
          profileFingerprint: createProfileFingerprint({ project: testInfo.project.name, browserVersion, throttling, viewport: settings.viewport, cacheMode: IS_WARM_CACHE ? 'warm' : 'cold' }),
          schedule: { seed: SCHEDULE_SEED, round: scheduled.round, repetition: runIndex, warmupRuns: WARMUP_RUNS },
          frames: await collectFrameEvidence(page, pageConfig.id === 'vest-studio' ? ['body'] : pageConfig.id === 'vest-monitor' ? ['body'] : []),
          interactionCoverage: hasInteractions ? { status: interactionResults.every(r => r.outcome === 'ok') ? 'measured-successfully' : 'configured-but-failed', configuredCount: interactionResults.length, successfulCount: interactionResults.filter(r => r.outcome === 'ok').length, failedCount: interactionResults.filter(r => r.outcome !== 'ok').length, ...(webVitals.inp.status !== 'measured' ? { missingInpReason: webVitals.inp.reason || 'No valid browser interaction observation' } : {}) } : { status: 'no-interactions-configured', configuredCount: 0, successfulCount: 0, failedCount: 0, missingInpReason: 'INP not measured, no approved interaction configured' },
          interactionResults,
          deterministicMode: deterministicMode ? { enabled: true, name: 'vestcall-recorded-response', fixtureId: VESTCALL_FIXTURE.fixtureId } : { enabled: false },
          lifecycle: lifecycle.results(),
          readiness: readiness.evidence,
          settling: settling.evidence,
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
          evidence,
        };

        const endSerialization = lifecycle.start('serialization');
        const savedPath = saveRunResult(runResult);
        endSerialization();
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
  });
}

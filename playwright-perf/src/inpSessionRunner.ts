/**
 * @file src/inpSessionRunner.ts
 * Integrates Stage 2 validated interactions with Web Vitals (INP) collection.
 *
 * Requirements:
 * 1. Installs Web Vitals and Event Timing observers before page navigation.
 * 2. Preserves LCP, CLS, TTFB, and FCP collection.
 * 3. Executes approved interactions in sequence while keeping the document alive.
 * 4. Captures real Event Timing entries (`duration`, `inputDelay`, `processingDuration`, `presentationDelay`).
 * 5. Computes interaction coverage (Discovered, Approved, Executed, Passed, Failed).
 * 6. Emits structured interaction-level records distinguishing Event Timings from the final page INP.
 */

import { expect, type Browser, type Page } from '@playwright/test';
import { getVariantConfig, type PageVariantType } from './variantInteractionConfig.ts';
import { injectInteractionEventObserver } from './collectors/interactionEvents.ts';
import { injectWebVitals, collectRemainingWebVitals, readLCP, waitForLcpObservation } from './collectors/webVitals.ts';
import { resolveTargetLocator, type ExecutableInteraction } from './interactionExecutor.ts';
import { loadDiscoveredCandidates } from './variantInteractionStorage.ts';
import { assertProductionExecutionAllowed } from './productionGuard.ts';
import fs from 'node:fs';
import path from 'node:path';

export interface InteractionTimingReport {
  id: string;
  name: string;
  action: string;
  locator: string;
  status: 'Passed' | 'Failed' | 'Unavailable';
  eventTimingMs: number | null;
  inputDelayMs?: number | null;
  processingMs?: number | null;
  presentationMs?: number | null;
  error?: string;
}

export interface InteractionCoverageSummary {
  pageId: string;
  variant: PageVariantType;
  discovered: number;
  approved: number;
  executed: number;
  passed: number;
  failed: number;
  interactions: InteractionTimingReport[];
}

export interface InpSessionResult {
  pageId: string;
  variant: PageVariantType;
  finalInpMs: number | null;
  inpRating: 'good' | 'needs-improvement' | 'poor' | 'unavailable';
  coverage: InteractionCoverageSummary;
  vitals: {
    lcp: number | null;
    cls: number | null;
    fcp: number | null;
    ttfb: number | null;
  };
}

/**
 * Runs an INP measurement session with pre-installed observers,
 * executing approved interactions and recording exact event timings.
 */
export async function runInpMeasurementSession(
  browser: Browser,
  options: {
    pageId: string;
    variant: PageVariantType;
    approvedInteractions?: ExecutableInteraction[];
    settleDelayMs?: number;
  }
): Promise<InpSessionResult> {
  const config = getVariantConfig(options.pageId, options.variant);
  if (!config) {
    throw new Error(`Configuration not found for page: ${options.pageId} (${options.variant})`);
  }

  assertProductionExecutionAllowed(config.url);

  let storageState: string | undefined;
  if (options.variant === 'authenticated' && config.storageStatePath) {
    const p = path.resolve(config.storageStatePath);
    if (fs.existsSync(p)) storageState = p;
  }

  const context = await browser.newContext({
    storageState,
    viewport: { width: 1280, height: 720 },
  });

  const page = await context.newPage();

  // 1. Install Event Timing & Web Vitals Observers BEFORE navigation
  await injectInteractionEventObserver(page);
  await injectWebVitals(page);

  // Load candidate counts for coverage report
  const discoveredCollection = loadDiscoveredCandidates(options.pageId, options.variant);
  const discoveredCount = discoveredCollection ? discoveredCollection.totalDiscovered : 0;

  const interactionsToRun = options.approvedInteractions ?? [];
  const approvedCount = interactionsToRun.length;

  const interactionReports: InteractionTimingReport[] = [];
  let passedCount = 0;
  let failedCount = 0;

  try {
    // 2. Navigate to target URL
    await page.goto(config.url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(options.settleDelayMs ?? 1000);

    // Read LCP before interacting
    await waitForLcpObservation(page, 2000).catch(() => {});
    const lcpMetric = await readLCP(page, 'chromium', 'local');

    // 3. Execute approved interactions sequentially
    for (const item of interactionsToRun) {
      const markStart = `start-${item.id}-${Date.now()}`;
      const markEnd = `end-${item.id}-${Date.now()}`;

      await page.evaluate((m) => performance.mark(m), markStart);
      let runPassed = false;
      let errorMsg: string | undefined;

      try {
        const target = resolveTargetLocator(page, item.locator).first();
        await target.waitFor({ state: 'visible', timeout: 3000 });

        if (item.action === 'fill') {
          await target.fill(String(item.inputPayload ?? 'TEST'));
        } else {
          await target.click({ timeout: 3000 });
        }

        // Allow UI paint loop to resolve event timing
        await page.waitForTimeout(200);
        runPassed = true;
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : String(err);
      }

      await page.evaluate((m) => performance.mark(m), markEnd);

      // Extract Event Timing entry specifically captured during this interaction
      const eventDetails = await page.evaluate(
        ({ s, e }) => {
          const w = window as any;
          const sEntry = performance.getEntriesByName(s, 'mark').at(-1);
          const eEntry = performance.getEntriesByName(e, 'mark').at(-1);
          if (!sEntry || !eEntry || !w.__pulseInteractionEvents) return null;
          const match = (w.__pulseInteractionEvents as any[]).filter(
            (ev) => ev.startTime >= sEntry.startTime && ev.startTime <= eEntry.startTime + 200
          );
          if (!match.length) return null;
          // return worst duration entry
          match.sort((a, b) => b.duration - a.duration);
          return match[0];
        },
        { s: markStart, e: markEnd }
      );

      if (runPassed) passedCount++;
      else failedCount++;

      interactionReports.push({
        id: item.id,
        name: item.accessibleName || item.id,
        action: item.action,
        locator: item.locator,
        status: runPassed ? 'Passed' : 'Failed',
        eventTimingMs: eventDetails ? eventDetails.duration : null,
        inputDelayMs: eventDetails ? eventDetails.inputDelay : null,
        processingMs: eventDetails ? eventDetails.processingDuration : null,
        presentationMs: eventDetails ? eventDetails.presentationDelay : null,
        error: errorMsg,
      });
    }

    // 4. Collect final page Web Vitals
    const rawVitals = await collectRemainingWebVitals(page, 'chromium', 'local', {
      lcpMetric,
      hasInteractions: interactionsToRun.length > 0,
    });

    const coverage: InteractionCoverageSummary = {
      pageId: options.pageId,
      variant: options.variant,
      discovered: Math.max(discoveredCount, approvedCount),
      approved: approvedCount,
      executed: interactionReports.length,
      passed: passedCount,
      failed: failedCount,
      interactions: interactionReports,
    };

    return {
      pageId: options.pageId,
      variant: options.variant,
      finalInpMs: rawVitals.inp.value,
      inpRating: (rawVitals.inp as any).rating ?? 'unavailable',
      coverage,
      vitals: {
        lcp: rawVitals.lcp.value,
        cls: rawVitals.cls.value,
        fcp: rawVitals.fcp.value,
        ttfb: rawVitals.ttfb.value,
      },
    };
  } finally {
    await context.close();
  }
}

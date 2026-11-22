/**
 * @file scripts/interactionsCheck.ts
 * Quality gate for declarative interactions: runs each public page once in unthrottled Chromium,
 * prints the check table, and verifies >= 3 ok interactions + INP present.
 */
import { chromium } from '@playwright/test';
import { getActivePages, getSettings } from '../src/config.ts';
import { injectSelectorHelper } from '../src/collectors/evidence/selectorHelper.ts';
import { injectInteractionEventObserver } from '../src/collectors/interactionEvents.ts';
import { injectWebVitals, collectRemainingWebVitals } from '../src/collectors/webVitals.ts';
import { authRequiredPages, runDeclarativeInteractions } from '../src/interactions.ts';
import { assertProductionExecutionAllowed } from '../src/productionGuard.ts';

async function main() {
  const settings = getSettings();
  const pages = getActivePages();
  const browser = await chromium.launch({ headless: true });
  let failed = false;

  console.log('| Page | Interaction | Status | First ms | Median ms | Events recorded |');
  console.log('|---|---|---|---|---|---|');

  for (const pageConfig of pages) {
    if (authRequiredPages.has(pageConfig.id)) {
      console.log(`| ${pageConfig.name} | auth-gate | skipped-auth | - | - | 0 |`);
      continue;
    }

    const context = await browser.newContext({
      viewport: settings.viewport,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await injectSelectorHelper(page);
    await injectInteractionEventObserver(page);
    await injectWebVitals(page);

    assertProductionExecutionAllowed(pageConfig.url);
    await page.goto(pageConfig.url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});

    const summaries = await runDeclarativeInteractions(page, pageConfig.id);
    const vitals = await collectRemainingWebVitals(page, 'chromium', browser.version(), {
      lcpMetric: { value: null, unit: 'ms', status: 'not_measured' },
      hasInteractions: true,
    });

    let okCount = 0;
    for (const s of summaries) {
      if (s.status === 'ok') okCount += 1;
      else failed = true;
      console.log(
        `| ${pageConfig.name} | ${s.name} | ${s.status} | ${s.firstMs ?? 'Not measured'} | ${s.medianMs ?? 'Not measured'} | ${s.eventsRecorded} |`
      );
    }

    if (okCount < 3) {
      console.error(`FAIL: ${pageConfig.name} had only ${okCount} ok interactions (need >= 3).`);
      failed = true;
    }
    if (vitals.inp.status !== 'measured') {
      console.error(`FAIL: ${pageConfig.name} INP: Not measured: no interaction registered`);
      failed = true;
    }

    await context.close();
  }

  await browser.close();
  if (failed) process.exitCode = 1;
}

main();

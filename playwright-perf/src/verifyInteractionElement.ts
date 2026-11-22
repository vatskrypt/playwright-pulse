import type { Page } from '@playwright/test';
import type { ElementBaseline } from './types.ts';
import { guardDiscoveryPage, interactionLocator, replayInteractionPath, sameLogicalRequestUrl, type ReplayStepResult } from './interactionReplay.ts';

/** One fresh context per assertion prevents hover/menu state leaking between elements. */
export async function verifyInteractionElement(source: Page, element: ElementBaseline, timeout: number, artifactPrefix?: string) {
  const started = Date.now();
  let steps: ReplayStepResult[] = [];
  let count = 0;
  let actualState = 'unknown';
  let url = source.url();
  let status: 'passed' | 'failed' | 'blocked' = 'blocked';
  let error: string | undefined;
  let screenshot: string | undefined;
  let trace: string | undefined;
  const browser = source.context().browser();
  if (!browser) throw new Error('Verification requires a browser context');
  const context = await browser.newContext({ storageState: await source.context().storageState(), viewport: source.viewportSize(), serviceWorkers: 'block' });
  const page = await context.newPage();
  try {
    if (artifactPrefix) await context.tracing.start({ screenshots: true, snapshots: true });
    await context.route('**/*', route => {
      const request = route.request();
      if (request.isNavigationRequest() && !request.frame().parentFrame() && !sameLogicalRequestUrl(source.url(), request.url(), element.urlPolicy)) return route.abort();
      return route.continue();
    });
    await page.goto(source.url(), { waitUntil: 'load', timeout: 15000 });
    const guard = await guardDiscoveryPage(page, element.urlPolicy);
    try {
      const replay = await replayInteractionPath(page, element.interactionPath || [], guard);
      steps = replay.steps;
      if (!replay.success) throw new Error(steps.find(step => step.status === 'failed')?.error || 'Prerequisite failed');
      status = 'failed';
      const locator = interactionLocator(page, element.selector, element.framePath);
      const expected = element.expectedState ?? element.check ?? 'visible';
      count = await locator.count();
      if (count > 1 && !element.multiple) throw new Error(`Expected exactly one element, found ${count}`);
      await locator.waitFor({ state: 'attached', timeout });
      count = await locator.count();
      if (count !== 1 && !element.multiple) throw new Error(`Expected exactly one element, found ${count}`);
      const target = element.multiple ? locator.first() : locator;
      actualState = await target.isVisible() ? 'visible' : 'hidden';
      if (expected === 'visible') await target.waitFor({ state: 'visible', timeout });
      if (element.expectText) await target.filter({ hasText: /\S/ }).waitFor({ state: 'visible', timeout });
      actualState = await target.isVisible() ? 'visible' : 'hidden';
      await guard.assert();
      status = 'passed';
    } catch (failure) {
      if (guard.violations.length) status = 'blocked';
      error = String(failure);
      try {
        const locator = interactionLocator(page, element.selector, element.framePath);
        count = await locator.count();
        actualState = count === 0 ? 'detached' : await locator.first().isVisible() ? 'visible' : 'hidden';
      } catch { /* Preserve diagnostics when the frame disappeared. */ }
    } finally { url = page.url(); await guard.dispose(); }
  } catch (failure) { error = String(failure); }
  finally {
    if (artifactPrefix) {
      if (status !== 'passed') {
        const shot = `${artifactPrefix}.png`, tracePath = `${artifactPrefix}.zip`;
        await page.screenshot({ path: shot }).then(() => { screenshot = shot; }).catch(() => {});
        await context.tracing.stop({ path: tracePath }).then(() => { trace = tracePath; }).catch(() => {});
      } else await context.tracing.stop().catch(() => {});
    }
    await context.close();
  }
  return { status, steps, matchCount: count, actualState, expectedState: element.expectedState ?? element.check ?? 'visible', url, error, screenshot, trace, durationMs: Date.now() - started };
}

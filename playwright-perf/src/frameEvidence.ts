import type { Page } from '@playwright/test';
import type { FrameEvidence } from './coverage.ts';

export async function collectFrameEvidence(page: Page, expectedApplicationSelectors: string[] = []): Promise<FrameEvidence[]> {
  return Promise.all(page.frames().map(async (frame, index) => {
    const isMainFrame = frame === page.mainFrame();
    const url = frame.url();
    let loaded = false;
    let metrics: FrameEvidence['metrics'];
    try { loaded = await frame.locator('body').count() > 0 && (expectedApplicationSelectors.length === 0 || await Promise.all(expectedApplicationSelectors.map(s => frame.locator(s).count())).then(v => v.some(Boolean))); } catch { /* cross-origin or detached */ }
    if (loaded || isMainFrame) {
      try { metrics = await frame.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        const legacyTiming = (performance as any).timing;
        const navigationTiming = nav
          ? { startTime: nav.startTime, responseStart: nav.responseStart, domContentLoadedEventEnd: nav.domContentLoadedEventEnd, loadEventEnd: nav.loadEventEnd }
          : legacyTiming?.navigationStart
            ? { startTime: 0, responseStart: Math.max(0, legacyTiming.responseStart - legacyTiming.navigationStart), domContentLoadedEventEnd: Math.max(0, legacyTiming.domContentLoadedEventEnd - legacyTiming.navigationStart), loadEventEnd: Math.max(0, legacyTiming.loadEventEnd - legacyTiming.navigationStart) }
            : undefined;
        const lcp = performance.getEntriesByType('largest-contentful-paint').at(-1) as any;
        const shifts = performance.getEntriesByType('layout-shift') as any[];
        const events = performance.getEntriesByType('event') as any[];
        return {
          navigationTiming,
          resourceCount: performance.getEntriesByType('resource').length,
          lcp: lcp?.startTime ?? null,
          cls: shifts.filter(s => !s.hadRecentInput).reduce((n, s) => n + Number(s.value || 0), 0),
          interactionCount: events.filter(e => e.interactionId).length,
          unsupported: typeof PerformanceObserver === 'undefined' ? ['PerformanceObserver'] : [],
        };
      }); } catch { metrics = { unsupported: ['frame-evaluate'] }; }
    }
    return { frameId: isMainFrame ? 'main' : `frame-${index}`, parentFrameId: frame.parentFrame() ? (frame.parentFrame() === page.mainFrame() ? 'main' : `frame-${page.frames().indexOf(frame.parentFrame()!)}`) : null, url, origin: (() => { try { return new URL(url).origin; } catch { return null; } })(), isMainFrame, applicationLoaded: loaded, collectionStatus: loaded || isMainFrame ? 'collected' : 'unsupported', navigationTimingAvailable: Boolean(metrics?.navigationTiming), webVitalsAvailable: Boolean(metrics && ('lcp' in metrics || 'cls' in metrics)), runtimeEvidenceAvailable: isMainFrame, metrics, ...(loaded || isMainFrame ? {} : { reason: 'Frame content was unavailable to the page instrumentation' }) } as FrameEvidence;
  }));
}

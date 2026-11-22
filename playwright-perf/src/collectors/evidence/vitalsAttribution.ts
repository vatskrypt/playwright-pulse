/**
 * @file src/collectors/evidence/vitalsAttribution.ts
 * Collects LCP, INP, and CLS culprit attribution (selectors, sub-parts, shifted nodes).
 */
import type { Page } from '@playwright/test';
import type {
  ClsShiftEvidence,
  ErrorSection,
  WebVitalsAttributionEvidence,
} from './types.ts';
import { truncateSelector, truncateUrl } from './types.ts';

export async function injectVitalsAttributionObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __pulseCssPath?: (node: Element | null | undefined) => string;
      __pulseClsShifts?: ClsShiftEvidence[];
      __pulseLcpEntry?: {
        element: string | null;
        url: string | null;
        size: number | null;
        startTime: number;
      };
      __pulseWorstEvent?: {
        target: string | null;
        name: string | null;
        duration: number;
        inputDelay: number;
        processingDuration: number;
        presentationDelay: number;
      };
    };

    const getSelector = (el: Element | null | undefined) =>
      w.__pulseCssPath ? w.__pulseCssPath(el) : el?.tagName?.toLowerCase() ?? '';

    try {
      if (
        typeof PerformanceObserver !== 'undefined' &&
        PerformanceObserver.supportedEntryTypes?.includes('layout-shift')
      ) {
        w.__pulseClsShifts = [];
        const clsObs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as Array<any>) {
            if (entry.hadRecentInput) continue;
            const sources = Array.isArray(entry.sources)
              ? entry.sources.slice(0, 5).map((s: any) => {
                  const node = s.node as Element | undefined;
                  const isImg = node?.tagName?.toLowerCase() === 'img';
                  const missingDimensions = isImg
                    ? !node?.hasAttribute('width') || !node?.hasAttribute('height')
                    : false;
                  return {
                    selector: getSelector(node),
                    previousRect: s.previousRect
                      ? {
                          x: Math.round(s.previousRect.x),
                          y: Math.round(s.previousRect.y),
                          width: Math.round(s.previousRect.width),
                          height: Math.round(s.previousRect.height),
                        }
                      : null,
                    currentRect: s.currentRect
                      ? {
                          x: Math.round(s.currentRect.x),
                          y: Math.round(s.currentRect.y),
                          width: Math.round(s.currentRect.width),
                          height: Math.round(s.currentRect.height),
                        }
                      : null,
                    isImg,
                    missingDimensions,
                  };
                })
              : [];

            w.__pulseClsShifts!.push({
              value: entry.value ?? 0,
              startTime: Math.round(entry.startTime ?? 0),
              sources,
            });
          }
        });
        clsObs.observe({ type: 'layout-shift', buffered: true });
      }
    } catch {
      // unsupported
    }

    try {
      if (
        typeof PerformanceObserver !== 'undefined' &&
        PerformanceObserver.supportedEntryTypes?.includes('largest-contentful-paint')
      ) {
        const lcpObs = new PerformanceObserver((list) => {
          const entries = list.getEntries() as Array<any>;
          const last = entries[entries.length - 1];
          if (last) {
            w.__pulseLcpEntry = {
              element: getSelector(last.element) || null,
              url: last.url || null,
              size: typeof last.size === 'number' ? last.size : null,
              startTime: last.startTime ?? 0,
            };
          }
        });
        lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
      }
    } catch {
      // unsupported
    }

    try {
      if (
        typeof PerformanceObserver !== 'undefined' &&
        PerformanceObserver.supportedEntryTypes?.includes('event')
      ) {
        const evtObs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as Array<any>) {
            if (!entry.interactionId) continue;
            if (!w.__pulseWorstEvent || entry.duration > w.__pulseWorstEvent.duration) {
              const inputDelay = Math.max(0, entry.processingStart - entry.startTime);
              const processingDuration = Math.max(0, entry.processingEnd - entry.processingStart);
              const presentationDelay = Math.max(0, entry.duration - (entry.processingEnd - entry.startTime));
              w.__pulseWorstEvent = {
                target: getSelector(entry.target) || null,
                name: entry.name || null,
                duration: entry.duration,
                inputDelay: Math.round(inputDelay),
                processingDuration: Math.round(processingDuration),
                presentationDelay: Math.round(presentationDelay),
              };
            }
          }
        });
        evtObs.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
      }
    } catch {
      // unsupported
    }
  });
}

export async function collectVitalsAttribution(
  page: Page,
  loafCount: number,
  interactionName: string | null = null
): Promise<WebVitalsAttributionEvidence | ErrorSection> {
  try {
    const res = await page.evaluate(() => {
      const w = window as unknown as {
        __pulseLcpEntry?: {
          element: string | null;
          url: string | null;
          size: number | null;
          startTime: number;
        };
        __pulseWorstEvent?: {
          target: string | null;
          name: string | null;
          duration: number;
          inputDelay: number;
          processingDuration: number;
          presentationDelay: number;
        };
        __pulseClsShifts?: ClsShiftEvidence[];
      };

      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      const ttfb = nav ? Math.round(nav.responseStart) : null;

      let lcpOut = null;
      if (w.__pulseLcpEntry) {
        let resourceLoadDelay: number | null = null;
        let resourceLoadDuration: number | null = null;
        let elementRenderDelay: number | null = null;

        if (w.__pulseLcpEntry.url) {
          const resEntry = performance
            .getEntriesByType('resource')
            .find((r) => r.name === w.__pulseLcpEntry!.url) as
            | PerformanceResourceTiming
            | undefined;
          if (resEntry && ttfb !== null) {
            resourceLoadDelay = Math.max(0, Math.round(resEntry.startTime - ttfb));
            resourceLoadDuration = Math.max(0, Math.round(resEntry.responseEnd - resEntry.startTime));
            elementRenderDelay = Math.max(
              0,
              Math.round(w.__pulseLcpEntry.startTime - resEntry.responseEnd)
            );
          }
        } else if (ttfb !== null) {
          elementRenderDelay = Math.max(0, Math.round(w.__pulseLcpEntry.startTime - ttfb));
        }

        lcpOut = {
          element: w.__pulseLcpEntry.element,
          url: w.__pulseLcpEntry.url,
          size: w.__pulseLcpEntry.size,
          timeToFirstByte: ttfb,
          resourceLoadDelay,
          resourceLoadDuration,
          elementRenderDelay,
        };
      }

      const shifts = (w.__pulseClsShifts ?? [])
        .slice()
        .sort((a, b) => b.value - a.value)
        .slice(0, 5);

      return {
        lcp: lcpOut,
        worstEvent: w.__pulseWorstEvent ?? null,
        shifts,
      };
    });

    return {
      lcp: res.lcp
        ? {
            ...res.lcp,
            element: res.lcp.element ? truncateSelector(res.lcp.element) : null,
            url: res.lcp.url ? truncateUrl(res.lcp.url) : null,
          }
        : null,
      inp: res.worstEvent
        ? {
            interactionTarget: res.worstEvent.target
              ? truncateSelector(res.worstEvent.target)
              : null,
            interactionType: res.worstEvent.name,
            interactionName,
            inputDelay: res.worstEvent.inputDelay,
            processingDuration: res.worstEvent.processingDuration,
            presentationDelay: res.worstEvent.presentationDelay,
            longAnimationFrameCount: loafCount,
          }
        : null,
      cls: {
        largestShiftTarget: res.shifts[0]?.sources[0]?.selector
          ? truncateSelector(res.shifts[0].sources[0].selector)
          : null,
        shifts: res.shifts.map((s) => ({
          ...s,
          sources: s.sources.map((src) => ({
            ...src,
            selector: truncateSelector(src.selector),
          })),
        })),
      },
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

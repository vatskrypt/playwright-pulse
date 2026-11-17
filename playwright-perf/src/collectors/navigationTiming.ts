/**
 * @file src/collectors/navigationTiming.ts
 * Collects Navigation Timing and milestone metrics according to AGENTS.md section 3.3.
 *
 * All times relative to startTime = 0. Total navigation time = loadEventEnd.
 * Segments do not overlap and sum to ~100%, reported as duration AND % of total:
 * - pre-fetch/queue = fetchStart
 * - redirect = redirectEnd - redirectStart
 * - DNS = domainLookupEnd - domainLookupStart
 * - TCP connect = (secureConnectionStart > 0 ? secureConnectionStart : connectEnd) - connectStart
 * - TLS = secureConnectionStart > 0 ? connectEnd - secureConnectionStart : 0
 * - server wait = responseStart - requestStart
 * - content download = responseEnd - responseStart
 * - DOM processing/parse = domComplete - responseEnd
 * - load event = loadEventEnd - domComplete
 *
 * Milestones (with %, not additive):
 * - TTFB = responseStart
 * - DOM Interactive = domInteractive
 * - first paint = first-paint entry
 * - layout+paint = first-paint - responseEnd, plus CDP LayoutDuration on Chromium
 */

import type { Page, BrowserContext } from '@playwright/test';
import { createMetric, type NavigationTimingMetrics, type MetricValue } from '../results.ts';
import { getPerformanceMetrics } from '../cdp.ts';

export async function collectNavigationTiming(
  context: BrowserContext,
  page: Page,
  browserName: string
): Promise<NavigationTimingMetrics> {
  // 1. Extract raw Navigation Timing & Paint entries in browser
  const rawTiming = await page.evaluate(() => {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const nav = navEntries && navEntries.length > 0 ? navEntries[0] : null;

    if (!nav) {
      return null;
    }

    const paintEntries = performance.getEntriesByType('paint');
    const firstPaint = paintEntries.find((p) => p.name === 'first-paint');

    return {
      fetchStart: nav.fetchStart,
      redirectStart: nav.redirectStart,
      redirectEnd: nav.redirectEnd,
      domainLookupStart: nav.domainLookupStart,
      domainLookupEnd: nav.domainLookupEnd,
      connectStart: nav.connectStart,
      connectEnd: nav.connectEnd,
      secureConnectionStart: nav.secureConnectionStart,
      requestStart: nav.requestStart,
      responseStart: nav.responseStart,
      responseEnd: nav.responseEnd,
      domInteractive: nav.domInteractive,
      domContentLoadedEventEnd: nav.domContentLoadedEventEnd,
      domComplete: nav.domComplete,
      loadEventStart: nav.loadEventStart,
      loadEventEnd: nav.loadEventEnd,
      firstPaint: firstPaint ? firstPaint.startTime : null,
    };
  });

  if (!rawTiming) {
    const unavailableMetric = createMetric(null, 'ms', 'unavailable', 'Navigation Timing entry not found');
    const unavailablePct = createMetric(null, '%', 'unavailable', 'Navigation Timing entry not found');

    return {
      totalNavigationTimeMs: unavailableMetric,
      segments: {
        prefetchQueue: { duration: unavailableMetric, percentage: unavailablePct },
        redirect: { duration: unavailableMetric, percentage: unavailablePct },
        dns: { duration: unavailableMetric, percentage: unavailablePct },
        tcpConnect: { duration: unavailableMetric, percentage: unavailablePct },
        tls: { duration: unavailableMetric, percentage: unavailablePct },
        serverWait: { duration: unavailableMetric, percentage: unavailablePct },
        contentDownload: { duration: unavailableMetric, percentage: unavailablePct },
        domProcessing: { duration: unavailableMetric, percentage: unavailablePct },
        loadEvent: { duration: unavailableMetric, percentage: unavailablePct },
      },
      milestones: {
        ttfb: { duration: unavailableMetric, percentage: unavailablePct },
        domInteractive: { duration: unavailableMetric, percentage: unavailablePct },
        domContentLoaded: { duration: unavailableMetric, percentage: unavailablePct },
        firstPaint: { duration: unavailableMetric, percentage: unavailablePct },
        layoutAndPaint: { duration: unavailableMetric, percentage: unavailablePct },
      },
    };
  }

  // Total navigation time = loadEventEnd
  const totalTime = rawTiming.loadEventEnd > 0 ? rawTiming.loadEventEnd : rawTiming.domComplete;
  const hasValidTotal = totalTime > 0;

  function calcSegment(duration: number, reason?: string) {
    const safeDuration = Math.max(0, duration);
    const pct = hasValidTotal ? (safeDuration / totalTime) * 100 : null;
    return {
      duration: createMetric(safeDuration, 'ms', 'measured', reason),
      percentage: createMetric(pct, '%', hasValidTotal ? 'measured' : 'unavailable', reason),
    };
  }

  function calcMilestone(duration: number | null, unit = 'ms', reason?: string) {
    if (duration === null || duration < 0) {
      return {
        duration: createMetric(null, unit, 'unavailable', reason || 'Metric not reported by engine'),
        percentage: createMetric(null, '%', 'unavailable', reason || 'Metric not reported by engine'),
      };
    }
    const pct = hasValidTotal ? (duration / totalTime) * 100 : null;
    return {
      duration: createMetric(duration, unit, 'measured'),
      percentage: createMetric(pct, '%', hasValidTotal ? 'measured' : 'unavailable'),
    };
  }

  // Non-overlapping segments:
  // 1. pre-fetch/queue = fetchStart
  const prefetchQueue = calcSegment(rawTiming.fetchStart);

  // 2. redirect = redirectEnd - redirectStart
  const redirectDuration =
    rawTiming.redirectEnd > rawTiming.redirectStart ? rawTiming.redirectEnd - rawTiming.redirectStart : 0;
  const redirect = calcSegment(redirectDuration);

  // 3. DNS = domainLookupEnd - domainLookupStart
  const dnsDuration =
    rawTiming.domainLookupEnd > rawTiming.domainLookupStart
      ? rawTiming.domainLookupEnd - rawTiming.domainLookupStart
      : 0;
  const dns = calcSegment(dnsDuration);

  // 4. TCP connect = (secureConnectionStart > 0 ? secureConnectionStart : connectEnd) - connectStart
  const tcpEnd = rawTiming.secureConnectionStart > 0 ? rawTiming.secureConnectionStart : rawTiming.connectEnd;
  const tcpDuration = tcpEnd > rawTiming.connectStart ? tcpEnd - rawTiming.connectStart : 0;
  const tcpConnect = calcSegment(tcpDuration);

  // 5. TLS = secureConnectionStart > 0 ? connectEnd - secureConnectionStart : 0
  const tlsDuration =
    rawTiming.secureConnectionStart > 0 && rawTiming.connectEnd > rawTiming.secureConnectionStart
      ? rawTiming.connectEnd - rawTiming.secureConnectionStart
      : 0;
  const tls = calcSegment(tlsDuration);

  // 6. server wait = responseStart - requestStart
  const serverWaitDuration =
    rawTiming.responseStart > rawTiming.requestStart ? rawTiming.responseStart - rawTiming.requestStart : 0;
  const serverWait = calcSegment(serverWaitDuration);

  // 7. content download = responseEnd - responseStart
  const contentDownloadDuration =
    rawTiming.responseEnd > rawTiming.responseStart ? rawTiming.responseEnd - rawTiming.responseStart : 0;
  const contentDownload = calcSegment(contentDownloadDuration);

  // 8. DOM processing/parse = domComplete - responseEnd
  const domProcessingDuration =
    rawTiming.domComplete > rawTiming.responseEnd ? rawTiming.domComplete - rawTiming.responseEnd : 0;
  const domProcessing = calcSegment(domProcessingDuration);

  // 9. load event = loadEventEnd - domComplete
  const loadEventDuration =
    rawTiming.loadEventEnd > rawTiming.domComplete ? rawTiming.loadEventEnd - rawTiming.domComplete : 0;
  const loadEvent = calcSegment(loadEventDuration);

  // Milestones:
  // TTFB = responseStart
  const ttfb = calcMilestone(rawTiming.responseStart);

  // DOM Interactive = domInteractive
  const domInteractive = calcMilestone(rawTiming.domInteractive);

  // DOMContentLoaded = domContentLoadedEventEnd
  const domContentLoaded = calcMilestone(
    typeof rawTiming.domContentLoadedEventEnd === 'number' && rawTiming.domContentLoadedEventEnd > 0
      ? rawTiming.domContentLoadedEventEnd
      : null,
    'ms',
    'domContentLoadedEventEnd not emitted by engine'
  );

  // First Paint = first-paint entry
  const firstPaint = calcMilestone(
    rawTiming.firstPaint,
    'ms',
    rawTiming.firstPaint === null ? 'first-paint entry not emitted by engine' : undefined
  );

  // Layout+Paint = first-paint - responseEnd
  const layoutAndPaintDuration =
    rawTiming.firstPaint !== null && rawTiming.firstPaint > rawTiming.responseEnd
      ? rawTiming.firstPaint - rawTiming.responseEnd
      : null;
  const layoutAndPaint = calcMilestone(
    layoutAndPaintDuration,
    'ms',
    rawTiming.firstPaint === null ? 'first-paint unavailable' : undefined
  );

  // CDP Performance.getMetrics LayoutDuration on Chromium (unavailable elsewhere)
  let cdpLayoutDuration: MetricValue;
  if (browserName === 'chromium') {
    const cdpMetrics = await getPerformanceMetrics(context, page, browserName);
    if (cdpMetrics.applied && cdpMetrics.metrics && typeof cdpMetrics.metrics.LayoutDuration === 'number') {
      // CDP returns LayoutDuration in seconds, convert to ms
      cdpLayoutDuration = createMetric(cdpMetrics.metrics.LayoutDuration * 1000, 'ms', 'measured');
    } else {
      cdpLayoutDuration = createMetric(null, 'ms', 'unavailable', cdpMetrics.reason || 'LayoutDuration metric not found');
    }
  } else {
    cdpLayoutDuration = createMetric(null, 'ms', 'unavailable', 'Engine does not support Chrome DevTools Protocol');
  }

  return {
    totalNavigationTimeMs: createMetric(totalTime, 'ms', hasValidTotal ? 'measured' : 'unavailable'),
    segments: {
      prefetchQueue,
      redirect,
      dns,
      tcpConnect,
      tls,
      serverWait,
      contentDownload,
      domProcessing,
      loadEvent,
    },
    milestones: {
      ttfb,
      domInteractive,
      domContentLoaded,
      firstPaint,
      layoutAndPaint,
      cdpLayoutDurationMs: cdpLayoutDuration,
    },
  };
}

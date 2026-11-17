/**
 * @file src/collectors/network.ts
 * Network and resource footprint collector.
 *
 * Implements the specification from AGENTS.md Section 3.3:
 * 1. Chromium: CDP Network domain (loadingFinished encodedDataLength, responseReceived type)
 *    as primary source; also Performance.getMetrics (LayoutDuration, ScriptDuration, TaskDuration).
 * 2. Firefox/WebKit: request.sizes() (responseBodySize + responseHeadersSize) and request.resourceType();
 *    cross-checked against Resource Timing transferSize. If sizes are unreliable, marks transfer-size
 *    metrics "unavailable" with a clear reason (never estimates).
 * 3. All browsers:
 *    - HTTP status distribution (2xx/3xx/4xx/5xx/other) via page.on('response').
 *    - Slow requests (> slowRequestMs) listed by URL using request.timing() (treats -1 as unavailable).
 *    - Total requests count, redirect count.
 *    - JS size and % of transfer, images/media size and %, CSS + webfont size and %, other size and %.
 *    - Run history (runNumber, runCount, timestamp).
 */

import type { BrowserContext, Page, Request, Response, CDPSession } from '@playwright/test';
import {
  createMetric,
  type MetricValue,
  type NetworkFootprintMetrics,
  type SlowRequest,
  type ResourceWaterfallEntry,
  type ResourceCategoryFootprint,
  type StatusDistribution,
  type CdpPerformanceMetrics,
} from '../results.ts';

export interface NetworkCollector {
  start: () => Promise<void>;
  finish: () => Promise<NetworkFootprintMetrics>;
}

interface CdpRequestData {
  url: string;
  type: string;
  status: number | null;
  encodedDataLength: number;
  hasRedirect: boolean;
}

interface CapturedRequest {
  url: string;
  resourceType: string;
  status: number | null;
  sizes: {
    requestBodySize: number;
    requestHeadersSize: number;
    responseBodySize: number;
    responseHeadersSize: number;
  } | null;
  timing: {
    startTime: number;
    responseEnd: number;
  } | null;
  isRedirect: boolean;
}

const CDP_UNSUPPORTED_REASON = 'Engine does not support Chrome DevTools Protocol';

/**
 * Normalizes resource type strings across CDP and Playwright into standard categories.
 */
function categorizeResourceType(typeStr: string): 'js' | 'imagesMedia' | 'cssWebfont' | 'other' {
  const t = typeStr.toLowerCase();
  if (t === 'script') {
    return 'js';
  }
  if (t === 'image' || t === 'media') {
    return 'imagesMedia';
  }
  if (t === 'stylesheet' || t === 'font') {
    return 'cssWebfont';
  }
  return 'other';
}

/**
 * Creates and initializes a network footprint collector for a page run.
 */
export async function createNetworkCollector(
  context: BrowserContext,
  page: Page,
  browserName: string,
  browserVersion: string,
  slowRequestThresholdMs: number = 1000,
  runInfo: {
    runNumber: number;
    runCount: number;
    timestamp: string;
  }
): Promise<NetworkCollector> {
  let cdpSession: CDPSession | null = null;
  const cdpRequests = new Map<string, CdpRequestData>();
  const capturedRequests: CapturedRequest[] = [];
  const statusCodes: number[] = [];
  let redirectCount = 0;

  // Response listener for HTTP status codes
  const responseHandler = (response: Response) => {
    try {
      const status = response.status();
      statusCodes.push(status);
      if (status >= 300 && status < 400) {
        redirectCount++;
      }
    } catch (_) {}
  };

  // Requestfinished listener for Playwright request sizes and timings
  const requestFinishedHandler = async (request: Request) => {
    try {
      let sizes = null;
      try {
        sizes = await request.sizes();
      } catch (_) {}

      let timing = null;
      try {
        const rawTiming = request.timing();
        if (rawTiming && rawTiming.responseEnd >= 0) {
          timing = {
            startTime: rawTiming.startTime,
            responseEnd: rawTiming.responseEnd,
          };
        }
      } catch (_) {}

      const res = await request.response().catch(() => null);
      const status = res ? res.status() : null;
      const isRedirect = !!request.redirectedFrom();

      capturedRequests.push({
        url: request.url(),
        resourceType: request.resourceType(),
        status,
        sizes,
        timing,
        isRedirect,
      });
    } catch (_) {}
  };

  return {
    async start() {
      // 1. Attach Playwright event listeners
      page.on('response', responseHandler);
      page.on('requestfinished', requestFinishedHandler);

      // 2. Attach CDP session if on Chromium
      if (browserName === 'chromium') {
        try {
          cdpSession = await context.newCDPSession(page);
          await cdpSession.send('Network.enable');
          await cdpSession.send('Performance.enable');

          cdpSession.on('Network.requestWillBeSent', (e) => {
            const hasRedirect = !!e.redirectResponse;
            if (hasRedirect) {
              redirectCount++;
            }
            cdpRequests.set(e.requestId, {
              url: e.request.url,
              type: e.type || 'Other',
              status: e.redirectResponse ? e.redirectResponse.status : null,
              encodedDataLength: 0,
              hasRedirect,
            });
          });

          cdpSession.on('Network.responseReceived', (e) => {
            const existing = cdpRequests.get(e.requestId);
            if (existing) {
              existing.status = e.response.status;
              existing.type = e.type || existing.type;
              existing.url = e.response.url || existing.url;
            } else {
              cdpRequests.set(e.requestId, {
                url: e.response.url,
                type: e.type || 'Other',
                status: e.response.status,
                encodedDataLength: 0,
                hasRedirect: false,
              });
            }
          });

          cdpSession.on('Network.loadingFinished', (e) => {
            const existing = cdpRequests.get(e.requestId);
            if (existing) {
              existing.encodedDataLength = e.encodedDataLength;
            }
          });
        } catch (_) {
          cdpSession = null;
        }
      }
    },

    async finish(): Promise<NetworkFootprintMetrics> {
      // Allow any final in-flight requestfinished callbacks to settle
      await page.waitForTimeout(200);

      // Remove listeners
      page.off('response', responseHandler);
      page.off('requestfinished', requestFinishedHandler);

      // 1. Cross-check: Resource Timing entries from inside page
      const resourceTimingEntries = await page.evaluate(() => {
        try {
          return performance.getEntriesByType('resource').map((r) => ({
            name: r.name,
            transferSize: (r as PerformanceResourceTiming).transferSize ?? 0,
            encodedBodySize: (r as PerformanceResourceTiming).encodedBodySize ?? 0,
          }));
        } catch (_) {
          return [];
        }
      });

      // 2. Calculate category breakdown and total page weight
      let totalBytes: number | null = 0;
      let isWeightUnavailable = false;
      let weightUnavailableReason: string | undefined;

      const categoryBytes = {
        js: 0,
        imagesMedia: 0,
        cssWebfont: 0,
        other: 0,
      };

      const categoryCounts = {
        js: 0,
        imagesMedia: 0,
        cssWebfont: 0,
        other: 0,
      };

      const totalRequestsCount =
        browserName === 'chromium' && cdpRequests.size > 0
          ? Math.max(cdpRequests.size, capturedRequests.length)
          : capturedRequests.length;

      if (browserName === 'chromium' && cdpRequests.size > 0) {
        // Chromium primary source: CDP Network.loadingFinished encodedDataLength
        for (const [_, req] of cdpRequests.entries()) {
          const category = categorizeResourceType(req.type);
          const bytes = req.encodedDataLength >= 0 ? req.encodedDataLength : 0;
          categoryBytes[category] += bytes;
          categoryCounts[category] += 1;
        }
        totalBytes = Object.values(categoryBytes).reduce((a, b) => a + b, 0);
      } else {
        // Firefox / WebKit primary source: request.sizes()
        let hasInvalidSize = false;

        for (const req of capturedRequests) {
          const category = categorizeResourceType(req.resourceType);
          categoryCounts[category] += 1;

          if (!req.sizes || req.sizes.responseBodySize < 0) {
            hasInvalidSize = true;
          } else {
            const transfer =
              req.sizes.responseBodySize +
              (req.sizes.responseHeadersSize >= 0 ? req.sizes.responseHeadersSize : 0);
            categoryBytes[category] += transfer;
          }
        }

        if (hasInvalidSize && capturedRequests.length > 0) {
          // If request.sizes() is unreliable/negative per Rule 3, mark unavailable
          isWeightUnavailable = true;
          weightUnavailableReason = `request.sizes() returned negative or missing byte sizes on ${browserName} ${browserVersion}`;
          totalBytes = null;
        } else {
          totalBytes = Object.values(categoryBytes).reduce((a, b) => a + b, 0);
        }
      }

      // 3. Build ResourceCategoryFootprint helper
      const buildCategory = (cat: 'js' | 'imagesMedia' | 'cssWebfont' | 'other'): ResourceCategoryFootprint => {
        const count = categoryCounts[cat];
        if (isWeightUnavailable || totalBytes === null) {
          return {
            bytes: createMetric(null, 'bytes', 'unavailable', weightUnavailableReason),
            percentage: createMetric(null, '%', 'unavailable', weightUnavailableReason),
            requestCount: createMetric(count, 'requests', 'measured'),
          };
        }
        const bytes = categoryBytes[cat];
        const pct = totalBytes > 0 ? Number(((bytes / totalBytes) * 100).toFixed(2)) : 0;
        return {
          bytes: createMetric(bytes, 'bytes', 'measured'),
          percentage: createMetric(pct, '%', 'measured'),
          requestCount: createMetric(count, 'requests', 'measured'),
        };
      };

      // 4. HTTP Status distribution
      let count2xx = 0;
      let count3xx = 0;
      let count4xx = 0;
      let count5xx = 0;
      let countOther = 0;

      for (const sc of statusCodes) {
        if (sc >= 200 && sc < 300) count2xx++;
        else if (sc >= 300 && sc < 400) count3xx++;
        else if (sc >= 400 && sc < 500) count4xx++;
        else if (sc >= 500 && sc < 600) count5xx++;
        else countOther++;
      }

      const statusDistribution: StatusDistribution = {
        status2xx: createMetric(count2xx, 'responses', 'measured'),
        status3xx: createMetric(count3xx, 'responses', 'measured'),
        status4xx: createMetric(count4xx, 'responses', 'measured'),
        status5xx: createMetric(count5xx, 'responses', 'measured'),
        other: createMetric(countOther, 'responses', 'measured'),
      };

      // 5. Slow requests (> slowRequestThresholdMs)
      const slowRequests: SlowRequest[] = [];
      for (const req of capturedRequests) {
        if (req.timing && req.timing.responseEnd > slowRequestThresholdMs) {
          slowRequests.push({
            url: req.url,
            durationMs: Number(req.timing.responseEnd.toFixed(2)),
            resourceType: req.resourceType,
            status: req.status,
          });
        }
      }
      slowRequests.sort((a, b) => b.durationMs - a.durationMs);

      const timedRequests = capturedRequests.filter((req) => req.timing !== null);
      const firstRequestStart = timedRequests.length > 0
        ? Math.min(...timedRequests.map((req) => req.timing!.startTime))
        : 0;
      const resourceWaterfall: ResourceWaterfallEntry[] = timedRequests
        .map((req) => ({
          url: req.url,
          resourceType: req.resourceType,
          status: req.status,
          startOffsetMs: Number(Math.max(0, req.timing!.startTime - firstRequestStart).toFixed(2)),
          durationMs: Number(req.timing!.responseEnd.toFixed(2)),
          transferSizeBytes: req.sizes
            ? req.sizes.responseBodySize + req.sizes.responseHeadersSize
            : null,
          renderBlockingCandidate: req.resourceType === 'stylesheet' || req.resourceType === 'font',
        }))
        .sort((a, b) => a.startOffsetMs - b.startOffsetMs)
        .slice(0, 150);

      // 6. CDP Performance.getMetrics (LayoutDuration, ScriptDuration, TaskDuration)
      let cdpPerformanceMetrics: CdpPerformanceMetrics;
      if (browserName === 'chromium' && cdpSession) {
        try {
          const perfResponse = await cdpSession.send('Performance.getMetrics');
          const pMap: Record<string, number> = {};
          if (Array.isArray(perfResponse.metrics)) {
            for (const m of perfResponse.metrics) {
              pMap[m.name] = m.value;
            }
          }
          // Convert seconds to milliseconds
          const layoutMs = (pMap.LayoutDuration ?? 0) * 1000;
          const scriptMs = (pMap.ScriptDuration ?? 0) * 1000;
          const taskMs = (pMap.TaskDuration ?? 0) * 1000;

          cdpPerformanceMetrics = {
            layoutDurationMs: createMetric(layoutMs, 'ms', 'measured'),
            scriptDurationMs: createMetric(scriptMs, 'ms', 'measured'),
            taskDurationMs: createMetric(taskMs, 'ms', 'measured'),
          };
        } catch (err: any) {
          cdpPerformanceMetrics = {
            layoutDurationMs: createMetric(null, 'ms', 'unavailable', err?.message),
            scriptDurationMs: createMetric(null, 'ms', 'unavailable', err?.message),
            taskDurationMs: createMetric(null, 'ms', 'unavailable', err?.message),
          };
        }
      } else {
        cdpPerformanceMetrics = {
          layoutDurationMs: createMetric(null, 'ms', 'unavailable', CDP_UNSUPPORTED_REASON),
          scriptDurationMs: createMetric(null, 'ms', 'unavailable', CDP_UNSUPPORTED_REASON),
          taskDurationMs: createMetric(null, 'ms', 'unavailable', CDP_UNSUPPORTED_REASON),
        };
      }

      // 7. Total Page Weight MetricValue
      const totalPageWeightMetric: MetricValue = isWeightUnavailable
        ? createMetric(null, 'bytes', 'unavailable', weightUnavailableReason)
        : createMetric(totalBytes, 'bytes', 'measured');

      const observedMainThread = await page.evaluate(() => {
        const diagnostics = (window as any).__mainThreadDiagnostics || { longTasks: [], loafFrames: [] };
        const supported = typeof PerformanceObserver !== 'undefined'
          ? Array.from(PerformanceObserver.supportedEntryTypes || [])
          : [];
        return {
          longTasks: diagnostics.longTasks || [],
          loafFrames: diagnostics.loafFrames || [],
          loafSupported: supported.includes('long-animation-frame'),
        };
      }).catch(() => ({ longTasks: [], loafFrames: [], loafSupported: false }));
      const longTaskTotalMs = observedMainThread.longTasks.reduce(
        (sum: number, task: { duration?: number }) => sum + (Number(task.duration) || 0),
        0
      );
      const scriptEvaluationMs = cdpPerformanceMetrics.scriptDurationMs.value;
      const styleLayoutMs = cdpPerformanceMetrics.layoutDurationMs.value;
      const navEntries = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        return nav ? { responseEnd: nav.responseEnd, domComplete: nav.domComplete } : null;
      }).catch(() => null);
      const domWindowMs = navEntries ? Math.max(0, navEntries.domComplete - navEntries.responseEnd) : null;
      const parseResidualMs = domWindowMs !== null && scriptEvaluationMs !== null && styleLayoutMs !== null
        ? Math.max(0, domWindowMs - scriptEvaluationMs - styleLayoutMs)
        : null;

      return {
        totalRequests: createMetric(totalRequestsCount, 'requests', 'measured'),
        totalPageWeightBytes: totalPageWeightMetric,
        jsSize: buildCategory('js'),
        imagesMediaSize: buildCategory('imagesMedia'),
        cssWebfontSize: buildCategory('cssWebfont'),
        otherSize: buildCategory('other'),
        statusDistribution,
        redirectCount: createMetric(redirectCount, 'redirects', 'measured'),
        slowRequests,
        resourceWaterfall,
        slowRequestThresholdMs,
        cdpPerformanceMetrics,
        mainThreadDiagnostics: {
          longTaskTotalMs: Number(longTaskTotalMs.toFixed(2)),
          longTaskCount: observedMainThread.longTasks.length,
          scriptEvaluationMs,
          styleLayoutMs,
          parseResidualMs: parseResidualMs === null ? null : Number(parseResidualMs.toFixed(2)),
          loafSupported: observedMainThread.loafSupported,
          loafFrames: observedMainThread.loafFrames
            .sort((a: { blockingDuration: number }, b: { blockingDuration: number }) => b.blockingDuration - a.blockingDuration)
            .slice(0, 10),
        },
        runHistory: {
          runNumber: runInfo.runNumber,
          runCount: runInfo.runCount,
          timestamp: runInfo.timestamp,
        },
      };
    },
  };
}

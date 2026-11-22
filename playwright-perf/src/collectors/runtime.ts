/**
 * @file src/collectors/runtime.ts
 * Runtime and API health collector.
 *
 * Implements the specification from AGENTS.md Section 3.4:
 * 1. page.on('pageerror'): Uncaught page script exceptions.
 * 2. page.on('console'): Console messages of type 'error'.
 * 3. page.on('requestfailed'): Failed network requests (aborted, DNS failures, CORS errors, etc.).
 * 4. XHR / Fetch API tracking:
 *    - Per-call URL, method, status, response time (request.timing(), treating -1 as unavailable).
 *    - Per-run average latency and error rate.
 *    - Stores raw per-call latencies array so the aggregator can compute P95/P99 across runs with sample count n.
 * 5. Handles cross-browser differences: Firefox/WebKit may report failed requests or timings differently;
 *    honestly records observed behavior and marks unusable/negative values "unavailable".
 */

import type { Page, Request, ConsoleMessage } from '@playwright/test';
import {
  createMetric,
  type MetricValue,
  type RuntimeHealthMetrics,
  type PageErrorRecord,
  type ConsoleErrorRecord,
  type FailedRequestRecord,
  type ApiCallRecord,
  type ApiTimingBreakdown,
  type ApiSizesBreakdown,
} from '../results.ts';

export interface RuntimeCollector {
  start: () => Promise<void>;
  finish: () => Promise<RuntimeHealthMetrics>;
}

/**
 * Creates and initializes a runtime health collector for a page run.
 */
export async function createRuntimeCollector(page: Page): Promise<RuntimeCollector> {
  const pageErrors: PageErrorRecord[] = [];
  const consoleErrors: ConsoleErrorRecord[] = [];
  const failedRequests: FailedRequestRecord[] = [];
  const apiCalls: ApiCallRecord[] = [];
  const rawLatenciesMs: number[] = [];

  // 1. Listen for unhandled page exceptions
  const pageErrorHandler = (error: Error) => {
    pageErrors.push({
      message: error?.message || String(error),
      stack: error?.stack,
      timestamp: new Date().toISOString(),
    });
  };

  // 2. Listen for console error messages
  const consoleHandler = (message: ConsoleMessage) => {
    if (message.type() === 'error') {
      const loc = message.location();
      consoleErrors.push({
        text: message.text(),
        location: loc
          ? {
              url: loc.url || undefined,
              lineNumber: loc.lineNumber,
              columnNumber: loc.columnNumber,
            }
          : undefined,
        timestamp: new Date().toISOString(),
      });
    }
  };

  // 3. Listen for failed requests
  const requestFailedHandler = (request: Request) => {
    const failure = request.failure();
    const errorText = failure ? failure.errorText : 'Request failed';
    const resourceType = request.resourceType();
    const sanitizedUrl = request
      .url()
      .replace(
        /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
        '[REDACTED_JWT]'
      );

    failedRequests.push({
      url: sanitizedUrl,
      resourceType,
      method: request.method(),
      errorText,
      status: null,
      timestamp: new Date().toISOString(),
    });

    // Also register in apiCalls if it was xhr or fetch
    if (resourceType === 'xhr' || resourceType === 'fetch') {
      apiCalls.push({
        url: sanitizedUrl,
        method: request.method(),
        resourceType,
        status: null,
        durationMs: null,
        durationStatus: 'unavailable',
        failed: true,
        timestamp: new Date().toISOString(),
      });
    }
  };

  // 4. Listen for finished requests to capture completed XHR/Fetch API calls
  const requestFinishedHandler = async (request: Request) => {
    const resourceType = request.resourceType();
    if (resourceType === 'xhr' || resourceType === 'fetch') {
      let status: number | null = null;
      let statusText: string | undefined = undefined;
      let responseHeaders: Record<string, string> | undefined = undefined;

      try {
        const response = await request.response();
        if (response) {
          status = response.status();
          statusText = response.statusText();
          const allResHeaders = response.headers();
          const safeResKeys = ['content-type', 'cache-control', 'server', 'x-request-id', 'date', 'content-length', 'content-encoding'];
          const filteredRes: Record<string, string> = {};
          for (const k of safeResKeys) {
            if (allResHeaders[k]) filteredRes[k] = allResHeaders[k];
          }
          if (Object.keys(filteredRes).length > 0) {
            responseHeaders = filteredRes;
          }
        }
      } catch (_) {
        status = null;
      }

      // Safe request headers (exclude authorization / cookies)
      let requestHeaders: Record<string, string> | undefined = undefined;
      try {
        const allReqHeaders = request.headers();
        const safeReqKeys = ['accept', 'content-type', 'origin', 'user-agent', 'referer'];
        const filteredReq: Record<string, string> = {};
        for (const k of safeReqKeys) {
          if (allReqHeaders[k]) filteredReq[k] = allReqHeaders[k];
        }
        if (Object.keys(filteredReq).length > 0) {
          requestHeaders = filteredReq;
        }
      } catch (_) {
        // ignore
      }

      // Request body payload (e.g. POST JSON) — redact any embedded JWTs or secret tokens
      let postData: string | null = null;
      /* Request bodies are intentionally not persisted: they may contain credentials,
         holdings, balances, or user-entered values. */
      /*
      try {
        const rawBody = request.postData();
        if (rawBody) {
          const sanitizedBody = rawBody.replace(
            /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
            '[REDACTED_JWT]'
          );
          postData =
            sanitizedBody.length > 2000
              ? `${sanitizedBody.slice(0, 2000)}... (truncated)`
              : sanitizedBody;
        }
      } catch (_) {
        postData = null;
      }
      */

      // Query params & sanitized URL
      const queryParams: Record<string, string> = {};
      let sanitizedUrl = request.url();
      try {
        const parsedUrl = new URL(sanitizedUrl);
        for (const [k, v] of parsedUrl.searchParams.entries()) {
          const isSecret =
            /token|auth|password|secret|key|jwt|session/i.test(k) ||
            /^eyJ[A-Za-z0-9_-]{10,}\./.test(v);
          queryParams[k] = isSecret ? '[REDACTED]' : v;
          if (isSecret) {
            parsedUrl.searchParams.set(k, '[REDACTED]');
          }
        }
        sanitizedUrl = parsedUrl.toString();
      } catch (_) {
        // ignore
      }

      // Sizes breakdown (bytes)
      let sizesBreakdown: ApiSizesBreakdown | undefined = undefined;
      try {
        const rawSizes = await request.sizes();
        if (rawSizes) {
          const reqHeaders = rawSizes.requestHeadersSize >= 0 ? rawSizes.requestHeadersSize : null;
          const reqBody = rawSizes.requestBodySize >= 0 ? rawSizes.requestBodySize : null;
          const resHeaders = rawSizes.responseHeadersSize >= 0 ? rawSizes.responseHeadersSize : null;
          const resBody = rawSizes.responseBodySize >= 0 ? rawSizes.responseBodySize : null;
          const transfer = (resHeaders ?? 0) + (resBody ?? 0);
          sizesBreakdown = {
            requestHeadersSize: reqHeaders,
            requestBodySize: reqBody,
            responseHeadersSize: resHeaders,
            responseBodySize: resBody,
            transferSize: (resHeaders !== null || resBody !== null) ? transfer : null,
          };
        }
      } catch (_) {
        // ignore
      }

      // Timing breakdown (ms)
      let durationMs: number | null = null;
      let durationStatus: 'measured' | 'unavailable' = 'unavailable';
      let timingBreakdown: ApiTimingBreakdown | undefined = undefined;

      try {
        const timing = request.timing();
        // Rule: treat negative timing values as unavailable (e.g. -1 in Firefox mocked routes)
        if (timing && typeof timing.responseEnd === 'number' && timing.responseEnd >= 0) {
          durationMs = Number(timing.responseEnd.toFixed(2));
          durationStatus = 'measured';
          rawLatenciesMs.push(durationMs);

          const dns = (timing.domainLookupEnd >= 0 && timing.domainLookupStart >= 0)
            ? Number((timing.domainLookupEnd - timing.domainLookupStart).toFixed(2))
            : null;
          const tcp = (timing.connectEnd >= 0 && timing.connectStart >= 0)
            ? Number(((timing.secureConnectionStart > 0 ? timing.secureConnectionStart : timing.connectEnd) - timing.connectStart).toFixed(2))
            : null;
          const tls = (timing.secureConnectionStart > 0 && timing.connectEnd >= 0)
            ? Number((timing.connectEnd - timing.secureConnectionStart).toFixed(2))
            : null;
          const ttfb = (timing.responseStart >= 0 && timing.requestStart >= 0)
            ? Number((timing.responseStart - timing.requestStart).toFixed(2))
            : null;
          const download = (timing.responseEnd >= 0 && timing.responseStart >= 0)
            ? Number((timing.responseEnd - timing.responseStart).toFixed(2))
            : null;

          timingBreakdown = {
            dnsMs: dns,
            tcpMs: tcp,
            tlsMs: tls,
            ttfbMs: ttfb,
            downloadMs: download,
          };
        }
      } catch (_) {
        durationMs = null;
        durationStatus = 'unavailable';
      }

      const isFailed = status === null || status >= 400;

      apiCalls.push({
        url: sanitizedUrl,
        method: request.method(),
        resourceType,
        status,
        statusText: statusText || (status ? (status === 200 ? 'OK' : status === 202 ? 'Accepted' : String(status)) : undefined),
        durationMs,
        durationStatus,
        failed: isFailed,
        timestamp: new Date().toISOString(),
        queryParams: Object.keys(queryParams).length > 0 ? queryParams : undefined,
        timing: timingBreakdown,
        sizes: sizesBreakdown,
        requestHeaders,
        responseHeaders,
        postData,
      });
    }
  };

  return {
    async start() {
      page.on('pageerror', pageErrorHandler);
      page.on('console', consoleHandler);
      page.on('requestfailed', requestFailedHandler);
      page.on('requestfinished', requestFinishedHandler);
    },

    async finish(): Promise<RuntimeHealthMetrics> {
      // Settle pending requestfinished microtasks
      await page.waitForTimeout(100);

      page.off('pageerror', pageErrorHandler);
      page.off('console', consoleHandler);
      page.off('requestfailed', requestFailedHandler);
      page.off('requestfinished', requestFinishedHandler);

      const totalCallsCount = apiCalls.length;
      const failedCallsCount = apiCalls.filter((c) => c.failed).length;
      const errorRatePercent =
        totalCallsCount > 0 ? Number(((failedCallsCount / totalCallsCount) * 100).toFixed(2)) : 0;

      let averageLatencyMetric: MetricValue;
      if (rawLatenciesMs.length > 0) {
        const sum = rawLatenciesMs.reduce((a, b) => a + b, 0);
        const avg = Number((sum / rawLatenciesMs.length).toFixed(2));
        averageLatencyMetric = createMetric(avg, 'ms', 'measured');
      } else if (totalCallsCount === 0) {
        averageLatencyMetric = createMetric(
          null,
          'ms',
          'not_measured',
          'No XHR or Fetch API requests made during page run'
        );
      } else {
        averageLatencyMetric = createMetric(
          null,
          'ms',
          'unavailable',
          'Timing data (responseEnd) was -1 or unavailable for all API calls'
        );
      }

      return {
        pageErrors,
        consoleErrors,
        failedRequests,
        apiCalls: {
          totalCalls: createMetric(totalCallsCount, 'calls', 'measured'),
          failedCalls: createMetric(failedCallsCount, 'calls', 'measured'),
          errorRate: createMetric(errorRatePercent, '%', 'measured'),
          averageLatencyMs: averageLatencyMetric,
          rawLatenciesMs,
          sampleCount: rawLatenciesMs.length,
          calls: apiCalls,
        },
      };
    },
  };
}

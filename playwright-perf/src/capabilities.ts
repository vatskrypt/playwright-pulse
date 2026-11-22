/**
 * @file src/capabilities.ts
 * Probes browser engine capabilities at runtime.
 * Never hardcodes engine support: strictly detects supportedEntryTypes, CDP support,
 * request.sizes(), request.timing(), and PerformanceEntry availability.
 * Writes output to results/capabilities/<browser>.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Page, BrowserContext } from '@playwright/test';
import { assertProductionExecutionAllowed } from './productionGuard.ts';

export interface CapabilitiesReport {
  batchId?: string;
  browser: string;
  browserVersion: string;
  userAgent: string;
  timestamp: string;
  cdp: {
    supported: boolean;
    reason?: string;
  };
  supportedEntryTypes: string[];
  performanceEntries: {
    navigation: boolean;
    paint: boolean;
    resource: boolean;
  };
  requestSizes: {
    supported: boolean;
    sample?: {
      requestBodySize: number;
      responseBodySize: number;
      responseHeadersSize: number;
    };
    reason?: string;
  };
  requestTiming: {
    supported: boolean;
    sample?: any;
    reason?: string;
  };
}

/**
 * Probes the capabilities of the active browser and saves the report to disk.
 */
export async function probeCapabilities(
  page: Page,
  context: BrowserContext,
  browserName: string
): Promise<CapabilitiesReport> {
  const browserVersion = context.browser()?.version() || 'unknown';

  // 1. Probe CDP availability
  let cdpSupported = false;
  let cdpReason: string | undefined;
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.detach();
    cdpSupported = true;
  } catch (err: any) {
    cdpSupported = false;
    cdpReason = err?.message || 'CDP session creation failed on this engine';
  }

  // 2. Set up network capture to test request.sizes() and request.timing()
  let capturedRequest: any = null;
  const requestHandler = (req: any) => {
    // Capture first network request
    if (!capturedRequest && req.url().startsWith('http')) {
      capturedRequest = req;
    }
  };
  page.on('requestfinished', requestHandler);

  // Navigate to an accessible real page (e.g., https://vestmind.in/fire-number or fast endpoint)
  const targetUrl = process.env.CAPABILITY_PROBE_URL || 'https://vestmind.in/fire-number';
  assertProductionExecutionAllowed(targetUrl);
  await page.goto(targetUrl, {
    waitUntil: 'load',
    timeout: 30000,
  });

  page.off('requestfinished', requestHandler);

  // 3. Probe in-browser Performance APIs
  const browserEval = await page.evaluate(() => {
    const supportedTypes =
      typeof PerformanceObserver !== 'undefined' &&
      Array.isArray(PerformanceObserver.supportedEntryTypes)
        ? Array.from(PerformanceObserver.supportedEntryTypes)
        : [];

    const navEntries = performance.getEntriesByType('navigation');
    const paintEntries = performance.getEntriesByType('paint');
    const resourceEntries = performance.getEntriesByType('resource');

    return {
      userAgent: navigator.userAgent,
      supportedEntryTypes: supportedTypes,
      performanceEntries: {
        navigation: navEntries.length > 0,
        paint: paintEntries.length > 0,
        resource: resourceEntries.length > 0,
      },
    };
  });

  // 4. Probe request.sizes()
  let requestSizesSupported = false;
  let sizesReason: string | undefined;
  let sampleSizes: any = undefined;

  if (capturedRequest) {
    try {
      const sizes = await capturedRequest.sizes();
      sampleSizes = sizes;
      // In Playwright, unusable/unsupported sizes return -1
      if (sizes.responseBodySize >= 0 || sizes.responseHeadersSize >= 0) {
        requestSizesSupported = true;
      } else {
        requestSizesSupported = false;
        sizesReason = 'Engine returned -1 for request/response sizes';
      }
    } catch (err: any) {
      requestSizesSupported = false;
      sizesReason = err?.message || 'request.sizes() threw an exception';
    }
  } else {
    requestSizesSupported = false;
    sizesReason = 'No HTTP request captured during probe';
  }

  // 5. Probe request.timing()
  let requestTimingSupported = false;
  let timingReason: string | undefined;
  let sampleTiming: any = undefined;

  if (capturedRequest) {
    try {
      const timing = capturedRequest.timing();
      sampleTiming = timing;
      if (timing && typeof timing.responseEnd === 'number' && timing.responseEnd >= 0) {
        requestTimingSupported = true;
      } else {
        requestTimingSupported = false;
        timingReason = 'Engine returned invalid or negative timing values';
      }
    } catch (err: any) {
      requestTimingSupported = false;
      timingReason = err?.message || 'request.timing() threw an exception';
    }
  } else {
    requestTimingSupported = false;
    timingReason = 'No HTTP request captured during probe';
  }

  const report: CapabilitiesReport = {
    batchId: process.env.PULSE_BATCH_ID || undefined,
    browser: browserName,
    browserVersion,
    userAgent: browserEval.userAgent,
    timestamp: new Date().toISOString(),
    cdp: {
      supported: cdpSupported,
      reason: cdpReason,
    },
    supportedEntryTypes: browserEval.supportedEntryTypes,
    performanceEntries: browserEval.performanceEntries,
    requestSizes: {
      supported: requestSizesSupported,
      sample: sampleSizes,
      reason: sizesReason,
    },
    requestTiming: {
      supported: requestTimingSupported,
      sample: sampleTiming,
      reason: timingReason,
    },
  };

  // Write report to results/capabilities/<browser>.json
  const outDir = path.resolve(process.cwd(), 'results/capabilities');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const filePath = path.join(outDir, `${browserName}.json`);
  fs.writeFileSync(filePath, JSON.stringify(report, null, 2), 'utf-8');
  console.log(`[Capabilities] Wrote runtime capabilities for ${browserName} to ${filePath}`);

  return report;
}

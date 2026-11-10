/**
 * @file src/cdp.ts
 * Chrome DevTools Protocol (CDP) helpers for throttling and low-level metrics.
 *
 * Strictly Chromium-only:
 * On non-Chromium engines (Firefox, WebKit), these functions are safe no-ops
 * that return `{ applied: false, reason: "Engine does not support Chrome DevTools Protocol" }`,
 * and NEVER throw exceptions.
 */

import type { BrowserContext, Page, CDPSession } from '@playwright/test';

export interface ThrottlingResult {
  applied: boolean;
  reason?: string;
}

export interface CdpMetricsResult {
  applied: boolean;
  metrics?: Record<string, number>;
  reason?: string;
}

const CDP_UNSUPPORTED_REASON = 'Engine does not support Chrome DevTools Protocol';

// Cache active CDPSessions per page to avoid redundant session creation
const sessionCache = new WeakMap<Page, CDPSession>();

async function getOrCreateSession(context: BrowserContext, page: Page): Promise<CDPSession> {
  const existing = sessionCache.get(page);
  if (existing) {
    return existing;
  }
  const session = await context.newCDPSession(page);
  sessionCache.set(page, session);
  return session;
}

/**
 * Emulates network conditions (latency, download/upload throughput, offline).
 */
export async function emulateNetworkConditions(
  context: BrowserContext,
  page: Page,
  browserName: string,
  networkConfig?: {
    offline?: boolean;
    latency?: number;
    downloadThroughput?: number;
    uploadThroughput?: number;
  }
): Promise<ThrottlingResult> {
  if (browserName !== 'chromium') {
    return { applied: false, reason: CDP_UNSUPPORTED_REASON };
  }

  if (!networkConfig) {
    return { applied: false, reason: 'No network throttling profile specified' };
  }

  try {
    const cdp = await getOrCreateSession(context, page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: networkConfig.offline ?? false,
      latency: networkConfig.latency ?? 0,
      downloadThroughput: networkConfig.downloadThroughput ?? -1,
      uploadThroughput: networkConfig.uploadThroughput ?? -1,
    });
    return { applied: true };
  } catch (err: any) {
    return { applied: false, reason: err?.message || 'Failed to emulate network conditions via CDP' };
  }
}

/**
 * Sets CPU throttling rate (e.g. 4 for 4x slowdown).
 */
export async function setCPUThrottlingRate(
  context: BrowserContext,
  page: Page,
  browserName: string,
  rate: number
): Promise<ThrottlingResult> {
  if (browserName !== 'chromium') {
    return { applied: false, reason: CDP_UNSUPPORTED_REASON };
  }

  try {
    const cdp = await getOrCreateSession(context, page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    return { applied: true };
  } catch (err: any) {
    return { applied: false, reason: err?.message || 'Failed to set CPU throttling rate via CDP' };
  }
}

/**
 * Retrieves low-level Chromium performance metrics via Performance.getMetrics.
 */
export async function getPerformanceMetrics(
  context: BrowserContext,
  page: Page,
  browserName: string
): Promise<CdpMetricsResult> {
  if (browserName !== 'chromium') {
    return { applied: false, reason: CDP_UNSUPPORTED_REASON };
  }

  try {
    const cdp = await getOrCreateSession(context, page);
    await cdp.send('Performance.enable');
    const response = await cdp.send('Performance.getMetrics');
    const metricsMap: Record<string, number> = {};
    if (Array.isArray(response.metrics)) {
      for (const m of response.metrics) {
        metricsMap[m.name] = m.value;
      }
    }
    return { applied: true, metrics: metricsMap };
  } catch (err: any) {
    return { applied: false, reason: err?.message || 'Failed to retrieve CDP Performance metrics' };
  }
}

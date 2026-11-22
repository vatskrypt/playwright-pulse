import type { Frame, Page } from '@playwright/test';
import type { FrameMetricObservation, MetricValue } from './results.ts';

function originOf(url: string): string | null {
  try {
    const origin = new URL(url).origin;
    // about:srcdoc and other opaque documents expose the literal "null"
    // origin. Keep that as an unavailable origin rather than a real origin.
    return origin === 'null' ? null : origin;
  } catch { return null; }
}
function documentId(frameId: string, url: string, navigationStart: number | null): string {
  const input = `${frameId}|${url}|${navigationStart ?? 'unknown'}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) hash = Math.imul(hash ^ input.charCodeAt(i), 16777619);
  return `frame-doc-${(hash >>> 0).toString(16)}`;
}
function metric(value: unknown, unit: string, unsupported: boolean, reason: string): MetricValue {
  if (unsupported) return { value: null, unit, status: 'unsupported', reason: 'browser-api-unsupported' };
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return { value: null, unit, status: 'unavailable', reason };
  return { value: Number(value.toFixed(2)), unit, status: 'measured' };
}

export interface FrameCollectionOptions { frameId: string; frameSelector: string; browserProject: string; }

/** Collects only privacy-safe timing metadata from a synthetic/local frame. */
export async function collectFrameWebVitals(page: Page, frame: Frame, options: FrameCollectionOptions): Promise<FrameMetricObservation[]> {
  const measuredAt = new Date().toISOString();
  const data = await frame.evaluate(() => {
    const supported = typeof PerformanceObserver !== 'undefined' && Array.isArray(PerformanceObserver.supportedEntryTypes) ? Array.from(PerformanceObserver.supportedEntryTypes) : [];
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const lcp = performance.getEntriesByType('largest-contentful-paint').at(-1) as PerformanceEntry | undefined;
    const fcp = performance.getEntriesByName('first-contentful-paint', 'paint')[0];
    const shifts = performance.getEntriesByType('layout-shift') as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>;
    const events = performance.getEntriesByType('event') as Array<PerformanceEntry & { duration?: number; interactionId?: number }>;
    const qualifyingShifts = shifts.filter((e) => !e.hadRecentInput);
    return { supported, navStart: nav?.startTime ?? null, lcp: lcp?.startTime ?? null, fcp: fcp?.startTime ?? null, cls: qualifyingShifts.length ? qualifyingShifts.reduce((sum, e) => sum + Number(e.value || 0), 0) : null, inp: events.filter((e) => e.interactionId).reduce((max, e) => Math.max(max, Number(e.duration || 0)), 0), ttfb: nav?.responseStart ?? null, url: location.href };
  });
  const origin = originOf(data.url);
  const id = documentId(options.frameId, data.url, data.navStart);
  const make = (name: FrameMetricObservation['metricName'], value: unknown, unit: string, api: string): FrameMetricObservation => ({ observationScope: 'frame', frameId: options.frameId, frameSelector: options.frameSelector, frameOrigin: origin, documentId: id, browserProject: options.browserProject, metricName: name, metric: metric(value, unit, !data.supported.includes(api), 'no-observation'), measuredAt, apiSupported: data.supported.includes(api), collectorAvailable: true });
  return [make('LCP', data.lcp, 'ms', 'largest-contentful-paint'), make('CLS', data.cls, '', 'layout-shift'), make('FCP', data.fcp, 'ms', 'paint'), make('INP', data.inp || null, 'ms', 'event'), make('TTFB', data.ttfb, 'ms', 'navigation')];
}

export async function collectFrameWebVitalsBySelector(page: Page, selector: string, options: Omit<FrameCollectionOptions, 'frameSelector'>): Promise<FrameMetricObservation[]> {
  const handle = page.locator(selector).first();
  if (await handle.count() === 0) return [];
  const element = await handle.elementHandle();
  if (!element) return [];
  const frame = await element.contentFrame();
  if (!frame) return [];
  return collectFrameWebVitals(page, frame, { ...options, frameSelector: selector });
}

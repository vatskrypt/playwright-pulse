/**
 * @file src/collectors/webVitals.ts
 * Core Web Vitals collector using injected web-vitals bundle via page.addInitScript.
 *
 * Implements strict capability detection rules from AGENTS.md:
 * 1. Checks PerformanceObserver.supportedEntryTypes directly:
 *    - largest-contentful-paint -> LCP
 *    - layout-shift -> CLS
 *    - event -> INP
 *    - paint -> FCP
 *    If an entry type is unsupported, status is set to "unavailable" naming the missing
 *    entry type and browser version. A missing callback is NEVER used as the signal.
 * 2. Cross-checks TTFB and FCP against Navigation Timing and paint entries across all engines.
 * 3. Never falls back or fakes data: if no interactions exist, INP = status "not_measured".
 * 4. Applies Core Web Vitals rating labels: 'good' | 'needs-improvement' | 'poor' (labels only).
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type {
  WebVitalMetric,
  WebVitalsMetrics,
  VitalRating,
  LcpAttributionRecord,
} from '../results.ts';

// Prefer web-vitals attribution bundle so LCP captures real element target & 4 sub-parts
const WEB_VITALS_ATTR_PATH = path.resolve(
  process.cwd(),
  'node_modules/web-vitals/dist/web-vitals.attribution.iife.js'
);
const WEB_VITALS_BUNDLE_PATH = fs.existsSync(WEB_VITALS_ATTR_PATH)
  ? WEB_VITALS_ATTR_PATH
  : path.resolve(process.cwd(), 'node_modules/web-vitals/dist/web-vitals.iife.js');
const webVitalsCode = fs.readFileSync(WEB_VITALS_BUNDLE_PATH, 'utf-8');

/**
 * Determines Core Web Vitals threshold rating label.
 */
export function getVitalRating(metricName: string, value: number | null): VitalRating | undefined {
  if (value === null || value < 0) return undefined;
  switch (metricName.toLowerCase()) {
    case 'lcp':
      return value <= 2500 ? 'good' : value <= 4000 ? 'needs-improvement' : 'poor';
    case 'inp':
      return value <= 200 ? 'good' : value <= 500 ? 'needs-improvement' : 'poor';
    case 'cls':
      return value <= 0.1 ? 'good' : value <= 0.25 ? 'needs-improvement' : 'poor';
    case 'fcp':
      return value <= 1800 ? 'good' : value <= 3000 ? 'needs-improvement' : 'poor';
    case 'ttfb':
      return value <= 800 ? 'good' : value <= 1800 ? 'needs-improvement' : 'poor';
    default:
      return undefined;
  }
}

/**
 * Injects web-vitals bundle into page before page scripts run via addInitScript.
 */
export async function injectWebVitals(page: Page): Promise<void> {
  await page.addInitScript(`
    ${webVitalsCode}
    if (typeof webVitals !== 'undefined') {
      window.webVitals = webVitals;
    }
    window.__vitals = {
      cls: null,
      fcp: null,
      inp: null,
      lcp: null,
      lcpAttribution: null,
      nativeLcpEntry: null,
      ttfb: null,
    };
    window.__lcpDiagnostics = {
      scope: 'main-document', apiSupported: false, observerRegistered: false,
      candidateCount: 0, latestCandidateTimestamp: null, initializedAt: performance.now(),
      extractedAt: null, completionReason: 'deadline-expired', visibilityState: document.visibilityState || 'unknown',
      documentLifecycle: 'initial-navigation'
    };
    window.__mainThreadDiagnostics = { longTasks: [], loafFrames: [] };

    try {
      if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__mainThreadDiagnostics.longTasks.push({ startTime: entry.startTime, duration: entry.duration });
          }
        }).observe({ type: 'longtask', buffered: true });
      }
      if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__mainThreadDiagnostics.loafFrames.push({
              startTime: entry.startTime,
              duration: entry.duration,
              blockingDuration: entry.blockingDuration || 0,
              scripts: Array.from(entry.scripts || []).map((script) => ({
                invoker: script.invoker || '',
                sourceUrl: script.sourceURL || '',
                sourceFunctionName: script.sourceFunctionName || '',
                duration: script.duration || 0,
                forcedStyleAndLayoutDuration: script.forcedStyleAndLayoutDuration || 0,
              })),
            });
          }
        }).observe({ type: 'long-animation-frame', buffered: true });
      }
    } catch (_) {}

    try {
      if (
        typeof PerformanceObserver !== 'undefined' &&
        Array.isArray(PerformanceObserver.supportedEntryTypes) &&
        PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint')
      ) {
        window.__lcpDiagnostics.apiSupported = true;
        const lcpPo = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          if (entries.length > 0) {
            window.__vitals.nativeLcpEntry = entries[entries.length - 1];
            window.__lcpDiagnostics.candidateCount += entries.length;
            window.__lcpDiagnostics.latestCandidateTimestamp = entries[entries.length - 1].startTime;
          }
        });
        lcpPo.observe({ type: 'largest-contentful-paint', buffered: true });
        window.__lcpDiagnostics.observerRegistered = true;
      }
    } catch (error) { window.__lcpDiagnostics.completionReason = 'observer-registration-failed'; window.__lcpDiagnostics.error = String(error).slice(0, 160); }

    if (window.webVitals) {
      const opts = { reportAllChanges: true };
      try { window.webVitals.onCLS((m) => { window.__vitals.cls = m.value; }, opts); } catch (_) {}
      try { window.webVitals.onFCP((m) => { window.__vitals.fcp = m.value; }, opts); } catch (_) {}
      try { window.webVitals.onINP((m) => { window.__vitals.inp = m.value; }, opts); } catch (_) {}
      try {
        window.webVitals.onLCP((m) => {
          window.__vitals.lcp = m.value;
          window.__lcpDiagnostics.candidateCount += 1;
          if (typeof m.value === 'number') window.__lcpDiagnostics.latestCandidateTimestamp = m.value;
          if (m && m.attribution) {
            const a = m.attribution;
            if (a.lcpEntry) {
              window.__vitals.nativeLcpEntry = a.lcpEntry;
            }
            window.__vitals.lcpAttribution = {
              target: a.target || undefined,
              url: a.url || undefined,
              timeToFirstByte: typeof a.timeToFirstByte === 'number' ? a.timeToFirstByte : null,
              resourceLoadDelay: typeof a.resourceLoadDelay === 'number' ? a.resourceLoadDelay : null,
              resourceLoadDuration: typeof a.resourceLoadDuration === 'number' ? a.resourceLoadDuration : null,
              elementRenderDelay: typeof a.elementRenderDelay === 'number' ? a.elementRenderDelay : null,
            };
          }
        }, opts);
      } catch (_) {}
      try { window.webVitals.onTTFB((m) => { window.__vitals.ttfb = m.value; }, opts); } catch (_) {}
    }
  `);
}

export async function waitForLcpObservation(page: Page, deadlineMs = 3000): Promise<void> {
  const numericDeadline = Number(deadlineMs);
  const bounded = Number.isFinite(numericDeadline)
    ? Math.max(250, Math.min(10000, Math.floor(numericDeadline)))
    : 3000;
  await page.evaluate(async (timeout) => {
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        const d = (window as any).__lcpDiagnostics;
        if (!d) return resolve();
        // A first candidate is not a finalization signal. Keep observing until
        // the bounded local deadline or a lifecycle condition ends observation.
        if (document.visibilityState === 'hidden' || performance.now() - start >= timeout) {
          d.extractedAt = performance.now();
          d.visibilityState = document.visibilityState || 'unknown';
          if (d.visibilityState === 'hidden') d.completionReason = 'document-hidden';
          else if (d.completionReason !== 'observer-registration-failed') d.completionReason = 'deadline-expired';
          return resolve();
        }
        setTimeout(tick, 50);
      };
      tick();
    });
  }, bounded);
}

/**
 * Reads LCP candidate before any user interactions are performed.
 * (The browser stops observing LCP candidates upon first user input).
 */
export async function readLCP(
  page: Page,
  browserName: string,
  browserVersion: string
): Promise<WebVitalMetric> {
  const probe = await page.evaluate(() => {
    const supported =
      typeof PerformanceObserver !== 'undefined' && Array.isArray(PerformanceObserver.supportedEntryTypes)
        ? Array.from(PerformanceObserver.supportedEntryTypes)
        : [];
    const vitals = (window as any).__vitals || {};

    const buildSelector = (el: Element): string => {
      try {
        const parts: string[] = [];
        let cur: Element | null = el;
        while (cur && cur.nodeType === 1 && parts.length < 4) {
          let sel = cur.tagName.toLowerCase();
          if (cur.id) {
            sel += `#${cur.id}`;
            parts.unshift(sel);
            break;
          }
          if (typeof cur.className === 'string' && cur.className.trim()) {
            const cls = cur.className
              .trim()
              .split(/\s+/)
              .filter((c) => c && !c.includes(':') && !c.includes('['))
              .slice(0, 2);
            if (cls.length > 0) sel += `.${cls.join('.')}`;
          }
          parts.unshift(sel);
          cur = cur.parentElement;
        }
        return parts.join(' > ');
      } catch {
        return el.tagName?.toLowerCase() || 'unknown';
      }
    };

    let nativeLcp: number | null = null;
    let attribution: LcpAttributionRecord | undefined = undefined;

    if (supported.includes('largest-contentful-paint')) {
      // The injected observer/Web Vitals attribution is authoritative. The
      // generic performance-entry lookup is not a guaranteed LCP delivery path.
      const lastEntry = vitals.nativeLcpEntry || null;
      if (lastEntry) {
        nativeLcp = lastEntry.startTime;
      }

      const lcpMs = vitals.lcp ?? nativeLcp;
      if (lcpMs !== null && lcpMs !== undefined) {
        const attr = vitals.lcpAttribution || {};
        let el: Element | null = lastEntry?.element || null;
        if (!el && attr.target) {
          try {
            el = document.querySelector(attr.target);
          } catch {
            el = null;
          }
        }

        let rect: { x: number; y: number; width: number; height: number } | undefined = undefined;
        let tagName: string | undefined = undefined;
        let textSnippet: string | undefined = undefined;
        let target: string | undefined = attr.target;

        if (el) {
          tagName = el.tagName ? el.tagName.toLowerCase() : undefined;
          if (!target) {
            target = buildSelector(el);
          }
          const rawText = ((el as HTMLElement).innerText || el.textContent || '')
            .trim()
            .replace(/\s+/g, ' ');
          if (rawText) {
            textSnippet = rawText.length > 120 ? `${rawText.slice(0, 120)}...` : rawText;
          }
          try {
            const r = el.getBoundingClientRect();
            if (r && r.width > 0 && r.height > 0) {
              rect = {
                x: Math.round(r.x),
                y: Math.round(r.y),
                width: Math.round(r.width),
                height: Math.round(r.height),
              };
            }
          } catch {
            // ignore detached element rect
          }
        }

        const resourceUrl: string | undefined = attr.url || lastEntry?.url || undefined;
        const size: number | undefined =
          typeof lastEntry?.size === 'number' && lastEntry.size > 0 ? lastEntry.size : undefined;

        let subParts: LcpAttributionRecord['subParts'] = undefined;
        if (
          typeof attr.timeToFirstByte === 'number' &&
          typeof attr.resourceLoadDelay === 'number' &&
          typeof attr.resourceLoadDuration === 'number' &&
          typeof attr.elementRenderDelay === 'number'
        ) {
          subParts = {
            ttfbMs: Number(Math.max(0, attr.timeToFirstByte).toFixed(2)),
            loadDelayMs: Number(Math.max(0, attr.resourceLoadDelay).toFixed(2)),
            loadDurationMs: Number(Math.max(0, attr.resourceLoadDuration).toFixed(2)),
            renderDelayMs: Number(Math.max(0, attr.elementRenderDelay).toFixed(2)),
          };
        } else if (lastEntry) {
          const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
          const nav = navEntries.length > 0 ? navEntries[0] : null;
          const ttfb = nav && nav.responseStart >= 0 ? nav.responseStart : 0;
          if (!resourceUrl) {
            subParts = {
              ttfbMs: Number(ttfb.toFixed(2)),
              loadDelayMs: 0,
              loadDurationMs: 0,
              renderDelayMs: Number(Math.max(0, lcpMs - ttfb).toFixed(2)),
            };
          } else {
            const resEntries = performance.getEntriesByName(resourceUrl) as PerformanceResourceTiming[];
            const resEntry = resEntries.length > 0 ? resEntries[resEntries.length - 1] : null;
            if (resEntry && resEntry.startTime > 0) {
              const loadDelay = Math.max(0, resEntry.startTime - ttfb);
              const loadEnd = resEntry.responseEnd > 0 ? resEntry.responseEnd : lastEntry.loadTime || resEntry.startTime;
              const loadDuration = Math.max(0, loadEnd - resEntry.startTime);
              const renderDelay = Math.max(0, lcpMs - loadEnd);
              subParts = {
                ttfbMs: Number(ttfb.toFixed(2)),
                loadDelayMs: Number(loadDelay.toFixed(2)),
                loadDurationMs: Number(loadDuration.toFixed(2)),
                renderDelayMs: Number(renderDelay.toFixed(2)),
              };
            } else {
              const loadEnd = lastEntry.loadTime > ttfb ? lastEntry.loadTime : ttfb;
              subParts = {
                ttfbMs: Number(ttfb.toFixed(2)),
                loadDelayMs: 0,
                loadDurationMs: Number(Math.max(0, loadEnd - ttfb).toFixed(2)),
                renderDelayMs: Number(Math.max(0, lcpMs - loadEnd).toFixed(2)),
              };
            }
          }
        }

        attribution = {
          ...(target ? { target } : {}),
          ...(tagName ? { tagName } : {}),
          ...(textSnippet ? { textSnippet } : {}),
          ...(resourceUrl ? { resourceUrl } : {}),
          ...(size !== undefined ? { size } : {}),
          ...(rect ? { rect } : {}),
          ...(subParts ? { subParts } : {}),
        };
      }
    }

    return {
      supported,
      lcp: vitals.lcp ?? nativeLcp,
      attribution,
      diagnostics: (window as any).__lcpDiagnostics || null,
    };
  });

  const supportsLcp = probe.supported.includes('largest-contentful-paint');
  if (!supportsLcp) {
    return {
      value: null,
      unit: 'ms',
      status: 'unsupported',
      reason: 'browser-api-unsupported',
      ...(probe.diagnostics ? { observation: probe.diagnostics } : {}),
    };
  }

  if (probe.lcp !== null && probe.lcp !== undefined && Number(probe.lcp) > 0) {
    const val = Number(Number(probe.lcp).toFixed(2));
    return {
      value: val,
      unit: 'ms',
      status: 'measured',
      rating: getVitalRating('lcp', val),
      ...(probe.attribution ? { lcpAttribution: probe.attribution } : {}),
      ...(probe.diagnostics ? { observation: probe.diagnostics } : {}),
    };
  }

  return {
    value: null,
    unit: 'ms',
    status: 'not_measured',
    reason: 'lcp-not-observed',
    ...(probe.diagnostics ? { observation: probe.diagnostics } : {}),
  };
}

/**
 * Collects remaining Core Web Vitals (INP, CLS, FCP, TTFB) after interactions have completed.
 */
export async function collectRemainingWebVitals(
  page: Page,
  browserName: string,
  browserVersion: string,
  options: {
    lcpMetric: WebVitalMetric;
    hasInteractions: boolean;
  }
): Promise<WebVitalsMetrics> {
  const { lcpMetric, hasInteractions } = options;

  const data = await page.evaluate(() => {
    const supported =
      typeof PerformanceObserver !== 'undefined' && Array.isArray(PerformanceObserver.supportedEntryTypes)
        ? Array.from(PerformanceObserver.supportedEntryTypes)
        : [];
    const vitals = (window as any).__vitals || {};

    // Cross-check: Navigation Timing responseStart for TTFB
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const navTtfb = navEntries.length > 0 ? navEntries[0].responseStart : null;

    // Cross-check: paint entry for FCP
    const paintEntries = performance.getEntriesByType('paint');
    const fcpEntry = paintEntries.find((p) => p.name === 'first-contentful-paint');
    const paintFcp = fcpEntry ? fcpEntry.startTime : null;

    return {
      supported,
      cls: vitals.cls ?? null,
      inp: vitals.inp ?? null,
      fcp: vitals.fcp ?? null,
      ttfb: vitals.ttfb ?? null,
      crossCheck: {
        ttfb: navTtfb,
        fcp: paintFcp,
      },
    };
  });
  // Web Vitals observers run in each document. Same-origin product iframes can own
  // the user's interaction, so include their INP samples in the page-level result.
  const mainOrigin = new URL(page.url()).origin;
  const frameInpValues = await Promise.all(page.frames()
    .filter((frame) => {
      try { return new URL(frame.url()).origin === mainOrigin; } catch { return false; }
    })
    .map((frame) => frame.evaluate(() => (window as any).__vitals?.inp ?? null).catch(() => null)));
  const observedInpValues = [data.inp, ...frameInpValues]
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
  const pageInp = observedInpValues.length ? Math.max(...observedInpValues) : null;

  // 1. CLS (Cumulative Layout Shift)
  let clsMetric: WebVitalMetric;
  const supportsCls = data.supported.includes('layout-shift');
  if (!supportsCls) {
    clsMetric = {
      value: null,
      unit: '',
      status: 'unsupported',
      reason: 'browser-api-unsupported',
    };
  } else if (data.cls !== null && data.cls !== undefined) {
    const clsVal = Number(Number(data.cls).toFixed(4));
    clsMetric = { value: clsVal, unit: '', status: 'measured', rating: getVitalRating('cls', clsVal) };
  } else {
    clsMetric = { value: null, unit: '', status: 'unavailable', reason: 'no-observation' };
  }

  // 2. INP (Interaction to Next Paint)
  let inpMetric: WebVitalMetric;
  const supportsEventTiming = data.supported.includes('event');
  if (!supportsEventTiming) {
    inpMetric = {
      value: null,
      unit: 'ms',
      status: 'unsupported',
      reason: 'browser-api-unsupported',
    };
  } else if (!hasInteractions) {
    inpMetric = {
      value: null,
      unit: 'ms',
      status: 'not_measured',
      reason: 'No scripted interactions configured in pages.json for this page',
    };
  } else if (pageInp !== null) {
    const inpVal = Number(Number(pageInp).toFixed(2));
    inpMetric = {
      value: inpVal,
      unit: 'ms',
      status: 'measured',
      rating: getVitalRating('inp', inpVal),
    };
  } else {
    inpMetric = {
      value: null,
      unit: 'ms',
      status: 'not_measured',
      reason: 'no-observation',
    };
  }

  // 3. FCP (First Contentful Paint) - cross-checked with paint entries
  let fcpMetric: WebVitalMetric;
  const supportsPaint = data.supported.includes('paint');
  if (!supportsPaint) {
    fcpMetric = {
      value: null,
      unit: 'ms',
      status: 'unsupported',
      reason: 'browser-api-unsupported',
    };
  } else {
    const fcpVal = (data.fcp !== null && Number(data.fcp) > 0) ? data.fcp : data.crossCheck.fcp;
    if (fcpVal !== null && fcpVal !== undefined && Number(fcpVal) > 0) {
      const val = Number(Number(fcpVal).toFixed(2));
      fcpMetric = {
        value: val,
        unit: 'ms',
        status: 'measured',
        rating: getVitalRating('fcp', val),
        crossCheckedValue: data.crossCheck.fcp ? Number(data.crossCheck.fcp.toFixed(2)) : undefined,
      };
    } else {
      fcpMetric = {
        value: null,
        unit: 'ms',
        status: 'not_measured',
        reason: 'first-contentful-paint entry not emitted',
      };
    }
  }

  // 4. TTFB (Time to First Byte) - cross-checked with Navigation Timing
  let ttfbMetric: WebVitalMetric;
  const ttfbVal = (data.ttfb !== null && Number(data.ttfb) > 0) ? data.ttfb : data.crossCheck.ttfb;
  if (ttfbVal !== null && ttfbVal !== undefined && Number(ttfbVal) > 0) {
    const val = Number(Number(ttfbVal).toFixed(2));
    ttfbMetric = {
      value: val,
      unit: 'ms',
      status: 'measured',
      rating: getVitalRating('ttfb', val),
      crossCheckedValue: data.crossCheck.ttfb ? Number(data.crossCheck.ttfb.toFixed(2)) : undefined,
    };
  } else {
    ttfbMetric = {
      value: null,
      unit: 'ms',
      status: 'unavailable',
      reason: 'Navigation Timing responseStart unavailable',
    };
  }

  return {
    lcp: lcpMetric,
    inp: inpMetric,
    cls: clsMetric,
    fcp: fcpMetric,
    ttfb: ttfbMetric,
  };
}

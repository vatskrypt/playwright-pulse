/**
 * @file src/analysis/aggregate.ts
 * Pure aggregation functions for run results + culprit evidence.
 */
import type { RunResult } from '../results.ts';
import { assertSameAggregationIdentity } from './identity.ts';
import { labelOutliers, type OutlierLabel } from '../outliers.ts';
import type {
  CssCoverageEvidence,
  DomStatsEvidence,
  FontsEvidence,
  LoafEvidence,
  ResourcesEvidence,
  WebVitalsAttributionEvidence,
} from '../collectors/evidence/types.ts';

export interface NumericSummary {
  median: number | null;
  p25: number | null;
  p75: number | null;
  /** Additive statistical metadata; legacy readers may ignore these fields. */
  sampleCount?: number;
  eligibleCount?: number;
  iqr?: number | null;
  outlierCount?: number;
  outliers?: OutlierLabel[];
  variance?: 'unavailable' | 'low' | 'moderate' | 'high';
  confidence?: 'insufficient-data' | 'low' | 'moderate' | 'high';
}

export interface CulpritFrequency<T> {
  item: T;
  frequency: { present: number; total: number };
}

export interface AggregatedPage {
  batchId?: string;
  pageId: string;
  pageName: string;
  url: string;
  browser: string;
  mode?: string;
  profileFingerprint?: string;
  cacheMode?: 'cold' | 'warm';
  throttlingProfile?: string;
  throttlingApplied: boolean;
  runCount: number;
  vitals: {
    lcp: NumericSummary;
    inp: NumericSummary;
    cls: NumericSummary;
    ttfb: NumericSummary;
    fcp: NumericSummary;
    navTotal: NumericSummary;
    weightBytes: NumericSummary;
  };
  flakyMetrics: string[];
  culprits: {
    lcpElement: CulpritFrequency<{ selector: string | null; url: string | null }> | null;
    inpTarget: CulpritFrequency<{
      selector: string | null;
      type: string | null;
      scriptUrl: string;
      functionName: string;
      blockingDuration: number;
      forcedStyleAndLayoutDuration: number;
    }> | null;
    renderBlockingCss: Array<
      CulpritFrequency<{ url: string; transferSize: number | null; durationMs: number }>
    >;
    unusedCss: Array<
      CulpritFrequency<{ url: string; totalBytes: number; usedBytes: number; isBlocking: boolean }>
    >;
    document: CulpritFrequency<{
      url: string;
      waitMs: number;
      downloadMs: number;
      serverTiming: Array<{ name: string; dur: number | null; desc: string | null }>;
    }> | null;
    hosts: Array<
      CulpritFrequency<{
        origin: string;
        dnsMs: number;
        tcpMs: number;
        tlsMs: number;
        protocol: string | null;
        hasPreconnect: boolean;
      }>
    >;
    uncompressed: Array<
      CulpritFrequency<{ url: string; contentType: string | null; decodedBodySize: number | null }>
    >;
    clsSources: Array<
      CulpritFrequency<{
        selector: string;
        value: number;
        isImg: boolean;
        missingDimensions: boolean;
      }>
    >;
    domStats: { nodeCount: number; maxDepth: number; largestSelector: string | null } | null;
    blockingFonts: Array<CulpritFrequency<{ url: string; fontDisplay: string; duration: number }>>;
  };
}

export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function summarizeNumbers(values: Array<number | null | undefined>, eligibleCount = values.length): NumericSummary {
  const clean = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  const median = percentile(clean, 50);
  const p25 = percentile(clean, 25);
  const p75 = percentile(clean, 75);
  const original = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const outliers = labelOutliers(original);
  const iqr = p25 !== null && p75 !== null ? p75 - p25 : null;
  const relativeSpread = median !== null && Math.abs(median) > 1e-9 && iqr !== null ? Math.abs(iqr / median) : null;
  const variance = clean.length < 2 || relativeSpread === null ? 'unavailable' : relativeSpread <= 0.1 ? 'low' : relativeSpread <= 0.25 ? 'moderate' : 'high';
  const confidence = clean.length < 2 ? 'insufficient-data' : clean.length < 5 ? 'low' : clean.length < 10 || outliers.length > 0 ? 'moderate' : variance === 'high' ? 'moderate' : 'high';
  return {
    median, p25, p75, sampleCount: clean.length, eligibleCount, iqr, outlierCount: outliers.length, outliers, variance, confidence,
  };
}

function getMetricVal(run: RunResult, path: (r: RunResult) => number | null | undefined): number | null {
  const v = path(run);
  return typeof v === 'number' && !Number.isNaN(v) ? v : null;
}

export function aggregateRuns(runs: RunResult[]): AggregatedPage {
  const identity = assertSameAggregationIdentity(runs);

  const first = runs[0];
  const total = runs.length;
  const minPresent = Math.ceil(total / 2);
  const compatible = runs;

  const lcpVals = compatible.map((r) => getMetricVal(r, (x) => x.metrics.webVitals?.lcp?.status === 'measured' ? x.metrics.webVitals.lcp.value : null));
  const inpVals = compatible.map((r) => getMetricVal(r, (x) => x.metrics.webVitals?.inp?.status === 'measured' ? x.metrics.webVitals.inp.value : null));
  const clsVals = compatible.map((r) => getMetricVal(r, (x) => x.metrics.webVitals?.cls?.status === 'measured' ? x.metrics.webVitals.cls.value : null));
  const ttfbVals = compatible.map((r) => getMetricVal(r, (x) => x.metrics.webVitals?.ttfb?.status === 'measured' ? x.metrics.webVitals.ttfb.value : null));
  const fcpVals = compatible.map((r) => getMetricVal(r, (x) => x.metrics.webVitals?.fcp?.status === 'measured' ? x.metrics.webVitals.fcp.value : null));
  const navVals = compatible.map((r) => getMetricVal(r, (x) => x.metrics.navigationTiming?.totalNavigationTimeMs?.status === 'measured' ? x.metrics.navigationTiming.totalNavigationTimeMs.value : null));
  const weightVals = compatible.map((r) => getMetricVal(r, (x) => x.metrics.networkFootprint?.totalPageWeightBytes?.status === 'measured' ? x.metrics.networkFootprint.totalPageWeightBytes.value : null));

  const flakyMetrics: string[] = [];
  const checkFlaky = (name: string, vals: Array<number | null>, budget: number) => {
    const measured = vals.filter((v): v is number => v !== null);
    if (measured.length < 2) return;
    const over = measured.filter((v) => v > budget).length;
    if (over > 0 && over < measured.length) flakyMetrics.push(name);
  };
  checkFlaky('LCP', lcpVals, 2500);
  checkFlaky('INP', inpVals, 200);
  checkFlaky('CLS', clsVals, 0.1);
  checkFlaky('TTFB', ttfbVals, 800);

  // Aggregate culprits (present in >= half the runs)
  const cssCounts = new Map<string, { count: number; item: { url: string; transferSize: number | null; durationMs: number } }>();
  const unusedCssCounts = new Map<string, { count: number; item: { url: string; totalBytes: number; usedBytes: number; isBlocking: boolean } }>();
  const hostCounts = new Map<string, { count: number; item: { origin: string; dnsMs: number; tcpMs: number; tlsMs: number; protocol: string | null; hasPreconnect: boolean } }>();
  const uncompressedCounts = new Map<string, { count: number; item: { url: string; contentType: string | null; decodedBodySize: number | null } }>();
  const clsSourceCounts = new Map<string, { count: number; item: { selector: string; value: number; isImg: boolean; missingDimensions: boolean } }>();
  const fontCounts = new Map<string, { count: number; item: { url: string; fontDisplay: string; duration: number } }>();

  let lcpElCount = 0;
  let lastLcpEl: { selector: string | null; url: string | null } | null = null;

  let inpCount = 0;
  let lastInp: {
    selector: string | null;
    type: string | null;
    scriptUrl: string;
    functionName: string;
    blockingDuration: number;
    forcedStyleAndLayoutDuration: number;
  } | null = null;

  let docCount = 0;
  const docWaits: number[] = [];
  const docDownloads: number[] = [];
  let lastDoc: {
    url: string;
    serverTiming: Array<{ name: string; dur: number | null; desc: string | null }>;
  } | null = null;

  const domNodeCounts: number[] = [];
  const domDepths: number[] = [];
  let lastDomLargest: string | null = null;

  for (const r of compatible) {
    const ev = r.evidence;
    if (!ev) continue;

    const va = ev.vitalsAttribution as WebVitalsAttributionEvidence | undefined;
    if (va && !('error' in va)) {
      if (va.lcp?.element || va.lcp?.url) {
        lcpElCount += 1;
        lastLcpEl = { selector: va.lcp.element, url: va.lcp.url };
      }
      if (va.inp?.interactionTarget) {
        inpCount += 1;
        const loaf = ev.loaf as LoafEvidence | undefined;
        const topScript = loaf && 'frames' in loaf ? loaf.frames[0]?.scripts[0] : undefined;
        lastInp = {
          selector: va.inp.interactionTarget,
          type: va.inp.interactionType,
          scriptUrl: topScript?.sourceURL ?? '',
          functionName: topScript?.sourceFunctionName ?? '',
          blockingDuration: loaf && 'frames' in loaf ? (loaf.frames[0]?.blockingDuration ?? 0) : 0,
          forcedStyleAndLayoutDuration: topScript?.forcedStyleAndLayoutDuration ?? 0,
        };
      }
      for (const shift of va.cls?.shifts ?? []) {
        for (const src of shift.sources) {
          if (!src.selector) continue;
          const prev = clsSourceCounts.get(src.selector);
          clsSourceCounts.set(src.selector, {
            count: (prev?.count ?? 0) + 1,
            item: {
              selector: src.selector,
              value: shift.value,
              isImg: src.isImg,
              missingDimensions: src.missingDimensions,
            },
          });
        }
      }
    }

    const res = ev.resources as ResourcesEvidence | undefined;
    if (res && !('error' in res)) {
      for (const b of res.renderBlocking ?? []) {
        if (b.initiatorType !== 'link' && !b.url.endsWith('.css')) continue;
        const prev = cssCounts.get(b.url);
        cssCounts.set(b.url, {
          count: (prev?.count ?? 0) + 1,
          item: { url: b.url, transferSize: b.transferSize, durationMs: b.durationMs },
        });
      }
      for (const h of res.hosts ?? []) {
        const prev = hostCounts.get(h.origin);
        hostCounts.set(h.origin, {
          count: (prev?.count ?? 0) + 1,
          item: h,
        });
      }
      for (const u of res.uncompressed ?? []) {
        const prev = uncompressedCounts.get(u.url);
        uncompressedCounts.set(u.url, { count: (prev?.count ?? 0) + 1, item: u });
      }
      if (res.document) {
        docCount += 1;
        docWaits.push(res.document.waitMs);
        docDownloads.push(res.document.downloadMs);
        lastDoc = { url: res.document.url, serverTiming: res.document.serverTiming };
      }
    }

    const cov = ev.cssCoverage as CssCoverageEvidence | undefined;
    if (cov && 'entries' in cov) {
      for (const c of cov.entries) {
        const prev = unusedCssCounts.get(c.url);
        unusedCssCounts.set(c.url, { count: (prev?.count ?? 0) + 1, item: c });
      }
    }

    const dom = ev.domStats as DomStatsEvidence | undefined;
    if (dom && 'nodeCount' in dom) {
      domNodeCounts.push(dom.nodeCount);
      domDepths.push(dom.maxDepth);
      if (dom.largestSubtrees[0]?.selector) lastDomLargest = dom.largestSubtrees[0].selector;
    }

    const fnt = ev.fonts as FontsEvidence | undefined;
    if (fnt && 'fonts' in fnt) {
      for (const f of fnt.fonts) {
        if (!f.isBlocking) continue;
        const prev = fontCounts.get(f.url);
        fontCounts.set(f.url, {
          count: (prev?.count ?? 0) + 1,
          item: { url: f.url, fontDisplay: f.fontDisplay, duration: f.duration },
        });
      }
    }
  }

  const filterFreq = <T>(map: Map<string, { count: number; item: T }>): Array<CulpritFrequency<T>> =>
    Array.from(map.values())
      .filter((x) => x.count >= minPresent)
      .map((x) => ({ item: x.item, frequency: { present: x.count, total } }));

  return {
    batchId: first.batchId,
    pageId: first.pageId,
    pageName: first.pageName,
    url: first.url,
    browser: identity.browser,
    mode: first.mode,
    profileFingerprint: first.profileFingerprint,
    cacheMode: first.cacheMode,
    throttlingProfile: first.throttling?.profile ? JSON.stringify(first.throttling.profile) : undefined,
    throttlingApplied: Boolean(first.throttling?.applied),
    runCount: compatible.length,
    vitals: {
      lcp: summarizeNumbers(lcpVals),
      inp: summarizeNumbers(inpVals),
      cls: summarizeNumbers(clsVals),
      ttfb: summarizeNumbers(ttfbVals),
      fcp: summarizeNumbers(fcpVals),
      navTotal: summarizeNumbers(navVals),
      weightBytes: summarizeNumbers(weightVals),
    },
    flakyMetrics,
    culprits: {
      lcpElement: lcpElCount >= minPresent && lastLcpEl ? { item: lastLcpEl, frequency: { present: lcpElCount, total } } : null,
      inpTarget: inpCount >= minPresent && lastInp ? { item: lastInp, frequency: { present: inpCount, total } } : null,
      renderBlockingCss: filterFreq(cssCounts),
      unusedCss: filterFreq(unusedCssCounts),
      document:
        docCount >= minPresent && lastDoc
          ? {
              item: {
                url: lastDoc.url,
                waitMs: Math.round(summarizeNumbers(docWaits).median ?? 0),
                downloadMs: Math.round(summarizeNumbers(docDownloads).median ?? 0),
                serverTiming: lastDoc.serverTiming,
              },
              frequency: { present: docCount, total },
            }
          : null,
      hosts: filterFreq(hostCounts),
      uncompressed: filterFreq(uncompressedCounts),
      clsSources: filterFreq(clsSourceCounts),
      domStats:
        domNodeCounts.length >= minPresent
          ? {
              nodeCount: Math.round(summarizeNumbers(domNodeCounts).median ?? 0),
              maxDepth: Math.round(summarizeNumbers(domDepths).median ?? 0),
              largestSelector: lastDomLargest,
            }
          : null,
      blockingFonts: filterFreq(fontCounts),
    },
  };
}

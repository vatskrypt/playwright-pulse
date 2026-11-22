/**
 * @file src/analysis/buildFixes.ts
 * Deterministic, pure fix builder from AggregatedPage + optional ReplayResult[].
 */
import type { AggregatedPage } from './aggregate.ts';
import { dedupeFindings, rankFindings, markFinding } from './findingRules.ts';
import { validateFinding } from './findingValidation.ts';
import type { ObservationRecord } from './observationIndex.ts';
import type { SavingsResult } from '../savings.ts';

export interface ReplayResult {
  fixKey: string;
  metric: 'FCP' | 'LCP' | 'TTFB' | 'INP' | 'TBT';
  baselineMedianMs: number;
  variantMedianMs: number;
  savingMs: number;
  lowMs: number;
  highMs: number;
  runs: number;
  confidence: 'high' | 'medium' | 'low';
}

export interface Fix {
  id: string;
  category:
    | 'interaction'
    | 'render-blocking'
    | 'server'
    | 'network'
    | 'payload'
    | 'layout-shift'
    | 'dom'
    | 'fonts';
  title: string;
  metric: 'INP' | 'LCP' | 'FCP' | 'TTFB' | 'CLS' | 'TBT';
  culprit: {
    kind: 'script' | 'stylesheet' | 'element' | 'request' | 'server' | 'font' | 'image';
    label: string;
    url?: string;
    selector?: string;
    line?: number;
    column?: number;
    endpoint?: string;
    method?: string;
    timings?: Record<string, number>;
  };
  frequency: { present: number; total: number };
  why: string;
  how: string;
  snippet?: { lang: string; code: string };
  saving: {
    ms: number;
    low: number;
    high: number;
    method: 'measured' | 'upper-bound' | 'estimate' | 'not-quantified';
    unit?: 'ms' | 'score';
    assumptions?: string[];
    overlapGroup?: string;
    groupCapMs?: number;
  };
  savingsResult?: SavingsResult;
  effort: 'low' | 'medium' | 'high';
  group?: string;
  evidenceRef?: string;
  evidence?: import('./attribution.ts').AttributionEvidence;
  attribution?: { confidence: import('./attribution.ts').AttributionConfidence; basis: string; limitations: string[] };
  priority?: 'critical' | 'high' | 'medium' | 'low';
  status?: 'actionable' | 'needs-investigation' | 'unsupported';
}

export interface FixesReport {
  pageId: string;
  browser: string;
  topFive: Fix[];
  more: Fix[];
  pageSummary: {
    verdict: string;
    totalSavingMs: number;
    vitalsState: Record<'LCP' | 'INP' | 'CLS' | 'TTFB' | 'FCP', 'good' | 'needs-work' | 'poor' | 'not_measured'>;
  };
}

function cap(ms: number, ceiling: number | null): number {
  const clean = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
  if (ceiling === null || ceiling <= 0) return clean;
  return Math.min(clean, Math.round(ceiling));
}

function applyReplaySaving(
  fixId: string,
  fallback: Fix['saving'],
  metricMedian: number | null,
  replays: Map<string, ReplayResult>
): Fix['saving'] {
  const replay = replays.get(fixId);
  if (replay && replay.confidence !== 'low' && replay.runs > 0 && [replay.savingMs, replay.lowMs, replay.highMs].every(Number.isFinite)) {
    return {
      ms: cap(replay.savingMs, metricMedian),
      low: cap(replay.lowMs, metricMedian),
      high: cap(replay.highMs, metricMedian),
    method: 'measured', unit: 'ms', assumptions: ['validated before/after replay with matching identity'],
    };
  }
  return {
    ...fallback, unit: fallback.unit ?? 'ms',
    ms: cap(fallback.ms, metricMedian),
    low: cap(fallback.low, metricMedian),
    high: cap(fallback.high, metricMedian),
  };
}

export function detectInteractionFixes(
  agg: AggregatedPage,
  replays: Map<string, ReplayResult>
): Fix[] {
  const inp = agg.vitals.inp.median;
  const culprit = agg.culprits.inpTarget;
  if (inp === null || inp <= 200 || !culprit) return [];

  const { selector, type, scriptUrl, functionName, blockingDuration, forcedStyleAndLayoutDuration } =
    culprit.item;
  const parts = [
    scriptUrl || 'inline-script',
    functionName || 'handler',
    `${type || 'interaction'} on ${selector || 'element'}`,
    `${Math.round(blockingDuration)} ms blocking`,
  ];
  if (forcedStyleAndLayoutDuration > 20) {
    parts.push(`${Math.round(forcedStyleAndLayoutDuration)} ms forced layout`);
  }

  const id = `interaction:${scriptUrl || selector || 'main'}`;
  const est = Math.min(inp - 200, Math.max(blockingDuration, Math.round(inp * 0.5)));

  return [
    {
      id,
      category: 'interaction',
      title: 'Tapping buttons feels laggy',
      metric: 'INP',
      culprit: {
        kind: 'script',
        label: parts.join(' · '),
        url: scriptUrl || undefined,
        selector: selector || undefined,
        timings: {
          blockingDuration: Math.round(blockingDuration),
          forcedStyleAndLayoutDuration: Math.round(forcedStyleAndLayoutDuration),
        },
      },
      frequency: culprit.frequency,
      why: 'A long animation frame blocks the main thread during interaction, delaying the next paint.',
      how: 'Yield to the main thread with scheduler.yield() and batch DOM reads before writes.',
      snippet: {
        lang: 'ts',
        code: `if ('scheduler' in window && 'yield' in scheduler) {\n  await scheduler.yield();\n}`,
      },
      saving: applyReplaySaving(
        id,
        {
          ms: est,
          low: Math.round(est * 0.7),
          high: Math.round(est * 1.1),
          method: blockingDuration > 0 ? 'upper-bound' : 'estimate',
        },
        inp,
        replays
      ),
      effort: 'medium',
      group: 'inp-main-thread',
      evidenceRef: 'loaf',
    },
  ];
}

export function detectRenderBlockingFixes(
  agg: AggregatedPage,
  replays: Map<string, ReplayResult>
): Fix[] {
  const fcp = agg.vitals.fcp.median;
  if (fcp === null) return [];
  return agg.culprits.renderBlockingCss.map((entry) => {
    const id = `render-blocking:${entry.item.url}`;
    return {
      id,
      category: 'render-blocking',
      title: 'A stylesheet blocks first paint',
      metric: 'FCP',
      culprit: {
        kind: 'stylesheet',
        label: `${entry.item.url} (${Math.round(entry.item.durationMs)} ms)`,
        url: entry.item.url,
        timings: { durationMs: Math.round(entry.item.durationMs) },
      },
      frequency: entry.frequency,
      why: 'The browser pauses rendering until this blocking stylesheet finishes downloading and parsing.',
      how: 'Load non-critical CSS asynchronously or inline critical rules.',
      snippet: {
        lang: 'html',
        code: `<link rel="stylesheet" href="${entry.item.url}" media="print" onload="this.media='all'">`,
      },
      saving: applyReplaySaving(
        id,
        {
          ms: entry.item.durationMs,
          low: Math.round(entry.item.durationMs * 0.7),
          high: entry.item.durationMs,
          method: 'upper-bound',
        },
        fcp,
        replays
      ),
      effort: 'low',
      group: 'blocking-css',
      evidenceRef: 'waterfall',
    };
  });
}

export function detectServerFixes(
  agg: AggregatedPage,
  replays: Map<string, ReplayResult>
): Fix[] {
  const doc = agg.culprits.document;
  if (!doc || doc.item.waitMs <= 100) return [];
  const ttfb = agg.vitals.ttfb.median ?? doc.item.waitMs;
  const id = `server:${doc.item.url}`;
  const hasTiming = doc.item.serverTiming.length > 0;
  const timingSummary = hasTiming
    ? ` · Server-Timing: ${doc.item.serverTiming.map((s) => `${s.name}${s.dur !== null ? `;dur=${s.dur}` : ''}`).join(', ')}`
    : '';

  return [
    {
      id,
      category: 'server',
      title: hasTiming ? 'Server is slow to answer' : 'Server is slow to answer (add Server-Timing)',
      metric: 'TTFB',
      culprit: {
        kind: 'server',
        label: `GET ${doc.item.url} · wait ${doc.item.waitMs} ms, download ${doc.item.downloadMs} ms${timingSummary}`,
        endpoint: doc.item.url,
        method: 'GET',
        timings: { waitMs: doc.item.waitMs, downloadMs: doc.item.downloadMs },
      },
      frequency: doc.frequency,
      why: 'The server takes too long before sending the first byte of HTML.',
      how: hasTiming
        ? 'Optimize the slowest Server-Timing step or cache HTML at the CDN edge.'
        : 'Add a Server-Timing header so Pulse can show which backend step is slow, and cache HTML at the edge.',
      snippet: {
        lang: 'http',
        code: `Server-Timing: db;dur=45, render;dur=20\nCache-Control: public, max-age=60, stale-while-revalidate=300`,
      },
      saving: applyReplaySaving(
        id,
        {
          ms: Math.round(doc.item.waitMs * 0.7),
          low: Math.round(doc.item.waitMs * 0.4),
          high: doc.item.waitMs,
          method: 'upper-bound',
        },
        ttfb,
        replays
      ),
      effort: 'medium',
      group: 'ttfb-server',
      evidenceRef: 'serverWait',
    },
  ];
}

export function detectNetworkFixes(
  agg: AggregatedPage,
  replays: Map<string, ReplayResult>
): Fix[] {
  const fixes: Fix[] = [];
  const ttfb = agg.vitals.ttfb.median;

  for (const h of agg.culprits.hosts) {
    const conn = h.item.tcpMs + h.item.tlsMs;
    if (conn > 150) {
      const id = `network:conn:${h.item.origin}`;
      fixes.push({
        id,
        category: 'network',
        title: 'Connection setup is slow',
        metric: 'TTFB',
        culprit: {
          kind: 'request',
          label: `host ${h.item.origin} · DNS ${h.item.dnsMs} ms + TCP ${h.item.tcpMs} ms + TLS ${h.item.tlsMs} ms (${h.item.protocol || 'unknown'})`,
          url: h.item.origin,
          timings: { dnsMs: h.item.dnsMs, tcpMs: h.item.tcpMs, tlsMs: h.item.tlsMs },
        },
        frequency: h.frequency,
        why: 'TCP and TLS handshakes take multiple round trips before data can flow.',
        how: 'Serve from a closer CDN edge with HTTP/3 and TLS 1.3, and add preconnect for third-party origins.',
        snippet: {
          lang: 'html',
          code: `<link rel="preconnect" href="${h.item.origin}" crossorigin>`,
        },
        saving: applyReplaySaving(
          id,
          {
            ms: Math.round(conn * 0.6),
            low: Math.round(conn * 0.3),
            high: conn,
            method: 'upper-bound',
          },
          ttfb,
          replays
        ),
        effort: 'medium',
        group: `network-${h.item.origin}`,
        evidenceRef: 'waterfall',
      });
    }
  }

  for (const u of agg.culprits.uncompressed.slice(0, 2)) {
    if (agg.vitals.fcp.median === null) continue;
    const id = `network:compress:${u.item.url}`;
    fixes.push({
      id,
      category: 'network',
      title: 'Text asset is served uncompressed',
      metric: 'FCP',
      culprit: {
        kind: 'request',
        label: `${u.item.url} (${u.item.decodedBodySize ? `${Math.round(u.item.decodedBodySize / 1024)} KB` : 'uncompressed'})`,
        url: u.item.url,
      },
      frequency: u.frequency,
      why: 'Missing Brotli or gzip compression increases transfer size and download time.',
      how: 'Enable Brotli (br) compression on your CDN or origin server for text assets.',
      saving: applyReplaySaving(
        id,
        { ms: 80, low: 40, high: 140, method: 'estimate' },
        agg.vitals.fcp.median,
        replays
      ),
      effort: 'low',
      group: 'network-compression',
      evidenceRef: 'waterfall',
    });
  }

  return fixes;
}

export function detectPayloadFixes(
  agg: AggregatedPage,
  replays: Map<string, ReplayResult>
): Fix[] {
  const lcp = agg.vitals.lcp.median;
  if (lcp === null) return [];
  const fixes: Fix[] = [];
  for (const css of agg.culprits.unusedCss) {
    if (css.item.totalBytes <= 0) continue;
    const unusedPct = (css.item.totalBytes - css.item.usedBytes) / css.item.totalBytes;
    if (unusedPct <= 0.5) continue;
    const id = `payload:unused-css:${css.item.url}`;
    fixes.push({
      id,
      category: 'payload',
      title: 'Stylesheet has mostly unused rules',
      metric: 'LCP',
      culprit: {
        kind: 'stylesheet',
        label: `${css.item.url} (${Math.round(unusedPct * 100)}% unused of ${Math.round(css.item.totalBytes / 1024)} KB)`,
        url: css.item.url,
      },
      frequency: css.frequency,
      why: 'Unused CSS rules still have to be downloaded and parsed before rendering.',
      how: 'Split out unused rules or defer non-critical styles.',
      saving: applyReplaySaving(
        id,
        { ms: 90, low: 40, high: 150, method: 'estimate' },
        lcp,
        replays
      ),
      effort: 'medium',
      group: 'blocking-css',
      evidenceRef: 'waterfall',
    });
  }
  return fixes;
}

export function detectLayoutShiftFixes(agg: AggregatedPage): Fix[] {
  const cls = agg.vitals.cls.median;
  if (cls === null || cls <= 0.1) return [];
  return agg.culprits.clsSources.slice(0, 2).map((src) => ({
    id: `cls:${src.item.selector}`,
    category: 'layout-shift',
    title: src.item.missingDimensions
      ? 'Image shifts layout (missing width/height)'
      : 'Element shifts layout while loading',
    metric: 'CLS',
    culprit: {
      kind: src.item.isImg ? 'image' : 'element',
      label: `${src.item.selector} (shift ${src.item.value.toFixed(3)})`,
      selector: src.item.selector,
    },
    frequency: src.frequency,
    why: 'This element moves after first paint, causing visible layout jumps.',
    how: src.item.missingDimensions
      ? 'Add explicit width and height attributes to the <img> element.'
      : 'Reserve space with min-height or aspect-ratio before content arrives.',
    saving: { ms: 0, low: 0, high: 0, method: 'estimate' },
    effort: 'low',
    group: 'cls-layout',
    evidenceRef: 'waterfall',
  }));
}

export function detectDomFixes(agg: AggregatedPage): Fix[] {
  // TBT is not an authoritative aggregate metric yet, so do not emit a TBT fix.
  return [];
}

export function detectFontFixes(agg: AggregatedPage): Fix[] {
  if (agg.vitals.fcp.median === null) return [];
  return agg.culprits.blockingFonts.slice(0, 2).map((f) => ({
    id: `font:${f.item.url}`,
    category: 'fonts',
    title: 'Web font blocks text rendering',
    metric: 'FCP',
    culprit: {
      kind: 'font',
      label: `${f.item.url} (font-display: ${f.item.fontDisplay}, ${f.item.duration} ms)`,
      url: f.item.url,
    },
    frequency: f.frequency,
    why: 'With font-display: auto or block, the browser hides text until the font finishes downloading.',
    how: 'Set font-display: swap in your @font-face rule.',
    snippet: { lang: 'css', code: `@font-face {\n  font-display: swap;\n}` },
    saving: {
      ms: cap(f.item.duration, agg.vitals.fcp.median),
      low: Math.round(f.item.duration * 0.5),
      high: f.item.duration,
      method: 'upper-bound',
    },
    effort: 'low',
    group: 'blocking-fonts',
    evidenceRef: 'waterfall',
  }));
}

function metricTier(agg: AggregatedPage, metric: Fix['metric']): number {
  const v =
    metric === 'INP'
      ? agg.vitals.inp.median
      : metric === 'LCP'
        ? agg.vitals.lcp.median
        : metric === 'CLS'
          ? agg.vitals.cls.median
          : metric === 'TTFB'
            ? agg.vitals.ttfb.median
            : agg.vitals.fcp.median;
  if (v === null) return 2;
  if (metric === 'INP') return v > 500 ? 0 : v > 200 ? 1 : 2;
  if (metric === 'LCP') return v > 4000 ? 0 : v > 2500 ? 1 : 2;
  if (metric === 'CLS') return v > 0.25 ? 0 : v > 0.1 ? 1 : 2;
  if (metric === 'TTFB') return v > 1800 ? 0 : v > 800 ? 1 : 2;
  return v > 3000 ? 0 : v > 1800 ? 1 : 2;
}

const EFFORT_RANK: Record<Fix['effort'], number> = { low: 0, medium: 1, high: 2 };

export function buildFixes(
  aggregate: AggregatedPage,
  replayResults: ReplayResult[] = [],
  observationIndex?: ObservationRecord[],
  savingsResults: SavingsResult[] = []
): FixesReport {
  const replayMap = new Map(replayResults.map((r) => [r.fixKey, r]));

  const all: Fix[] = [
    ...detectInteractionFixes(aggregate, replayMap),
    ...detectRenderBlockingFixes(aggregate, replayMap),
    ...detectServerFixes(aggregate, replayMap),
    ...detectNetworkFixes(aggregate, replayMap),
    ...detectPayloadFixes(aggregate, replayMap),
    ...detectLayoutShiftFixes(aggregate),
    ...detectDomFixes(aggregate),
    ...detectFontFixes(aggregate),
  ];

  // De-duplicate by stable culprit identity and classify evidence sufficiency.
  const savingsByFinding = new Map(savingsResults.filter((s) => s.findingId).map((s) => [s.findingId, s]));
  const classified = all.map((f) => {
    const savings = savingsByFinding.get(f.id);
    const metricMedian = f.metric === 'LCP' ? aggregate.vitals.lcp.median : f.metric === 'INP' ? aggregate.vitals.inp.median : f.metric === 'TTFB' ? aggregate.vitals.ttfb.median : f.metric === 'CLS' ? aggregate.vitals.cls.median : aggregate.vitals.fcp.median;
    const bounded = {
      ...f.saving,
      ms: cap(f.saving.ms, metricMedian),
      low: cap(f.saving.low, metricMedian),
      high: cap(Math.max(f.saving.high, f.saving.low), metricMedian),
      unit: f.saving.unit ?? 'ms' as const,
      assumptions: f.saving.assumptions ?? ['Potential improvement inferred from current-batch evidence; validate with a comparable replay'],
      overlapGroup: f.group,
      groupCapMs: metricMedian ?? undefined,
    };
    const withSavings = savings && (savings.status === 'verified' || savings.status === 'simulated' || savings.status === 'regression')
      ? { ...f, savingsResult: savings, saving: { ...bounded, ms: cap(savings.difference ?? 0, metricMedian), low: cap(savings.uncertainty?.p25 ?? 0, metricMedian), high: cap(savings.uncertainty?.p75 ?? 0, metricMedian), method: savings.method } }
      : { ...f, saving: bounded };
    const collectorAliases: Record<string, string[]> = { waterfall: ['resources', 'cssCoverage', 'domStats', 'fonts'], serverWait: ['resources'] };
    const acceptedCollectors = withSavings.evidenceRef ? (collectorAliases[withSavings.evidenceRef] ?? [withSavings.evidenceRef]) : [];
    const resolved = observationIndex && acceptedCollectors.length ? observationIndex.find(o =>
      acceptedCollectors.includes(o.collector) && o.pageId === aggregate.pageId && o.browser === aggregate.browser &&
      (aggregate.batchId === undefined || o.batchId === aggregate.batchId) &&
      (aggregate.mode === undefined || o.mode === aggregate.mode) &&
      (aggregate.profileFingerprint === undefined || o.profileFingerprint === aggregate.profileFingerprint) &&
      (aggregate.cacheMode === undefined || o.cacheMode === aggregate.cacheMode) &&
      (aggregate.throttlingProfile === undefined || o.throttlingProfile === aggregate.throttlingProfile)
    ) : undefined;
    const hasEvidence = Boolean(withSavings.evidence || resolved);
    const marked = markFinding(withSavings, { confidence: hasEvidence ? 'medium' : 'low', basis: hasEvidence ? `Observed ${withSavings.evidenceRef || 'structured evidence'}` : 'No traceable evidence reference', limitations: hasEvidence ? [] : ['Attribution evidence is unavailable'], status: hasEvidence ? 'actionable' : 'needs-investigation' });
    return validateFinding(marked).length ? { ...marked, status: 'needs-investigation' as const } : (resolved ? { ...marked, evidence: { references: [resolved], observedValues: {}, sampleCount: aggregate.runCount, occurrenceCount: f.frequency.present } } : marked);
  });
  const deduped = dedupeFindings(classified);

  // Rank: poor < needs-work < good; saving desc; effort asc
  deduped.sort((a, b) => {
    const tA = metricTier(aggregate, a.metric);
    const tB = metricTier(aggregate, b.metric);
    if (tA !== tB) return tA - tB;
    if (b.saving.ms !== a.saving.ms) return b.saving.ms - a.saving.ms;
    return EFFORT_RANK[a.effort] - EFFORT_RANK[b.effort];
  });
  const ranked = rankFindings(deduped);

  const topFive = ranked.filter(f => f.status === 'actionable').slice(0, 5);
  const more = ranked.filter(f => !topFive.includes(f));

  // Page total saving = max within a group, sum across groups, capped at page load metric
  const groupMax = new Map<string, number>();
  for (const f of topFive) {
    const key = f.group ?? f.id;
    const prev = groupMax.get(key) ?? 0;
    if (f.saving.ms > prev) groupMax.set(key, f.saving.ms);
  }
  const rawTotal = Array.from(groupMax.values()).reduce((a, b) => a + b, 0);
  const pageCap = aggregate.vitals.navTotal.median ?? aggregate.vitals.lcp.median ?? 3000;
  const totalSavingMs = Math.min(rawTotal, Math.round(pageCap));

  const stateOf = (
    val: number | null,
    good: number,
    poor: number
  ): 'good' | 'needs-work' | 'poor' | 'not_measured' => {
    if (val === null) return 'not_measured';
    if (val <= good) return 'good';
    if (val <= poor) return 'needs-work';
    return 'poor';
  };

  return {
    pageId: aggregate.pageId,
    browser: aggregate.browser,
    topFive,
    more,
    pageSummary: {
      verdict:
        topFive.length > 0
          ? `${topFive.length} top fixes identified; start with "${topFive[0].title}".`
          : 'All measured metrics are within target.',
      totalSavingMs,
      vitalsState: {
        LCP: stateOf(aggregate.vitals.lcp.median, 2500, 4000),
        INP: stateOf(aggregate.vitals.inp.median, 200, 500),
        CLS: stateOf(aggregate.vitals.cls.median, 0.1, 0.25),
        TTFB: stateOf(aggregate.vitals.ttfb.median, 800, 1800),
        FCP: stateOf(aggregate.vitals.fcp.median, 1800, 3000),
      },
    },
  };
}

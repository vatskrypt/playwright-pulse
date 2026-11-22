import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  ArrowUpDown,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { ProductItem, PlaywrightErrorItem } from '../types/playwright';
import { MonitorBrowser, MonitorBrowserPageReport, MonitorPageReport } from '../types/monitor';
import { Insight } from '../insights/types';
import {
  formatMsValue,
  formatRelativeTime,
  formatOpportunityHeadline,
  PROFILE_LABELS,
  rankPagesForOverview,
} from '../utils/overviewRanking';
import { buildFixesForPage, Fix, formatAiPrompt } from '../utils/fixEngine';
import { PerformanceWaterfall } from './PerformanceWaterfall';
import { ErrorsList } from './ErrorsList';
import { normalizeDiagnostics } from '../diagnostics/normalize';
import { EvidenceFindingsPanel } from './EvidenceFindingsPanel';
import { InteractionCoveragePanel } from './InteractionCoveragePanel';
import { MetricSparkline } from './MetricSparkline';

interface PageViewProps {
  product: ProductItem;
  products: ProductItem[];
  allPageReports?: Record<string, MonitorPageReport>;
  browserName: MonitorBrowser;
  browserReport?: MonitorBrowserPageReport;
  insights: Insight[];
  isTestRunning: boolean;
  onSelectProduct: (id: string) => void;
  onBackToOverview: () => void;
  onOpenTraceModal: (err: PlaywrightErrorItem) => void;
  onRunA11y: () => void;
  onRunElements: () => void;
  onAbortTest: () => void;
  selectedBrowser: MonitorBrowser | 'all';
  onSelectBrowser: (b: MonitorBrowser | 'all') => void;
  onJumpToServerWait?: () => void;
  onCompareProfiles?: () => void;
  highlightWaterfallSegment?: { key: string; token: number } | null;
  activeMode: 'public' | 'auth';
  isStaticHost?: boolean;
}

const METHOD_LABELS: Record<Fix['saving']['method'], string> = {
  measured: 'Measured',
  'upper-bound': 'Upper bound',
  estimate: 'Estimate',
};

export const PageView: React.FC<PageViewProps> = ({
  product,
  products,
  allPageReports,
  browserName,
  browserReport,
  insights,
  isTestRunning,
  onSelectProduct,
  onBackToOverview,
  onOpenTraceModal,
  onRunA11y,
  onRunElements,
  onAbortTest,
  selectedBrowser,
  onSelectBrowser,
  highlightWaterfallSegment,
  activeMode,
  isStaticHost = false,
  onCompareProfiles,
}) => {
  const [markedDoneIds, setMarkedDoneIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceFilter, setEvidenceFilter] = useState<{ key: string; token: number } | null>(
    highlightWaterfallSegment ?? null
  );
  const evidenceRef = useRef<HTMLDivElement>(null);

  const { hasRun, top5, more } = useMemo(
    () => buildFixesForPage(product.url, browserName, browserReport, insights, markedDoneIds),
    [product.url, browserName, browserReport, insights, markedDoneIds]
  );
  const normalizedDiagnostics = useMemo(
    () => browserReport?.diagnostics ? normalizeDiagnostics({ pageId: product.id, pageName: product.name, browser: browserName, ...browserReport.diagnostics }) : null,
    [browserReport?.diagnostics, browserName, product.id, product.name],
  );
  const evidenceBackedSavings = normalizedDiagnostics
    ? normalizedDiagnostics.findings.filter((finding) => finding.status === 'actionable' && finding.savings.value !== null && (finding.savings.status === 'verified' || finding.savings.status === 'simulated'))
    : [];
  // Do not sum independent findings into a page-wide claim without an explicit experiment total.
  const evidenceBackedSavingsMs = evidenceBackedSavings.length === 1 ? evidenceBackedSavings[0].savings.value : null;
  const authoritativeActionable = normalizedDiagnostics?.findings.filter((finding) => finding.status === 'actionable') ?? [];

  // Only Fix #1 is expanded by default; users can expand multiple at once
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(top5[0]?.id ? [top5[0].id] : [])
  );

  useEffect(() => {
    setExpandedIds(new Set(top5[0]?.id ? [top5[0].id] : []));
  }, [product.id, browserName]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pageStatuses = useMemo(
    () => rankPagesForOverview(products, allPageReports, browserName),
    [products, allPageReports, browserName]
  );

  const profileLabel = PROFILE_LABELS[browserName] ?? browserName;
  const runCount = browserReport?.runCount ?? 0;
  const lastUpdated = browserReport?.lastRunAt ?? null;
  const isAuthenticatedPage = activeMode === 'auth';

  // Single-source-of-truth vitals
  const lcp = browserReport?.vitals.lcp?.status === 'measured' ? browserReport.vitals.lcp.median : null;
  const inp = browserReport?.vitals.inp?.status === 'measured' ? browserReport.vitals.inp.median : null;
  const cls = browserReport?.vitals.cls?.status === 'measured' ? browserReport.vitals.cls.median : null;
  const ttfb = browserReport?.vitals.ttfb?.status === 'measured' ? browserReport.vitals.ttfb.median : null;
  const fcp = browserReport?.vitals.fcp?.status === 'measured' ? browserReport.vitals.fcp.median : null;

  // Compute last 5 runs and metric histories for sparklines and 5-run averages
  const last5Runs = useMemo(() => {
    const runs = product.historicalRuns || [];
    return runs.slice(-5);
  }, [product.historicalRuns]);

  const metricHistories = useMemo(() => {
    const extract = (key: 'lcp' | 'inp' | 'cls' | 'ttfb' | 'fcp') => {
      return last5Runs
        .map((r) => r[key])
        .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v) && v !== null);
    };

    const computeAvg = (vals: number[]) => {
      if (vals.length === 0) return null;
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    };

    const lcpVals = extract('lcp');
    const inpVals = extract('inp');
    const clsVals = extract('cls');
    const ttfbVals = extract('ttfb');
    const fcpVals = extract('fcp');

    return {
      lcp: { values: lcpVals, avg: computeAvg(lcpVals) },
      inp: { values: inpVals, avg: computeAvg(inpVals) },
      cls: { values: clsVals, avg: computeAvg(clsVals) },
      ttfb: { values: ttfbVals, avg: computeAvg(ttfbVals) },
      fcp: { values: fcpVals, avg: computeAvg(fcpVals) },
    };
  }, [last5Runs]);

  const vitalTiles = [
    {
      label: 'LCP',
      name: 'Largest Contentful Paint',
      value: lcp !== null ? formatMsValue(lcp) : 'Not measured: no paint entry',
      state: lcp === null ? 'unmeasured' : lcp <= 2500 ? 'good' : lcp <= 4000 ? 'needs-work' : 'poor',
      history: metricHistories.lcp.values,
      avg: metricHistories.lcp.avg,
      avgText: metricHistories.lcp.avg !== null ? formatMsValue(metricHistories.lcp.avg) : null,
      threshold: 2500,
    },
    {
      label: 'INP',
      name: 'Interaction to Next Paint',
      value: inp !== null ? formatMsValue(inp) : 'Not measured: no interaction registered',
      state: inp === null ? 'unmeasured' : inp <= 200 ? 'good' : inp <= 500 ? 'needs-work' : 'poor',
      history: metricHistories.inp.values,
      avg: metricHistories.inp.avg,
      avgText: metricHistories.inp.avg !== null ? formatMsValue(metricHistories.inp.avg) : null,
      threshold: 200,
    },
    {
      label: 'CLS',
      name: 'Cumulative Layout Shift',
      value: cls !== null ? cls.toFixed(3) : 'Not measured: no layout shift entry',
      state: cls === null ? 'unmeasured' : cls <= 0.1 ? 'good' : cls <= 0.25 ? 'needs-work' : 'poor',
      history: metricHistories.cls.values,
      avg: metricHistories.cls.avg,
      avgText: metricHistories.cls.avg !== null ? metricHistories.cls.avg.toFixed(3) : null,
      threshold: 0.1,
    },
    {
      label: 'TTFB',
      name: 'Time to First Byte',
      value: ttfb !== null ? formatMsValue(ttfb) : 'Not measured: no navigation timing',
      state: ttfb === null ? 'unmeasured' : ttfb <= 800 ? 'good' : ttfb <= 1800 ? 'needs-work' : 'poor',
      history: metricHistories.ttfb.values,
      avg: metricHistories.ttfb.avg,
      avgText: metricHistories.ttfb.avg !== null ? formatMsValue(metricHistories.ttfb.avg) : null,
      threshold: 800,
    },
    {
      label: 'FCP',
      name: 'First Contentful Paint',
      value: fcp !== null ? formatMsValue(fcp) : 'Not measured: no paint entry',
      state: fcp === null ? 'unmeasured' : fcp <= 1800 ? 'good' : fcp <= 3000 ? 'needs-work' : 'poor',
      history: metricHistories.fcp.values,
      avg: metricHistories.fcp.avg,
      avgText: metricHistories.fcp.avg !== null ? formatMsValue(metricHistories.fcp.avg) : null,
      threshold: 1800,
    },
  ] as const;

  const goodCount = vitalTiles.filter((t) => t.state === 'good').length;
  const measuredCount = vitalTiles.filter((t) => t.state !== 'unmeasured').length;
  const firstProblem = top5[0];

  const stateSentence = normalizedDiagnostics
    ? authoritativeActionable.length > 0
      ? `${authoritativeActionable.length} evidence-backed actionable finding${authoritativeActionable.length === 1 ? '' : 's'} require attention.`
      : normalizedDiagnostics.findings.length > 0
        ? 'Coverage incomplete: findings require investigation before a fix can be validated.'
        : 'No evidence-backed actionable findings are available for this report.'
    : !hasRun
    ? `No run on ${profileLabel} yet. Run tests to see fixes.`
    : firstProblem
      ? `${goodCount} of ${measuredCount} measured vitals are fine. ${firstProblem.title} (${firstProblem.metricLabel}).`
      : `All ${measuredCount} measured vitals are within target.`;

  const opportunitySentence = formatOpportunityHeadline(
    hasRun,
    top5.length,
    evidenceBackedSavingsMs,
    profileLabel,
  );

  const copyText = (text: string, id: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const openEvidenceAt = (ref?: string) => {
    setEvidenceFilter({ key: ref ?? 'waterfall', token: Date.now() });
    setEvidenceOpen(true);
    setTimeout(() => {
      evidenceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const moreGrouped = useMemo(() => {
    const map = new Map<string, Fix[]>();
    for (const f of more) {
      const list = map.get(f.category) ?? [];
      list.push(f);
      map.set(f.category, list);
    }
    return Array.from(map.entries());
  }, [more]);

  return (
    <div className="space-y-4">
      {normalizedDiagnostics && <EvidenceFindingsPanel findings={normalizedDiagnostics.findings} />}
      {/* 1. Compact Header with Page Selector Dropdown */}
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackToOverview}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-400 dark:hover:text-slate-100 motion-reduce:transition-none"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            All pages
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <button
                type="button"
                aria-expanded={pageMenuOpen}
                aria-haspopup="listbox"
                onClick={() => setPageMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-xl font-semibold tracking-tight text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-50 dark:hover:bg-slate-800 sm:text-2xl motion-reduce:transition-none"
              >
                <span>{product.name}</span>
                <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
              </button>

              {pageMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Switch page"
                  className="absolute left-0 z-30 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                >
                  {pageStatuses.map((item) => {
                    const active = item.product.id === product.id;
                    return (
                      <button
                        key={item.product.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          onSelectProduct(item.product.id);
                          setPageMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          active
                            ? 'bg-emerald-50 font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{item.product.name}</span>
                        <span className="ml-2 shrink-0 text-xs text-slate-500 dark:text-slate-400">
                          {item.statusLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {product.url}
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {profileLabel} Ã‚| {runCount > 0 ? `median of ${runCount} runs` : 'not run yet'}
            {lastUpdated ? ` Ã‚| ${formatRelativeTime(lastUpdated)}` : ''}
          </p>
        </div>

        {onCompareProfiles && (
          <button type="button" onClick={onCompareProfiles} className="inline-flex h-9 shrink-0 items-center gap-2 self-start rounded-lg border border-slate-300 bg-transparent px-3 text-xs font-medium text-slate-600 transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-[#33425a] dark:text-[#9bb4d8] dark:hover:bg-[#111b2e] dark:hover:text-white sm:self-center">
            <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
            Compare reports
          </button>
        )}
      </header>

      {browserReport?.diagnostics && (
        <details className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/50">
          <summary className="cursor-pointer font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">Report provenance</summary>
          <dl className="mt-2 grid gap-1 text-slate-600 dark:text-slate-300 sm:grid-cols-2">
            <div><dt className="inline font-medium">Batch: </dt><dd className="inline font-mono">{browserReport.diagnostics.batchId || 'Unavailable'}</dd></div>
            <div><dt className="inline font-medium">Measured: </dt><dd className="inline">{lastUpdated || 'Unavailable'}</dd></div>
            <div><dt className="inline font-medium">Browser/profile: </dt><dd className="inline">{browserName} / {browserReport.diagnostics.profileFingerprint || 'Unavailable'}</dd></div>
            <div><dt className="inline font-medium">Mode: </dt><dd className="inline">{isAuthenticatedPage ? 'auth' : 'public'}</dd></div>
            <div><dt className="inline font-medium">Runs: </dt><dd className="inline">{runCount || 'Unavailable'}</dd></div>
            <div><dt className="inline font-medium">Source: </dt><dd className="inline">Backend diagnostics</dd></div>
          </dl>
        </details>
      )}

      {hasRun && runCount < 3 && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Only {runCount} {runCount === 1 ? 'run' : 'runs'} so far, so numbers are rough. Run more.
          </span>
        </div>
      )}

      {/* 2. Compact Verdict + Vitals Strip (keeps Top 5 Fixes above the fold at 1280x720) */}
      <section
        aria-label="Page verdict"
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="space-y-0.5">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            {stateSentence}
          </p>
          {opportunitySentence && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {opportunitySentence}
            </p>
          )}
        </div>

        {hasRun && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {vitalTiles.map((tile) => {
              const tone =
                tile.state === 'good'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : tile.state === 'needs-work'
                    ? 'text-amber-700 dark:text-amber-300'
                    : tile.state === 'poor'
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-slate-500 dark:text-slate-400';
              const stateWord =
                tile.state === 'good'
                  ? 'Good'
                  : tile.state === 'needs-work'
                    ? 'Needs work'
                    : tile.state === 'poor'
                      ? 'Poor'
                      : null;
              const previous = tile.history.at(-2);
              const latest = tile.history.at(-1);
              const change = previous && latest !== undefined ? ((latest - previous) / previous) * 100 : null;

              return (
                <div key={tile.label} className="flex min-h-64 flex-col rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-[#25334a] dark:bg-[#111b2e]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold tracking-wide text-slate-900 dark:text-white">{tile.label}</span>
                    {stateWord && <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tile.state === 'good' ? 'bg-emerald-100 dark:bg-emerald-950/70' : tile.state === 'needs-work' ? 'bg-amber-100 dark:bg-amber-950/70' : 'bg-rose-100 dark:bg-rose-950/70'} ${tone}`}>{tile.state === 'good' && <Check className="h-3 w-3" aria-hidden="true" />}{stateWord}</span>}
                  </div>
                  <p className="mt-2 min-h-10 text-sm leading-snug text-slate-500 dark:text-[#9bb4d8]">{tile.name}</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <div className={`text-3xl font-bold tracking-tight tabular-nums ${tile.state === 'unmeasured' ? 'text-base text-slate-500 dark:text-slate-400' : 'text-slate-950 dark:text-white'}`} title={tile.value}>{tile.value}</div>
                    {change !== null && <span title="Change between the two latest runs" className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${change < 0 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300' : change > 0 ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{change === 0 ? 'No change' : `${change < 0 ? '↘' : '↗'} ${Math.abs(change).toFixed(1)}%`}</span>}
                  </div>
                  <div className="mt-2 text-xs text-slate-500 dark:text-[#8196b6]">Last {tile.history.length} {tile.history.length === 1 ? 'run' : 'runs'}</div>
                  <div className="mt-2 flex h-12 items-center border-t border-dashed border-slate-300 dark:border-[#41536f]">
                    {tile.history.length > 0 ? <MetricSparkline values={tile.history} threshold={tile.threshold} width={180} height={38} className="w-full" /> : <span className="text-xs text-slate-400">No history yet</span>}
                  </div>
                  {runCount > 0 && runCount < 3 && <div className="mt-2 flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3 w-3" aria-hidden="true" />Low confidence, {runCount} {runCount === 1 ? 'run' : 'runs'}</div>}
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs dark:border-[#25334a]">
                    <span className="text-slate-500 dark:text-[#9bb4d8]">Avg (last {tile.history.length})</span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-[#45e1cf]">{tile.avgText ?? '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Top 5 Fixes */}
      {hasRun && !normalizedDiagnostics && (
        <section
          aria-label="Top fixes"
          className="space-y-4"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && expandedIds.size > 0) {
              setExpandedIds(new Set());
              event.preventDefault();
            }
          }}
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white">Top fixes</h2>
                <span className="rounded-full border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">
                  {top5.length} {top5.length === 1 ? 'issue' : 'issues'}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Prioritized recommendations for {profileLabel}
              </p>
            </div>
            <span className={`inline-flex w-fit items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              ![lcp, inp, cls, ttfb, fcp].some((value) => value !== null) ? 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-400' :
              [lcp !== null && lcp > 2500, inp !== null && inp > 200, cls !== null && cls > 0.1, ttfb !== null && ttfb > 800, fcp !== null && fcp > 1800].some(Boolean)
                ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
            }`}>
              <span className={`h-1.5 w-1.5 rounded-full ${
                ![lcp, inp, cls, ttfb, fcp].some((value) => value !== null) ? 'bg-slate-400' :
                [lcp !== null && lcp > 2500, inp !== null && inp > 200, cls !== null && cls > 0.1, ttfb !== null && ttfb > 800, fcp !== null && fcp > 1800].some(Boolean) ? 'bg-amber-500' : 'bg-emerald-500'
              }`} aria-hidden="true" />
              {![lcp, inp, cls, ttfb, fcp].some((value) => value !== null) ? 'Measurements unavailable' :
                [lcp !== null && lcp > 2500, inp !== null && inp > 200, cls !== null && cls > 0.1, ttfb !== null && ttfb > 800, fcp !== null && fcp > 1800].some(Boolean) ? 'Performance needs attention' : 'Measured metrics on target'}
            </span>
          </div>

          {top5.length === 0 ? (
            <div className="rounded-xl border border-slate-300 bg-white p-5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              No fixes needed - all measured metrics are within target on {profileLabel}.
            </div>
          ) : (
            <div className="space-y-2.5">
              {top5.map((fix, index) => {
                const isExpanded = expandedIds.has(fix.id);
                const isDone = fix.status === 'marked-done' || fix.status === 'verified';
                const panelId = `fix-panel-${fix.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                const impactText = fix.saving.high <= 0
                  ? 'Impact unavailable'
                  : fix.saving.method === 'measured'
                    ? `Measured ${fix.saving.ms} ms`
                    : fix.saving.method === 'upper-bound'
                      ? `Up to ${fix.saving.high} ms | upper bound`
                      : `Estimated ${fix.saving.low}-${fix.saving.high} ms`;
                return (
                  <article key={fix.id} className={`overflow-hidden rounded-xl border bg-white transition-colors motion-reduce:transition-none dark:bg-slate-900 ${
                    index === 0 && !isDone
                      ? 'border-l-4 border-l-emerald-500 border-y-slate-300 border-r-slate-300 dark:border-y-slate-700 dark:border-r-slate-700'
                      : 'border-slate-300 dark:border-slate-700'
                  } ${isDone ? 'opacity-75' : ''}`}>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      aria-label={`${isExpanded ? 'Collapse' : 'Expand'} priority ${fix.rank}: ${fix.title}`}
                      onClick={() => toggleExpand(fix.id)}
                      className="group flex w-full cursor-pointer items-start gap-3 p-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 motion-reduce:transition-none dark:hover:bg-slate-800/60 sm:items-center"
                    >
                      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold sm:mt-0 ${index === 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
                        {isDone ? <Check className="h-4 w-4" aria-hidden="true" /> : `P${fix.rank}`}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold leading-5 text-slate-950 dark:text-slate-100">{fix.title}</span>
                          <span className="rounded-md border border-slate-300 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">{fix.metricLabel}</span>
                          {isDone && <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Done</span>}
                        </span>
                        <span className="mt-1 block line-clamp-2 text-xs leading-5 text-slate-600 dark:text-slate-400">{fix.why}</span>
                        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <span className="font-medium text-slate-700 dark:text-slate-300">{impactText}</span>
                          {fix.saving.high > 0 && <span className="text-slate-500 dark:text-slate-500">{METHOD_LABELS[fix.saving.method]} impact</span>}
                        </span>
                      </span>
                      <span className="mt-1 shrink-0 text-slate-500 group-hover:text-slate-800 dark:group-hover:text-slate-200 sm:mt-0">
                        {isExpanded ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
                      </span>
                    </button>

                    <div id={panelId} hidden={!isExpanded}>
                      {isExpanded && <div className="space-y-4 border-t border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                        <div className="grid gap-4 lg:grid-cols-2">
                          <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Solution</h3>
                            <p className="text-sm leading-6 text-slate-800 dark:text-slate-200">{fix.how.summary}</p>
                            {fix.how.steps && fix.how.steps.length > 0 && <ol className="list-decimal space-y-1 pl-5 text-xs leading-5 text-slate-600 dark:text-slate-400">{fix.how.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
                          </section>
                          <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Evidence <span className="normal-case tracking-normal">| {fix.where.length} item{fix.where.length === 1 ? '' : 's'}</span></h3>
                              <button type="button" onClick={() => copyText(fix.where.map((w) => w.label).join('\n'), `where-${fix.id}`)} className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-400 dark:hover:bg-slate-800">
                                {copiedId === `where-${fix.id}` ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}{copiedId === `where-${fix.id}` ? 'Copied' : 'Copy evidence'}
                              </button>
                            </div>
                            <div className="max-h-40 space-y-1.5 overflow-auto rounded-md bg-slate-50 p-2.5 text-xs dark:bg-slate-950">
                              {fix.where.map((item, idx) => <div key={idx} className="break-words leading-5 text-slate-700 dark:text-slate-300">
                                <span>{item.label}</span>
                                {(item.url || item.selector || item.endpoint || item.fn || item.line !== undefined || item.timings) && <dl className="mt-1 grid gap-x-2 gap-y-0.5 pl-2 font-mono text-[10px] text-slate-500 sm:grid-cols-[auto_1fr]">
                                  {item.url && <><dt>URL</dt><dd className="break-all">{item.url}</dd></>}{item.selector && <><dt>Selector</dt><dd className="break-all">{item.selector}</dd></>}{item.endpoint && <><dt>Endpoint</dt><dd className="break-all">{item.endpoint}</dd></>}{item.fn && <><dt>Function</dt><dd className="break-all">{item.fn}</dd></>}{item.line !== undefined && <><dt>Location</dt><dd>{item.line}{item.column !== undefined ? `:${item.column}` : ''}</dd></>}{item.timings && <><dt>Timings</dt><dd>{Object.entries(item.timings).map(([key, value]) => `${key}: ${value}`).join(' | ')}</dd></>}
                                </dl>}
                              </div>)}
                            </div>
                            {fix.relatedFindings && fix.relatedFindings.length > 0 && <div className="border-t border-slate-200 pt-2 dark:border-slate-800"><h4 className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">Related findings ({fix.relatedFindings.length})</h4><ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">{fix.relatedFindings.map((rf) => <li key={rf.id}><span className="font-medium">{rf.title}</span> <span className="text-slate-500">({rf.metricLabel})</span>{rf.evidence.map((ev, i) => <div key={i} className="break-all font-mono text-[10px] text-slate-500">{ev}</div>)}</li>)}</ul></div>}
                          </section>
                        </div>
                        <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Code</h3><span className="text-[11px] text-slate-500">{fix.how.snippet ? fix.how.snippet.lang : 'No code sample provided'}</span></div>
                          {fix.how.snippet ? <pre className="max-h-64 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100"><code>{fix.how.snippet.code}</code></pre> : <p className="text-xs leading-5 text-slate-600 dark:text-slate-400">This recommendation needs page-specific evidence before a code change can be suggested.</p>}
                        </section>
                        <div className="flex flex-col gap-3 border-t border-slate-200 pt-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                          <button type="button" onClick={() => copyText(formatAiPrompt(fix, isAuthenticatedPage), `ai-${fix.id}`)} className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:focus-visible:ring-offset-slate-950">
                            {copiedId === `ai-${fix.id}` ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}{copiedId === `ai-${fix.id}` ? 'Copied prompt' : 'Copy AI prompt'}
                          </button>
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                            <button type="button" onClick={() => openEvidenceAt(fix.evidenceRef)} className="inline-flex cursor-pointer items-center gap-1.5 rounded text-slate-700 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:text-white"><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />{fix.evidenceRef === 'loaf' ? 'Show in long frames' : 'Show in waterfall'}</button>
                            <button type="button" onClick={() => setMarkedDoneIds((prev) => { const next = new Set(prev); if (next.has(fix.id)) next.delete(fix.id); else next.add(fix.id); return next; })} className="inline-flex cursor-pointer items-center gap-1.5 rounded text-slate-700 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:text-white"><CheckCircle2 className={`h-3.5 w-3.5 ${isDone ? 'text-emerald-500' : ''}`} aria-hidden="true" />{isDone ? 'Undo fixed' : "I've fixed this"}</button>
                          </div>
                        </div>
                      </div>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
      {/* 4. More suggestions (N) */}
      {hasRun && !normalizedDiagnostics && more.length > 0 && (
        <section className="border-t border-slate-200 pt-3 dark:border-slate-800">
          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {moreOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            More suggestions ({more.length})
          </button>

          {moreOpen && (
            <div className="mt-3 space-y-3">
              {moreGrouped.map(([category, items]) => (
                <div
                  key={category}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {category}
                  </h3>
                  <ul className="space-y-2">
                    {items.map((item) => (
                      <li
                        key={item.id}
                        className="space-y-0.5 border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800"
                      >
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                          {item.incomplete && (
                            <span className="ml-2 text-xs text-amber-600 dark:text-amber-400">
                              (incomplete attribution)
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          {item.where[0]?.label}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5. Evidence and technical data */}
      {hasRun && (
        <section ref={evidenceRef} className="border-t border-slate-200 pt-3 dark:border-slate-800 space-y-6">
          <InteractionCoveragePanel
            pageId={product.id}
            variant={activeMode}
            coverage={browserReport?.interactionCoverage}
            pageInpMs={browserReport?.vitals.inp.status === 'measured' ? browserReport.vitals.inp.median : null}
            isStaticHost={isStaticHost}
          />

          <button
            type="button"
            aria-expanded={evidenceOpen}
            onClick={() => setEvidenceOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {evidenceOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            Evidence and technical data
          </button>

          {evidenceOpen && (
            <div className="mt-4 space-y-6">
              <PerformanceWaterfall
                performance={product.performance}
                historicalRuns={product.historicalRuns}
                pageReport={browserReport}
                historyReport={product.monitorHistory}
                browserName={browserName}
                highlightSegment={evidenceFilter}
              />
              <ErrorsList
                errors={product.errors}
                productName={product.name}
                onOpenTraceModal={onOpenTraceModal}
                onTriggerRun={onRunElements}
                onRunA11y={onRunA11y}
                onRunElements={onRunElements}
                onAbortTest={onAbortTest}
                isTestRunning={isTestRunning}
                globalBrowser={selectedBrowser}
                onSelectBrowser={onSelectBrowser}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
};

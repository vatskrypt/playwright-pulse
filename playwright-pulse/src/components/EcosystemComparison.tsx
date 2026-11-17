import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronDown, Info, AlertTriangle } from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { MonitorBrowser, MonitorPageReport } from '../types/monitor';

interface EcosystemComparisonProps {
  products: ProductItem[];
  onSelectProduct: (id: string) => void;
  allPageReports?: Record<string, MonitorPageReport>;
  selectedBrowser?: MonitorBrowser | 'all';
  onSelectBrowser?: (browser: MonitorBrowser | 'all') => void;
}

export const EcosystemComparison: React.FC<EcosystemComparisonProps> = ({
  products,
  onSelectProduct,
  allPageReports,
  selectedBrowser = 'chromium',
  onSelectBrowser,
}) => {
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [hideUnmeasured, setHideUnmeasured] = useState(false);
  const [sortKey, setSortKey] = useState<'page' | 'lcp' | 'inp' | 'ttfb'>('page');
  const comparisonBrowser: MonitorBrowser = selectedBrowser === 'all' ? 'chromium' : selectedBrowser;

  // Helper to extract a genuinely measured value for a given page and browser
  const getMeasuredVitals = (product: ProductItem, browser: MonitorBrowser) => {
    const pageReport = allPageReports ? allPageReports[product.id] : product.monitorPage;
    const browserReport = pageReport?.browsers[browser];

    const lcp = browserReport?.vitals.lcp;
    const inp = browserReport?.vitals.inp;
    const cls = browserReport?.vitals.cls;
    const ttfb = browserReport?.vitals.ttfb;
    const navTotal = browserReport?.navigation.total;
    const elements = browserReport?.elements;
    const weight = browserReport?.footprint.weight;

    return {
      browserReport,
      lcp: lcp?.status === 'measured' ? lcp.median : null,
      inp: inp?.status === 'measured' ? inp.median : null,
      cls: cls?.status === 'measured' ? cls.median : null,
      ttfb: ttfb?.status === 'measured' ? ttfb.median : null,
      totalMs: navTotal?.status === 'measured' ? navTotal.median : null,
      elementsStatus: elements?.status || 'not_measured',
      missingCount: elements?.missing.length || 0,
      weightBytes: weight?.status === 'measured' ? weight.median : null,
    };
  };

  const rows = products.map((p) => {
    const measured = getMeasuredVitals(p, comparisonBrowser);
    return {
      product: p,
      measured,
    };
  });
  const visibleRows = useMemo(() => rows
    .filter((row) => !hideUnmeasured || [row.measured.lcp, row.measured.inp, row.measured.ttfb].some((value) => value !== null))
    .sort((a, b) => sortKey === 'page'
      ? a.product.name.localeCompare(b.product.name)
      : (a.measured[sortKey] ?? Number.POSITIVE_INFINITY) - (b.measured[sortKey] ?? Number.POSITIVE_INFINITY)), [rows, hideUnmeasured, sortKey]);

  const metricTone = (value: number | null, good: number, poor: number) => {
    if (value === null) return { className: 'text-slate-400', label: 'Not measured' };
    if (value <= good) return { className: 'text-emerald-300', label: 'Good' };
    if (value <= poor) return { className: 'text-amber-300', label: 'Needs Work' };
    return { className: 'text-rose-300', label: 'Poor' };
  };
  const formatMs = (value: number | null) => value === null ? null : value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;

  // Calculate real measured averages (ignoring nulls, never counting unmeasured as 0)
  const measuredLcps = rows.map((r) => r.measured.lcp).filter((v): v is number => v !== null);
  const avgLcp =
    measuredLcps.length > 0
      ? (measuredLcps.reduce((a, b) => a + b, 0) / measuredLcps.length / 1000).toFixed(2)
      : null;

  const measuredTtfbs = rows.map((r) => r.measured.ttfb).filter((v): v is number => v !== null);
  const avgTtfb =
    measuredTtfbs.length > 0
      ? Math.round(measuredTtfbs.reduce((a, b) => a + b, 0) / measuredTtfbs.length)
      : null;

  const totalPassedElements = rows.reduce(
    (acc, r) => acc + (r.measured.elementsStatus === 'passed' ? 1 : 0),
    0
  );
  const totalFailedElements = rows.reduce(
    (acc, r) => acc + (r.measured.elementsStatus === 'failed' ? 1 : 0),
    0
  );
  const totalSkippedElements = rows.reduce(
    (acc, r) => acc + (r.measured.elementsStatus === 'skipped' ? 1 : 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Ecosystem Comparison Notice per INTEGRATION.md:
          "Rule 6: Chromium throttled is the reference. firefox/webkit are not throttled.
           Compare them with chromium-unthrottled, and say so on the comparison screen." */}
      <div className="rounded-xl border border-sky-900/70 bg-sky-950/30 p-4 text-xs text-slate-200">
        <div className="flex items-center gap-3"><span className="rounded-lg border border-sky-800 bg-sky-950 p-2 text-sky-300"><Info className="h-4 w-4" /></span><div className="min-w-0 flex-1"><p className="font-semibold">Chromium (throttled) is the reference. Compare Firefox and WebKit against chromium-unthrottled.</p>{methodologyOpen && <p className="mt-2 leading-relaxed text-slate-300">Chromium uses a fixed CDP network and CPU profile. Firefox and WebKit run unthrottled because they do not support CDP, so chromium-unthrottled is the fair control.</p>}</div><button type="button" aria-expanded={methodologyOpen} onClick={() => setMethodologyOpen(value => !value)} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 font-semibold hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-emerald-400">Read methodology <ChevronDown className={`h-4 w-4 ${methodologyOpen ? 'rotate-180' : ''}`} /></button></div>
      </div>

      {/* Browser Filter Strip & High-Level Measured Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Ecosystem Benchmark Matrix
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Genuine measured values only. No invented health scores or synthetic fallbacks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-300">Browser</span>
          <div role="radiogroup" aria-label="Overview browser filter" className="inline-flex max-w-full flex-wrap rounded-lg border border-slate-700 bg-slate-900 p-1">
            {(['chromium', 'chromium-unthrottled', 'firefox', 'webkit'] as MonitorBrowser[]).map((browser) => {
              const active = comparisonBrowser === browser;
              const label = browser === 'chromium-unthrottled' ? 'chromium (fast)' : browser;
              return <button key={browser} type="button" role="radio" aria-checked={active} title={browser} onClick={() => onSelectBrowser?.(browser)} className={`h-9 whitespace-nowrap rounded-md px-3 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${active ? 'bg-emerald-500 font-bold text-slate-950' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}>{label}</button>;
            })}
          </div>
        </div>
      </div>

      {/* Real Measured KPI Strip */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Element Assertions
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            <span className="whitespace-nowrap">{totalPassedElements} / {rows.length} <span className="text-sm text-slate-400">passed</span></span>
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono">
            {totalSkippedElements > 0 ? `${totalSkippedElements} skipped · ` : ''}on {comparisonBrowser}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Measured Average LCP
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {avgLcp !== null ? `${avgLcp}s` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono">
            {measuredLcps.length} / {rows.length} pages measured
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Measured Average TTFB
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {avgTtfb !== null ? `${avgTtfb}ms` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono">
            {measuredTtfbs.length} / {rows.length} pages measured
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Target Browser Project
          </div>
          <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1 truncate">
            {comparisonBrowser}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono">
            {comparisonBrowser === 'chromium'
              ? 'CDP Throttled (1280x720)'
              : 'Unthrottled (1280x720)'}
          </div>
        </div>
      </div>

      {/* Comparison Matrix Table: Measured Values Only */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {products.length}-Page Performance &amp; Element Matrix ({comparisonBrowser})
            </h3>
            <p className="text-xs text-slate-500">
              Genuinely measured values only. Non-measured metrics are shown as &quot;—&quot; or &quot;Not measured&quot; rather than 0.
            </p>
          </div>
          <div className="flex items-center gap-2"><label className="flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200"><input type="checkbox" checked={hideUnmeasured} onChange={event => setHideUnmeasured(event.target.checked)} /> Hide unmeasured</label><select value={sortKey} onChange={event => setSortKey(event.target.value as typeof sortKey)} className="h-9 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200"><option value="page">Sort: Page</option><option value="lcp">Sort: LCP</option><option value="inp">Sort: INP</option><option value="ttfb">Sort: TTFB</option></select></div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Page</th>
                <th className="py-3 px-4 text-center">Auth</th>
                <th className="py-3 px-4 text-center">Elements</th>
                <th className="py-3 px-4 text-right">LCP (ms)</th>
                <th className="py-3 px-4 text-right">INP (ms)</th>
                <th className="py-3 px-4 text-right">CLS</th>
                <th className="py-3 px-4 text-right">TTFB (ms)</th>
                <th className="py-3 px-4 text-right">Nav Total (ms)</th>
                <th className="py-3 px-4 text-right">Weight (KB)</th>
                <th className="py-3 px-4 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
              {visibleRows.map(({ product, measured }) => {
                const elementBadge =
                  measured.elementsStatus === 'passed' ? (
                    <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                      Passed
                    </span>
                  ) : measured.elementsStatus === 'failed' ? (
                    <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400">
                      {measured.missingCount} missing
                    </span>
                  ) : measured.elementsStatus === 'skipped' ? (
                    <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                      Skipped
                    </span>
                  ) : (
                    <span className="text-slate-400 text-[11px]">
                      Not measured
                    </span>
                  );

                return (
                  <tr
                    key={product.id}
                    onClick={() => onSelectProduct(product.id)} className="h-14 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="sticky left-0 bg-white py-3.5 px-4 font-sans dark:bg-slate-900">
                      <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {product.name}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono truncate max-w-xs">
                        {product.url}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-center font-mono">
                      {product.requiresAuth ? (
                        <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800">
                          Auth
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                          Public
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-center font-sans">
                      {elementBadge}
                    </td>

                    <td title={measured.lcp === null ? 'Not measured in this browser/profile' : 'LCP budget: Good ≤ 2.5s; Poor > 4s'} className={`py-3.5 px-4 text-right ${metricTone(measured.lcp, 2500, 4000).className}`}>
                      {measured.lcp !== null ? formatMs(measured.lcp) : <span>—</span>}
                    </td>

                    <td title={measured.inp === null ? 'Not measured in this browser/profile' : 'INP budget: Good ≤ 200ms; Poor > 500ms'} className={`py-3.5 px-4 text-right ${metricTone(measured.inp, 200, 500).className}`}>
                      {measured.inp !== null ? formatMs(measured.inp) : <span>—</span>}
                    </td>

                    <td title={measured.cls === null ? 'Not measured in this browser/profile' : 'CLS budget: Good ≤ 0.10; Poor > 0.25'} className={`py-3.5 px-4 text-right ${metricTone(measured.cls, .1, .25).className}`}>
                      {measured.cls !== null ? `${measured.cls.toFixed(3)}` : <span>—</span>}
                    </td>

                    <td title={measured.ttfb === null ? 'Not measured in this browser/profile' : 'TTFB budget: Good ≤ 800ms; Poor > 1.8s'} className={`py-3.5 px-4 text-right ${metricTone(measured.ttfb, 800, 1800).className}`}>
                      {measured.ttfb !== null ? formatMs(measured.ttfb) : <span>—</span>}
                    </td>

                    <td className="py-3.5 px-4 text-right text-slate-800 dark:text-slate-200">
                      {measured.totalMs !== null ? `${Math.round(measured.totalMs)}` : <span className="text-slate-400">—</span>}
                    </td>

                    <td className="py-3.5 px-4 text-right text-slate-800 dark:text-slate-200">
                      {measured.weightBytes !== null ? `${(measured.weightBytes / 1024).toFixed(1)}` : <span className="text-slate-400">—</span>}
                    </td>

                    <td className="py-3.5 px-4 text-center font-sans">
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); onSelectProduct(product.id); }}
                        className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
                      >
                        <span>View Page</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

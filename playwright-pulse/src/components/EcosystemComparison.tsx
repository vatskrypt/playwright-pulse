import React, { useState } from 'react';
import { ArrowRight, HelpCircle, Info, Sliders, Globe } from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { MonitorBrowser, MonitorPageReport } from '../types/monitor';

interface EcosystemComparisonProps {
  products: ProductItem[];
  onSelectProduct: (id: string) => void;
  allPageReports?: Record<string, MonitorPageReport>;
}

export const EcosystemComparison: React.FC<EcosystemComparisonProps> = ({
  products,
  onSelectProduct,
  allPageReports,
}) => {
  const [comparisonBrowser, setComparisonBrowser] = useState<MonitorBrowser>('chromium');

  const browsersList: MonitorBrowser[] = [
    'chromium',
    'chromium-unthrottled',
    'firefox',
    'webkit',
  ];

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
      <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-2">
        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
          <Info className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Cross-Browser Benchmark Methodology & Fairness Rules</span>
        </div>
        <p className="leading-relaxed">
          <strong>Chromium (throttled)</strong> is the reference project with fixed network and CPU profile.
          <strong> Firefox</strong> and <strong>WebKit</strong> do not support Chrome DevTools Protocol and run unthrottled.
          When comparing Firefox or WebKit, compare them against <strong>chromium-unthrottled</strong> (the unthrottled control) for fair baseline comparison.
        </p>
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

        {/* Browser Switcher */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
            <Globe className="w-3.5 h-3.5" />
            <span>Viewing:</span>
          </span>
          <div className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {browsersList.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setComparisonBrowser(b)}
                className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap ${
                  comparisonBrowser === b
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {b}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Real Measured KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Element Assertions
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {totalPassedElements} passed / {totalFailedElements} failed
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
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {products.length}-Page Performance &amp; Element Matrix ({comparisonBrowser})
            </h3>
            <p className="text-xs text-slate-500">
              Genuinely measured values only. Non-measured metrics are shown as &quot;—&quot; or &quot;Not measured&quot; rather than 0.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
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
              {rows.map(({ product, measured }) => {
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
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-sans">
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

                    <td className="py-3.5 px-4 text-right text-slate-800 dark:text-slate-200">
                      {measured.lcp !== null ? `${Math.round(measured.lcp)}` : <span className="text-slate-400">—</span>}
                    </td>

                    <td className="py-3.5 px-4 text-right text-slate-800 dark:text-slate-200">
                      {measured.inp !== null ? `${Math.round(measured.inp)}` : <span className="text-slate-400">—</span>}
                    </td>

                    <td className="py-3.5 px-4 text-right text-slate-800 dark:text-slate-200">
                      {measured.cls !== null ? `${measured.cls.toFixed(3)}` : <span className="text-slate-400">—</span>}
                    </td>

                    <td className="py-3.5 px-4 text-right text-slate-800 dark:text-slate-200">
                      {measured.ttfb !== null ? `${Math.round(measured.ttfb)}` : <span className="text-slate-400">—</span>}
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
                        onClick={() => onSelectProduct(product.id)}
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

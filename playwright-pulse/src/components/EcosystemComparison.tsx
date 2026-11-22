import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  Lock,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { MonitorBrowser, MonitorPageReport } from '../types/monitor';
import {
  formatMsValue,
  formatRelativeTime,
  formatWeightValue,
  PROFILE_LABELS,
  rankPagesForOverview,
} from '../utils/overviewRanking';
import { normalizeDiagnostics } from '../diagnostics/normalize';
import { MetricSparkline } from './MetricSparkline';

interface EcosystemComparisonProps {
  products: ProductItem[];
  onSelectProduct: (id: string) => void;
  allPageReports?: Record<string, MonitorPageReport>;
  selectedBrowser?: MonitorBrowser | 'all';
  onRunAllTests?: () => void;
  onRunPageTest?: (pageId: string) => void;
}

export const EcosystemComparison: React.FC<EcosystemComparisonProps> = ({
  products,
  onSelectProduct,
  allPageReports,
  selectedBrowser = 'chromium',
  onRunAllTests,
  onRunPageTest,
}) => {
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [healthyOpen, setHealthyOpen] = useState(false);

  const comparisonBrowser: MonitorBrowser =
    selectedBrowser === 'all' ? 'chromium' : selectedBrowser;
  const profileLabel = PROFILE_LABELS[comparisonBrowser] ?? comparisonBrowser;

  const rankedPages = useMemo(
    () => rankPagesForOverview(products, allPageReports, comparisonBrowser),
    [products, allPageReports, comparisonBrowser]
  );

  const actionPages = useMemo(
    () => rankedPages.filter((p) => p.status === 'needs_work' || p.status === 'minor_issues'),
    [rankedPages]
  );
  const healthyPages = useMemo(
    () => rankedPages.filter((p) => p.status === 'healthy'),
    [rankedPages]
  );
  const unmeasuredPages = useMemo(
    () => rankedPages.filter((p) => p.status === 'not_measured' || p.status === 'incomplete'),
    [rankedPages]
  );

  const diagnosticSummaries = useMemo(() => rankedPages.map((item) => {
    const report = allPageReports?.[item.product.id];
    const browserReport = report?.browsers?.[comparisonBrowser];
    if (!browserReport?.diagnostics) return null;
    const normalized = normalizeDiagnostics({ pageId: item.product.id, pageName: item.product.name, browser: comparisonBrowser, ...browserReport.diagnostics });
    return {
      actionable: normalized.findings.filter((finding) => finding.status === 'actionable'),
      investigations: normalized.findings.filter((finding) => finding.status !== 'actionable'),
    };
  }), [allPageReports, comparisonBrowser, rankedPages]);
  const hasBackendDiagnostics = diagnosticSummaries.some((summary) => summary !== null);
  const validatedActionableCount = diagnosticSummaries.reduce((sum, summary) => sum + (summary?.actionable.length ?? 0), 0);
  const investigationCount = diagnosticSummaries.reduce((sum, summary) => sum + (summary?.investigations.length ?? 0), 0);
  const measuredPageCount = rankedPages.filter((page) => page.runCount > 0).length;

  const totalFixes = actionPages.reduce((sum, p) => sum + p.fixCount, 0);
  const topPage = actionPages[0];

  const maxRunCount = rankedPages.reduce((max, p) => Math.max(max, p.runCount), 0);
  const latestUpdate = rankedPages
    .map((p) => p.updatedAt)
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1) ?? null;

  const headline = hasBackendDiagnostics
    ? `${measuredPageCount} of ${rankedPages.length} configured pages measured, ${validatedActionableCount} validated actionable fixes, ${investigationCount} investigation findings.`
    : totalFixes > 0 && topPage
      ? `Vestmind has ${totalFixes} ${totalFixes === 1 ? 'fix' : 'fixes'} to make. Start with ${topPage.product.name}.`
      : unmeasuredPages.length === rankedPages.length
        ? 'No pages measured yet. Run all tests to begin.'
        : 'All measured pages are healthy.';

  const metricTone = (value: number | null, good: number, poor: number) => {
    if (value === null) {
      return {
        className: 'text-slate-500 dark:text-slate-400',
        label: 'Not measured',
      };
    }
    if (value <= good) {
      return {
        className: 'text-emerald-700 dark:text-emerald-300',
        label: 'Good',
      };
    }
    if (value <= poor) {
      return {
        className: 'text-amber-700 dark:text-amber-300',
        label: 'Needs work',
      };
    }
    return {
      className: 'text-rose-700 dark:text-rose-300',
      label: 'Poor',
    };
  };

  return (
    <div className="space-y-8">
      {/* 1. Headline verdict + supporting profile/freshness line */}
      <section className="border-b border-slate-200/80 pb-6 dark:border-slate-800">
        <div className="space-y-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 sm:text-2xl">
            {headline}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              {profileLabel}
              <button
                type="button"
                onClick={() => setMethodologyOpen((prev) => !prev)}
                aria-expanded={methodologyOpen}
                aria-label="About this measurement profile"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 motion-reduce:transition-none"
              >
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>{maxRunCount > 0 ? `${maxRunCount}-run medians` : 'No runs yet'}</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              {latestUpdate ? `updated ${formatRelativeTime(latestUpdate)}` : 'not run yet'}
            </span>
          </div>

          {methodologyOpen && (
            <div className="mt-3 max-w-2xl rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300">
              <strong>{profileLabel}</strong> runs each page in a fresh browser context.
              Pages are ranked by metrics over budget, then estimated user-visible time saved,
              then lowest effort. Missing metrics are always shown as &ldquo;Not measured&rdquo;.
            </div>
          )}
        </div>
      </section>

      {/* 2. Page cards, ranked worst first */}
      {!hasBackendDiagnostics && actionPages.length > 0 && (
        <section aria-label="Pages to fix" className="space-y-4">
          {actionPages.map((item, index) => {
            const isTop = index === 0;
            const isUrgent = item.status === 'needs_work';
            const savingText =
              !hasBackendDiagnostics && item.estimatedSavingMs > 0
                ? ` · up to ~${Math.round(item.estimatedSavingMs)} ms faster`
                : '';

            return (
              <button
                key={item.product.id}
                type="button"
                onClick={() => onSelectProduct(item.product.id)}
                className={`group flex w-full flex-col gap-4 rounded-xl border bg-white p-5 text-left transition-all hover:border-slate-300 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-slate-900 dark:hover:border-slate-700 motion-reduce:transition-none sm:flex-row sm:items-center sm:justify-between ${
                  isTop
                    ? 'border-slate-300 border-l-4 border-l-rose-500 shadow-sm dark:border-slate-700 dark:border-l-rose-500'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {item.product.name}
                    </span>
                    <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                      {item.path}
                    </span>
                    {item.requiresAuth && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        Auth
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        isUrgent
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      }`}
                    >
                      {isUrgent ? (
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {item.statusLabel}
                    </span>
                  </div>

                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {item.mainProblem}
                  </p>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.fixCount} {item.fixCount === 1 ? 'fix' : 'fixes'}
                    {savingText}
                  </p>
                </div>

                <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-emerald-600 group-hover:text-emerald-500 dark:text-emerald-400 dark:group-hover:text-emerald-300">
                  See what to fix
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </section>
      )}

      {/* 3. Healthy pages group (collapsed quiet list) */}
      {healthyPages.length > 0 && (
        <section
          aria-label="Healthy pages"
          className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <button type="button" aria-expanded={healthyOpen} onClick={() => setHealthyOpen((open) => !open)} className="flex w-full items-center justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Healthy pages ({healthyPages.length})</span>
            {healthyOpen ? <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />}
          </button>
          {healthyOpen && <ul className="mt-3 space-y-2 border-t border-slate-200/60 pt-3 dark:border-slate-800/60">
            {healthyPages.map((item) => (
              <li
                key={item.product.id}
                className="flex flex-wrap items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300"
              >
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {item.product.name}
                </span>
                <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                  {item.path}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  — All measured metrics within target
                </span>
              </li>
            ))}
          </ul>}
        </section>
      )}

      {/* 4. Not measured yet group */}
      {unmeasuredPages.length > 0 && (
        <section aria-label="Not measured yet" className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Not measured yet
          </h2>
          <div className="space-y-3">
            {unmeasuredPages.map((item) => (
              <div
                key={item.product.id}
                className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Clock
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.product.name}
                    </span>
                    <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                      {item.path}
                    </span>
                  </div>
                  <p className="pl-6.5 text-xs text-slate-500 dark:text-slate-400">
                    {item.missingMetrics.join(', ')} not measured
                  </p>
                </div>

                {onRunPageTest && (
                  <button
                    type="button"
                    onClick={() => onRunPageTest(item.product.id)}
                    className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:self-center motion-reduce:transition-none"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Run test
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Compare table (secondary, collapsed by default) */}
      <section className="border-t border-slate-200/80 pt-5 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setCompareOpen((prev) => !prev)}
          aria-expanded={compareOpen}
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:bg-slate-800 motion-reduce:transition-none"
        >
          {compareOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
          Compare all pages
        </button>

        {compareOpen && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th scope="col" className="px-5 py-3.5">Page</th>
                  <th scope="col" className="px-5 py-3.5">LCP</th>
                  <th scope="col" className="px-5 py-3.5">INP</th>
                  <th scope="col" className="px-5 py-3.5">CLS</th>
                  <th scope="col" className="px-5 py-3.5">TTFB</th>
                  <th scope="col" className="px-5 py-3.5">Nav total</th>
                  <th scope="col" className="px-5 py-3.5">Weight</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {rankedPages.map((item) => {
                  const lcpTone = metricTone(item.metrics.lcp, 2500, 4000);
                  const inpTone = metricTone(item.metrics.inp, 200, 500);
                  const clsTone = metricTone(item.metrics.cls, 0.1, 0.25);
                  const ttfbTone = metricTone(item.metrics.ttfb, 800, 1800);

                  const runs = item.product.historicalRuns || [];
                  const last5 = runs.slice(-5);
                  const extract5 = (key: 'lcp' | 'inp' | 'cls' | 'ttfb') =>
                    last5
                      .map((r) => r[key])
                      .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v) && v !== null);

                  const lcpHist = extract5('lcp');
                  const inpHist = extract5('inp');
                  const clsHist = extract5('cls');
                  const ttfbHist = extract5('ttfb');

                  const avgOf = (arr: number[]) =>
                    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

                  const lcpAvg = avgOf(lcpHist);
                  const inpAvg = avgOf(inpHist);
                  const clsAvg = avgOf(clsHist);
                  const ttfbAvg = avgOf(ttfbHist);

                  return (
                    <tr
                      key={item.product.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="whitespace-nowrap px-5 py-4 font-semibold text-slate-900 dark:text-slate-100">
                        {item.product.name}
                      </td>
                      <td className={`whitespace-nowrap px-5 py-4 ${lcpTone.className}`}>
                        <div className="flex items-center gap-2">
                          <div>
                            <div>{formatMsValue(item.metrics.lcp)}</div>
                            {lcpAvg !== null && (
                              <div className="text-[10px] text-slate-400">
                                5-run avg: {formatMsValue(lcpAvg)}
                              </div>
                            )}
                          </div>
                          {lcpHist.length > 0 && (
                            <MetricSparkline values={lcpHist} threshold={2500} width={40} height={14} />
                          )}
                        </div>
                      </td>
                      <td className={`whitespace-nowrap px-5 py-4 ${inpTone.className}`}>
                        <div className="flex items-center gap-2">
                          <div>
                            <div>{formatMsValue(item.metrics.inp)}</div>
                            {inpAvg !== null && (
                              <div className="text-[10px] text-slate-400">
                                5-run avg: {formatMsValue(inpAvg)}
                              </div>
                            )}
                          </div>
                          {inpHist.length > 0 && (
                            <MetricSparkline values={inpHist} threshold={200} width={40} height={14} />
                          )}
                        </div>
                      </td>
                      <td className={`whitespace-nowrap px-5 py-4 ${clsTone.className}`}>
                        <div className="flex items-center gap-2">
                          <div>
                            <div>{item.metrics.cls !== null ? item.metrics.cls.toFixed(3) : 'Not measured'}</div>
                            {clsAvg !== null && (
                              <div className="text-[10px] text-slate-400">
                                5-run avg: {clsAvg.toFixed(3)}
                              </div>
                            )}
                          </div>
                          {clsHist.length > 0 && (
                            <MetricSparkline values={clsHist} threshold={0.1} width={40} height={14} />
                          )}
                        </div>
                      </td>
                      <td className={`whitespace-nowrap px-5 py-4 ${ttfbTone.className}`}>
                        <div className="flex items-center gap-2">
                          <div>
                            <div>{formatMsValue(item.metrics.ttfb)}</div>
                            {ttfbAvg !== null && (
                              <div className="text-[10px] text-slate-400">
                                5-run avg: {formatMsValue(ttfbAvg)}
                              </div>
                            )}
                          </div>
                          {ttfbHist.length > 0 && (
                            <MetricSparkline values={ttfbHist} threshold={800} width={40} height={14} />
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 font-mono text-slate-700 dark:text-slate-300">
                        {formatMsValue(item.metrics.totalMs)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 font-mono text-slate-700 dark:text-slate-300">
                        {formatWeightValue(item.metrics.weightBytes)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

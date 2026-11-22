import React, { useMemo, useState } from 'react';
import { normalizeDiagnostics, type DiagnosticsPage } from '../diagnostics/normalize';

export function DiagnosticsOverview({
  products,
  reports,
  onSelect,
  activeMode = 'public',
}: {
  products: any[];
  reports?: Record<string, any>;
  onSelect: (id: string) => void;
  activeMode?: 'public' | 'auth';
}) {
  const pages = useMemo<DiagnosticsPage[]>(() => products.map((p) => {
    const raw = reports?.[p.id] || p.monitorPage || p.monitorReport || {};
    const requestedBrowser = p.selectedBrowser || p.browser || 'chromium';
    const effectiveMode = activeMode || p.mode || 'public';
    const browser = raw.variants?.[effectiveMode]?.browsers?.[requestedBrowser] || raw.browsers?.[requestedBrowser] || Object.values(raw.browsers || {})[0] || {};
    return normalizeDiagnostics({
      ...raw,
      ...browser,
      ...(browser.diagnostics || {}),
      pageId: p.id,
      pageName: p.name || p.title,
      browser: browser.browser || requestedBrowser,
      variant: effectiveMode,
      profileFingerprint: browser.diagnostics?.profileFingerprint,
    });
  }).filter((p) => p.pageId !== 'unknown'), [products, reports, activeMode]);
  const actionable = pages.flatMap((p) => p.findings.filter((f) => f.status === 'actionable').map((f) => ({ ...f, page: p })));
  const [hideEmpty, setHideEmpty] = useState(false);
  const hasData = (p: DiagnosticsPage) => Object.values(p.metrics).some((metric) => metric.value !== null);
  const visiblePages = hideEmpty ? pages.filter(hasData) : pages;
  const dataCount = pages.filter(hasData).length;
  const formatMetric = (metric: DiagnosticsPage['metrics'][keyof DiagnosticsPage['metrics']], name: string) => {
    if (metric.value === null) return '—';
    if (name === 'LCP') return `${(metric.value / 1000).toFixed(2)} s`;
    if (name === 'CLS') return metric.value.toFixed(3);
    return `${Math.round(metric.value)} ms`;
  };
  return (
    <section aria-labelledby="diagnostics-overview" className="space-y-8 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 id="diagnostics-overview" className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Performance overview</h1>
          <p className="text-sm text-slate-500">Backend-ranked diagnostics across measured page variants.</p>
        </div>

      </div>

      <div className="flex items-center justify-between px-1 text-sm text-slate-500 dark:text-slate-400">
        <span><strong className="text-slate-900 dark:text-slate-100">{dataCount} of {pages.length}</strong> pages have data</span>
        <button type="button" role="switch" aria-checked={hideEmpty} onClick={() => setHideEmpty((value) => !value)} className="flex items-center gap-2">
          <span className={`relative h-5 w-9 rounded-full transition-colors ${hideEmpty ? 'bg-emerald-500' : 'bg-slate-700'}`}><span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-slate-200 transition-transform ${hideEmpty ? 'translate-x-4' : ''}`} /></span>
          Hide pages without data
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-xs dark:border-slate-800">
        <table className="min-w-[720px] w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/75 text-left text-xs font-semibold tracking-wide uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
              <th className="px-5 py-3.5">Page</th>
              <th className="px-5 py-3.5">LCP</th>
              <th className="px-5 py-3.5">INP</th>
              <th className="px-5 py-3.5">CLS</th>
              <th className="px-5 py-3.5">TTFB</th>
              <th className="px-5 py-3.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {visiblePages.map((p) => (
              <tr key={`${p.pageId}-${p.variant}-${p.browser}`} className="transition-colors">
                <td className="px-5 py-4">
                  <button type="button" className="cursor-pointer font-medium text-slate-900 transition-colors hover:text-slate-900 hover:underline dark:text-slate-100 dark:hover:text-white" onClick={() => onSelect(p.pageId)}>
                    {p.pageName}
                  </button>
                  <div className="mt-1 text-xs text-slate-500">
                    {p.variant} · {p.browser}{p.profileFingerprint ? ` · ${p.profileFingerprint}` : ''}
                  </div>
                </td>
                {(['LCP', 'INP', 'CLS', 'TTFB'] as const).map((m) => (
                  <td className="px-5 py-4 font-mono text-xs" key={m}>
                    {p.metrics[m].value === null ? '—' : <><span className="mr-2 text-emerald-400">●</span>{formatMetric(p.metrics[m], m)}</>}
                  </td>
                ))}
                <td className="px-5 py-4 text-xs text-slate-600 dark:text-slate-400">
                  {(() => { const count = Object.values(p.metrics).filter((metric) => metric.value !== null).length; return <><span className={`rounded-full px-3 py-1 ${count ? 'bg-emerald-950 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>{count ? 'Good' : 'No data'}</span>{count ? <span className="ml-2">{count} of 4</span> : null}</>; })()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="-mt-4 px-1 text-xs text-slate-500">INP is only recorded when someone interacts with the page, so it stays empty on automated runs.</p>

      <div aria-labelledby="priority-findings" className="space-y-4">
        <h2 id="priority-findings" className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">Investigate first</h2>
        {actionable.length === 0 ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300">
            No evidence-backed actionable findings are available for the selected measurements.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {actionable.slice(0, 5).map(({ page, ...f }) => (
              <article key={`${page.pageId}-${f.id}`} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="text-xs font-medium tracking-wide uppercase text-slate-500">
                  {page.pageName} · {page.variant} · {f.metric}
                </div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">{f.title}</h3>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Culprit:</span> {f.culprit}
                </p>
                <p className="text-xs text-slate-500">
                  Confidence: {f.confidence} · Savings: {f.savings.value === null ? 'Not quantified' : `${f.savings.value} (${f.savings.method})`}
                </p>
                <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                  {f.nextAction}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-5 text-sm dark:border-slate-800 dark:bg-slate-900/50">
        <h2 className="font-semibold text-slate-900 dark:text-slate-100">Measurement quality</h2>
        <p className="mt-1 text-slate-500 leading-relaxed">
          {pages.length} page variants loaded. Missing or unsupported metrics remain unavailable and are not treated as passing.
        </p>
      </div>
    </section>
  );
}

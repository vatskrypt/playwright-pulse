import React, { useEffect, useState } from 'react';
import type { MonitorBrowserPageReport } from '../types/monitor';

interface Props {
  pageId: string;
  variant: 'public' | 'auth';
  coverage?: MonitorBrowserPageReport['interactionCoverage'];
  pageInpMs: number | null;
  isStaticHost?: boolean;
}

type CurrentConfiguration = {
  configuredCount: number;
  approvedCount: number;
};

export function InteractionCoveragePanel({ pageId, variant, coverage, pageInpMs, isStaticHost = false }: Props) {
  const [currentConfiguration, setCurrentConfiguration] = useState<CurrentConfiguration | null>(null);

  useEffect(() => {
    if (isStaticHost) {
      setCurrentConfiguration(null);
      return;
    }

    setCurrentConfiguration(null);
    const controller = new AbortController();
    void fetch(`/api/interactions/${encodeURIComponent(pageId)}?mode=${variant}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success || !Array.isArray(data.interactions)) return;
        setCurrentConfiguration({
          configuredCount: data.interactions.length,
          approvedCount: data.interactions.filter((item: { status?: string }) => item.status === 'approved').length,
        });
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setCurrentConfiguration(null);
      });

    return () => controller.abort();
  }, [isStaticHost, pageId, variant]);

  const configuredCount = currentConfiguration?.configuredCount ?? coverage?.configuredCount;
  const counts = [
    { label: 'Configured', value: configuredCount, tone: 'text-slate-800 dark:text-slate-100' },
    { label: 'Executed', value: coverage?.executedCount, tone: 'text-cyan-700 dark:text-cyan-300' },
    { label: 'Passed', value: coverage?.successfulCount, tone: 'text-emerald-700 dark:text-emerald-300' },
    { label: 'Failed / blocked', value: coverage?.failedCount, tone: 'text-rose-700 dark:text-rose-300' },
  ];

  return (
    <section aria-label="Interaction and INP results" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
            {pageId.toUpperCase()} / {variant.toUpperCase()}
          </span>
          <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">Interaction Coverage</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Per-action Event Timing is shown separately from page-level INP.</p>
        </div>
        <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-right dark:border-cyan-900 dark:bg-cyan-950/40">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-cyan-700 dark:text-cyan-300">Page INP · median</div>
          <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">{pageInpMs === null ? 'Unavailable' : `${Math.round(pageInpMs)} ms`}</div>
          {coverage && <div className="text-[10px] text-slate-500 dark:text-slate-400">{coverage.runCount} run{coverage.runCount === 1 ? '' : 's'}</div>}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {counts.map((count) => (
          <div key={count.label} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{count.label}</div>
            <div className={`mt-1 text-2xl font-bold ${count.tone}`}>{count.value ?? '—'}</div>
          </div>
        ))}
      </div>

      {coverage?.interactions.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                <th className="pb-2 font-semibold">Interaction</th>
                <th className="pb-2 font-semibold">Result</th>
                <th className="pb-2 text-right font-semibold">Event Timing · median</th>
                <th className="pb-2 text-right font-semibold">Samples</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {coverage.interactions.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                  <td className="py-3 pr-4 font-medium text-slate-800 dark:text-slate-200">
                    <div>{item.name}</div>
                    <div className="mt-0.5 text-[10px] font-normal text-slate-400">{item.action}</div>
                  </td>
                  <td className="py-3">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.status === 'Passed' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : item.status === 'Blocked' ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'}`}>
                      {item.status}
                    </span>
                  </td>
                  <td className="py-3 text-right font-mono font-medium text-slate-700 dark:text-slate-300">
                    {item.eventTimingMs === null ? 'Unavailable' : `${Number(item.eventTimingMs.toFixed(2))} ms`}
                    {item.eventTimingMs !== null && item.sampleCount > 1 && item.minMs !== null && item.maxMs !== null && (item.minMs !== item.maxMs) && (
                      <div className="mt-0.5 text-[10px] font-sans font-normal text-slate-400">range {item.minMs}–{item.maxMs} ms</div>
                    )}
                  </td>
                  <td className="py-3 text-right tabular-nums text-slate-500 dark:text-slate-400">{item.sampleCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {coverage
            ? 'No per-interaction results were recorded in this run.'
            : currentConfiguration
              ? `${currentConfiguration.configuredCount} interaction${currentConfiguration.configuredCount === 1 ? '' : 's'} currently configured, ${currentConfiguration.approvedCount} approved. Execution results are unavailable in this dashboard snapshot; run monitoring to populate them.`
              : 'Current interaction configuration and per-interaction execution results are unavailable in this dashboard snapshot.'}
        </p>
      )}
      <p className="mt-3 text-[10px] text-slate-400 dark:text-slate-500">Event Timing is the responsiveness of an individual action. Page INP is the worst qualifying interaction in a page visit; the two values are related but are not interchangeable.</p>
    </section>
  );
}

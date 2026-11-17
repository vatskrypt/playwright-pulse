import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckSquare, Clock, Code2, Compass, Cpu, ExternalLink, Globe, Info, Lock, Monitor, Play, Sliders, Square } from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { MonitorBrowser } from '../types/monitor';
import { PAGE_BASELINE_ELEMENT_COUNTS } from '../data/adaptMonitorData';
import { BaselineElementsModal } from './BaselineElementsModal';
import { CheckedElementsModal } from './CheckedElementsModal';
import { Tooltip } from './Tooltip';

interface Props {
  product: ProductItem; onOpenRunnerForProduct: () => void; onOpenSpecsModal: () => void;
  availableBrowsers?: MonitorBrowser[]; selectedBrowser?: MonitorBrowser; onSelectBrowser?: (browser: MonitorBrowser) => void;
  onRunPageTests?: () => void; onRunElements?: () => void; onDiscoverDom?: () => void;
  onViewDiscoveredDom?: () => void; onProbeCapabilities?: () => void; onAbortTest?: () => void;
  isTestRunning?: boolean; onElementsUpdated?: () => void; staleAfterHours?: number;
}

export const ProductHeroSummaryV2: React.FC<Props> = ({
  product, onOpenRunnerForProduct, onOpenSpecsModal, selectedBrowser = 'chromium', onRunPageTests,
  onRunElements, onDiscoverDom, onViewDiscoveredDom, onProbeCapabilities, onAbortTest,
  isTestRunning = false, onElementsUpdated, staleAfterHours = 24,
}) => {
  const [baselineOpen, setBaselineOpen] = useState(false);
  const [checkedOpen, setCheckedOpen] = useState(false);
  const [checkedFilter, setCheckedFilter] = useState<'all' | 'passed' | 'failed' | 'skipped'>('all');
  const report = product.monitorReport;
  const elements = report?.elements;
  const skipped = elements?.status === 'skipped';
  const baselineCount = product.baselineElements?.length || PAGE_BASELINE_ELEMENT_COUNTS[product.id] || product.testSummary.total || 1;
  const failed = elements?.failed ?? (elements?.status === 'failed' ? Math.max(1, elements.missing.length) : elements?.missing.length ?? product.testSummary.failed);
  const skippedCount = skipped ? (elements?.total ?? baselineCount) : (elements?.status ? 0 : product.testSummary.skipped);
  const total = elements?.total ?? baselineCount;
  const passed = elements?.passed ?? Math.max(0, total - failed - skippedCount);
  const passRate = total > 0 ? Math.round((passed / total) * 100) : 0;
  const lastRun = useMemo(() => {
    const raw = report?.lastRunAt || product.testSummary.lastRunTimestamp;
    const date = raw ? new Date(raw) : null;
    if (!date || Number.isNaN(date.getTime())) return null;
    const ageHours = Math.max(0, (Date.now() - date.getTime()) / 3_600_000);
    const relative = ageHours < 1 ? `${Math.max(1, Math.round(ageHours * 60))} min ago` : ageHours < 48 ? `${Math.round(ageHours)} hours ago` : `${Math.round(ageHours / 24)} days ago`;
    return { formatted: date.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }), relative, stale: ageHours > staleAfterHours };
  }, [report?.lastRunAt, product.testSummary.lastRunTimestamp, staleAfterHours]);

  const diagnosticButton = 'inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-slate-100 px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700';
  const openChecked = (filter: 'all' | 'passed' | 'failed' | 'skipped') => { setCheckedFilter(filter); setCheckedOpen(true); };

  return <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px_160px]">
      <div className="min-w-0 space-y-4">
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">{product.name}</h1>
            <a href={product.url} target="_blank" rel="noopener noreferrer" title={product.url} className="inline-flex min-w-0 items-center gap-1 font-mono text-xs font-semibold text-emerald-700 hover:underline focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-emerald-300"><span className="max-w-[420px] truncate">{product.url}</span><ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /></a>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-semibold ${product.requiresAuth ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200' : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200'}`}>{product.requiresAuth ? <Lock className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}{product.requiresAuth ? 'Requires Auth' : 'Public · No Auth'}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-2 py-1.5 font-mono text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"><Globe className="h-3.5 w-3.5" />{selectedBrowser} {report?.browserVersion || 'unknown'}</span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"><Sliders className="h-3.5 w-3.5" />{report?.throttling.applied ? 'Throttled · CDP' : report?.throttling.reason || 'Unthrottled'}</span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"><Cpu className="h-3.5 w-3.5" />1 worker</span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-2 py-1.5 font-mono text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"><Monitor className="h-3.5 w-3.5" />1280×720</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><Clock className="h-4 w-4" />{lastRun ? <><span>Last run: {lastRun.formatted} · {lastRun.relative}</span>{lastRun.stale && <span className="rounded-full border border-amber-400 bg-amber-100 px-2 py-0.5 font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">stale</span>}</> : <span>Last run: Not recorded</span>}</div>
        </div>

        <div className="flex flex-wrap gap-2">
          {onRunElements && <Tooltip content="Verifies that every baseline element for this page exists in the DOM and reports any that are missing."><button disabled={isTestRunning} onClick={onRunElements} className={diagnosticButton}><CheckSquare className="h-4 w-4 text-rose-600 dark:text-[#FFB0B0]" />Run Element Check</button></Tooltip>}
          {onDiscoverDom && <Tooltip content="Crawls the live page, including lazy-loaded and interaction-driven content, and records elements not in the baseline."><button disabled={isTestRunning} onClick={onDiscoverDom} className={diagnosticButton}><Compass className="h-4 w-4 text-teal-600 dark:text-teal-300" />Discover Dynamic DOM</button></Tooltip>}
          {onViewDiscoveredDom && <Tooltip content="Opens the elements found by the last Discover Dynamic DOM run."><button onClick={onViewDiscoveredDom} className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-teal-400 bg-teal-50 px-3 text-xs font-semibold text-teal-900 underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-teal-700 dark:bg-teal-950 dark:text-teal-200"><ExternalLink className="h-4 w-4" />View Discovered DOM</button></Tooltip>}
          {onProbeCapabilities && <Tooltip content="Detects which features this browser supports (APIs, CSS, media, storage) so tests can adapt or skip safely."><button disabled={isTestRunning} onClick={onProbeCapabilities} className={diagnosticButton}><Cpu className="h-4 w-4 text-indigo-600 dark:text-indigo-300" />Probe Browser Capabilities</button></Tooltip>}
        </div>
      </div>

      <div role="button" tabIndex={0} onClick={() => openChecked('all')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openChecked('all'); } }} title="View all checked elements" className="group/stats w-fit min-w-[340px] max-w-full cursor-pointer self-center overflow-hidden rounded-xl border border-slate-300 bg-slate-50 text-left transition-all hover:-translate-y-0.5 hover:border-teal-400 hover:shadow-[0_0_20px_-8px_rgba(45,212,191,0.8)] active:translate-y-0 focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-950/70 max-xl:w-full max-xl:min-w-0">
        <div className="grid min-h-[60px] grid-cols-4">
          {[
            ['Elements', total, 'text-slate-900 dark:text-white'], ['Passed', passed, 'text-emerald-700 dark:text-emerald-300'],
            ['Failed', failed, failed > 0 ? 'text-rose-700 dark:text-[#FFB0B0]' : 'text-slate-500 dark:text-slate-400'],
            ['Skipped', skippedCount, skippedCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'],
          ].map(([label, value, color], index) => <div key={String(label)} role="button" tabIndex={0} onClick={e => { e.stopPropagation(); openChecked(String(label).toLowerCase() as 'all' | 'passed' | 'failed' | 'skipped'); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openChecked(String(label).toLowerCase() as 'all' | 'passed' | 'failed' | 'skipped'); } }} className={`my-3 flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 px-3 hover:bg-slate-200/70 dark:hover:bg-slate-800 ${index < 3 ? 'border-r border-slate-300 dark:border-slate-700' : ''}`}><span className={`font-mono text-[23px] font-semibold leading-none tabular-nums ${color}`}>{value}</span><span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">{label}</span></div>)}
        </div>
        <div className="w-full border-t border-slate-300 px-4 py-3 dark:border-slate-700"><div className="mb-1.5 flex justify-between font-mono text-xs font-semibold text-slate-700 dark:text-slate-200"><span>Pass rate</span><span className="inline-flex items-center gap-1">{passed}/{total} <span aria-hidden="true" className="text-teal-600 transition-transform group-hover/stats:translate-x-0.5">›</span></span></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${passRate}%` }} /></div></div>
      </div>

      <div className="flex flex-col gap-2">
        {isTestRunning && onAbortTest ? <button onClick={onAbortTest} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white focus-visible:ring-2 focus-visible:ring-rose-400"><Square className="h-4 w-4 fill-current" />Abort Run</button> : <button disabled={isTestRunning} onClick={onRunPageTests || onOpenRunnerForProduct} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-400"><Play className="h-4 w-4 fill-current" />Run Page Tests</button>}
        <button onClick={onOpenSpecsModal} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-100 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"><Code2 className="h-4 w-4" />Baseline Specs</button>
      </div>
    </div>

    {skipped && <div role="note" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"><AlertTriangle className="h-4 w-4 shrink-0" /><span><strong>Page skipped:</strong> {elements?.skippedReason || elements?.reason || 'No reason provided.'}</span></div>}
    {!skipped && elements?.status === 'failed' && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100"><Info className="h-4 w-4 shrink-0" /><span><strong>Baseline elements missing:</strong> {elements.missing.join(', ')}</span></div>}
    <BaselineElementsModal isOpen={baselineOpen} onClose={() => setBaselineOpen(false)} product={product} onOpenDiscovery={onViewDiscoveredDom} onElementsUpdated={onElementsUpdated} />
    <CheckedElementsModal isOpen={checkedOpen} onClose={() => setCheckedOpen(false)} product={product} initialFilter={checkedFilter} />
  </div>;
};

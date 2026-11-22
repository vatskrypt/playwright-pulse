import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CreditCard, Globe, Home, Layers, Lock, Repeat, ShoppingBag, UserCheck } from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { MonitorBrowser } from '../types/monitor';

interface ProductTabsProps {
  products: ProductItem[]; selectedProductId: string; onSelectProduct: (id: string) => void;
  activeMode?: 'public' | 'auth'; availableBrowsers?: Array<MonitorBrowser | 'all'>;
  selectedBrowser?: MonitorBrowser | 'all'; onSelectBrowser?: (browser: MonitorBrowser | 'all') => void;
}
const DEFAULT_BROWSERS: MonitorBrowser[] = ['chromium', 'chromium-unthrottled', 'firefox', 'webkit'];
const productIcon = (name: string) => {
  const cn = 'h-4 w-4';
  if (name === 'Home') return <Home className={cn} />;
  if (name === 'ShoppingBag') return <ShoppingBag className={cn} />;
  if (name === 'CreditCard') return <CreditCard className={cn} />;
  if (name === 'UserCheck') return <UserCheck className={cn} />;
  if (name === 'Repeat') return <Repeat className={cn} />;
  return <Layers className={cn} />;
};
const statusIcon = (status: string) => {
  if (status === 'healthy' || status === 'passed') return <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
  if (status === 'critical' || status === 'failed') return <AlertCircle className="h-4 w-4 text-rose-700 dark:text-[#FFB0B0]" />;
  return <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-300" />;
};
const formatDuration = (product: ProductItem) => {
  const metric = product.performance.lcp.metricContract;
  if (metric?.status === 'measured' && metric.median !== null) return `${(metric.median / 1000).toFixed(2)}s`;
  if (metric?.status === 'unavailable' && metric.fallback) return `${(metric.fallback.value / 1000).toFixed(2)}s`;
  if (!Number.isNaN(product.performance.lcp.value)) return `${product.performance.lcp.value.toFixed(2)}s`;
  return 'N/A';
};

export const ProductTabs: React.FC<ProductTabsProps> = ({ products, selectedProductId, onSelectProduct, activeMode = 'public', availableBrowsers = DEFAULT_BROWSERS, selectedBrowser = 'chromium', onSelectBrowser }) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  const updateScrollEdges = useCallback(() => {
    const row = scrollerRef.current;
    if (!row) return;
    setScrollEdges({
      left: row.scrollLeft > 2,
      right: row.scrollLeft + row.clientWidth < row.scrollWidth - 2,
    });
  }, []);

  useEffect(() => {
    const row = scrollerRef.current;
    if (!row) return;
    updateScrollEdges();
    const observer = new ResizeObserver(updateScrollEdges);
    observer.observe(row);
    return () => observer.disconnect();
  }, [products.length, updateScrollEdges]);

  useEffect(() => {
    cardRefs.current.get(selectedProductId)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [selectedProductId]);

  const scrollPages = (direction: -1 | 1) => {
    const row = scrollerRef.current;
    if (!row) return;
    row.scrollBy({ left: direction * Math.max(216, row.clientWidth * 0.65), behavior: 'smooth' });
  };

  return (
  <div className="w-full border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 py-3 dark:border-slate-800/80 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3 uppercase tracking-wider">
          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{products.length} Monitored Pages</span>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Native Playwright Synthetic Probers</span>
        </div>
        {onSelectBrowser && <div className="flex shrink-0 items-center gap-2 overflow-x-auto">
          <span className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200"><Globe className="h-4 w-4 text-slate-500 dark:text-slate-400" /><span>Browser</span><kbd className="inline-flex h-5 items-center rounded border border-slate-400 bg-slate-200 px-1.5 font-mono text-[11px] font-semibold text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">B</kbd></span>
          <div role="radiogroup" aria-label="Browser selector" className="inline-flex max-w-full snap-x snap-mandatory overflow-x-auto rounded-lg border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
            {availableBrowsers.map((browser, browserIndex) => {
              const active = browser === selectedBrowser;
              const shortLabel = browser === 'all' ? 'All browsers' : browser === 'chromium-unthrottled' ? 'chromium ⚡' : browser;
              return <button
                id={`browser-option-${browser}`}
                key={browser}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                title={browser === 'chromium-unthrottled' ? 'chromium-unthrottled' : shortLabel}
                onClick={() => onSelectBrowser(browser)}
                onKeyDown={(event) => {
                  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
                  event.preventDefault();
                  const backwards = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
                  const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? availableBrowsers.length - 1 : (browserIndex + (backwards ? -1 : 1) + availableBrowsers.length) % availableBrowsers.length;
                  const nextBrowser = availableBrowsers[nextIndex];
                  onSelectBrowser(nextBrowser);
                  requestAnimationFrame(() => document.getElementById(`browser-option-${nextBrowser}`)?.focus());
                }}
                className={`snap-start whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-mono transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF] ${browser === 'all' ? 'mr-1 border-r-slate-400 dark:border-r-[#35445B]' : ''} ${active ? 'border-[#2DD4BF] bg-[#2DD4BF] font-bold text-[#0B1220] shadow-xs' : 'border-transparent text-slate-600 hover:bg-white hover:text-slate-950 dark:text-[#B4C3D6] dark:hover:bg-[#202F46] dark:hover:text-[#F1F5F9]'}`}
              >{shortLabel}</button>;
            })}
          </div>
        </div>}
      </div>

      <div className="group/page-row relative">
        <div
          ref={scrollerRef}
          tabIndex={0}
          aria-label="Monitored pages"
          onScroll={updateScrollEdges}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            scrollPages(event.key === 'ArrowLeft' ? -1 : 1);
          }}
          className="page-card-scroller flex gap-3 overflow-x-auto pb-2 pt-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
        >
        {products.map((product, index) => {
          const selected = product.id === selectedProductId;
          const report = product.monitorReport?.elements;
          const skipped = report?.status === 'skipped';
          const available = product.isAvailableInActiveMode !== false;
          const dualMode = Boolean(product.supportedModes && product.supportedModes.length > 1);
          const issueCount = product.errors.length;
          const modeLabel = dualMode ? 'Public + Auth' : product.requiresAuth ? 'Auth' : 'Public';
          const modeTitle = dualMode ? 'Available in Public and Authenticated modes' : product.requiresAuth ? 'Available only in Authenticated mode' : 'Available only in Public mode';
          const unavailableReason = product.supportedModes?.includes('auth') ? 'Auth only' : 'Public only';
          const elementStatus = skipped ? 'Skipped' : report ? (report.missing.length === 0 ? 'Passed' : `${report.missing.length} missing`) : `${product.testSummary.passed} passed`;
          const duration = formatDuration(product);
          return <button ref={(node) => { if (node) cardRefs.current.set(product.id, node); else cardRefs.current.delete(product.id); }} key={product.id} type="button" aria-disabled={!available} onClick={() => available && onSelectProduct(product.id)} title={!available ? `${product.name}: ${unavailableReason}` : product.name} className={`group relative flex min-w-[216px] basis-[216px] snap-start flex-col gap-2 rounded-xl border-2 p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220] ${!available ? 'cursor-not-allowed border-dashed border-slate-400 bg-slate-100 opacity-60 dark:border-[#35445B] dark:bg-[#172338]/60' : selected ? 'border-[#2DD4BF] bg-slate-50 shadow-[0_0_16px_-4px_rgba(45,212,191,0.3)] dark:bg-[#202F46]' : 'border-slate-200 bg-white hover:border-slate-300 dark:border-[#35445B] dark:bg-[#172338] dark:hover:border-[#4B5E7D] dark:hover:bg-[#1C293D]'}`}>
            {selected && (
              <span className="absolute -top-[2px] inset-x-6 h-[3px] rounded-full bg-[#2DD4BF]" aria-hidden="true" />
            )}
            <div className="flex w-full items-center justify-between gap-3 whitespace-nowrap">
              <div className="flex items-center gap-2"><span className={`shrink-0 rounded-md p-1.5 ${selected && available ? 'bg-[#2DD4BF] text-[#0B1220] shadow-xs' : 'bg-slate-200 text-slate-700 dark:bg-[#202F46] dark:text-[#B4C3D6]'}`}>{productIcon(product.iconName)}</span><kbd title={`Select page shortcut ${index + 1}`} className={`font-mono text-xs font-semibold tabular-nums ${selected ? 'text-[#2DD4BF] font-bold' : 'text-slate-600 dark:text-[#B4C3D6]'}`}>{String(index + 1).padStart(2, '0')}</kbd></div>
              <div className="flex shrink-0 items-center gap-2">{available ? statusIcon(skipped ? 'skipped' : product.status) : <Lock className="h-4 w-4 text-slate-700 dark:text-[#B4C3D6]" />}<div title={available ? 'Baseline element pass rate; broader findings affect the adjacent health icon.' : `Not available in ${activeMode === 'auth' ? 'Authenticated' : 'Public'} mode`} className="flex flex-col items-end leading-none"><span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-[#F1F5F9]">{available ? (skipped ? '—' : `${product.testSummary.passRate}%`) : 'N/A'}</span>{available && !skipped && <span className="mt-1 text-[11px] text-slate-600 dark:text-[#B4C3D6]">elements</span>}</div></div>
            </div>
            <div title={product.name} className="w-full truncate whitespace-nowrap text-base font-semibold leading-5 text-slate-900 dark:text-[#F1F5F9]">{product.name}</div>
            <div className="flex min-h-6 items-center"><span title={available ? modeTitle : `Unavailable in ${activeMode === 'auth' ? 'Authenticated' : 'Public'} mode`} className={`inline-flex whitespace-nowrap rounded-full border px-2 py-1 text-xs font-semibold ${!available ? 'border-slate-500 bg-slate-200 text-slate-900 dark:border-[#35445B] dark:bg-[#202F46] dark:text-[#B4C3D6]' : product.requiresAuth && !dualMode ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300' : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{available ? modeLabel : unavailableReason}</span></div>
            <div className="flex w-full items-center justify-between gap-2 whitespace-nowrap text-xs font-medium text-slate-700 dark:text-[#B4C3D6]">
              <span title={`Element status: ${elementStatus}`} className="shrink-0">{elementStatus}</span>
              <span title={`${issueCount} recorded ${issueCount === 1 ? 'issue' : 'issues'}`} className={`shrink-0 rounded px-1.5 py-0.5 font-mono tabular-nums ${issueCount > 0 ? 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300 border dark:border-rose-800/40' : 'text-slate-600 dark:text-[#8E9FBA]'}`}>{issueCount} {issueCount === 1 ? 'issue' : 'issues'}</span>
              <span title={`Largest Contentful Paint: ${duration}`} className="shrink-0 font-mono font-semibold tabular-nums text-slate-800 dark:text-[#F1F5F9]">{duration}</span>
            </div>
          </button>;
        })}
        </div>
        {scrollEdges.left && <><div aria-hidden="true" className="pointer-events-none absolute inset-y-2 left-0 w-12 bg-gradient-to-r from-white to-transparent dark:from-slate-900" /><button type="button" aria-label="Scroll pages left" onClick={() => scrollPages(-1)} className="absolute left-1 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-slate-300 bg-white/95 text-slate-700 opacity-0 shadow-lg transition-opacity hover:bg-slate-100 focus:opacity-100 focus-visible:ring-2 focus-visible:ring-emerald-400 group-hover/page-row:opacity-100 dark:border-slate-600 dark:bg-slate-800/95 dark:text-slate-100 dark:hover:bg-slate-700"><ChevronLeft className="h-5 w-5" /></button></>}
        {scrollEdges.right && <><div aria-hidden="true" className="pointer-events-none absolute inset-y-2 right-0 w-12 bg-gradient-to-l from-white to-transparent dark:from-slate-900" /><button type="button" aria-label="Scroll pages right" onClick={() => scrollPages(1)} className="absolute right-1 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-slate-300 bg-white/95 text-slate-700 opacity-0 shadow-lg transition-opacity hover:bg-slate-100 focus:opacity-100 focus-visible:ring-2 focus-visible:ring-emerald-400 group-hover/page-row:opacity-100 dark:border-slate-600 dark:bg-slate-800/95 dark:text-slate-100 dark:hover:bg-slate-700"><ChevronRight className="h-5 w-5" /></button></>}
      </div>
    </div>
  </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  Info,
  SlidersHorizontal,
  ArrowUpDown,
  Gauge,
  Lock,
  Globe,
  Sparkles,
} from 'lucide-react';
import type { MonitorDataset, Mode, MonitorPageReport } from '../../types/monitor';
import type { ProductItem } from '../../types/playwright';
import { ScoreBadge, getScoreTone } from './ScoreBadge';

interface LighthouseViewProps {
  products: ProductItem[];
  dataset: MonitorDataset | null;
  activeMode: 'public' | 'auth';
  onModeChange: (mode: 'public' | 'auth') => void;
  onSelectProduct: (pageId: string) => void;
}

type SortField = 'performance' | 'accessibility' | 'bestPractices' | 'seo' | 'name';

interface AuditedPageItem {
  pageId: string;
  name: string;
  url: string;
  mode: Mode;
  supportedModes: Mode[];
  requiresAuth: boolean;
  timestamp?: string;
  audit: {
    performanceScore: number | null;
    accessibilityScore: number | null;
    bestPracticesScore: number | null;
    seoScore: number | null;
    metrics: {
      lcp: number | null;
      fcp: number | null;
      cls: number | null;
      tbt: number | null;
      speedIndex: number | null;
    };
  };
}

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

function formatCls(cls: number | null | undefined): string {
  if (cls === null || cls === undefined || Number.isNaN(cls)) return '—';
  return cls.toFixed(3);
}

function metricTone(val: number | null | undefined, good: number, poor: number) {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return 'text-slate-400 dark:text-slate-500';
  }
  if (val <= good) return 'text-emerald-700 dark:text-emerald-400 font-semibold';
  if (val <= poor) return 'text-amber-700 dark:text-amber-400 font-semibold';
  return 'text-rose-700 dark:text-rose-400 font-semibold';
}

export const LighthouseView: React.FC<LighthouseViewProps> = ({
  products,
  dataset,
  activeMode,
  onModeChange,
  onSelectProduct,
}) => {
  const [sortField, setSortField] = useState<SortField>('performance');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc'); // lowest performance first by default

  // Extract audited pages matching or available in dataset
  const { auditedPages, notAuditedCount } = useMemo(() => {
    if (!dataset?.pages) {
      return { auditedPages: [], notAuditedCount: products.length };
    }

    const items: AuditedPageItem[] = [];
    let notAudited = 0;

    for (const product of products) {
      const pageReport: MonitorPageReport | undefined = dataset.pages[product.id];
      if (!pageReport) {
        notAudited++;
        continue;
      }

      // Check variant for activeMode, or fallback to top-level lighthouse
      const variant = pageReport.variants?.[activeMode];
      const lighthouse = variant?.lighthouse || pageReport.lighthouse;

      if (lighthouse && (lighthouse.performanceScore !== null || lighthouse.accessibilityScore !== null)) {
        const supportedModes: Mode[] = pageReport.variants
          ? (Object.keys(pageReport.variants) as Mode[])
          : [product.requiresAuth ? 'auth' : 'public'];

        items.push({
          pageId: product.id,
          name: product.name,
          url: variant?.url || pageReport.url || product.url,
          mode: activeMode,
          supportedModes,
          requiresAuth: Boolean(product.requiresAuth),
          timestamp: pageReport.generatedAt,
          audit: lighthouse,
        });
      } else {
        notAudited++;
      }
    }

    return { auditedPages: items, notAuditedCount: notAudited };
  }, [dataset, products, activeMode]);

  // Sorted pages
  const sortedPages = useMemo(() => {
    return [...auditedPages].sort((a, b) => {
      let valA: number | string = 0;
      let valB: number | string = 0;

      if (sortField === 'name') {
        valA = a.name.toLowerCase();
        valB = b.name.toLowerCase();
        return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }

      if (sortField === 'performance') {
        valA = a.audit.performanceScore ?? -1;
        valB = b.audit.performanceScore ?? -1;
      } else if (sortField === 'accessibility') {
        valA = a.audit.accessibilityScore ?? -1;
        valB = b.audit.accessibilityScore ?? -1;
      } else if (sortField === 'bestPractices') {
        valA = a.audit.bestPracticesScore ?? -1;
        valB = b.audit.bestPracticesScore ?? -1;
      } else if (sortField === 'seo') {
        valA = a.audit.seoScore ?? -1;
        valB = b.audit.seoScore ?? -1;
      }

      const diff = (valA as number) - (valB as number);
      return sortOrder === 'asc' ? diff : -diff;
    });
  }, [auditedPages, sortField, sortOrder]);

  // Aggregate stats
  const stats = useMemo(() => {
    if (auditedPages.length === 0) return null;

    const calcAvg = (getter: (p: AuditedPageItem) => number | null | undefined) => {
      const valid = auditedPages
        .map(getter)
        .filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(v));
      if (!valid.length) return null;
      return valid.reduce((sum, v) => sum + (v <= 1 ? v * 100 : v), 0) / valid.length;
    };

    const avgPerf = calcAvg((p) => p.audit.performanceScore);
    const avgA11y = calcAvg((p) => p.audit.accessibilityScore);
    const avgBp = calcAvg((p) => p.audit.bestPracticesScore);
    const avgSeo = calcAvg((p) => p.audit.seoScore);

    // Worst performing page
    let worstPage: AuditedPageItem | null = null;
    let minPerf = Infinity;
    for (const p of auditedPages) {
      const score = p.audit.performanceScore;
      if (score !== null && score !== undefined && score < minPerf) {
        minPerf = score;
        worstPage = p;
      }
    }

    return {
      avgPerf: avgPerf !== null ? Math.round(avgPerf) : null,
      avgA11y: avgA11y !== null ? Math.round(avgA11y) : null,
      avgBp: avgBp !== null ? Math.round(avgBp) : null,
      avgSeo: avgSeo !== null ? Math.round(avgSeo) : null,
      worstPage,
    };
  }, [auditedPages]);

  return (
    <div className="space-y-8">
      {/* 1. Header & Controls */}
      <section className="space-y-4 border-b border-slate-200 pb-6 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-[#2DD4BF]">
                <Gauge className="h-5 w-5" />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
                Lighthouse Audit Results
              </h1>
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Standardized Google Lighthouse lab scores (Performance, Accessibility, Best Practices, SEO) across audited pages.
            </p>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Mode:</span>
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => onModeChange('public')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors ${
                  activeMode === 'public'
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Public</span>
              </button>
              <button
                type="button"
                onClick={() => onModeChange('auth')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors ${
                  activeMode === 'auth'
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Authenticated</span>
              </button>
            </div>
          </div>
        </div>

        {/* Summary Strip */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 pt-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Audited Pages
              </span>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100">
                  {auditedPages.length}
                </span>
                <span className="text-xs text-slate-500">/ {products.length}</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avg Performance
              </span>
              <div className="mt-1">
                <span className={`font-mono text-2xl font-bold ${getScoreTone(stats.avgPerf).textClass}`}>
                  {stats.avgPerf !== null ? stats.avgPerf : '—'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avg Accessibility
              </span>
              <div className="mt-1">
                <span className={`font-mono text-2xl font-bold ${getScoreTone(stats.avgA11y).textClass}`}>
                  {stats.avgA11y !== null ? stats.avgA11y : '—'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avg Best Practices
              </span>
              <div className="mt-1">
                <span className={`font-mono text-2xl font-bold ${getScoreTone(stats.avgBp).textClass}`}>
                  {stats.avgBp !== null ? stats.avgBp : '—'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avg SEO
              </span>
              <div className="mt-1">
                <span className={`font-mono text-2xl font-bold ${getScoreTone(stats.avgSeo).textClass}`}>
                  {stats.avgSeo !== null ? stats.avgSeo : '—'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Priority Attention
              </span>
              <div className="mt-1">
                {stats.worstPage ? (
                  <button
                    type="button"
                    onClick={() => onSelectProduct(stats.worstPage!.pageId)}
                    className="truncate text-left font-semibold text-rose-600 hover:underline dark:text-rose-400 block max-w-full text-sm"
                  >
                    {stats.worstPage.name}
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">—</span>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. Empty State */}
      {auditedPages.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            <Gauge className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            No Lighthouse results yet
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Lighthouse audits have not been run for the <span className="font-semibold">{activeMode}</span> variant. Run{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              npm run lighthouse
            </code>{' '}
            in <span className="font-mono">playwright-perf</span> to capture standardized scores.
          </p>
        </div>
      ) : (
        /* 3. Main Audits Table / Grid */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <div>
              <span>Showing <strong>{auditedPages.length}</strong> audited pages</span>
              {notAuditedCount > 0 && (
                <span className="ml-2 text-slate-400">({notAuditedCount} not yet audited)</span>
              )}
            </div>

            {/* Sort Controls */}
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
              <span>Sort by:</span>
              <select
                aria-label="Sort Lighthouse pages"
                value={sortField}
                onChange={(e) => setSortField(e.target.value as SortField)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="performance">Performance Score</option>
                <option value="accessibility">Accessibility Score</option>
                <option value="bestPractices">Best Practices Score</option>
                <option value="seo">SEO Score</option>
                <option value="name">Page Name</option>
              </select>

              <button
                type="button"
                onClick={() => setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                title={`Order: ${sortOrder === 'asc' ? 'Ascending' : 'Descending'}`}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/75 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <th className="px-5 py-3.5">Page / URL</th>
                  <th className="px-5 py-3.5 text-center">Performance</th>
                  <th className="px-5 py-3.5 text-center">Accessibility</th>
                  <th className="px-5 py-3.5 text-center">Best Practices</th>
                  <th className="px-5 py-3.5 text-center">SEO</th>
                  <th className="px-5 py-3.5">Key Metrics</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {sortedPages.map((item) => {
                  const m = item.audit.metrics;
                  return (
                    <tr
                      key={`${item.pageId}-${item.mode}`}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      {/* Page column */}
                      <td className="px-5 py-4 min-w-[220px]">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(item.pageId)}
                          className="font-bold text-slate-900 hover:text-emerald-600 dark:text-slate-100 dark:hover:text-[#2DD4BF] text-left transition-colors cursor-pointer"
                        >
                          {item.name}
                        </button>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 max-w-[260px] truncate"
                          >
                            <span className="truncate">{item.url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {item.mode === 'auth' ? <Lock className="h-2.5 w-2.5" /> : <Globe className="h-2.5 w-2.5" />}
                            {item.mode}
                          </span>
                        </div>
                      </td>

                      {/* 4 Category Scores */}
                      <td className="px-5 py-4 text-center whitespace-nowrap">
                        <ScoreBadge score={item.audit.performanceScore} />
                      </td>
                      <td className="px-5 py-4 text-center whitespace-nowrap">
                        <ScoreBadge score={item.audit.accessibilityScore} />
                      </td>
                      <td className="px-5 py-4 text-center whitespace-nowrap">
                        <ScoreBadge score={item.audit.bestPracticesScore} />
                      </td>
                      <td className="px-5 py-4 text-center whitespace-nowrap">
                        <ScoreBadge score={item.audit.seoScore} />
                      </td>

                      {/* Raw Metrics Tile Strip */}
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="grid grid-cols-5 gap-2 text-xs">
                          {/* LCP: good <= 2500, poor > 4000 */}
                          <div className="rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-950/60 text-center">
                            <span className="block text-[10px] uppercase text-slate-400">LCP</span>
                            <span className={`font-mono text-xs ${metricTone(m.lcp, 2500, 4000)}`}>
                              {formatDuration(m.lcp)}
                            </span>
                          </div>

                          {/* FCP: good <= 1800, poor > 3000 */}
                          <div className="rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-950/60 text-center">
                            <span className="block text-[10px] uppercase text-slate-400">FCP</span>
                            <span className={`font-mono text-xs ${metricTone(m.fcp, 1800, 3000)}`}>
                              {formatDuration(m.fcp)}
                            </span>
                          </div>

                          {/* CLS: good <= 0.1, poor > 0.25 */}
                          <div className="rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-950/60 text-center">
                            <span className="block text-[10px] uppercase text-slate-400">CLS</span>
                            <span className={`font-mono text-xs ${metricTone(m.cls, 0.1, 0.25)}`}>
                              {formatCls(m.cls)}
                            </span>
                          </div>

                          {/* TBT: good <= 200, poor > 600 */}
                          <div className="rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-950/60 text-center">
                            <span className="block text-[10px] uppercase text-slate-400">TBT</span>
                            <span className={`font-mono text-xs ${metricTone(m.tbt, 200, 600)}`}>
                              {formatDuration(m.tbt)}
                            </span>
                          </div>

                          {/* Speed Index: good <= 3400, poor > 5800 */}
                          <div className="rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-950/60 text-center">
                            <span className="block text-[10px] uppercase text-slate-400">SI</span>
                            <span className={`font-mono text-xs ${metricTone(m.speedIndex, 3400, 5800)}`}>
                              {formatDuration(m.speedIndex)}
                            </span>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

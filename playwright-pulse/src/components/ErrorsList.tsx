import React, { useState } from 'react';
import {
  Search,
  Terminal,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Eye,
  ShieldAlert,
  Bug,
  Square,
  Image,
  ExternalLink,
  X,
  Maximize2,
} from 'lucide-react';
import { PlaywrightErrorItem, BrowserType, ErrorSeverity } from '../types/playwright';

interface ErrorsListProps {
  errors: PlaywrightErrorItem[];
  productName: string;
  onOpenTraceModal: (error: PlaywrightErrorItem) => void;
  onTriggerRun: () => void;
  onRunA11y?: () => void;
  onRunElements?: () => void;
  onAbortTest?: () => void;
  isTestRunning?: boolean;
  globalBrowser?: BrowserType | 'chromium-unthrottled' | 'all';
  onSelectBrowser?: (browser: BrowserType | 'chromium-unthrottled' | 'all') => void;
}

type CategoryFilter = 'all' | 'element' | 'runtime' | 'accessibility';

const parseColor = (color: string): [number, number, number] | null => {
  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((offset) => Number.parseInt(hex[1].slice(offset, offset + 2), 16)) as [number, number, number];
  const rgb = color.match(/rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)/i);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
};

const colorToHex = (rgb: [number, number, number]) =>
  `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

const luminance = (rgb: [number, number, number]) => {
  const channels = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const contrastRatio = (a: [number, number, number], b: [number, number, number]) => {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
};

const suggestPassingForeground = (foreground: string, background: string, requiredRatio: number): string | null => {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (!fg || !bg) return null;
  if (contrastRatio(fg, bg) >= requiredRatio) return colorToHex(fg);

  const candidates: Array<{ rgb: [number, number, number]; distance: number }> = [];
  for (const target of [0, 255]) {
    if (contrastRatio([target, target, target], bg) < requiredRatio) continue;
    let low = 0;
    let high = 1;
    for (let step = 0; step < 18; step++) {
      const amount = (low + high) / 2;
      const candidate = fg.map((value) => value + (target - value) * amount) as [number, number, number];
      if (contrastRatio(candidate, bg) >= requiredRatio) high = amount;
      else low = amount;
    }
    const rgb = fg.map((value) => value + (target - value) * high) as [number, number, number];
    candidates.push({ rgb, distance: rgb.reduce((sum, value, index) => sum + (value - fg[index]) ** 2, 0) });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates[0] ? colorToHex(candidates[0].rgb) : null;
};

export const ErrorsList: React.FC<ErrorsListProps> = ({
  errors,
  productName,
  onOpenTraceModal,
  onTriggerRun,
  onRunA11y,
  onRunElements,
  onAbortTest,
  isTestRunning = false,
  globalBrowser = 'all',
  onSelectBrowser,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all');
  const [expandedStackId, setExpandedStackId] = useState<string | null>(null);
  const [expandedNodeRuleIds, setExpandedNodeRuleIds] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);

  // Grouping counts per INTEGRATION.md:
  // "ErrorsList: runtime.errors, accessibility.violations, elements.missing; group by type; show browser"
  const missingElementErrors = errors.filter((e) => e.category === 'element' || e.errorType === 'ElementNotFound');
  const runtimeErrors = errors.filter((e) => e.category === 'runtime' || e.errorType === 'RuntimeError');
  const a11yErrors = errors.filter((e) => e.category === 'accessibility' || e.errorType === 'AccessibilityViolation');

  const filteredErrors = errors.filter((err) => {
    if (globalBrowser !== 'all' && err.browser !== globalBrowser) return false;
    if (selectedCategory === 'element' && err.category !== 'element' && err.errorType !== 'ElementNotFound') return false;
    if (selectedCategory === 'runtime' && err.category !== 'runtime' && err.errorType !== 'RuntimeError') return false;
    if (selectedCategory === 'accessibility' && err.category !== 'accessibility' && err.errorType !== 'AccessibilityViolation') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = err.testTitle.toLowerCase().includes(q);
      const matchSpec = err.specFile.toLowerCase().includes(q);
      const matchMsg = err.message.toLowerCase().includes(q);
      const matchLoc = err.locator?.toLowerCase().includes(q) || false;
      return matchTitle || matchSpec || matchMsg || matchLoc;
    }
    return true;
  });

  const handleCopyStack = (id: string, stack: string) => {
    navigator.clipboard.writeText(stack);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const getCategoryBadge = (err: PlaywrightErrorItem) => {
    if (err.category === 'element' || err.errorType === 'ElementNotFound') {
      return (
        <span className="text-xs font-semibold px-2 py-0.5 rounded border text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 flex items-center gap-1 font-mono">
          <AlertCircle className="w-3 h-3" />
          <span>Missing Element</span>
        </span>
      );
    }
    if (err.category === 'accessibility' || err.errorType === 'AccessibilityViolation') {
      return (
        <span className="text-xs font-semibold px-2 py-0.5 rounded border text-purple-700 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-900/60 flex items-center gap-1 font-mono">
          <Eye className="w-3 h-3" />
          <span>A11y Violation</span>
        </span>
      );
    }
    return (
      <span className="text-xs font-semibold px-2 py-0.5 rounded border text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 flex items-center gap-1 font-mono">
        <Bug className="w-3 h-3" />
        <span>Runtime Error</span>
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Section Header & Grouping Counters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Contract Issues, Errors & Violations
            </h2>
            <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
              {errors.length} {errors.length === 1 ? 'Issue' : 'Issues'} Total
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Runtime errors, accessibility audit findings, and missing baseline elements for {productName}
          </p>
        </div>

        {/* Category Grouping Tabs & Run Buttons */}
        <div className="flex flex-wrap items-center gap-2 self-start">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-all whitespace-nowrap shrink-0 ${
                selectedCategory === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white font-bold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({errors.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('element')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-all whitespace-nowrap shrink-0 ${
                selectedCategory === 'element'
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white font-bold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Missing Elements ({missingElementErrors.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('runtime')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-all whitespace-nowrap shrink-0 ${
                selectedCategory === 'runtime'
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white font-bold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Runtime Errors ({runtimeErrors.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('accessibility')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-all whitespace-nowrap shrink-0 ${
                selectedCategory === 'accessibility'
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white font-bold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              A11y Violations ({a11yErrors.length})
            </button>
          </div>

          {/* Test Trigger / Abort Buttons */}
          <div className="flex items-center gap-1.5">
            {isTestRunning && onAbortTest ? (
              <button
                type="button"
                onClick={onAbortTest}
                title="Abort running tests immediately (Ctrl+C)"
                className="flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-lg shadow-xs bg-rose-600 hover:bg-rose-700 text-white transition-colors whitespace-nowrap animate-pulse"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Abort Run (Ctrl+C)</span>
              </button>
            ) : (
              <>
                {onRunA11y && (
                  <button
                    type="button"
                    disabled={isTestRunning}
                    onClick={onRunA11y}
                    title="PAGE=<selectedPage> npm run test:a11y && npm run emit-dashboard"
                    className={`flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-xs transition-colors whitespace-nowrap ${
                      isTestRunning
                        ? 'bg-amber-600 text-white animate-pulse'
                        : 'bg-purple-600 hover:bg-purple-700 text-white'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Run A11y Audit</span>
                  </button>
                )}

                {onRunElements && (
                  <button
                    type="button"
                    disabled={isTestRunning}
                    onClick={onRunElements}
                    title="PAGE=<selectedPage> npm run test:elements && npm run emit-dashboard"
                    className={`flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-xs transition-colors whitespace-nowrap ${
                      isTestRunning
                        ? 'bg-amber-600 text-white animate-pulse'
                        : 'bg-rose-600 hover:bg-rose-700 text-white'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Run Element Check</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by selector, rule id, message or spec..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md focus:outline-none focus:ring-1 focus:ring-slate-400 text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
          <span>Browser:</span>
          <div role="radiogroup" aria-label="Issues browser filter" className="flex flex-wrap gap-1">
            {(['all', 'chromium', 'chromium-unthrottled', 'firefox', 'webkit'] as const).map((browser) => (
              <button key={browser} type="button" role="radio" aria-checked={globalBrowser === browser} onClick={() => onSelectBrowser?.(browser)} className={`rounded border px-2 py-1 text-[11px] transition-colors ${globalBrowser === browser ? 'border-emerald-500 bg-emerald-600 text-white' : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
                {browser === 'all' ? 'All' : browser === 'chromium-unthrottled' ? 'chromium (fast)' : browser}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Errors Display List */}
      {filteredErrors.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-1">
            {errors.length === 0 ? 'No Errors or Missing Elements' : 'No Items Match Active Filter'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-4">
            {errors.length === 0
              ? `No missing elements, runtime exceptions, or accessibility violations are recorded for ${productName}.`
              : 'Try clearing your search query or reset the category/browser filters.'}
          </p>
          {errors.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 transition-colors"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredErrors.map((err) => {
            const isStackOpen = expandedStackId === err.id;
            const isAccessibilityRule = err.category === 'accessibility' || err.errorType === 'AccessibilityViolation';
            const affectedNodes: NonNullable<PlaywrightErrorItem['affectedNodes']> = err.affectedNodes?.length
              ? err.affectedNodes
              : (err.selectors || []).map((selector) => ({ selector }));
            const areNodesOpen = expandedNodeRuleIds.has(err.id);
            const contrastGroups = isAccessibilityRule
              ? Array.from(affectedNodes.reduce((groups, node) => {
                  if (!node.contrast) return groups;
                  const key = `${node.contrast.foreground}|${node.contrast.background}|${node.contrast.requiredRatio}`;
                  const current = groups.get(key) || { ...node.contrast, count: 0 };
                  current.count += 1;
                  groups.set(key, current);
                  return groups;
                }, new Map<string, { foreground: string; background: string; ratio: number; requiredRatio: number; count: number }>()).values())
              : [];

            return (
              <div
                key={err.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                {/* Main Card Header */}
                <div className="p-4 sm:p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      {getCategoryBadge(err)}
                      <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                        {err.browser}
                      </span>
                      {err.a11yImpact && (
                        <span className="text-[11px] font-mono text-purple-700 dark:text-purple-400 uppercase">
                          Impact: {err.a11yImpact}
                        </span>
                      )}
                      {err.occurrenceCount && err.occurrenceCount > 1 && (
                        <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                          count: {err.occurrenceCount}
                        </span>
                      )}
                      {err.screenshotUrl && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800">
                          <Image className="w-3 h-3" />
                          <span>Failure Screenshot</span>
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-mono text-slate-400 dark:text-slate-500">
                      {err.timestamp ? new Date(err.timestamp).toLocaleTimeString() : 'Recorded run'}
                    </div>
                  </div>

                  {/* Title & Spec Path */}
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    {isAccessibilityRule && affectedNodes.length > 0 ? `${err.testTitle} on ${affectedNodes.length} elements` : err.testTitle}
                  </h3>

                  {isAccessibilityRule && <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span className="rounded border border-slate-600 bg-slate-800 px-2 py-1 font-mono">{err.errorType || 'axe-rule'}</span>
                    {err.wcagTags?.slice(0, 2).map(tag => <span key={tag} className="rounded border border-indigo-700 bg-indigo-950/60 px-2 py-1">{tag}</span>)}
                    {(err as PlaywrightErrorItem & { helpUrl?: string }).helpUrl && <a href={(err as PlaywrightErrorItem & { helpUrl?: string }).helpUrl} target="_blank" rel="noreferrer" className="text-emerald-300 underline">Learn more</a>}
                  </div>}

                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-slate-400" />
                    <span>{err.specFile}</span>
                  </div>

                  {/* Exact Message Box */}
                  <div className="p-3 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 break-words mb-3">
                    {err.message}
                  </div>

                  {/* Selectors / WCAG Tags (for a11y) or Missing Locator */}
                  {err.locator && !isAccessibilityRule && (
                    <div className="p-2.5 bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-mono overflow-x-auto mb-3 space-y-1.5">
                      <div>
                        <div className="text-slate-500 text-[11px] mb-0.5">
                          {err.category === 'element' ? 'Missing Element Name:' : 'Target Selector(s):'}
                        </div>
                        <div className="text-rose-600 dark:text-rose-400 font-semibold">{err.locator}</div>
                      </div>
                      {err.targetSelector && (
                        <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80">
                          <div className="text-slate-500 text-[11px] mb-0.5">
                            Failed Selector in config/pages.json:
                          </div>
                          <code className="text-amber-700 dark:text-amber-300 break-all">
                            {err.targetSelector}
                          </code>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Accessibility findings are grouped by axe rule, with one row per affected node. */}
                  {isAccessibilityRule && affectedNodes.length > 0 && (
                    <div className="mb-3 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                      {contrastGroups.length > 0 && <div className="space-y-2 border-b border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                        <div className="text-xs font-semibold text-slate-200">What to change</div>
                        {contrastGroups.map((group) => {
                          const suggested = suggestPassingForeground(group.foreground, group.background, group.requiredRatio);
                          return <div key={`${group.foreground}-${group.background}`} className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                            <span className="font-semibold">{group.count} node{group.count === 1 ? '' : 's'}</span>
                            <span className="inline-flex items-center gap-1"><i className="h-4 w-4 rounded border border-slate-500" style={{ background: group.foreground }} />{group.foreground}</span>
                            <span>on</span><span className="inline-flex items-center gap-1"><i className="h-4 w-4 rounded border border-slate-500" style={{ background: group.background }} />{group.background}</span>
                            <span className="font-mono text-rose-300">{group.ratio.toFixed(1)}:1 → needs {group.requiredRatio}:1</span>
                            {suggested && <span className="inline-flex items-center gap-1 font-semibold text-emerald-300"><i className="h-4 w-4 rounded border border-emerald-400" style={{ background: suggested }} />Suggested {suggested}</span>}
                          </div>;
                        })}
                      </div>}
                      <button
                        type="button"
                        aria-expanded={areNodesOpen}
                        aria-controls={`a11y-nodes-${err.id}`}
                        onClick={() => {
                          setExpandedNodeRuleIds((current) => {
                            const next = new Set(current);
                            if (next.has(err.id)) next.delete(err.id);
                            else next.add(err.id);
                            return next;
                          });
                        }}
                        className="flex w-full items-center justify-between gap-3 bg-slate-50 px-3 py-2 text-left hover:bg-slate-100 dark:bg-slate-950/70 dark:hover:bg-slate-800/70"
                      >
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Affected nodes
                          <span className="ml-1.5 rounded bg-purple-100 px-1.5 py-0.5 font-mono text-[10px] text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                            {affectedNodes.length}
                          </span>
                        </span>
                        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${areNodesOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {areNodesOpen && (
                        <ol id={`a11y-nodes-${err.id}`} className="divide-y divide-slate-200 dark:divide-slate-800">
                          {affectedNodes.map((node, nodeIndex) => {
                            const contrast = node.contrast;
                            const suggestedColor = contrast
                              ? suggestPassingForeground(contrast.foreground, contrast.background, contrast.requiredRatio)
                              : null;
                            return (
                            <li key={`${node.selector}-${nodeIndex}`} className="grid grid-cols-[32px_1fr] gap-2 bg-white px-3 py-2 dark:bg-slate-900">
                              <span className="font-mono text-[10px] text-slate-400">#{nodeIndex + 1}</span>
                              <div className="min-w-0 space-y-2">
                                <code className="block break-all text-xs font-medium text-rose-600 dark:text-rose-400">
                                  {node.selector}
                                </code>
                                {contrast && (
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                    <span>
                                      Contrast: <strong className="text-rose-600 dark:text-rose-400">{contrast.ratio.toFixed(2)}:1</strong>
                                      {' '}vs required <strong>{contrast.requiredRatio}:1</strong>
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      <span className="h-3.5 w-3.5 rounded border border-slate-300 dark:border-slate-600" style={{ backgroundColor: contrast.foreground }} />
                                      FG {contrast.foreground}
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      <span className="h-3.5 w-3.5 rounded border border-slate-300 dark:border-slate-600" style={{ backgroundColor: contrast.background }} />
                                      BG {contrast.background}
                                    </span>
                                    {suggestedColor && (
                                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                        <span className="h-3.5 w-3.5 rounded border border-emerald-400" style={{ backgroundColor: suggestedColor }} />
                                        Suggested FG {suggestedColor}
                                      </span>
                                    )}
                                  </div>
                                )}
                                {(node.html || node.failureSummary) && <details className="rounded border border-slate-800 bg-slate-950/50 p-2 text-xs text-slate-300">
                                  <summary className="cursor-pointer font-semibold">Node details</summary>
                                  {node.html && <code className="mt-2 block break-all font-mono text-slate-400">{node.html}</code>}
                                  {node.failureSummary && <p className="mt-2 text-rose-200">{node.failureSummary}</p>}
                                </details>}
                              </div>
                            </li>
                          );})}
                        </ol>
                      )}
                    </div>
                  )}

                  {/* Failure Screenshot Preview */}
                  {err.screenshotUrl && (
                    <div
                      data-testid="error-failure-screenshot"
                      className="mb-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/80 overflow-hidden"
                    >
                      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs font-mono">
                        <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-semibold">
                          <Image className="w-3.5 h-3.5 text-rose-500" />
                          <span>Playwright Failure Screenshot ({err.browser})</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImage({
                                url: err.screenshotUrl!,
                                title: `${err.testTitle} (${err.browser})`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700 text-[11px] transition-colors"
                          >
                            <Maximize2 className="w-3 h-3" />
                            <span>Expand</span>
                          </button>
                          <a
                            href={err.screenshotUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:underline text-[11px]"
                          >
                            <span>Open PNG</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                      <div
                        onClick={() =>
                          setLightboxImage({
                            url: err.screenshotUrl!,
                            title: `${err.testTitle} (${err.browser})`,
                          })
                        }
                        className="p-2 bg-slate-900/5 dark:bg-slate-950 cursor-zoom-in flex justify-center"
                      >
                        <img
                          src={err.screenshotUrl}
                          alt={`Failure screenshot for ${err.testTitle}`}
                          className="max-h-64 w-auto rounded-lg border border-slate-200 dark:border-slate-800 shadow-xs object-contain"
                        />
                      </div>
                    </div>
                  )}

                  {err.wcagTags && err.wcagTags.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap mb-3 text-xs font-mono">
                      <span className="text-slate-400">WCAG Tags:</span>
                      {err.wcagTags.map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-[11px]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedStackId(isStackOpen ? null : err.id)}
                        className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
                      >
                        <span>{isStackOpen ? 'Hide Details' : 'View Details & Trace'}</span>
                        {isStackOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopyStack(err.id, `${err.message}\n\n${err.stackTrace}`)}
                      className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 transition-colors font-mono"
                    >
                      {copiedId === err.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-600 font-semibold">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Diagnostic</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Collapsible Details Area */}
                {isStackOpen && (
                  <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-950 p-4 text-xs font-mono text-slate-300 overflow-x-auto">
                    <div className="flex items-center justify-between text-slate-400 mb-2">
                      <span>Diagnostic Stack & Context ({err.browser})</span>
                      <button
                        type="button"
                        onClick={() => handleCopyStack(err.id, err.stackTrace)}
                        className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" /> Copy
                      </button>
                    </div>
                    <pre className="text-rose-400 whitespace-pre-wrap leading-relaxed text-[11px]">
                      {err.stackTrace}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Fullscreen Screenshot Lightbox Modal */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 truncate">
                <Image className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="truncate">{lightboxImage.title}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={lightboxImage.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-mono"
                >
                  <span>Open Original</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto flex items-center justify-center bg-slate-950">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.title}
                className="max-h-[80vh] w-auto rounded border border-slate-800 object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

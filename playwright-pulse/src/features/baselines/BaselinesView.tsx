import React, { useState, useMemo } from 'react';
import {
  Layers,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  HelpCircle,
  AlertTriangle,
  ExternalLink,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  Maximize2,
  Eye,
  Compass,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import type { ProductItem } from '../../types/playwright';
import type { MonitorDataset, Mode, MonitorConfigElement } from '../../types/monitor';
import { getDefaultDataBaseUrl } from '../../data/loadMonitorData';

interface BaselinesViewProps {
  products: ProductItem[];
  dataset: MonitorDataset | null;
  activeMode: 'public' | 'auth';
  onModeChange: (mode: 'public' | 'auth') => void;
  onSelectProduct: (pageId: string) => void;
  onOpenDiscovery?: (pageId?: string) => void;
  onRefreshData?: () => void;
}

export type BaselineStatusFilter = 'all' | 'passed' | 'failed' | 'skipped' | 'not-run';
export type BaselineRequirementFilter = 'all' | 'required' | 'optional';

export const BaselinesView: React.FC<BaselinesViewProps> = ({
  products,
  dataset,
  activeMode,
  onModeChange,
  onSelectProduct,
  onOpenDiscovery,
  onRefreshData,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPageFilter, setSelectedPageFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<BaselineStatusFilter>('all');
  const [requirementFilter, setRequirementFilter] = useState<BaselineRequirementFilter>('all');
  const [copiedSelector, setCopiedSelector] = useState<string | null>(null);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [previewScreenshot, setPreviewScreenshot] = useState<string | null>(null);

  // Selection states for checkboxes
  const [selectedItemKeys, setSelectedItemKeys] = useState<Set<string>>(new Set());
  const [deletedItemKeys, setDeletedItemKeys] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Collect all baseline elements normalized across all pages for the current active mode
  const allBaselineItems = useMemo(() => {
    const items: Array<{
      id: string; // unique item key
      pageId: string;
      pageName: string;
      pageUrl: string;
      mode: Mode;
      name: string;
      selector: string;
      check: string;
      optional: boolean;
      frame?: string;
      status: 'passed' | 'failed' | 'skipped' | 'not-run';
      failureReason?: string;
      screenshotUrl?: string | null;
      interactionPathLength?: number;
    }> = [];

    products.forEach((product) => {
      const pageReport = dataset?.pages?.[product.id];
      const variantElements =
        pageReport?.variants?.[activeMode]?.elements ||
        (activeMode === 'public' ? pageReport?.elements : undefined) ||
        product.baselineElements ||
        [];

      const monitorReport = product.monitorReport;
      const elementsReport = monitorReport?.elements;
      const missingSet = new Set(elementsReport?.missing || []);
      const optionalMissingSet = new Set(elementsReport?.optionalMissing || []);

      const screenshotRelPath = elementsReport?.screenshotRelPath;
      const screenshotUrl = screenshotRelPath
        ? /^https?:\/\//i.test(screenshotRelPath)
          ? screenshotRelPath
          : `${getDefaultDataBaseUrl()}/${screenshotRelPath}`
        : null;

      variantElements.forEach((el: MonitorConfigElement, idx: number) => {
        const uniqueKey = `${product.id}:::${activeMode}:::${el.selector}`;
        if (deletedItemKeys.has(uniqueKey)) return;

        const isMissingRequired = missingSet.has(el.name);
        const isMissingOptional = optionalMissingSet.has(el.name);

        const outcome = elementsReport?.interactionResults?.find(
          (r: { name: string; selector: string; status?: string; error?: string }) =>
            r.name === el.name && r.selector === el.selector
        );

        let status: 'passed' | 'failed' | 'skipped' | 'not-run' = 'not-run';
        let failureReason: string | undefined = undefined;

        if (outcome) {
          status = outcome.status === 'passed' ? 'passed' : outcome.status === 'failed' ? 'failed' : 'skipped';
          if (outcome.error) failureReason = outcome.error;
        } else if (isMissingRequired) {
          status = 'failed';
          const detail = elementsReport?.missingDetails?.find((d: { name: string; selector?: string }) => d.name === el.name);
          failureReason = detail?.selector
            ? `Required element missing: selector "${detail.selector}" not found in DOM`
            : 'Required element missing from DOM during test assertion';
        } else if (isMissingOptional) {
          status = 'skipped';
          failureReason = 'Optional element missing from DOM (marked as skipped without failing)';
        } else if (elementsReport?.status === 'passed') {
          status = 'passed';
        } else if (elementsReport?.status === 'failed') {
          status = 'passed'; // Other element failed, but this element passed
        } else if (elementsReport?.status === 'auth_expired' || elementsReport?.status === 'skipped') {
          status = 'skipped';
          failureReason = elementsReport.skippedReason || elementsReport.reason || 'Auth session missing or skipped';
        }

        items.push({
          id: uniqueKey,
          pageId: product.id,
          pageName: product.name,
          pageUrl: product.url,
          mode: activeMode,
          name: el.name,
          selector: el.selector,
          check: el.check || 'visible',
          optional: Boolean(el.optional),
          frame: el.frame,
          status,
          failureReason,
          screenshotUrl: status === 'failed' ? screenshotUrl : null,
          interactionPathLength: (el as any).interaction?.interactionPath?.length,
        });
      });
    });

    return items;
  }, [products, dataset, activeMode, deletedItemKeys]);

  // Aggregate health metrics
  const stats = useMemo(() => {
    const total = allBaselineItems.length;
    const required = allBaselineItems.filter((i) => !i.optional).length;
    const optional = allBaselineItems.filter((i) => i.optional).length;
    const passed = allBaselineItems.filter((i) => i.status === 'passed').length;
    const failed = allBaselineItems.filter((i) => i.status === 'failed').length;
    const skipped = allBaselineItems.filter((i) => i.status === 'skipped').length;
    const notRun = allBaselineItems.filter((i) => i.status === 'not-run').length;

    const healthRate = total > 0 && total - notRun > 0
      ? Math.round((passed / (total - notRun)) * 100)
      : 100;

    return { total, required, optional, passed, failed, skipped, notRun, healthRate };
  }, [allBaselineItems]);

  // Filter items
  const filteredItems = useMemo(() => {
    return allBaselineItems.filter((item) => {
      if (selectedPageFilter !== 'all' && item.pageId !== selectedPageFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (requirementFilter === 'required' && item.optional) return false;
      if (requirementFilter === 'optional' && !item.optional) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesSelector = item.selector.toLowerCase().includes(q);
        const matchesPage = item.pageName.toLowerCase().includes(q);
        if (!matchesName && !matchesSelector && !matchesPage) return false;
      }

      return true;
    });
  }, [allBaselineItems, selectedPageFilter, statusFilter, requirementFilter, searchQuery]);

  const handleCopy = (selector: string) => {
    navigator.clipboard.writeText(selector);
    setCopiedSelector(selector);
    setTimeout(() => setCopiedSelector(null), 2000);
  };

  // Checkbox handlers
  const handleToggleSelectOne = (key: string) => {
    setSelectedItemKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const isAllFilteredSelected = filteredItems.length > 0 && filteredItems.every((item) => selectedItemKeys.has(item.id));
  const isPartiallySelected = filteredItems.some((item) => selectedItemKeys.has(item.id)) && !isAllFilteredSelected;

  const handleToggleSelectAll = () => {
    if (isAllFilteredSelected) {
      // Unselect all currently filtered
      setSelectedItemKeys((prev) => {
        const next = new Set(prev);
        filteredItems.forEach((i) => next.delete(i.id));
        return next;
      });
    } else {
      // Select all currently filtered
      setSelectedItemKeys((prev) => {
        const next = new Set(prev);
        filteredItems.forEach((i) => next.add(i.id));
        return next;
      });
    }
  };

  // Deletion execution: grouped by pageId and sent to backend
  const handleDeleteSelected = async (targetItems?: typeof filteredItems) => {
    const itemsToDelete = targetItems || filteredItems.filter((item) => selectedItemKeys.has(item.id));
    if (itemsToDelete.length === 0) return;

    const confirmMsg =
      itemsToDelete.length === 1
        ? `Are you sure you want to delete "${itemsToDelete[0].name}" from ${itemsToDelete[0].pageName} baseline in config/pages.json?`
        : `Are you sure you want to delete ${itemsToDelete.length} selected elements from config/pages.json?`;

    if (!window.confirm(confirmMsg)) return;

    setIsDeleting(true);
    setActionMessage(null);

    // Group deletions by page
    const byPage: Record<string, { selectors: string[]; names: string[] }> = {};
    itemsToDelete.forEach((item) => {
      if (!byPage[item.pageId]) byPage[item.pageId] = { selectors: [], names: [] };
      byPage[item.pageId].selectors.push(item.selector);
      byPage[item.pageId].names.push(item.name);
    });

    let successCount = 0;
    let failedCount = 0;

    try {
      for (const [pageId, group] of Object.entries(byPage)) {
        const res = await fetch(`/api/discovery/${pageId}/remove`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            selectors: group.selectors,
            names: group.names,
            mode: activeMode,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          successCount += group.selectors.length;
        } else {
          failedCount += group.selectors.length;
        }
      }

      if (successCount > 0) {
        setActionMessage({
          type: 'success',
          text: `Successfully deleted ${successCount} element${successCount === 1 ? '' : 's'} from config/pages.json.`,
        });

        // Optimistically remove from view immediately
        setDeletedItemKeys((prev) => {
          const next = new Set(prev);
          itemsToDelete.forEach((i) => next.add(i.id));
          return next;
        });

        // Clear selection for deleted keys
        setSelectedItemKeys((prev) => {
          const next = new Set(prev);
          itemsToDelete.forEach((i) => next.delete(i.id));
          return next;
        });

        // Trigger dataset reload
        if (onRefreshData) onRefreshData();
      }

      if (failedCount > 0) {
        setActionMessage({
          type: 'error',
          text: `Failed to remove ${failedCount} element${failedCount === 1 ? '' : 's'}. Make sure your local server is running.`,
        });
      }
    } catch (err: any) {
      setActionMessage({
        type: 'error',
        text: err?.message || 'Network error deleting elements from baseline.',
      });
    } finally {
      setIsDeleting(false);
      setTimeout(() => setActionMessage(null), 5000);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header / Page Title Cluster */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400">
              <Layers className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Baselines &amp; Element Health
            </h1>
            <span className="text-xs px-2.5 py-0.5 font-mono font-semibold rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
              {stats.total} Elements
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Comprehensive audit breakdown of all configured UI element baselines, required vs. optional contract rules, pass/fail verification, and error captures.
          </p>
        </div>

        {/* Mode Toggle (Public / Auth) */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => onModeChange('public')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                activeMode === 'public'
                  ? 'bg-white dark:bg-slate-900 text-teal-600 dark:text-teal-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Public Mode
            </button>
            <button
              type="button"
              onClick={() => onModeChange('auth')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                activeMode === 'auth'
                  ? 'bg-white dark:bg-slate-900 text-teal-600 dark:text-teal-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Authenticated Mode
            </button>
          </div>

          {onOpenDiscovery && (
            <button
              type="button"
              onClick={() => onOpenDiscovery()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white shadow-xs transition-colors"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>DOM Discovery</span>
            </button>
          )}
        </div>
      </div>

      {/* Action Notification Banner */}
      {actionMessage && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-500" />
            )}
            <span>{actionMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-[11px] font-semibold underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 2. Stat Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Health Rate</span>
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900 dark:text-white">
            {stats.notRun === stats.total ? '—' : `${stats.healthRate}%`}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">
            {stats.passed} / {stats.total - stats.notRun} verified
          </div>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Required</span>
            <ShieldAlert className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-indigo-600 dark:text-indigo-400">
            {stats.required}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">Strict contract</div>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Optional / Soft</span>
            <Sparkles className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-amber-600 dark:text-amber-400">
            {stats.optional}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">Non-blocking</div>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Passed</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
            {stats.passed}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">Verified in DOM</div>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Failed</span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-rose-600 dark:text-rose-400">
            {stats.failed}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">Missing required</div>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Skipped</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-amber-600 dark:text-amber-400">
            {stats.skipped}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">Optional missing</div>
        </div>
      </div>

      {/* 3. Controls & Filter Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search elements by name, selector, or page..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          {/* Page Filter */}
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Filter by page"
              value={selectedPageFilter}
              onChange={(e) => setSelectedPageFilter(e.target.value)}
              className="text-xs font-semibold py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="all">All Pages ({products.length})</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Secondary Filter Chips & Selection Action Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <span className="text-slate-400 font-medium mr-1">Status:</span>
          {(['all', 'passed', 'failed', 'skipped', 'not-run'] as BaselineStatusFilter[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded-md font-mono text-[11px] font-semibold transition-colors capitalize ${
                statusFilter === st
                  ? 'bg-teal-50 text-teal-900 border border-teal-300 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-700'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {st}
            </button>
          ))}

          <span className="text-slate-300 dark:text-slate-700 mx-2">|</span>

          <span className="text-slate-400 font-medium mr-1">Rule:</span>
          {(['all', 'required', 'optional'] as BaselineRequirementFilter[]).map((req) => (
            <button
              key={req}
              type="button"
              onClick={() => setRequirementFilter(req)}
              className={`px-2.5 py-1 rounded-md font-mono text-[11px] font-semibold transition-colors capitalize ${
                requirementFilter === req
                  ? 'bg-indigo-50 text-indigo-900 border border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-700'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {req}
            </button>
          ))}

          {/* Delete Action button if items are selected */}
          {selectedItemKeys.size > 0 && (
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {selectedItemKeys.size} selected
              </span>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => handleDeleteSelected()}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold rounded-lg text-xs transition-colors shadow-xs"
              >
                {isDeleting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Delete Selected ({selectedItemKeys.size})</span>
              </button>
            </div>
          )}

          {selectedItemKeys.size === 0 && (
            <div className="ml-auto text-slate-400 font-mono text-[11px]">
              Showing <strong className="text-slate-900 dark:text-white">{filteredItems.length}</strong> of {stats.total}
            </div>
          )}
        </div>
      </div>

      {/* 4. Elements Table with Checkboxes */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase tracking-wider font-mono text-[10px] border-b border-slate-200 dark:border-slate-800">
              <tr>
                {/* Select all checkbox header */}
                <th className="py-3 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    aria-label="Select all filtered elements"
                    checked={isAllFilteredSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = isPartiallySelected;
                    }}
                    onChange={handleToggleSelectAll}
                    className="w-4 h-4 rounded text-teal-600 border-slate-300 dark:border-slate-600 focus:ring-teal-500 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-2 w-8"></th>
                <th className="py-3 px-4">Status &amp; Page</th>
                <th className="py-3 px-4">Element Name</th>
                <th className="py-3 px-4">Selector</th>
                <th className="py-3 px-4 w-28">Requirement</th>
                <th className="py-3 px-4 w-28 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 font-mono">
                    No baseline elements match your filter criteria.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const isExpanded = expandedRow === item.id;
                  const isSelected = selectedItemKeys.has(item.id);

                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                          isSelected
                            ? 'bg-teal-50/50 dark:bg-teal-950/30'
                            : item.status === 'failed'
                            ? 'bg-rose-50/20 dark:bg-rose-950/10'
                            : ''
                        }`}
                      >
                        {/* Checkbox column */}
                        <td className="py-3 px-4 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.name}`}
                            checked={isSelected}
                            onChange={() => handleToggleSelectOne(item.id)}
                            className="w-4 h-4 rounded text-teal-600 border-slate-300 dark:border-slate-600 focus:ring-teal-500 cursor-pointer"
                          />
                        </td>

                        {/* Expand toggle */}
                        <td className="py-3 px-2">
                          <button
                            type="button"
                            onClick={() => setExpandedRow(isExpanded ? null : item.id)}
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            title="Expand details"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        {/* Status + Page Badge */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            {item.status === 'passed' && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700"
                                title="Element verified in DOM"
                              >
                                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                                PASSED
                              </span>
                            )}
                            {item.status === 'failed' && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300 dark:border-rose-700"
                                title="Required element missing"
                              >
                                <XCircle className="w-3 h-3 text-rose-500" />
                                FAILED
                              </span>
                            )}
                            {item.status === 'skipped' && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                                title="Optional element missing without failure"
                              >
                                <AlertTriangle className="w-3 h-3 text-amber-500" />
                                SKIPPED
                              </span>
                            )}
                            {item.status === 'not-run' && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                                title="Not executed in current batch"
                              >
                                <HelpCircle className="w-3 h-3 text-slate-400" />
                                NOT RUN
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => onSelectProduct(item.pageId)}
                              className="font-mono text-xs text-slate-600 dark:text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 hover:underline"
                            >
                              {item.pageName}
                            </button>
                          </div>
                        </td>

                        {/* Element Name */}
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          <div className="flex items-center gap-1.5">
                            <span>{item.name}</span>
                            {item.frame && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-slate-500">
                                iframe
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Selector */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 max-w-md">
                            <code className="truncate px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              {item.selector}
                            </code>
                            <button
                              type="button"
                              onClick={() => handleCopy(item.selector)}
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                              title="Copy selector"
                            >
                              {copiedSelector === item.selector ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>

                        {/* Requirement (Required / Optional) */}
                        <td className="py-3 px-4">
                          {item.optional ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              OPTIONAL
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                              REQUIRED
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {item.screenshotUrl && (
                              <button
                                type="button"
                                onClick={() => setPreviewScreenshot(item.screenshotUrl || null)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-md transition-colors"
                                title="View Failure Screenshot"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onSelectProduct(item.pageId)}
                              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
                              title="Go to Page Monitor"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleDeleteSelected([item])}
                              className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-md transition-colors"
                              title="Delete this element from baseline in config/pages.json"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Detail Tray */}
                      {isExpanded && (
                        <tr className="bg-slate-50/50 dark:bg-slate-900/60 border-t border-slate-100 dark:border-slate-800">
                          <td colSpan={7} className="p-4 pl-12 space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="space-y-2">
                                <div className="text-[11px] font-mono font-bold text-slate-500 uppercase">
                                  Assertion &amp; Selector Contract
                                </div>
                                <div className="space-y-1 text-xs">
                                  <div className="flex gap-2">
                                    <span className="text-slate-400 w-24 shrink-0 font-mono">Assertion:</span>
                                    <span className="font-mono text-slate-700 dark:text-slate-300">{item.check}</span>
                                  </div>
                                  <div className="flex gap-2">
                                    <span className="text-slate-400 w-24 shrink-0 font-mono">Frame Target:</span>
                                    <span className="font-mono text-slate-700 dark:text-slate-300">
                                      {item.frame || 'Main Document Window'}
                                    </span>
                                  </div>
                                  <div className="flex gap-2">
                                    <span className="text-slate-400 w-24 shrink-0 font-mono">Full Selector:</span>
                                    <code className="font-mono break-all text-teal-600 dark:text-teal-400">
                                      {item.selector}
                                    </code>
                                  </div>
                                </div>
                              </div>

                              <div className="space-y-2">
                                <div className="text-[11px] font-mono font-bold text-slate-500 uppercase">
                                  Health Diagnostic
                                </div>
                                {item.failureReason ? (
                                  <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
                                    <span>{item.failureReason}</span>
                                  </div>
                                ) : (
                                  <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                                    <span>
                                      {item.status === 'passed'
                                        ? 'Element satisfied visibility and interaction baseline assertions.'
                                        : 'No error reports recorded for this element.'}
                                    </span>
                                  </div>
                                )}

                                <div className="flex items-center gap-2 mt-2">
                                  {item.screenshotUrl && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewScreenshot(item.screenshotUrl || null)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded bg-rose-600 text-white hover:bg-rose-700 transition-colors"
                                    >
                                      <Maximize2 className="w-3.5 h-3.5" />
                                      <span>View Error Snapshot ({item.pageName})</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => handleDeleteSelected([item])}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded border border-rose-300 text-rose-600 dark:border-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete Element</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Screenshot Modal if Error Snapshot Clicked */}
      {previewScreenshot && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs"
          onClick={() => setPreviewScreenshot(null)}
        >
          <div
            className="relative max-w-4xl w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-700 shadow-2xl p-4 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-500" />
                <span className="font-bold text-sm text-slate-900 dark:text-white">
                  Element Failure Snapshot
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewScreenshot(null)}
                className="text-xs px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-semibold"
              >
                Close
              </button>
            </div>
            <div className="mt-4 flex items-center justify-center max-h-[75vh] overflow-auto rounded-lg bg-black/40 p-2">
              <img
                src={previewScreenshot}
                alt="Element Failure Snapshot"
                className="max-w-full max-h-[70vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

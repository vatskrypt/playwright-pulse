/**
 * @file src/components/DiscoveryViewer.tsx
 * Interactive UI for inspecting discovered DOM elements, selecting candidate selectors,
 * approving them into config/pages.json, and running baseline checks.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  CheckCircle2,
  AlertCircle,
  Play,
  Compass,
  Layers,
  ShieldCheck,
  RefreshCw,
  Terminal,
  ExternalLink,
  ChevronDown,
  Filter,
  CheckSquare,
  Square,
  Sparkles,
} from 'lucide-react';

interface CandidateSelector {
  strategy: string;
  selector: string;
  isUnique: boolean;
  verified: boolean;
  approved: boolean;
}

interface DiscoveredElement {
  id: string;
  text: string;
  tagName: string;
  role?: string;
  framePath?: string;
  isDynamic: boolean;
  dynamicClassification?: string;
  isForegroundOverlay?: boolean;
  candidateSelectors: CandidateSelector[];
  bestSelector: string;
  isAlreadyMonitored: boolean;
}

interface PageSummary {
  id: string;
  name: string;
  url: string;
  requiresAuth: boolean;
  elementCount: number;
  hasInteractions: boolean;
  hasDiscoveryReport: boolean;
}

interface DiscoveryViewerProps {
  initialPageId?: string;
  onSelectProduct?: (pageId: string) => void;
  onRunScan?: (pageId: string) => void;
  onRunElements?: (pageId: string) => void;
  isTestRunning?: boolean;
  isStaticHost?: boolean;
}

export const DiscoveryViewer: React.FC<DiscoveryViewerProps> = ({
  initialPageId = 'vest-call',
  onSelectProduct,
  onRunScan,
  onRunElements,
  isTestRunning = false,
  isStaticHost = false,
}) => {
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>(initialPageId);
  const [loading, setLoading] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<any>(null);
  const [selectedSelectors, setSelectedSelectors] = useState<Set<string>>(new Set());
  const [customSelectors, setCustomSelectors] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterUnapprovedOnly, setFilterUnapprovedOnly] = useState<boolean>(false);
  const [filterUniqueOnly, setFilterUniqueOnly] = useState<boolean>(false);
  const [executionOutput, setExecutionOutput] = useState<{
    action: string;
    stdout: string;
    stderr: string;
    success: boolean;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    type: 'success' | 'error' | 'info';
  } | null>(null);

  const showToast = (
    text: string,
    type: 'success' | 'error' | 'info' = 'success'
  ) => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const fetchPages = useCallback(async () => {
    if (isStaticHost) {
      setPages([
        { id: 'vest-studio', name: 'VestStudio', url: 'https://vestmind.in/portfolio-studio', requiresAuth: true, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-monitor', name: 'VestMonitor', url: 'https://vestmind.in/portfolio-monitor', requiresAuth: true, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-call', name: 'VestCall', url: 'https://vestmind.in/stock-intel', requiresAuth: false, elementCount: 0, hasInteractions: true, hasDiscoveryReport: false },
        { id: 'vest-folio', name: 'VestFolio', url: 'https://vestmind.in/portfolio-analysis', requiresAuth: false, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-fire', name: 'VestFire', url: 'https://vestmind.in/fire-number', requiresAuth: false, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-home', name: 'VestMind Home', url: 'https://vestmind.in/', requiresAuth: false, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
      ]);
      return;
    }

    try {
      const res = await fetch('/api/pages');
      const data = await res.json();
      if (data.success && Array.isArray(data.pages)) {
        setPages(data.pages);
        if (!selectedPageId && data.pages.length > 0) {
          setSelectedPageId(data.pages[0].id);
        }
      }
    } catch {
      // Fallback default pages
      setPages([
        { id: 'vest-call', name: 'VestCall', url: 'https://vestmind.in/stock-intel', requiresAuth: false, elementCount: 0, hasInteractions: true, hasDiscoveryReport: false },
        { id: 'vest-folio', name: 'VestFolio', url: 'https://vestmind.in/portfolio-analysis', requiresAuth: false, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-studio', name: 'VestStudio', url: 'https://vestmind.in/portfolio-studio', requiresAuth: true, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-monitor', name: 'VestMonitor', url: 'https://vestmind.in/portfolio-monitor', requiresAuth: true, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-fire', name: 'VestFire', url: 'https://vestmind.in/fire-number', requiresAuth: false, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-home', name: 'VestMind Home', url: 'https://vestmind.in/', requiresAuth: false, elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
      ]);
    }
  }, [selectedPageId, isStaticHost]);

  const fetchDiscoveryData = useCallback(async (pageId: string) => {
    if (isStaticHost) {
      setStatusData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/discovery/${pageId}`);
      if (!res.ok) {
        throw new Error(`Status ${res.status}`);
      }
      const data = await res.json();
      if (data.success) {
        setStatusData(data);
      } else {
        setStatusData(null);
      }
    } catch {
      setStatusData(null);
    } finally {
      setLoading(false);
    }
  }, [isStaticHost]);

  useEffect(() => {
    void fetchPages();
  }, [fetchPages]);

  useEffect(() => {
    if (selectedPageId) {
      void fetchDiscoveryData(selectedPageId);
      setSelectedSelectors(new Set());
      setCustomSelectors({});
    }
  }, [selectedPageId, fetchDiscoveryData]);

  const handleToggleSelect = (selector: string) => {
    const next = new Set(selectedSelectors);
    if (next.has(selector)) {
      next.delete(selector);
    } else {
      next.add(selector);
    }
    setSelectedSelectors(next);
  };

  const handleSelectAllFiltered = (elements: DiscoveredElement[]) => {
    const next = new Set(selectedSelectors);
    const unapproved = elements.filter((e) => !e.isAlreadyMonitored);

    const allCurrentlySelected = unapproved.every((e) => {
      const sel = customSelectors[e.id] || e.bestSelector;
      return next.has(sel);
    });

    if (allCurrentlySelected) {
      unapproved.forEach((e) => {
        const sel = customSelectors[e.id] || e.bestSelector;
        next.delete(sel);
      });
    } else {
      unapproved.forEach((e) => {
        const sel = customSelectors[e.id] || e.bestSelector;
        next.add(sel);
      });
    }
    setSelectedSelectors(next);
  };

  const handleApproveBatch = async () => {
    if (selectedSelectors.size === 0) return;
    setActionLoading('approve');

    try {
      const elementsToApprove = Array.from(selectedSelectors).map((sel) => {
        const el = statusData?.elements?.find((e: DiscoveredElement) => {
          const active = customSelectors[e.id] || e.bestSelector;
          return active === sel;
        });
        return {
          name: el?.text ? `${el.text.slice(0, 30)}` : `Discovered ${sel}`,
          selector: sel,
          check: 'visible' as const,
          optional: false,
        };
      });

      const res = await fetch(`/api/discovery/${selectedPageId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ elements: elementsToApprove }),
      });
      const data = await res.json();

      if (data.success) {
        showToast(
          `Successfully approved ${data.addedCount} elements to config/pages.json!`,
          'success'
        );
        setSelectedSelectors(new Set());
        void fetchDiscoveryData(selectedPageId);
        void fetchPages();
      } else {
        showToast(data.error || 'Failed to approve elements', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Error executing approval request', 'error');
    } finally {
      setActionLoading(null);
    }
  };

  // Filter elements
  const allElements: DiscoveredElement[] = statusData?.elements || [];
  const filteredElements = allElements.filter((el) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchText = el.text.toLowerCase().includes(q);
      const matchTag = el.tagName.toLowerCase().includes(q);
      const matchRole = el.role?.toLowerCase().includes(q) || false;
      const matchSel = el.candidateSelectors.some((c) =>
        c.selector.toLowerCase().includes(q)
      );
      if (!matchText && !matchTag && !matchRole && !matchSel) return false;
    }

    if (filterType !== 'all') {
      if (filterType === 'overlay' && !el.isForegroundOverlay) return false;
      if (
        filterType === 'dynamic' &&
        (!el.isDynamic || el.dynamicClassification === 'standard')
      ) {
        return false;
      }
      if (
        filterType === 'iframe' &&
        (!el.framePath || el.framePath === 'Main Document')
      ) {
        return false;
      }
    }

    if (filterUnapprovedOnly && el.isAlreadyMonitored) {
      return false;
    }

    if (filterUniqueOnly) {
      const activeSel = customSelectors[el.id] || el.bestSelector;
      const cand = el.candidateSelectors.find((c) => c.selector === activeSel);
      if (!cand?.isUnique) return false;
    }

    return true;
  });

  const currentPage = pages.find((p) => p.id === selectedPageId);

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border text-sm font-medium ${
            toastMessage.type === 'success'
              ? 'bg-emerald-950 text-emerald-200 border-emerald-800'
              : toastMessage.type === 'error'
              ? 'bg-rose-950 text-rose-200 border-rose-800'
              : 'bg-sky-950 text-sky-200 border-sky-800'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Static Hosted Notice */}
      {isStaticHost && (
        <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/80 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              DOM Discovery Requires Local Development Server
            </div>
            <p className="text-[11px] opacity-90">
              Live DOM scans and approving new selectors into <code className="font-mono">config/pages.json</code> require filesystem and local browser access via <code className="font-mono">npm run dev</code>. Run <code className="font-mono">npm run discover</code> locally, commit changes, and push to sync updates.
            </p>
          </div>
        </div>
      )}

      {/* Header & Page Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="w-6 h-6 text-teal-600 dark:text-teal-400" />
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Discovered Dynamic DOM Elements
              </h1>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 font-semibold border border-teal-200 dark:border-teal-800">
                Temporal Observer
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Inspect dynamically classified DOM elements, modals, iframes, and alternative candidate selectors captured by Playwright&apos;s 15s MutationObserver
            </p>
          </div>

          {/* Quick Actions (Run Scan / Check Elements) */}
          <div className="flex items-center gap-2 flex-wrap">
            {onRunScan && (
              <button
                type="button"
                disabled={isTestRunning}
                onClick={() => onRunScan(selectedPageId)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-50 transition-colors shadow-xs"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Run New DOM Scan</span>
              </button>
            )}

            {onRunElements && (
              <button
                type="button"
                disabled={isTestRunning}
                onClick={() => onRunElements(selectedPageId)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 transition-colors shadow-xs"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Baseline Check</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void fetchDiscoveryData(selectedPageId)}
              disabled={loading}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh discovery status"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Page Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto">
          {pages.map((p) => {
            const isSelected = p.id === selectedPageId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPageId(p.id)}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all whitespace-nowrap ${
                  isSelected
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{p.name}</span>
                {p.hasDiscoveryReport ? (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isSelected ? 'bg-emerald-400' : 'bg-emerald-500'
                    }`}
                    title="Discovery report available"
                  />
                ) : (
                  <span
                    className="w-2 h-2 rounded-full bg-slate-400/50"
                    title="No discovery report yet"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Page Stats Row */}
        {statusData && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-slate-500 uppercase">
                Monitored in Baseline
              </div>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">
                {statusData.monitoredElementCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                In config/pages.json
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-slate-500 uppercase">
                Discovered Total
              </div>
              <div className="text-xl font-bold font-mono text-teal-600 dark:text-teal-400 mt-0.5">
                {statusData.discoveredElementCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Observed in dynamic scan
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 uppercase">
                Approved Baseline
              </div>
              <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                {statusData.approvedCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Already in active specs
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase">
                Unapproved Candidates
              </div>
              <div className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                {statusData.unapprovedCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Ready to promote
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Elements Table Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        {/* Filter Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-950/40">
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search text, tag, role, or selector..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400"
              />
            </div>

            {/* Classification Filter */}
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 font-mono focus:outline-none"
            >
              <option value="all">All Types</option>
              <option value="dynamic">Dynamic Only (Modals/Overlays)</option>
              <option value="overlay">Foreground Overlays</option>
              <option value="iframe">Embedded Iframes</option>
            </select>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer select-none font-mono">
              <input
                type="checkbox"
                checked={filterUnapprovedOnly}
                onChange={(e) => setFilterUnapprovedOnly(e.target.checked)}
                className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600"
              />
              <span>Unapproved Only</span>
            </label>

            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer select-none font-mono">
              <input
                type="checkbox"
                checked={filterUniqueOnly}
                onChange={(e) => setFilterUniqueOnly(e.target.checked)}
                className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600"
              />
              <span>Unique Only</span>
            </label>
          </div>
        </div>

        {/* Batch Approval Action Bar */}
        {selectedSelectors.size > 0 && (
          <div className="p-3 bg-teal-50 dark:bg-teal-950/60 border-b border-teal-200 dark:border-teal-800/60 flex items-center justify-between text-xs font-mono">
            <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200">
              <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span className="font-bold">
                {selectedSelectors.size} {selectedSelectors.size === 1 ? 'element' : 'elements'} selected
              </span>
              <span>for promotion to <code>config/pages.json</code></span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedSelectors(new Set())}
                className="px-2.5 py-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Clear Selection
              </button>
              <button
                type="button"
                disabled={actionLoading === 'approve'}
                onClick={handleApproveBatch}
                className="flex items-center gap-1.5 px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-md shadow-xs transition-colors disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {actionLoading === 'approve'
                    ? 'Promoting…'
                    : 'Approve & Add to Baseline'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Elements Table */}
        {loading ? (
          <div className="p-12 text-center text-slate-500 font-mono text-xs flex flex-col items-center justify-center">
            <RefreshCw className="w-6 h-6 animate-spin text-teal-600 mb-2" />
            <span>Loading dynamic DOM discovery report…</span>
          </div>
        ) : !statusData?.hasDiscoveryReport ? (
          <div className="p-12 text-center text-slate-500 space-y-3">
            <Compass className="w-10 h-10 text-slate-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No Dynamic DOM Discovery Scan Found for {currentPage?.name || selectedPageId}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Run a dynamic DOM discovery scan to recursively observe interactive components, modals, iframes, and file dropzones.
            </p>
            {onRunScan && (
              <button
                type="button"
                onClick={() => onRunScan(selectedPageId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white transition-colors"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Run Discovery on {currentPage?.name || selectedPageId}</span>
              </button>
            )}
          </div>
        ) : filteredElements.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs font-mono">
            No discovered elements match active search or filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/80 text-slate-500 font-mono uppercase text-[10px] border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-3 w-10 text-center">
                    <button
                      type="button"
                      onClick={() => handleSelectAllFiltered(filteredElements)}
                      title="Select all unapproved in view"
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <CheckSquare className="w-3.5 h-3.5 mx-auto" />
                    </button>
                  </th>
                  <th className="p-3">Accessible Text / Content</th>
                  <th className="p-3">Tag &amp; Role</th>
                  <th className="p-3">Classification</th>
                  <th className="p-3">Frame Context</th>
                  <th className="p-3">Candidate Selector Strategy</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                {filteredElements.map((el) => {
                  const activeSelector = customSelectors[el.id] || el.bestSelector;
                  const isSelected = selectedSelectors.has(activeSelector);
                  const selectedCand = el.candidateSelectors.find(
                    (c) => c.selector === activeSelector
                  );

                  return (
                    <tr
                      key={el.id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                        el.isAlreadyMonitored ? 'opacity-80' : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="p-3 text-center">
                        {el.isAlreadyMonitored ? (
                          <span title="Already monitored in config/pages.json" className="inline-block">
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 mx-auto" />
                          </span>
                        ) : (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelect(activeSelector)}
                            className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600 focus:ring-0 cursor-pointer"
                          />
                        )}
                      </td>

                      {/* Text / Name */}
                      <td className="p-3 max-w-xs font-sans">
                        <div
                          className="font-medium text-slate-900 dark:text-slate-100 truncate"
                          title={el.text}
                        >
                          {el.text || (
                            <span className="text-slate-400 italic font-mono text-[11px]">
                              (no text content)
                            </span>
                          )}
                        </div>
                        {el.isForegroundOverlay && (
                          <span className="text-[10px] font-mono text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-1 py-0.2 rounded border border-purple-200 dark:border-purple-800">
                            Foreground Overlay
                          </span>
                        )}
                      </td>

                      {/* Tag & Role */}
                      <td className="p-3 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                        <span className="text-teal-600 dark:text-teal-400 font-bold">
                          &lt;{el.tagName}&gt;
                        </span>
                        {el.role && (
                          <span className="text-slate-500 ml-1">
                            role=&quot;{el.role}&quot;
                          </span>
                        )}
                      </td>

                      {/* Dynamic Classification */}
                      <td className="p-3">
                        <span
                          className={`inline-block text-[10px] px-2 py-0.5 rounded font-mono border ${
                            el.dynamicClassification === 'modal' ||
                            el.dynamicClassification === 'dialog'
                              ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                              : el.dynamicClassification === 'dropdown'
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                              : el.dynamicClassification === 'tooltip'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {el.dynamicClassification || 'standard'}
                        </span>
                      </td>

                      {/* Frame Context */}
                      <td
                        className="p-3 text-[11px] text-slate-500 truncate max-w-[120px]"
                        title={el.framePath}
                      >
                        {el.framePath === 'Main Document' ? (
                          <span className="text-slate-400">Main</span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1 font-semibold">
                            <Layers className="w-3 h-3" /> iframe
                          </span>
                        )}
                      </td>

                      {/* Candidate Selectors */}
                      <td className="p-3">
                        <div className="flex flex-col gap-1 max-w-md">
                          {el.candidateSelectors.length > 1 ? (
                            <select
                              value={activeSelector}
                              onChange={(e) => {
                                const newSel = e.target.value;
                                setCustomSelectors((prev) => ({
                                  ...prev,
                                  [el.id]: newSel,
                                }));
                                if (isSelected) {
                                  const next = new Set(selectedSelectors);
                                  next.delete(activeSelector);
                                  next.add(newSel);
                                  setSelectedSelectors(next);
                                }
                              }}
                              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-teal-500 max-w-sm truncate"
                            >
                              {el.candidateSelectors.map((c, idx) => (
                                <option key={idx} value={c.selector}>
                                  [{c.strategy}] {c.selector}{' '}
                                  {c.isUnique ? '(unique)' : ''}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <code className="text-[11px] font-mono text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-950 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 max-w-xs truncate inline-block">
                              {activeSelector}
                            </code>
                          )}

                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="text-slate-400">
                              Strategy: {selectedCand?.strategy || 'default'}
                            </span>
                            {selectedCand?.isUnique ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                ✓ Unique
                              </span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400">
                                ⚠ Multi-match
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="p-3">
                        {el.isAlreadyMonitored ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Monitored</span>
                          </span>
                        ) : (
                          <span className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                            Candidate
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

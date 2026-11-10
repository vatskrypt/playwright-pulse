/**
 * @file src/components/DiscoveryViewer.tsx
 * Interactive UI for inspecting discovered DOM elements, selecting candidates,
 * approving them into config/pages.json, and running baseline checks.
 */

import React, { useState, useEffect } from 'react';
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
  ChevronRight,
  Filter,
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

export const DiscoveryViewer: React.FC = () => {
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>('vest-monitor');
  const [loading, setLoading] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<any>(null);
  const [selectedSelectors, setSelectedSelectors] = useState<Set<string>>(new Set());
  const [customSelectors, setCustomSelectors] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterUnapprovedOnly, setFilterUnapprovedOnly] = useState<boolean>(false);
  const [filterUniqueOnly, setFilterUniqueOnly] = useState<boolean>(true);
  const [executionOutput, setExecutionOutput] = useState<{ action: string; stdout: string; stderr: string; success: boolean } | null>(null);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Load pages list on mount
  useEffect(() => {
    fetchPages();
  }, []);

  // Load discovery data when selected page changes
  useEffect(() => {
    if (selectedPageId) {
      fetchDiscoveryData(selectedPageId);
      setSelectedSelectors(new Set());
      setCustomSelectors({});
    }
  }, [selectedPageId]);

  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const fetchPages = async () => {
    try {
      const res = await fetch('/api/pages');
      const data = await res.json();
      if (data.success && Array.isArray(data.pages)) {
        setPages(data.pages);
        if (!selectedPageId && data.pages.length > 0) {
          setSelectedPageId(data.pages[0].id);
        }
      }
    } catch (err: any) {
      showToast(`Failed to load pages: ${err.message}`, 'error');
    }
  };

  const fetchDiscoveryData = async (pageId: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/discovery/${pageId}`);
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
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      const newSelected = new Set<string>();
      filteredElements.forEach((el: DiscoveredElement) => {
        if (!el.isAlreadyMonitored) {
          const sel = customSelectors[el.id] || el.bestSelector;
          if (sel) newSelected.add(sel);
        }
      });
      setSelectedSelectors(newSelected);
    } else {
      setSelectedSelectors(new Set());
    }
  };

  const handleToggleSelect = (selector: string) => {
    const next = new Set(selectedSelectors);
    if (next.has(selector)) {
      next.delete(selector);
    } else {
      next.add(selector);
    }
    setSelectedSelectors(next);
  };

  const handleApproveSelected = async () => {
    if (selectedSelectors.size === 0) return;
    setActionLoading('approving');

    const elementsToApprove = Array.from(selectedSelectors).map((sel) => {
      const matchingEl = statusData?.elements?.find((e: DiscoveredElement) =>
        e.candidateSelectors.some((c) => c.selector === sel)
      );
      return {
        name: matchingEl?.text ? `${matchingEl.text} (${matchingEl.tagName})` : `Discovered ${sel}`,
        selector: sel,
        check: 'visible' as const,
        optional: false,
        expectText: !!matchingEl?.text,
      };
    });

    try {
      const res = await fetch(`/api/discovery/${selectedPageId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ elements: elementsToApprove }),
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Successfully approved and added ${data.addedCount} elements to baseline config!`, 'success');
        setSelectedSelectors(new Set());
        fetchDiscoveryData(selectedPageId);
        fetchPages();
      } else {
        showToast(data.error || 'Failed to approve elements', 'error');
      }
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRunCommand = async (action: 'test:elements' | 'discover') => {
    setActionLoading(action);
    setExecutionOutput(null);
    try {
      const res = await fetch('/api/run-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          pageId: selectedPageId,
        }),
      });
      const data = await res.json();
      setExecutionOutput(data);
      if (action === 'discover') {
        fetchDiscoveryData(selectedPageId);
      }
      showToast(data.success ? `${action} finished successfully!` : `${action} failed or found missing items`, data.success ? 'success' : 'info');
    } catch (err: any) {
      showToast(`Command error: ${err.message}`, 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const filteredElements: DiscoveredElement[] = (statusData?.elements || []).filter((el: DiscoveredElement) => {
    if (filterUnapprovedOnly && el.isAlreadyMonitored) return false;
    if (filterType !== 'all' && el.dynamicClassification !== filterType) return false;
    if (filterUniqueOnly) {
      const hasUnique = el.candidateSelectors.some((c) => c.isUnique);
      if (!hasUnique) return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const textMatch = el.text.toLowerCase().includes(q);
      const tagMatch = el.tagName.toLowerCase().includes(q);
      const selMatch = el.candidateSelectors.some((c) => c.selector.toLowerCase().includes(q));
      if (!textMatch && !tagMatch && !selMatch) return false;
    }
    return true;
  });

  const currentPage = pages.find((p) => p.id === selectedPageId);

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Toast Banner */}
        {toastMessage && (
          <div
            className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-lg shadow-xl text-sm font-medium flex items-center gap-2 border ${
              toastMessage.type === 'success'
                ? 'bg-emerald-950 border-emerald-500 text-emerald-200'
                : toastMessage.type === 'error'
                ? 'bg-rose-950 border-rose-500 text-rose-200'
                : 'bg-indigo-950 border-indigo-500 text-indigo-200'
            }`}
          >
            {toastMessage.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <AlertCircle className="w-4 h-4 text-rose-400" />}
            {toastMessage.text}
          </div>
        )}

        {/* Top Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
              <Compass className="w-7 h-7 text-indigo-400" />
              DOM Discovery &amp; Baseline Approval Console
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Inspect discovered elements, promote stable selectors into <code>config/pages.json</code>, and test them live.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => handleRunCommand('discover')}
              disabled={!!actionLoading}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-md border border-slate-700 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${actionLoading === 'discover' ? 'animate-spin' : ''}`} />
              Run New Scan
            </button>
            <button
              onClick={() => handleRunCommand('test:elements')}
              disabled={!!actionLoading}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-md shadow transition"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              Run Baseline Checks
            </button>
          </div>
        </header>

        {/* Page Selector Tabs */}
        <div className="flex flex-wrap gap-2">
          {pages.map((p) => {
            const isSelected = p.id === selectedPageId;
            return (
              <button
                key={p.id}
                onClick={() => setSelectedPageId(p.id)}
                className={`px-4 py-2 text-xs font-medium rounded-lg transition border flex items-center gap-2 ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-md'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-750 hover:text-slate-200'
                }`}
              >
                <span>{p.name}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-900/60 font-mono">
                  {p.elementCount} baseline
                </span>
                {p.requiresAuth && (
                  <span className="text-[10px] text-amber-300 bg-amber-950/60 px-1 py-0.5 rounded border border-amber-800/40">
                    auth
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Current Page Overview Card */}
        {currentPage && (
          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <span className="text-lg font-semibold text-white">{currentPage.name}</span>
                <span className="text-xs font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-700">
                  {currentPage.id}
                </span>
                {currentPage.requiresAuth && (
                  <span className="text-xs bg-amber-900/40 text-amber-300 px-2 py-0.5 rounded border border-amber-700">
                    Protected (Session Auth)
                  </span>
                )}
              </div>
              <a
                href={currentPage.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 inline-block"
              >
                {currentPage.url} <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="bg-slate-900/80 px-3 py-2 rounded-lg border border-slate-700/50">
                <div className="text-xs text-slate-400">Baseline Monitored</div>
                <div className="text-lg font-bold text-emerald-400">{currentPage.elementCount}</div>
              </div>
              <div className="bg-slate-900/80 px-3 py-2 rounded-lg border border-slate-700/50">
                <div className="text-xs text-slate-400">Discovered Total</div>
                <div className="text-lg font-bold text-white">{statusData?.discoveredElementCount ?? '—'}</div>
              </div>
              <div className="bg-slate-900/80 px-3 py-2 rounded-lg border border-slate-700/50">
                <div className="text-xs text-slate-400">Approved</div>
                <div className="text-lg font-bold text-indigo-400">{statusData?.approvedCount ?? '—'}</div>
              </div>
              <div className="bg-slate-900/80 px-3 py-2 rounded-lg border border-slate-700/50">
                <div className="text-xs text-slate-400">Unapproved</div>
                <div className="text-lg font-bold text-amber-400">{statusData?.unapprovedCount ?? '—'}</div>
              </div>
            </div>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="bg-slate-800/40 border border-slate-700/60 rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex flex-1 items-center gap-3 w-full md:w-auto">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search text, tag, selector..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-4 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">All Component Types</option>
              <option value="standard">Standard Controls</option>
              <option value="modal">Modals / Dialogs</option>
              <option value="dropdown">Dropdowns</option>
              <option value="tooltip">Tooltips</option>
              <option value="toast">Toasts</option>
            </select>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-300 w-full md:w-auto justify-end">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={filterUnapprovedOnly}
                onChange={(e) => setFilterUnapprovedOnly(e.target.checked)}
                className="rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-0"
              />
              <span>Unapproved Only</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={filterUniqueOnly}
                onChange={(e) => setFilterUniqueOnly(e.target.checked)}
                className="rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-0"
              />
              <span>Only Unique Selectors</span>
            </label>
          </div>
        </div>

        {/* Floating / Sticky Approval Action Bar */}
        {selectedSelectors.size > 0 && (
          <div className="sticky top-4 z-40 bg-indigo-950/90 border border-indigo-500/80 rounded-xl p-3 shadow-2xl backdrop-blur flex items-center justify-between gap-4 animate-in fade-in duration-200">
            <div className="flex items-center gap-2 text-xs text-indigo-200">
              <ShieldCheck className="w-4 h-4 text-indigo-400" />
              <span>
                <strong>{selectedSelectors.size}</strong> candidate selector(s) selected for approval
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelectedSelectors(new Set())}
                className="px-3 py-1.5 text-xs text-indigo-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={handleApproveSelected}
                disabled={actionLoading === 'approving'}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg shadow flex items-center gap-2"
              >
                {actionLoading === 'approving' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Approve &amp; Add to Baseline
              </button>
            </div>
          </div>
        )}

        {/* Discovered Elements Table */}
        <div className="bg-slate-800/40 border border-slate-700/60 rounded-xl overflow-hidden shadow-lg">
          {loading ? (
            <div className="p-12 text-center text-slate-400 text-sm flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-indigo-400" />
              Loading discovery report...
            </div>
          ) : !statusData?.hasDiscoveryReport ? (
            <div className="p-12 text-center space-y-3">
              <Compass className="w-10 h-10 text-slate-500 mx-auto" />
              <div className="text-slate-300 font-semibold text-sm">No Discovery Report Found for this Page</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Run an initial discovery scan to inspect the page DOM, traverse embedded iframes, and categorize dynamic controls.
              </p>
              <button
                onClick={() => handleRunCommand('discover')}
                disabled={actionLoading === 'discover'}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-md shadow"
              >
                Run Discovery Scan
              </button>
            </div>
          ) : filteredElements.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-xs">
              No elements matched your search and filter criteria.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900/70 border-b border-slate-700/60 text-slate-400 font-medium">
                  <tr>
                    <th className="p-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={
                          filteredElements.length > 0 &&
                          filteredElements.every((el) => el.isAlreadyMonitored || selectedSelectors.has(customSelectors[el.id] || el.bestSelector))
                        }
                        onChange={(e) => handleSelectAll(e.target.checked)}
                        className="rounded bg-slate-800 border-slate-700 text-indigo-600"
                      />
                    </th>
                    <th className="p-3">Control / Accessible Name</th>
                    <th className="p-3">Tag &amp; Role</th>
                    <th className="p-3">Classification</th>
                    <th className="p-3">Frame</th>
                    <th className="p-3">Candidate Selector Strategy</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filteredElements.map((el) => {
                    const activeSelector = customSelectors[el.id] || el.bestSelector;
                    const isSelected = selectedSelectors.has(activeSelector);
                    const selectedCand = el.candidateSelectors.find((c) => c.selector === activeSelector) || el.candidateSelectors[0];

                    return (
                      <tr
                        key={el.id}
                        className={`hover:bg-slate-800/60 transition ${
                          isSelected ? 'bg-indigo-950/20' : el.isAlreadyMonitored ? 'bg-slate-900/30' : ''
                        }`}
                      >
                        <td className="p-3 text-center">
                          {el.isAlreadyMonitored ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 mx-auto" />
                          ) : (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelect(activeSelector)}
                              className="rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                          )}
                        </td>

                        <td className="p-3 max-w-xs">
                          <div className="font-medium text-slate-200 truncate" title={el.text}>
                            {el.text || <span className="text-slate-500 italic">No text content</span>}
                          </div>
                          {el.isForegroundOverlay && (
                            <span className="text-[10px] text-purple-300 bg-purple-950/60 px-1 py-0.2 rounded border border-purple-800">
                              Foreground Overlay
                            </span>
                          )}
                        </td>

                        <td className="p-3 text-slate-300 font-mono text-[11px]">
                          <span className="text-indigo-400">&lt;{el.tagName}&gt;</span>
                          {el.role && <span className="text-slate-500 ml-1">role="{el.role}"</span>}
                        </td>

                        <td className="p-3">
                          <span
                            className={`inline-block text-[10px] px-2 py-0.5 rounded font-mono border ${
                              el.dynamicClassification === 'modal' || el.dynamicClassification === 'dialog'
                                ? 'bg-purple-950/60 text-purple-300 border-purple-700/60'
                                : el.dynamicClassification === 'dropdown'
                                ? 'bg-blue-950/60 text-blue-300 border-blue-700/60'
                                : el.dynamicClassification === 'tooltip'
                                ? 'bg-amber-950/60 text-amber-300 border-amber-700/60'
                                : 'bg-slate-900 text-slate-400 border-slate-700'
                            }`}
                          >
                            {el.dynamicClassification || 'standard'}
                          </span>
                        </td>

                        <td className="p-3 text-[11px] text-slate-400 truncate max-w-[120px]" title={el.framePath}>
                          {el.framePath === 'Main Document' ? (
                            <span className="text-slate-400">Main</span>
                          ) : (
                            <span className="text-amber-400 flex items-center gap-1">
                              <Layers className="w-3 h-3" /> iframe
                            </span>
                          )}
                        </td>

                        <td className="p-3">
                          <div className="flex flex-col gap-1">
                            {el.candidateSelectors.length > 1 ? (
                              <select
                                value={activeSelector}
                                onChange={(e) => {
                                  const newSel = e.target.value;
                                  setCustomSelectors((prev) => ({ ...prev, [el.id]: newSel }));
                                  if (isSelected) {
                                    const next = new Set(selectedSelectors);
                                    next.delete(activeSelector);
                                    next.add(newSel);
                                    setSelectedSelectors(next);
                                  }
                                }}
                                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-300 focus:outline-none focus:border-indigo-500 max-w-sm truncate"
                              >
                                {el.candidateSelectors.map((c, idx) => (
                                  <option key={idx} value={c.selector}>
                                    [{c.strategy}] {c.selector} {c.isUnique ? '(unique)' : ''}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <code className="text-[11px] font-mono text-slate-300 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-700/60 max-w-xs truncate inline-block">
                                {activeSelector}
                              </code>
                            )}

                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-slate-500">Strategy: {selectedCand?.strategy || 'default'}</span>
                              {selectedCand?.isUnique ? (
                                <span className="text-emerald-400">✓ Unique</span>
                              ) : (
                                <span className="text-amber-400">⚠ Multi-match</span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="p-3">
                          {el.isAlreadyMonitored ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3 h-3" /> Baseline
                            </span>
                          ) : (
                            <span className="text-[11px] text-amber-400 font-medium">
                              Unapproved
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

        {/* Live Execution Drawer / Terminal Output */}
        {executionOutput && (
          <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
            <div className="bg-slate-900 px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
                <Terminal className="w-4 h-4 text-indigo-400" />
                <span>Execution Log ({executionOutput.action})</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                    executionOutput.success ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-rose-950 text-rose-300 border border-rose-800'
                  }`}
                >
                  {executionOutput.success ? 'EXIT CODE 0' : 'NON-ZERO'}
                </span>
              </div>
              <button
                onClick={() => setExecutionOutput(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <pre className="p-4 font-mono text-[11px] text-slate-300 max-h-64 overflow-y-auto whitespace-pre-wrap">
              {executionOutput.stdout || executionOutput.stderr || '(No output recorded)'}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};

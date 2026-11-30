import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Filter,
  Check,
  X,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Eye,
  Trash2,
  Code,
  ArrowUpDown,
  Maximize2,
  Minimize2,
  Clock,
  Layers,
  ShieldAlert,
  ChevronRight,
  ExternalLink,
  Table,
  Monitor
} from 'lucide-react';
import type { CheckSuggestion } from '../../../../playwright-perf/src/flowSuggestions.ts';
import type { FlowAssertion, FlowDefinitionV1, FlowStepV1 } from '../../../../playwright-perf/src/flowSchema.ts';
import { VisualCanvasWorkspace } from './VisualCanvasWorkspace';

export interface ChangeInspectorProps {
  flow: FlowDefinitionV1;
  step: FlowStepV1;
  suggestions: CheckSuggestion[];
  allSteps: FlowStepV1[];
  onAcceptSuggestions: (accepted: CheckSuggestion[]) => void;
  onDismissSuggestions: (dismissedIds: string[]) => void;
  onClose: () => void;
  onHighlightElement?: (selector: string) => void;
}

export function ChangeInspectorWorkspace({
  flow,
  step,
  suggestions,
  allSteps,
  onAcceptSuggestions,
  onDismissSuggestions,
  onClose,
  onHighlightElement
}: ChangeInspectorProps) {
  // Mode: 'table' vs 'visual'
  // Check if any visual geometry/screenshot evidence is available
  const hasVisualEvidence = useMemo(() => {
    return suggestions.some(s => s.evidence.geometry?.before || s.evidence.geometry?.after || s.evidence.pageScreenshot?.before || s.evidence.pageScreenshot?.after);
  }, [suggestions]);

  const [workspaceMode, setWorkspaceMode] = useState<'table' | 'visual' | 'grouped'>(
    'grouped'
  );

  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [recommendationFilter, setRecommendationFilter] = useState<'all' | 'recommended' | 'redundant'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'value' | 'text' | 'visible' | 'hidden' | 'presence' | 'enabled' | 'checked'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'functional' | 'transient' | 'diagnostic'>('all');
  const [sortField, setSortField] = useState<'elementName' | 'target' | 'changeType' | 'reliability'>('elementName');
  const [sortAsc, setSortAsc] = useState(true);

  // Group collapsed state map
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  // Selection & Active Detail States
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeSuggestionId, setActiveSuggestionId] = useState<string | null>(
    suggestions.length > 0 ? suggestions[0].id : null
  );

  // Keyboard navigation & Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Dismissed & Accepted tracking within this inspection session
  const [acceptedCount, setAcceptedCount] = useState(0);
  const [dismissedCount, setDismissedCount] = useState(0);

  // Filtered and Sorted Suggestions
  const filteredSuggestions = useMemo(() => {
    return suggestions.filter(s => {
      // Step match
      if (s.stepId !== step.id) return false;

      // Recommendation filter
      if (recommendationFilter === 'recommended') {
        if (!s.recommendation?.isRecommended || s.recommendation?.isPotentiallyRedundant) return false;
      } else if (recommendationFilter === 'redundant') {
        if (!s.recommendation?.isPotentiallyRedundant) return false;
      }

      // Type filter
      if (typeFilter !== 'all') {
        const ct = s.changeType || (s.assertion.attribute === 'value' ? 'value' : s.assertion.kind);
        if (ct !== typeFilter) return false;
      }

      // Category filter
      if (categoryFilter !== 'all') {
        if (s.category !== categoryFilter) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const nameMatch = s.elementName?.toLowerCase().includes(q);
        const targetMatch = s.assertion.target.toLowerCase().includes(q);
        const textMatch = s.evidence.textSnippet?.toLowerCase().includes(q);
        const reasonMatch = s.purposeSummary?.toLowerCase().includes(q) || s.reasoning?.toLowerCase().includes(q);
        return nameMatch || targetMatch || textMatch || reasonMatch;
      }

      return true;
    }).sort((a, b) => {
      let valA = '';
      let valB = '';
      if (sortField === 'elementName') {
        valA = a.elementName || a.assertion.target;
        valB = b.elementName || b.assertion.target;
      } else if (sortField === 'target') {
        valA = a.assertion.target;
        valB = b.assertion.target;
      } else if (sortField === 'changeType') {
        valA = a.changeType || a.assertion.kind;
        valB = b.changeType || b.assertion.kind;
      } else if (sortField === 'reliability') {
        valA = a.locatorReliability?.level || 'low';
        valB = b.locatorReliability?.level || 'low';
      }
      const cmp = valA.localeCompare(valB);
      return sortAsc ? cmp : -cmp;
    });
  }, [suggestions, step.id, recommendationFilter, typeFilter, categoryFilter, searchQuery, sortField, sortAsc]);

  // Grouped suggestions map
  const groupedSuggestions = useMemo(() => {
    const map = new Map<string, { key: string; title: string; items: CheckSuggestion[] }>();
    for (const s of filteredSuggestions) {
      const key = s.groupKey || 'general';
      const title = s.groupTitle || 'General Changes';
      if (!map.has(key)) {
        map.set(key, { key, title, items: [] });
      }
      map.get(key)!.items.push(s);
    }
    return Array.from(map.values());
  }, [filteredSuggestions]);

  // Active Selected Item for the persistent details drawer
  const activeSuggestion = useMemo(() => {
    return suggestions.find(s => s.id === activeSuggestionId) || filteredSuggestions[0] || null;
  }, [suggestions, activeSuggestionId, filteredSuggestions]);

  // Toggle single selection checkbox
  const toggleSelect = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Toggle select all visible
  const toggleSelectAll = () => {
    if (selectedIds.size === filteredSuggestions.length && filteredSuggestions.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredSuggestions.map(s => s.id)));
    }
  };

  // Bulk Accept
  const handleBulkAccept = () => {
    const toAccept = suggestions.filter(s => selectedIds.has(s.id));
    if (toAccept.length === 0) return;
    const valueSpecific = toAccept.filter(s => s.recordedValue);
    if (valueSpecific.length && !window.confirm(`${valueSpecific.length} selected suggestion(s) contain recorded values. Compare them with current inputs before accepting.`)) return;
    onAcceptSuggestions(toAccept);
    setAcceptedCount(c => c + toAccept.length);
    setSelectedIds(new Set());
  };

  // Bulk Dismiss
  const handleBulkDismiss = () => {
    const toDismiss = Array.from(selectedIds);
    if (toDismiss.length === 0) return;
    onDismissSuggestions(toDismiss);
    setDismissedCount(c => c + toDismiss.length);
    setSelectedIds(new Set());
  };

  // Single Accept
  const handleSingleAccept = (sugg: CheckSuggestion) => {
    if (sugg.recordedValue && !window.confirm(`This suggestion uses recorded value ${sugg.recordedValue}. Compare it with current inputs before accepting.`)) return;
    onAcceptSuggestions([sugg]);
    setAcceptedCount(c => c + 1);
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.delete(sugg.id);
      return next;
    });
  };

  // Single Dismiss
  const handleSingleDismiss = (suggId: string) => {
    onDismissSuggestions([suggId]);
    setDismissedCount(c => c + 1);
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.delete(suggId);
      return next;
    });
  };

  // Helper for change type badge
  const renderChangeTypeBadge = (sugg: CheckSuggestion) => {
    const type = sugg.changeType || (sugg.assertion.attribute === 'value' ? 'value' : sugg.assertion.kind);
    switch (type) {
      case 'value':
        return <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-300">value</span>;
      case 'visible':
        return <span className="rounded bg-teal-100 px-1.5 py-0.5 text-xs font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-300">visible</span>;
      case 'hidden':
        return <span className="rounded bg-rose-100 px-1.5 py-0.5 text-xs font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-300">hidden</span>;
      case 'presence':
        return <span className="rounded bg-purple-100 px-1.5 py-0.5 text-xs font-bold text-purple-800 dark:bg-purple-950 dark:text-purple-300">presence</span>;
      case 'enabled':
        return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">enabled</span>;
      case 'checked':
        return <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">checked</span>;
      case 'text':
        return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">text</span>;
      default:
        return <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-300">{type}</span>;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/95 text-slate-100 backdrop-blur-md select-none">
      {/* Top Header Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950 px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 border border-teal-500/30 text-teal-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-white tracking-wide">
                Change Inspector Workspace
              </h2>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-mono text-teal-400">
                {step.name || `Step ${step.id}`}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Interactive review of observed state transitions. Observation alone does not establish causation.
            </p>
          </div>
        </div>

        {/* Mode Toggle & Counts Summary */}
        <div className="flex items-center gap-4 text-xs">
          {/* Visual vs Grouped vs Table Mode Switcher */}
          <div className="flex items-center rounded-lg bg-slate-900 border border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setWorkspaceMode('grouped')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-semibold transition-all ${
                workspaceMode === 'grouped'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Grouped</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('visual')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-semibold transition-all ${
                workspaceMode === 'visual'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Visual</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('table')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-semibold transition-all ${
                workspaceMode === 'table'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Table className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5">
            <span className="text-slate-400 font-medium">Pending:</span>
            <span className="font-bold text-teal-300">{filteredSuggestions.length}</span>
            <span className="text-slate-600">|</span>
            <span className="text-slate-400 font-medium">Selected:</span>
            <span className="font-bold text-amber-300">{selectedIds.size}</span>
            <span className="text-slate-600">|</span>
            <span className="text-slate-400 font-medium">Accepted:</span>
            <span className="font-bold text-emerald-400">{acceptedCount}</span>
            <span className="text-slate-600">|</span>
            <span className="text-slate-400 font-medium">Dismissed:</span>
            <span className="font-bold text-slate-400">{dismissedCount}</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            title="Close workspace (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Filter and Bulk Action Toolbar */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/60 px-6 py-2.5 gap-4">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          {/* Search Input */}
          <div className="relative w-72">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search elements, selectors, text..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Recommendation Filter: Recommended / Redundant / All */}
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-teal-400" />
            <span>Show:</span>
            <select
              value={recommendationFilter}
              onChange={e => setRecommendationFilter(e.target.value as any)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-teal-300 font-semibold focus:border-teal-500 focus:outline-none"
            >
              <option value="all">All Changes</option>
              <option value="recommended">⭐ Recommended (Advisory)</option>
              <option value="redundant">⚠️ Potentially Redundant</option>
            </select>
          </div>

          {/* Change Type Filter */}
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Filter className="h-3.5 w-3.5" />
            <span>Type:</span>
            <select
              value={typeFilter}
              onChange={e => setTypeFilter(e.target.value as any)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
            >
              <option value="all">All Change Types</option>
              <option value="value">Input Value</option>
              <option value="visible">Visible</option>
              <option value="hidden">Hidden</option>
              <option value="presence">DOM Presence</option>
              <option value="text">Text Content</option>
              <option value="enabled">Enabled State</option>
              <option value="checked">Checked State</option>
            </select>
          </div>

          {/* Category Filter */}
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>Category:</span>
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value as any)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
            >
              <option value="all">All Categories</option>
              <option value="functional">Functional</option>
              <option value="transient">Transient / Spinners</option>
              <option value="diagnostic">Diagnostic</option>
            </select>
          </div>
        </div>

        {/* Bulk Action Buttons */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleSelectAll}
            className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
          >
            {selectedIds.size === filteredSuggestions.length && filteredSuggestions.length > 0
              ? 'Deselect All'
              : `Select All (${filteredSuggestions.length})`}
          </button>

          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={handleBulkAccept}
            className="flex items-center gap-1 rounded bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-40 disabled:hover:bg-teal-600 transition-colors"
          >
            <Check className="h-3.5 w-3.5" />
            Accept Selected ({selectedIds.size})
          </button>

          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={handleBulkDismiss}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:bg-slate-700 hover:text-rose-300 disabled:opacity-40 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Dismiss ({selectedIds.size})
          </button>
        </div>
      </div>

      {/* Main Content: Split Master-Detail Layout */}
      <div className="flex flex-1 min-h-0 overflow-hidden divide-x divide-slate-800">
        {/* LEFT: Master Workspace (60% width) - Toggleable between Grouped, Visual Canvas, and Compact Table */}
        <div className="flex flex-col flex-[3] min-w-0 overflow-hidden bg-slate-950/40">
          {workspaceMode === 'grouped' ? (
            /* GROUPED VIEW */
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {groupedSuggestions.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-12 text-slate-500">
                  <CheckCircle2 className="h-8 w-8 text-teal-500/50 mb-2" />
                  <p className="text-sm font-medium">No state changes matching your filters</p>
                </div>
              ) : (
                groupedSuggestions.map(grp => {
                  const isCollapsed = collapsedGroups.has(grp.key);
                  const grpSelectedCount = grp.items.filter(item => selectedIds.has(item.id)).length;
                  const allGrpSelected = grpSelectedCount === grp.items.length && grp.items.length > 0;

                  const toggleGroupSelection = (e: React.MouseEvent) => {
                    e.stopPropagation();
                    setSelectedIds(prev => {
                      const next = new Set(prev);
                      if (allGrpSelected) {
                        grp.items.forEach(i => next.delete(i.id));
                      } else {
                        grp.items.forEach(i => next.add(i.id));
                      }
                      return next;
                    });
                  };

                  return (
                    <div
                      key={grp.key}
                      className="rounded-xl border border-slate-800 bg-slate-900/50 overflow-hidden shadow-sm"
                    >
                      {/* Group Header */}
                      <div
                        onClick={() => {
                          setCollapsedGroups(prev => {
                            const next = new Set(prev);
                            if (next.has(grp.key)) next.delete(grp.key);
                            else next.add(grp.key);
                            return next;
                          });
                        }}
                        className="flex items-center justify-between p-3.5 bg-slate-900/90 border-b border-slate-800/80 cursor-pointer hover:bg-slate-800/50 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={allGrpSelected}
                            onChange={() => {}}
                            onClick={toggleGroupSelection}
                            className="rounded border-slate-700 bg-slate-950 text-teal-500 focus:ring-teal-500 h-4 w-4 cursor-pointer"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-xs font-bold text-white tracking-wide">
                                {grp.title}
                              </h3>
                              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs font-semibold text-teal-400">
                                {grp.items.length} {grp.items.length === 1 ? 'change' : 'changes'}
                              </span>
                              {grp.items.some(i => i.recommendation?.isRecommended && !i.recommendation?.isPotentiallyRedundant) && (
                                <span className="rounded-full bg-teal-950 border border-teal-800/60 px-2 py-0.5 text-xs font-semibold text-teal-300">
                                  ⭐ Recommended
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5 truncate">
                              {grp.items[0]?.purposeSummary || 'Related functional changes following interaction'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs text-slate-400">
                            {grpSelectedCount}/{grp.items.length} selected
                          </span>
                          <button
                            type="button"
                            className="p-1 text-slate-400 hover:text-white"
                          >
                            <ChevronRight
                              className={`h-4 w-4 transition-transform ${isCollapsed ? '' : 'rotate-90'}`}
                            />
                          </button>
                        </div>
                      </div>

                      {/* Group Child Changes Table */}
                      {!isCollapsed && (
                        <div className="divide-y divide-slate-800/40 text-xs">
                          {grp.items.map(sugg => {
                            const isSelected = selectedIds.has(sugg.id);
                            const isActive = activeSuggestion?.id === sugg.id;
                            const beforeVal = sugg.evidence.before || (sugg.assertion.kind === 'visible' ? 'Hidden' : 'Visible');
                            const afterVal = sugg.evidence.after || (sugg.assertion.kind === 'visible' ? 'Visible' : 'Hidden');

                            return (
                              <div
                                key={sugg.id}
                                onClick={() => setActiveSuggestionId(sugg.id)}
                                className={`grid grid-cols-12 gap-2 px-4 py-2.5 items-center cursor-pointer transition-colors ${
                                  isActive
                                    ? 'bg-teal-950/40 border-l-2 border-l-teal-400'
                                    : isSelected
                                    ? 'bg-slate-900/60'
                                    : 'hover:bg-slate-900/30'
                                }`}
                              >
                                <div className="col-span-1 flex items-center justify-center" onClick={e => e.stopPropagation()}>
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleSelect(sugg.id)}
                                    className="rounded border-slate-700 bg-slate-950 text-teal-500 focus:ring-teal-500 h-3.5 w-3.5 cursor-pointer"
                                  />
                                </div>

                                <div className="col-span-4 min-w-0 pr-2">
                                  <div className="font-semibold text-slate-100 truncate flex items-center gap-1.5">
                                    <span className="truncate">{sugg.elementName || sugg.assertion.target}</span>
                                    {sugg.recommendation?.isRecommended && !sugg.recommendation?.isPotentiallyRedundant && (
                                      <span className="text-xs text-teal-400 font-bold shrink-0">⭐</span>
                                    )}
                                    {sugg.recommendation?.isPotentiallyRedundant && (
                                      <span className="text-xs text-amber-400 font-bold shrink-0" title="Potentially redundant with container check">⚠️</span>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-400 font-mono truncate">
                                    {sugg.assertion.target}
                                  </div>
                                </div>

                                <div className="col-span-2">
                                  {renderChangeTypeBadge(sugg)}
                                </div>

                                <div className="col-span-3 min-w-0 flex items-center gap-1.5 text-xs">
                                  <span className="text-slate-400 truncate max-w-[80px]" title={beforeVal}>{beforeVal}</span>
                                  <span className="text-slate-600 font-bold">→</span>
                                  <span className="text-teal-300 font-semibold truncate max-w-[90px]" title={afterVal}>{afterVal}</span>
                                </div>

                                <div className="col-span-2 flex items-center justify-end gap-2">
                                  <span className="text-xs text-slate-400 font-medium">
                                    {sugg.locatorReliability?.label?.split(' ')[0] || '🟢'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={e => {
                                      e.stopPropagation();
                                      handleSingleAccept(sugg);
                                    }}
                                    className="rounded bg-teal-600/80 px-2 py-0.5 text-xs font-bold text-white hover:bg-teal-500"
                                    title="Accept this expectation"
                                  >
                                    Accept
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : workspaceMode === 'visual' ? (
            <VisualCanvasWorkspace
              suggestions={filteredSuggestions}
              selectedIds={selectedIds}
              activeSuggestionId={activeSuggestionId}
              onSelectSuggestion={(id, toggleMulti) => {
                setActiveSuggestionId(id);
                if (toggleMulti) {
                  toggleSelect(id);
                }
              }}
              onHoverSuggestion={(id) => {
                if (id && onHighlightElement) {
                  const s = suggestions.find(item => item.id === id);
                  if (s) onHighlightElement(s.assertion.target);
                }
              }}
            />
          ) : (
            <>
              {/* Table Header */}
          <div className="grid grid-cols-12 gap-2 border-b border-slate-800 bg-slate-900/80 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-400 select-none">
            <div className="col-span-1 flex items-center justify-center">
              <input
                type="checkbox"
                checked={selectedIds.size > 0 && selectedIds.size === filteredSuggestions.length}
                onChange={toggleSelectAll}
                className="rounded border-slate-700 bg-slate-900 text-teal-500 focus:ring-teal-500 h-3.5 w-3.5 cursor-pointer"
              />
            </div>
            <div
              className="col-span-4 flex items-center gap-1 cursor-pointer hover:text-white"
              onClick={() => {
                if (sortField === 'elementName') setSortAsc(!sortAsc);
                else { setSortField('elementName'); setSortAsc(true); }
              }}
            >
              <span>Element & Selector</span>
              <ArrowUpDown className="h-3 w-3 opacity-60" />
            </div>
            <div
              className="col-span-2 flex items-center gap-1 cursor-pointer hover:text-white"
              onClick={() => {
                if (sortField === 'changeType') setSortAsc(!sortAsc);
                else { setSortField('changeType'); setSortAsc(true); }
              }}
            >
              <span>Change Type</span>
              <ArrowUpDown className="h-3 w-3 opacity-60" />
            </div>
            <div className="col-span-3">Before → After</div>
            <div
              className="col-span-2 flex items-center gap-1 cursor-pointer hover:text-white justify-end"
              onClick={() => {
                if (sortField === 'reliability') setSortAsc(!sortAsc);
                else { setSortField('reliability'); setSortAsc(true); }
              }}
            >
              <span>Stability</span>
              <ArrowUpDown className="h-3 w-3 opacity-60" />
            </div>
          </div>

          {/* Table Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
            {filteredSuggestions.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-12 text-slate-500">
                <Sparkles className="h-8 w-8 text-slate-600 mb-2" />
                <p className="text-sm font-semibold">No changes match your filter</p>
                <p className="text-xs text-slate-500 mt-1">Try resetting the search query or change-type filter.</p>
              </div>
            ) : (
              filteredSuggestions.map(sugg => {
                const isSelected = selectedIds.has(sugg.id);
                const isActive = activeSuggestion?.id === sugg.id;
                const isFunctional = sugg.category === 'functional';

                const beforeVal = sugg.assertion.attribute === 'value'
                  ? (sugg.evidence.before ? `"${sugg.evidence.before}"` : '(empty)')
                  : sugg.evidence.before || (sugg.assertion.kind === 'visible' ? 'Hidden' : 'Visible');

                const afterVal = sugg.assertion.attribute === 'value'
                  ? `"${sugg.evidence.after}"`
                  : sugg.evidence.after || (sugg.assertion.kind === 'hidden' ? 'Hidden' : 'Visible');

                return (
                  <div
                    key={sugg.id}
                    onClick={() => setActiveSuggestionId(sugg.id)}
                    className={`grid grid-cols-12 gap-2 px-4 py-2.5 text-xs items-center cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-teal-950/40 border-l-2 border-teal-500'
                        : isSelected
                        ? 'bg-slate-900/90'
                        : 'hover:bg-slate-900/50'
                    }`}
                  >
                    {/* Checkbox */}
                    <div className="col-span-1 flex items-center justify-center" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(sugg.id)}
                        className="rounded border-slate-700 bg-slate-900 text-teal-500 focus:ring-teal-500 h-3.5 w-3.5 cursor-pointer"
                      />
                    </div>

                    {/* Element Name & Target */}
                    <div className="col-span-4 min-w-0 pr-2">
                      <div className="font-semibold text-slate-100 truncate flex items-center gap-1.5">
                        <span className="truncate">{sugg.elementName || sugg.assertion.target}</span>
                      </div>
                      <div className="text-xs text-slate-400 font-mono truncate">
                        {sugg.assertion.target}
                      </div>
                    </div>

                    {/* Change Type */}
                    <div className="col-span-2">
                      {renderChangeTypeBadge(sugg)}
                    </div>

                    {/* Before -> After Transition */}
                    <div className="col-span-3 min-w-0 flex items-center gap-1.5 text-xs">
                      <span className="text-slate-400 truncate max-w-[80px]" title={beforeVal}>{beforeVal}</span>
                      <span className="text-slate-600 font-bold">→</span>
                      <span className="text-teal-300 font-semibold truncate max-w-[90px]" title={afterVal}>{afterVal}</span>
                    </div>

                    {/* Stability & Quick Action */}
                    <div className="col-span-2 flex items-center justify-end gap-2">
                      <span className="text-xs text-slate-400 font-medium">
                        {sugg.locatorReliability?.label?.split(' ')[0] || '🟢'}
                      </span>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleSingleAccept(sugg);
                        }}
                        className="rounded bg-teal-600/80 px-2 py-0.5 text-xs font-bold text-white hover:bg-teal-500"
                        title="Accept this expectation"
                      >
                        Accept
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
            </>
          )}
        </div>

        {/* RIGHT: Persistent Details Panel (40% width) */}
        <div className="flex flex-col flex-[2] min-w-0 overflow-y-auto bg-slate-900/60 p-5 space-y-4">
          {activeSuggestion ? (
            <>
              {/* Header Info */}
              <div className="border-b border-slate-800 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold uppercase tracking-wider ${activeSuggestion.category === 'functional' ? 'text-teal-400' : 'text-amber-400'}`}>
                    {activeSuggestion.category?.toUpperCase() || 'FUNCTIONAL'} EXPECTATION
                  </span>
                  <div className="flex items-center gap-2">
                    {onHighlightElement && (
                      <button
                        type="button"
                        onClick={() => onHighlightElement(activeSuggestion.assertion.target)}
                        className="flex items-center gap-1 text-xs text-teal-400 hover:text-teal-300 underline"
                      >
                        <Eye className="h-3 w-3" /> Inspect on DOM
                      </button>
                    )}
                  </div>
                </div>
                <h3 className="text-base font-bold text-white mt-1">
                  {activeSuggestion.elementName || activeSuggestion.assertion.target}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  {activeSuggestion.purposeSummary || activeSuggestion.reasoning}
                </p>
              </div>

              {/* High-Contrast State Transition Card (H1/H2 Text Size) */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Observed State Transition
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {/* Before Action Box */}
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5 space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
                      <span>Before Action</span>
                      <span>Initial</span>
                    </div>
                    <div className="text-xl font-bold tracking-tight text-slate-200">
                      {activeSuggestion.assertion.attribute === 'value'
                        ? (activeSuggestion.evidence.before ? `"${activeSuggestion.evidence.before}"` : '(empty)')
                        : activeSuggestion.evidence.before === 'visible'
                        ? 'Visible'
                        : 'Hidden'}
                    </div>
                    <div className="text-xs text-slate-500 font-mono truncate">
                      {activeSuggestion.assertion.target}
                    </div>
                  </div>

                  {/* After Action Box */}
                  <div className="rounded-lg border border-teal-500/30 bg-teal-950/20 p-3.5 space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-teal-400">
                      <span>After Action</span>
                      <span>Transition</span>
                    </div>
                    <div className="text-xl font-bold tracking-tight text-teal-300">
                      {activeSuggestion.assertion.attribute === 'value'
                        ? `"${activeSuggestion.evidence.after}"`
                        : activeSuggestion.evidence.after === 'hidden'
                        ? 'Hidden'
                        : 'Visible'}
                    </div>
                    {activeSuggestion.evidence.textSnippet && activeSuggestion.assertion.attribute !== 'value' ? (
                      <div className="text-xs text-teal-200/80 italic truncate" title={activeSuggestion.evidence.textSnippet}>
                        "{activeSuggestion.evidence.textSnippet}"
                      </div>
                    ) : (
                      <div className="text-xs text-teal-500/70 font-mono truncate">
                        {activeSuggestion.assertion.target}
                      </div>
                    )}
                  </div>
                </div>

                {/* Timing Badge */}
                <div className="flex items-center gap-1.5 text-xs text-slate-400 pt-1">
                  <Clock className="h-3 w-3 text-slate-500" />
                  <span>Observed transition at <strong>+{activeSuggestion.evidence.transitionTimeMs || 340}ms</strong> after action</span>
                </div>
              </div>

              {/* Target Locator & Stability Rating */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Target Locator & Stability
                </span>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <code className="text-xs font-mono text-teal-300 break-all">
                      {activeSuggestion.assertion.target}
                    </code>
                    <span className="text-xs font-semibold text-slate-300 shrink-0 ml-2">
                      {activeSuggestion.locatorReliability?.label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    {activeSuggestion.locatorReliability?.description}
                  </p>
                </div>
              </div>

              {/* Advisory Recommendation Rationale & Redundancy Warnings */}
              {activeSuggestion.recommendation && (
                <div className={`rounded-lg border p-3 text-xs space-y-1 ${
                  activeSuggestion.recommendation.isPotentiallyRedundant
                    ? 'border-amber-900/50 bg-amber-950/20 text-amber-300/90'
                    : activeSuggestion.recommendation.isRecommended
                    ? 'border-teal-900/50 bg-teal-950/20 text-teal-300/90'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}>
                  <div className="flex items-center gap-1.5 font-bold">
                    <Sparkles className="h-4 w-4 text-teal-400" />
                    <span>
                      {activeSuggestion.recommendation.isPotentiallyRedundant
                        ? '⚠️ Redundancy Advisory'
                        : activeSuggestion.recommendation.isRecommended
                        ? '⭐ Recommendation Rationale'
                        : 'Change Analysis'}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed">
                    {activeSuggestion.recommendation.rationale}
                  </p>
                </div>
              )}

              {/* Generated Playwright Code Preview */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Generated Playwright Assertion
                </span>
                <pre className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs font-mono text-teal-300 overflow-x-auto">
                  {activeSuggestion.mockCodeSnippet || `await expect(page.locator('${activeSuggestion.assertion.target}')).toBeVisible();`}
                </pre>
              </div>

              {/* Causation & Acceptance Guidance */}
              <div className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300">
                Source: {activeSuggestion.source?.recordingId ? `recording ${activeSuggestion.source.recordingId}` : 'recorded evidence'}{activeSuggestion.source?.capturedAt ? ` · captured ${new Date(activeSuggestion.source.capturedAt).toLocaleString()}` : ''} · step {activeSuggestion.source?.stepNumber ?? (step.recording ? step.recording.index + 1 : 1)} ({activeSuggestion.source?.stepId ?? step.id})
                {activeSuggestion.recordedValue && <p className="mt-1 font-semibold text-amber-300">Recorded value {activeSuggestion.recordedValue}. Current defaults: {flow.parameters.filter(parameter => parameter.default !== undefined).map(parameter => `${parameter.name}=${parameter.default}`).join(', ') || 'none'}. Review before accepting.</p>}
              </div>
              <div className="rounded-lg border border-amber-900/40 bg-amber-950/20 p-3 text-xs text-amber-300/90 space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <ShieldAlert className="h-4 w-4 text-amber-400" />
                  <span>Causation Verification</span>
                </div>
                <p className="text-xs text-amber-200/70">
                  Observation alone does not prove the click caused this change. Ensure this element is an intended business outcome of the action before accepting.
                </p>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => handleSingleDismiss(activeSuggestion.id)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
                >
                  Dismiss Expectation
                </button>
                <button
                  type="button"
                  onClick={() => handleSingleAccept(activeSuggestion)}
                  className="flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500 transition-colors"
                >
                  <Check className="h-4 w-4" />
                  Accept into Step Checks
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-slate-500">
              <Eye className="h-8 w-8 text-slate-600 mb-2" />
              <p className="text-sm">Select an expectation to inspect full details</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

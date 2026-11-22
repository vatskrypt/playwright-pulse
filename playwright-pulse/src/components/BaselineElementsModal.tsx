import React, { useState, useMemo } from 'react';
import {
  X,
  CheckSquare,
  Search,
  ExternalLink,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  Sparkles,
  Code2,
  Trash2,
  AlertTriangle,
  RotateCw,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { InteractionDetails } from './InteractionDetails';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

interface BaselineElementsModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: ProductItem;
  onOpenDiscovery?: () => void;
  onElementsUpdated?: () => void;
}

export const BaselineElementsModal: React.FC<BaselineElementsModalProps> = ({
  isOpen,
  onClose,
  product,
  onOpenDiscovery,
  onElementsUpdated,
}) => {
  const containerRef = useModalFocusTrap({ isOpen, onClose });
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSelector, setCopiedSelector] = useState<string | null>(null);
  const [filterOptional, setFilterOptional] = useState<
    'all' | 'required' | 'optional' | 'missing'
  >('all');
  const [selectedSelectors, setSelectedSelectors] = useState<Set<string>>(
    () => new Set()
  );
  const [isMutating, setIsMutating] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const elements = product.baselineElements || [];
  const browserReport = product.monitorReport;
  const elementsReport = browserReport?.elements;
  const missingSet = useMemo(
    () => new Set([...(elementsReport?.missing || []), ...(elementsReport?.optionalMissing || [])]),
    [elementsReport]
  );

  const filtered = useMemo(() => {
    return elements.filter((el) => {
      const isMissing = missingSet.has(el.name);
      if (filterOptional === 'required' && el.optional) return false;
      if (filterOptional === 'optional' && !el.optional) return false;
      if (filterOptional === 'missing' && !isMissing) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = el.name.toLowerCase().includes(q);
        const matchSel = el.selector.toLowerCase().includes(q);
        return matchName || matchSel;
      }
      return true;
    });
  }, [elements, filterOptional, searchQuery, missingSet]);

  const handleCopy = (selector: string) => {
    navigator.clipboard.writeText(selector);
    setCopiedSelector(selector);
    setTimeout(() => setCopiedSelector(null), 2000);
  };

  const handleToggleSelect = (selector: string) => {
    setSelectedSelectors((prev) => {
      const next = new Set(prev);
      if (next.has(selector)) {
        next.delete(selector);
      } else {
        next.add(selector);
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    if (selectedSelectors.size === filtered.length && filtered.length > 0) {
      setSelectedSelectors(new Set());
    } else {
      setSelectedSelectors(new Set(filtered.map((e) => e.selector)));
    }
  };

  const handleSelectMissing = () => {
    const missingSelectors = elements
      .filter((e) => missingSet.has(e.name))
      .map((e) => e.selector);
    setSelectedSelectors(new Set(missingSelectors));
  };

  const executeToggleOptional = async (
    targetSelectors: string[],
    newOptionalValue?: boolean
  ) => {
    if (targetSelectors.length === 0) return;
    setIsMutating(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const targetMode = product.mode || (product.requiresAuth ? 'auth' : 'public');
      const res = await fetch(`/api/discovery/${product.id}/toggle-optional`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selectors: targetSelectors,
          optional: newOptionalValue,
          mode: targetMode,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update element(s)');
      }

      setActionSuccess(
        `Successfully updated ${data.updatedCount} element${
          data.updatedCount === 1 ? '' : 's'
        } in config/pages.json.`
      );
      setSelectedSelectors(new Set());

      if (onElementsUpdated) {
        onElementsUpdated();
      }
    } catch (err: any) {
      setActionError(err?.message || 'Error updating elements');
    } finally {
      setIsMutating(false);
    }
  };

  const executeDelete = async (selectorsToDelete: string[]) => {
    if (selectorsToDelete.length === 0) return;
    const count = selectorsToDelete.length;
    const confirmMsg =
      count === 1
        ? `Are you sure you want to remove this element from the ${product.name} baseline in config/pages.json?`
        : `Are you sure you want to remove ${count} elements from the ${product.name} baseline in config/pages.json?`;

    if (!window.confirm(confirmMsg)) {
      return;
    }

    setIsMutating(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const targetMode = product.mode || (product.requiresAuth ? 'auth' : 'public');
      const res = await fetch(`/api/discovery/${product.id}/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selectors: selectorsToDelete,
          mode: targetMode,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to remove elements');
      }

      setActionSuccess(
        `Successfully removed ${data.removedCount} element${
          data.removedCount === 1 ? '' : 's'
        } from config/pages.json.`
      );
      setSelectedSelectors(new Set());

      if (onElementsUpdated) {
        onElementsUpdated();
      }
    } catch (err: any) {
      setActionError(err?.message || 'Error removing elements');
    } finally {
      setIsMutating(false);
    }
  };

  if (!isOpen) return null;

  const isAllFilteredSelected =
    filtered.length > 0 &&
    filtered.every((e) => selectedSelectors.has(e.selector));

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="baseline-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        ref={containerRef}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50 dark:bg-[#19253B] shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 border border-teal-200 dark:border-teal-800">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 id="baseline-modal-title" className="text-base font-bold text-slate-900 dark:text-[#F1F5F9]">
                  {product.name} Baseline Elements
                </h3>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-[#2B3950] text-slate-700 dark:text-[#F1F5F9] font-semibold">
                  config/pages.json
                </span>
                <span
                  className={`text-xs font-mono px-2 py-0.5 rounded font-semibold border ${
                    product.mode === 'auth'
                      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  {product.mode === 'auth' ? 'Auth Variant' : 'Public Variant'}
                </span>
              </div>
              <p className="text-xs text-slate-300 font-mono mt-0.5">
                {elements.length} monitored · {elements.filter((e) => !e.optional).length} required · {elements.filter((e) => e.optional).length} optional · {elements.filter((e) => missingSet.has(e.name)).length} missing
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-[#F1F5F9] rounded-lg hover:bg-slate-100 dark:hover:bg-[#22324E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feedback Banners */}
        {actionError && (
          <div className="px-6 py-2.5 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </span>
            <button
              onClick={() => setActionError(null)}
              className="text-rose-500 hover:text-rose-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {actionSuccess && (
          <div className="px-6 py-2.5 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{actionSuccess}</span>
            </span>
            <button
              onClick={() => setActionSuccess(null)}
              className="text-emerald-500 hover:text-emerald-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Toolbar & Filters */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by element name or selector..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-teal-500 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-mono text-slate-200 uppercase mr-1">Type:</span>
            {(['all', 'required', 'optional', 'missing'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setFilterOptional(opt)}
                className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors ${
                  filterOptional === opt
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                {opt === 'all'
                  ? `All (${elements.length})`
                  : opt === 'required'
                  ? `Required (${elements.filter((e) => !e.optional).length})`
                  : opt === 'optional'
                  ? `Optional (${elements.filter((e) => e.optional).length})`
                  : `Missing (${elements.filter((e) => missingSet.has(e.name)).length})`}
              </button>
            ))}
          </div>
        </div>

        {/* Batch Selection Action Bar */}
        <div className="px-4 py-2 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-100/60 dark:bg-slate-950/80 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex items-center gap-3 flex-wrap">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAllFilteredSelected}
                onChange={handleSelectAllFiltered}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="text-slate-700 dark:text-slate-300 text-[11px]">
                Select All Filtered ({filtered.length})
              </span>
            </label>

            {missingSet.size > 0 && (
              <button
                type="button"
                onClick={handleSelectMissing}
                className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1"
              >
                <span>Select All Missing ({missingSet.size})</span>
              </button>
            )}

            {selectedSelectors.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedSelectors(new Set())}
                className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              >
                Clear Selection
              </button>
            )}
          </div>

          {selectedSelectors.size > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isMutating}
                onClick={() => executeToggleOptional(Array.from(selectedSelectors), true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-medium rounded-lg text-xs transition-colors shadow-xs"
                title="Mark selected elements as optional (will not fail test if missing)"
              >
                <ToggleRight className="w-3.5 h-3.5" />
                <span>Make Optional ({selectedSelectors.size})</span>
              </button>

              <button
                type="button"
                disabled={isMutating}
                onClick={() => executeToggleOptional(Array.from(selectedSelectors), false)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-medium rounded-lg text-xs transition-colors shadow-xs"
                title="Mark selected elements as required (must be visible on test run)"
              >
                <ToggleLeft className="w-3.5 h-3.5" />
                <span>Make Required ({selectedSelectors.size})</span>
              </button>

              <button
                type="button"
                disabled={isMutating}
                onClick={() => executeDelete(Array.from(selectedSelectors))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-medium rounded-lg text-xs transition-colors shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove ({selectedSelectors.size})</span>
              </button>
            </div>
          )}
        </div>

        {/* Elements Table */}
        <div className="overflow-y-auto flex-1 px-4 py-2 runner-scrollbar">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 font-mono">
              No baseline elements match your search filter.
            </div>
          ) : (
            <div className="space-y-0 font-mono divide-y divide-slate-800">
              {filtered.map((el, idx) => {
                const isMissing = missingSet.has(el.name);
                const outcome = elementsReport?.interactionResults?.find(result => result.name === el.name && result.selector === el.selector);
                const status = outcome?.status || (isMissing ? 'failed' : ['passed', 'failed'].includes(elementsReport?.status || '') ? 'passed' : 'not-run');
                const isSelected = selectedSelectors.has(el.selector);
                return (
                  <div
                    key={idx}
                    className={`min-h-[56px] px-2 py-2 border-l-2 transition-colors ${
                      isSelected
                        ? 'bg-rose-50/40 dark:bg-rose-950/30 border-rose-400 dark:border-teal-500'
                        : isMissing
                        ? 'bg-rose-50/20 dark:bg-rose-950/10 border-rose-200/60 dark:border-rose-900/40'
                        : 'bg-white dark:bg-slate-900/80 border-transparent hover:bg-slate-800/70 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2 flex-wrap">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelect(el.selector)}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 mr-1"
                        />
                        <span className="text-[11px] text-slate-400 tabular-nums">#{idx + 1}</span>
                        <div className="min-w-0"><span className="font-sans font-bold text-xs text-slate-900 dark:text-slate-100">{el.name}</span><div title={el.selector} className="max-w-[360px] truncate text-[11px] text-slate-400">{el.selector}</div></div>

                        {isMissing ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.2 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                            <AlertCircle className="w-3 h-3" />
                            <span>{outcome?.status === 'blocked' ? 'Blocked' : 'Failed'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{({ passed: 'Passed', failed: 'Failed', blocked: 'Blocked' } as Record<string, string>)[status] || 'Not Run'}</span>
                          </span>
                        )}

                        {/* Interactive Optional / Required badge toggle */}
                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => executeToggleOptional([el.selector], !el.optional)}
                          title={`Click to switch to ${el.optional ? 'Required' : 'Optional'}`}
                          className={`text-[10px] font-mono px-2 py-0.5 rounded transition-all cursor-pointer border ${
                            el.optional
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-100'
                              : 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
                          }`}
                        >
                          {el.optional ? '★ Optional (click to require)' : '● Required (click to make optional)'}
                        </button>

                        {el.check && el.check !== 'visible' && (
                          <span className="text-[10px] font-mono text-slate-400">
                            check: {el.check}
                          </span>
                        )}

                        {el.timeoutMs && el.timeoutMs !== 10000 && (
                          <span className="text-[10px] font-mono text-slate-400">
                            timeout: {el.timeoutMs}ms
                          </span>
                        )}

                        {el.frame && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                            frame: {el.frame}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 self-start shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(el.selector)}
                          aria-label="Copy selector" title="Copy selector" className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
                        >
                          {copiedSelector === el.selector ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span className="text-emerald-500">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => executeDelete([el.selector])}
                          title="Remove this element from baseline in config/pages.json"
                          aria-label="Remove element" className="inline-flex h-8 w-8 items-center justify-center text-rose-400 hover:text-rose-200 transition-colors p-1 rounded hover:bg-rose-950 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>

                    <div title={el.selector} className="truncate text-[11px] text-slate-400">{el.selector}</div>
                    {(el.interaction || outcome) && <InteractionDetails metadata={el.interaction} result={outcome} status={status} />}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div className="flex items-center gap-2">
            <span>Defined in</span>
            <code className="text-slate-700 dark:text-slate-300 font-bold">
              config/pages.json → {product.id} → {product.mode || 'public'}
            </code>
          </div>

          <div className="flex items-center gap-2">
            {onOpenDiscovery && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDiscovery();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white font-medium rounded-lg transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Open in DOM Discovery</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium rounded-lg hover:bg-slate-800 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

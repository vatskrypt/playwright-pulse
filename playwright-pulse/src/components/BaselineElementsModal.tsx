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
} from 'lucide-react';
import { ProductItem } from '../types/playwright';

interface BaselineElementsModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: ProductItem;
  onOpenDiscovery?: () => void;
}

export const BaselineElementsModal: React.FC<BaselineElementsModalProps> = ({
  isOpen,
  onClose,
  product,
  onOpenDiscovery,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSelector, setCopiedSelector] = useState<string | null>(null);
  const [filterOptional, setFilterOptional] = useState<'all' | 'required' | 'optional'>('all');

  const elements = product.baselineElements || [];
  const browserReport = product.monitorReport;
  const elementsReport = browserReport?.elements;
  const missingSet = useMemo(() => new Set(elementsReport?.missing || []), [elementsReport]);

  const filtered = useMemo(() => {
    return elements.filter((el) => {
      if (filterOptional === 'required' && el.optional) return false;
      if (filterOptional === 'optional' && !el.optional) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = el.name.toLowerCase().includes(q);
        const matchSel = el.selector.toLowerCase().includes(q);
        return matchName || matchSel;
      }
      return true;
    });
  }, [elements, filterOptional, searchQuery]);

  const handleCopy = (selector: string) => {
    navigator.clipboard.writeText(selector);
    setCopiedSelector(selector);
    setTimeout(() => setCopiedSelector(null), 2000);
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 border border-teal-200 dark:border-teal-800">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {product.name} Baseline Elements
                </h3>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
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
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {elements.length} actively monitored elements asserted in baseline element checks
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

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

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-mono text-slate-400 uppercase mr-1">Filter:</span>
            {(['all', 'required', 'optional'] as const).map((opt) => (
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
                  : `Optional (${elements.filter((e) => e.optional).length})`}
              </button>
            ))}
          </div>
        </div>

        {/* Elements Table */}
        <div className="overflow-y-auto flex-1 p-4">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 font-mono">
              No baseline elements match your search filter.
            </div>
          ) : (
            <div className="space-y-2 font-mono">
              {filtered.map((el, idx) => {
                const isMissing = missingSet.has(el.name);
                return (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-xl border transition-colors ${
                      isMissing
                        ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60'
                        : 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] text-slate-400 tabular-nums">#{idx + 1}</span>
                        <span className="font-sans font-bold text-xs text-slate-900 dark:text-slate-100">
                          {el.name}
                        </span>

                        {isMissing ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.2 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                            <AlertCircle className="w-3 h-3" />
                            <span>Missing / Failed</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Active Baseline</span>
                          </span>
                        )}

                        {el.optional ? (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            Optional
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            Required
                          </span>
                        )}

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

                      <button
                        type="button"
                        onClick={() => handleCopy(el.selector)}
                        className="self-start inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors shrink-0"
                      >
                        {copiedSelector === el.selector ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            <span className="text-emerald-500">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Selector</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="p-2 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200/80 dark:border-slate-800/80 text-xs font-mono text-slate-800 dark:text-slate-200 break-all select-all">
                      <code>{el.selector}</code>
                    </div>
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

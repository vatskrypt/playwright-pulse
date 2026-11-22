import React from 'react';
import { X, Code2, Copy, Check, Terminal, Info } from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

interface PlaywrightScriptModalProps {
  product: ProductItem;
  isOpen: boolean;
  onClose: () => void;
}

export const PlaywrightScriptModal: React.FC<PlaywrightScriptModalProps> = ({
  product,
  isOpen,
  onClose,
}) => {
  const containerRef = useModalFocusTrap({ isOpen, onClose });
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="script-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/70 backdrop-blur-xs"
    >
      <div
        ref={containerRef}
        className="bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-2xl flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50 dark:bg-[#19253B]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-slate-200 dark:bg-[#2B3950] text-slate-700 dark:text-[#F1F5F9]">
              <Code2 className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="script-modal-title" className="text-sm font-bold text-slate-900 dark:text-[#F1F5F9]">
                  Playwright Spec Definitions
                </h3>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-[#2B3950] text-slate-700 dark:text-[#F1F5F9] font-semibold">
                  Monitor Repository
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#A8B6CC] font-mono">
                {product.name} ({product.id})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-[#F1F5F9] rounded-lg hover:bg-slate-100 dark:hover:bg-[#19253B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Informational Body per INTEGRATION.md Rule 5:
            "PlaywrightScriptModal: remove or disable until the backend supports them" */}
        <div className="p-6 space-y-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <Info className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Spec Files Live in the Monitor Repository</span>
            </div>
            <p className="leading-relaxed">
              In accordance with INTEGRATION.md, the dashboard only reads compiled contract reports from <code>reports/dashboard/*.json</code>. Raw spec scripts are maintained in the monitor repository:
            </p>
            <div className="p-2.5 rounded-lg bg-slate-900 text-slate-200 font-mono text-[11px] space-y-1">
              <div>tests/elements/01..05-{product.id}.elements.spec.ts</div>
              <div>tests/performance.spec.ts</div>
              <div>tests/accessibility.spec.ts</div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              To inspect or edit spec definitions:
            </span>
            <div className="p-3 bg-slate-950 rounded-lg text-slate-300 font-mono text-[11px] space-y-1">
              <div className="text-slate-500"># Inspect element check selectors in config:</div>
              <div className="text-emerald-400 select-all">config/pages.json</div>
              <div className="text-slate-500 pt-1"># Run element baseline test directly:</div>
              <div className="text-sky-400 select-all">
                PAGE={product.id} npx playwright test tests/elements/
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>Read-only spec reference</span>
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
  );
};

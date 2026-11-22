import React, { useState } from 'react';
import {
  X,
  Layers,
  Terminal,
  Copy,
  Check,
  Info,
} from 'lucide-react';
import { PlaywrightErrorItem } from '../types/playwright';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

interface PlaywrightTraceModalProps {
  error: PlaywrightErrorItem | null;
  onClose: () => void;
}

export const PlaywrightTraceModal: React.FC<PlaywrightTraceModalProps> = ({ error, onClose }) => {
  const containerRef = useModalFocusTrap({ isOpen: Boolean(error), onClose });
  if (!error) return null;

  const [copied, setCopied] = useState(false);

  const diagnosticText = `Playwright Issue Diagnostic Report
Issue: ${error.testTitle}
Category: ${error.category || error.errorType}
Browser: ${error.browser}
Locator / Target: ${error.locator || 'N/A'}
Timestamp: ${error.timestamp}

Message:
${error.message}

Diagnostic Details:
${error.stackTrace}
`;

  const handleCopyAll = () => {
    navigator.clipboard.writeText(diagnosticText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trace-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/70 backdrop-blur-xs"
    >
      <div
        ref={containerRef}
        className="bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50/80 dark:bg-[#19253B]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-slate-900 text-white dark:bg-[#2B3950] dark:text-[#F1F5F9]">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                  {error.errorType}
                </span>
                <span className="text-xs font-mono text-slate-500 dark:text-[#A8B6CC]">
                  {error.browser}
                </span>
              </div>
              <h3 id="trace-modal-title" className="text-sm font-bold text-slate-900 dark:text-[#F1F5F9] truncate max-w-lg mt-0.5">
                {error.testTitle}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyAll}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#F1F5F9] bg-white dark:bg-[#19253B] border border-slate-200 dark:border-[#2B3950] rounded-lg hover:bg-slate-50 dark:hover:bg-[#22324E] transition-colors font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Diagnostic'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-[#F1F5F9] rounded-lg hover:bg-slate-100 dark:hover:bg-[#22324E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Notice Body per INTEGRATION.md Rule 5:
            "PlaywrightTraceModal: remove or disable until the backend supports them" */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <Info className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Diagnostic Details & Offline Trace Instructions</span>
            </div>
            <p className="leading-relaxed">
              Binary Playwright trace files (<code>trace.zip</code>) live on disk in the monitor repository under <code>test-results/</code>. They are not embedded in static dashboard JSON reports.
            </p>
            <div className="p-2.5 rounded-lg bg-slate-900 text-slate-200 font-mono text-[11px] space-y-1">
              <div className="text-slate-400"># To view trace visually in Playwright Trace Viewer:</div>
              <div className="text-emerald-400 select-all">
                npx playwright show-trace ../playwright-perf/test-results/
              </div>
            </div>
          </div>

          {/* Diagnostic Message */}
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Contract Issue Summary:
            </div>
            <div className="p-3 bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-lg font-mono text-rose-900 dark:text-rose-200 break-words">
              {error.message}
            </div>
          </div>

          {/* Locator / Step info */}
          {error.locator && (
            <div className="p-3 bg-slate-100 dark:bg-slate-800/60 rounded-lg font-mono text-xs flex items-center justify-between">
              <span className="text-slate-500">Target Element / Locator:</span>
              <span className="text-slate-900 dark:text-slate-100 font-bold">{error.locator}</span>
            </div>
          )}

          {/* Detailed Stack */}
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Diagnostic Context / Rule Information:
            </div>
            <div className="bg-slate-950 text-slate-300 p-4 rounded-xl font-mono text-xs overflow-x-auto border border-slate-800">
              <pre className="text-rose-400 whitespace-pre-wrap leading-relaxed">
                {error.stackTrace}
              </pre>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>Target browser: {error.browser}</span>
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

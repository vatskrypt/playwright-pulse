import React, { useState } from 'react';
import { X, Download, Copy, Check, FileJson } from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { EXPECTED_SCHEMA_VERSION, MonitorDataset } from '../types/monitor';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

interface ExportModalProps {
  products: ProductItem[];
  dataset?: MonitorDataset | null;
  isOpen: boolean;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  products,
  dataset,
  isOpen,
  onClose,
}) => {
  const containerRef = useModalFocusTrap({ isOpen, onClose });
  if (!isOpen) return null;

  const [copied, setCopied] = useState(false);

  // Export the loaded data with schemaVersion per INTEGRATION.md:
  // "ExportModal: export the loaded JSON; export what is displayed, with schemaVersion"
  const exportPayload = {
    schemaVersion: dataset?.index.schemaVersion ?? EXPECTED_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    batchId: dataset?.index.batchId || `export-${Date.now()}`,
    source: dataset ? 'playwright-perf-contract' : 'demo-mock-data',
    index: dataset?.index ?? {
      schemaVersion: EXPECTED_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      batchId: 'demo',
      pages: products.map((p) => ({
        id: p.id,
        name: p.name,
        url: p.url,
        requiresAuth: Boolean(p.requiresAuth),
      })),
      browsers: ['chromium', 'chromium-unthrottled', 'firefox', 'webkit'],
      runsPerPage: 5,
      notes: ['Exported from Playwright Pulse dashboard'],
    },
    pages: dataset?.pages ?? Object.fromEntries(
      products.map((p) => [
        p.id,
        p.monitorPage ?? {
          schemaVersion: EXPECTED_SCHEMA_VERSION,
          generatedAt: new Date().toISOString(),
          pageId: p.id,
          pageName: p.name,
          url: p.url,
          requiresAuth: Boolean(p.requiresAuth),
          browsers: {
            chromium: p.monitorReport,
          },
        },
      ])
    ),
    history: dataset?.history ?? Object.fromEntries(
      products.map((p) => [
        p.id,
        p.monitorHistory ?? {
          schemaVersion: EXPECTED_SCHEMA_VERSION,
          pageId: p.id,
          points: p.historicalRuns,
        },
      ])
    ),
  };

  const jsonString = JSON.stringify(exportPayload, null, 2);

  const handleCopy = () => {
    navigator.clipboard.writeText(jsonString);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vestmind-dashboard-export-v${exportPayload.schemaVersion}-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/70 backdrop-blur-xs"
    >
      <div
        ref={containerRef}
        className="bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50 dark:bg-[#19253B]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-slate-900 text-white dark:bg-[#2B3950] dark:text-[#F1F5F9]">
              <FileJson className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="export-modal-title" className="text-sm font-bold text-slate-900 dark:text-[#F1F5F9]">
                  Export Contract Telemetry Data
                </h3>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold">
                  schemaVersion {exportPayload.schemaVersion}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#A8B6CC]">
                Exports loaded JSON dataset (/data/index.json, /data/pages/, /data/history/)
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

        <div className="p-6 overflow-y-auto flex-1 bg-slate-950 text-slate-200 font-mono text-xs">
          <pre>{jsonString}</pre>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium rounded-lg hover:bg-slate-50 transition-colors font-mono"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied to Clipboard' : 'Copy JSON'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 text-white font-semibold rounded-lg hover:bg-emerald-700 transition-colors font-mono"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Contract (.json)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

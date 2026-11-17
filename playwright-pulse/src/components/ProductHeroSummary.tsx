import React, { useState } from 'react';
import {
  ExternalLink,
  Clock,
  Cpu,
  Play,
  Code2,
  Lock,
  Globe,
  Sliders,
  AlertTriangle,
  Info,
  CheckSquare,
  Compass,
  Square,
  HelpCircle,
  X,
} from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { MonitorBrowser } from '../types/monitor';
import { PAGE_BASELINE_ELEMENT_COUNTS } from '../data/adaptMonitorData';
import { BaselineElementsModal } from './BaselineElementsModal';

interface ProductHeroSummaryProps {
  product: ProductItem;
  onOpenRunnerForProduct: () => void;
  onOpenSpecsModal: () => void;
  availableBrowsers?: MonitorBrowser[];
  selectedBrowser?: MonitorBrowser;
  onSelectBrowser?: (browser: MonitorBrowser) => void;
  onRunPageTests?: () => void;
  onRunElements?: () => void;
  onDiscoverDom?: () => void;
  onViewDiscoveredDom?: () => void;
  onProbeCapabilities?: () => void;
  onAbortTest?: () => void;
  isTestRunning?: boolean;
  onElementsUpdated?: () => void;
}

const DEFAULT_BROWSERS: MonitorBrowser[] = [
  'chromium',
  'firefox',
  'webkit',
  'chromium-unthrottled',
];

export const ProductHeroSummary: React.FC<ProductHeroSummaryProps> = ({
  product,
  onOpenRunnerForProduct,
  onOpenSpecsModal,
  selectedBrowser = 'chromium',
  onRunPageTests,
  onRunElements,
  onDiscoverDom,
  onViewDiscoveredDom,
  onProbeCapabilities,
  onAbortTest,
  isTestRunning = false,
  onElementsUpdated,
}) => {
  const [activeInfoPopover, setActiveInfoPopover] = useState<
    'elements' | 'discover' | 'probe' | 'elementsCount' | null
  >(null);
  const [isBaselineModalOpen, setIsBaselineModalOpen] = useState(false);
  const { testSummary } = product;
  const browserReport = product.monitorReport;
  const elements = browserReport?.elements;

  const isSkipped = elements?.status === 'skipped';
  const skippedReason = elements?.skippedReason || elements?.reason;

  // Real element baseline counters per config/pages.json
  const baselineCount =
    (product.baselineElements && product.baselineElements.length > 0)
      ? product.baselineElements.length
      : (PAGE_BASELINE_ELEMENT_COUNTS[product.id] || testSummary.total || 1);
  const missingCount = elements?.missing?.length ?? 0;
  const elementsFailed =
    elements?.failed ?? (elements?.status === 'failed' ? Math.max(1, missingCount) : missingCount);
  const elementsSkipped = isSkipped ? baselineCount : 0;
  const elementsPassed =
    elements?.passed ?? (isSkipped ? 0 : Math.max(0, baselineCount - elementsFailed));
  const elementsTotal = elements?.total ?? (elementsPassed + elementsFailed + elementsSkipped);

  const throttlingInfo = browserReport?.throttling;
  const isThrottled = throttlingInfo?.applied;
  const browserVersion = browserReport?.browserVersion || 'unknown';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        {/* Left Column: Product Info & Target URL */}
        <div className="space-y-2 flex-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {product.name}
            </h1>
            <a
              href={product.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-mono text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              <span>{product.url}</span>
              <ExternalLink className="w-3 h-3" />
            </a>

            {product.requiresAuth ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <Lock className="w-3 h-3" />
                <span>Requires Auth</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <Globe className="w-3 h-3" />
                <span>Public · No Auth</span>
              </span>
            )}
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
            {product.tagline}
          </p>

          {/* Metadata Row */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 pt-1">
            <div className="flex items-center gap-1 font-mono">
              <Globe className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                {selectedBrowser}
              </span>
              <span>({browserVersion})</span>
            </div>
            <span aria-hidden="true">·</span>
            <div className="flex items-center gap-1 font-mono">
              <Sliders className="w-3.5 h-3.5 text-slate-400" />
              <span>
                {isThrottled
                  ? 'Throttled (CDP Profile)'
                  : throttlingInfo?.reason || 'Unthrottled'}
              </span>
            </div>
            <span aria-hidden="true">·</span>
            <div className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Last run:{' '}
                {browserReport?.lastRunAt
                  ? new Date(browserReport.lastRunAt).toLocaleString()
                  : testSummary.lastRunTimestamp || 'None'}
              </span>
            </div>
            <span aria-hidden="true">·</span>
            <div className="flex items-center gap-1 font-mono">
              <Cpu className="w-3.5 h-3.5 text-slate-400" />
              <span>1 worker · 1280x720</span>
            </div>
          </div>

          {/* Stage Quick-Action Pills (Element Check, Discover Dynamic DOM, Probe Capabilities) */}
          <div className="flex flex-wrap items-center gap-2 pt-1.5">
            {onRunElements && (
              <div
                className="relative inline-flex items-center"
                onMouseLeave={() => setActiveInfoPopover(null)}
              >
                <button
                  type="button"
                  disabled={isTestRunning}
                  onClick={onRunElements}
                  title={`PAGE=${product.id} npm run test:elements && npm run emit-dashboard`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-l-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors border-r border-slate-200 dark:border-slate-700"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-rose-500" />
                  <span>Run Element Check</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveInfoPopover((prev) => (prev === 'elements' ? null : 'elements'))
                  }
                  onMouseEnter={() => setActiveInfoPopover('elements')}
                  title="What does Run Element Check do?"
                  className="p-1 px-1.5 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-r-md transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>

                {activeInfoPopover === 'elements' && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 w-80 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl text-xs space-y-2 text-slate-700 dark:text-slate-300">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                      <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <CheckSquare className="w-3.5 h-3.5 text-rose-500" />
                        <span>Run Element Check (Phase 1)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveInfoPopover(null)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="leading-relaxed">
                      <strong>DOM Baseline Verification:</strong> Rapidly confirms that all{' '}
                      <strong>{baselineCount}</strong> baseline elements configured for this page (buttons, inputs, charts, navigation) are rendered and interactable.
                    </p>
                    <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <li>Uses parallel soft assertions (<code className="font-mono text-[10px]">expect.soft</code>) so missing optional elements won't crash the run.</li>
                      <li>Catches missing components, broken selectors, and DOM render errors.</li>
                      <li>Fast: runs in ~5–10 seconds.</li>
                    </ul>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      Confirms your page structure is intact before launching heavier performance or WCAG audits.
                    </p>
                  </div>
                )}
              </div>
            )}

            {onDiscoverDom && (
              <div
                className="relative inline-flex items-center"
                onMouseLeave={() => setActiveInfoPopover(null)}
              >
                <button
                  type="button"
                  disabled={isTestRunning}
                  onClick={onDiscoverDom}
                  title={`npm run discover -- --page ${product.id} --allow-prod`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-l-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors border-r border-slate-200 dark:border-slate-700"
                >
                  <Compass className="w-3.5 h-3.5 text-teal-500" />
                  <span>Discover Dynamic DOM</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveInfoPopover((prev) => (prev === 'discover' ? null : 'discover'))
                  }
                  onMouseEnter={() => setActiveInfoPopover('discover')}
                  title="What does Discover Dynamic DOM do?"
                  className="p-1 px-1.5 text-slate-500 hover:text-teal-600 dark:hover:text-teal-400 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-r-md transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>

                {activeInfoPopover === 'discover' && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 w-80 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl text-xs space-y-2 text-slate-700 dark:text-slate-300">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                      <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5 text-teal-500" />
                        <span>Discover Dynamic DOM</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveInfoPopover(null)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="leading-relaxed">
                      <strong>Dynamic Element Scanner:</strong> Runs a 15-second deep mutation scan on the live page to detect interactive UI components that render after JavaScript execution (modals, dropdowns, dropzones, flyouts).
                    </p>
                    <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <li>Generates resilient locator candidates (<code className="font-mono text-[10px]">data-testid</code>, ARIA roles, stable IDs).</li>
                      <li>Evaluates locator uniqueness to prevent flaky tests.</li>
                      <li>Saves candidates so you can review and promote them into your monitored baseline with 1 click.</li>
                    </ul>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      Click "View Discovered DOM" next to this button to inspect and approve candidates.
                    </p>
                  </div>
                )}
              </div>
            )}

            {onViewDiscoveredDom && (
              <button
                type="button"
                onClick={onViewDiscoveredDom}
                title="View list of elements discovered using discover dynamic dom"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 transition-colors"
              >
                <Compass className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>View Discovered DOM</span>
              </button>
            )}

            {onProbeCapabilities && (
              <div
                className="relative inline-flex items-center"
                onMouseLeave={() => setActiveInfoPopover(null)}
              >
                <button
                  type="button"
                  disabled={isTestRunning}
                  onClick={onProbeCapabilities}
                  title="npm run probe && npm run emit-dashboard"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-l-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors border-r border-slate-200 dark:border-slate-700"
                >
                  <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Probe Browser Capabilities</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveInfoPopover((prev) => (prev === 'probe' ? null : 'probe'))
                  }
                  onMouseEnter={() => setActiveInfoPopover('probe')}
                  title="What does Probe Browser Capabilities do?"
                  className="p-1 px-1.5 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-r-md transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>

                {activeInfoPopover === 'probe' && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 w-80 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl text-xs space-y-2 text-slate-700 dark:text-slate-300">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                      <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Probe Browser Capabilities</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveInfoPopover(null)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="leading-relaxed">
                      <strong>Browser Checkup (Phase 2):</strong> Boots Chromium, Firefox, and WebKit in the background to detect what speed meters each engine genuinely supports.
                    </p>
                    <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <li>Checks CDP throttling support (Chromium vs Firefox/WebKit).</li>
                      <li>Scans supported PerformanceObserver entries (LCP, CLS, longtask).</li>
                      <li>Validates network payload byte sizes and timing phases.</li>
                    </ul>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      Prevents tests from crashing and ensures the dashboard shows honest results.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Element Counters & Quick Actions */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:pl-6">
          {/* Element Baseline Counters */}
          <div
            onClick={() => setIsBaselineModalOpen(true)}
            title="Click to view all baseline elements from config/pages.json"
            className="grid grid-cols-4 gap-2.5 text-center bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100/80 dark:hover:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-500/50 dark:hover:border-teal-500/50 cursor-pointer transition-all shadow-xs group"
          >
            <div
              className="relative px-2 py-0.5"
              onMouseLeave={() => setActiveInfoPopover(null)}
            >
              <div className="flex items-center justify-center gap-1">
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors">
                  Elements
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveInfoPopover((prev) =>
                      prev === 'elementsCount' ? null : 'elementsCount'
                    );
                  }}
                  onMouseEnter={() => setActiveInfoPopover('elementsCount')}
                  title="What does Elements mean?"
                  className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  <HelpCircle className="w-3 h-3" />
                </button>
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors">
                {elements ? elementsTotal : testSummary.total}
              </div>

              {activeInfoPopover === 'elementsCount' && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 sm:right-auto sm:left-0 top-full mt-2 z-40 w-72 sm:w-80 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-xs space-y-2 text-slate-700 dark:text-slate-300 text-left"
                >
                  <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-rose-500" />
                      <span>Monitored Elements Baseline</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveInfoPopover(null)}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="leading-relaxed">
                    <strong>Configured Page Baseline ({baselineCount} total):</strong> Number of critical DOM elements actively monitored for <strong>{product.name}</strong> from <code className="font-mono text-[10px]">config/pages.json</code>.
                  </p>
                  <div className="grid grid-cols-3 gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 text-center font-mono">
                    <div>
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold uppercase">Passed</div>
                      <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{elements ? elementsPassed : testSummary.passed}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold uppercase">Failed</div>
                      <div className="text-sm font-bold text-rose-600 dark:text-rose-400">{elements ? elementsFailed : testSummary.failed}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold uppercase">Skipped</div>
                      <div className="text-sm font-bold text-amber-600 dark:text-amber-400">{elements ? elementsSkipped : testSummary.skipped}</div>
                    </div>
                  </div>
                  <p className="text-[11px] text-teal-600 dark:text-teal-400 font-medium">
                    Click anywhere on this card to open the complete baseline element selector list.
                  </p>
                </div>
              )}
            </div>
            <div className="px-2 py-0.5">
              <div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 uppercase">
                Passed
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {elements ? elementsPassed : testSummary.passed}
              </div>
            </div>
            <div className="px-2 py-0.5">
              <div className="text-[11px] font-mono text-rose-600 dark:text-rose-400 uppercase">
                Failed
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {elements ? elementsFailed : testSummary.failed}
              </div>
            </div>
            <div className="px-2 py-0.5">
              <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase">
                Skipped
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {elements ? elementsSkipped : testSummary.skipped}
              </div>
            </div>
          </div>

          {/* Quick Actions (Run Page Tests / Spec modal / Abort) */}
          <div className="flex sm:flex-col gap-2 shrink-0 w-full sm:w-auto">
            {isTestRunning && onAbortTest ? (
              <button
                type="button"
                onClick={onAbortTest}
                title="Abort running tests immediately (Ctrl+C)"
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors whitespace-nowrap animate-pulse"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Abort Run (Ctrl+C)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isTestRunning}
                onClick={onRunPageTests || onOpenRunnerForProduct}
                className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  isTestRunning
                    ? 'bg-amber-600 text-white animate-pulse'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                }`}
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{isTestRunning ? 'Running Tests…' : 'Run Page Tests'}</span>
                {!isTestRunning && <kbd className="rounded border border-white/40 px-1 font-mono text-[9px]">R</kbd>}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSpecsModal}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Baseline Specs</span>
            </button>
          </div>
        </div>
      </div>

      {/* Skipped Page Banner per INTEGRATION.md rule 2: "show the reason, not a failure" */}
      {isSkipped && (
        <div
          role="note"
          className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="font-semibold font-mono">Page Skipped:</span>
            <p>{skippedReason || 'No skipped reason provided.'}</p>
          </div>
        </div>
      )}

      {/* Elements Failed Notice */}
      {!isSkipped && elements?.status === 'failed' && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200"
        >
          <Info className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="font-semibold font-mono">
              Baseline Elements Missing ({elements.missing.length}):
            </span>
            <p className="font-mono text-[11px]">
              {elements.missing.join(', ')}
            </p>
          </div>
        </div>
      )}
      {/* Baseline Elements Modal */}
      <BaselineElementsModal
        isOpen={isBaselineModalOpen}
        onClose={() => setIsBaselineModalOpen(false)}
        product={product}
        onOpenDiscovery={onViewDiscoveredDom}
        onElementsUpdated={onElementsUpdated}
      />
    </div>
  );
};

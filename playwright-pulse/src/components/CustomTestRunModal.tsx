import React, { useState } from 'react';
import {
  X,
  Play,
  Cpu,
  CheckSquare,
  Activity,
  Eye,
  BarChart2,
  CheckCircle2,
  HelpCircle,
  ShieldCheck,
  Sparkles,
  Minus,
  Plus,
} from 'lucide-react';
import type { CustomRunStages } from '../data/testRunnerClient';

const BROWSER_TARGETS = [
  { value: 'all', label: 'All Browsers (Config Default)' },
  { value: 'chromium', label: 'chromium (Throttled CDP)' },
  { value: 'chromium-unthrottled', label: 'chromium-unthrottled (Direct)' },
  { value: 'firefox', label: 'firefox (Gecko)' },
  { value: 'webkit', label: 'webkit (Safari WebKit)' },
];

interface CustomTestRunModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRunCustom: (stages: CustomRunStages) => void;
  isRunning: boolean;
  pageLabel: string;
  // Execution parameters
  targetPage: string;
  onTargetPageChange: (page: string) => void;
  availablePages: { id: string; name: string }[];
  targetBrowser: string;
  onTargetBrowserChange: (browser: string) => void;
  targetMode: 'public' | 'auth' | 'both';
  onTargetModeChange: (mode: 'public' | 'auth' | 'both') => void;
  runsCount: number;
  runsDraft: string;
  runsValidationMsg: string | null;
  onRunsInput: (val: string) => void;
  onCommitRunsInput: () => void;
  onStepRuns: (delta: number) => void;
  warmCache: boolean;
  onWarmCacheToggle: () => void;
  headedMode: boolean;
  onHeadedToggle: () => void;
}

interface StageOptionInfo {
  id: keyof CustomRunStages;
  stageNum: 1 | 2 | 3;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  iconColor: string;
  mandatory?: boolean;
  description: string;
  details: string[];
}

const STAGE_OPTIONS: StageOptionInfo[] = [
  // Stage 1
  {
    id: 'probe',
    stageNum: 1,
    title: 'Probe Browser Capabilities',
    subtitle: 'Feature-detect browser APIs, observers, and CDP throttling support',
    icon: <Cpu className="w-4 h-4" />,
    iconColor: 'text-indigo-400',
    description:
      'Boots Chromium, Firefox, and WebKit to detect genuinely supported PerformanceObserver types, CSS features, CDP throttling limits, and media capabilities.',
    details: [
      'Validates CDP network and CPU throttling emulation support',
      'Detects supported PerformanceObserver entry types (layout-shift, largest-contentful-paint, etc.)',
      'Provides fallback strategies if certain browser APIs are absent',
    ],
  },
  {
    id: 'elements',
    stageNum: 1,
    title: 'DOM Baseline Element Check',
    subtitle: 'Verify visibility and presence of all configured UI element contracts',
    icon: <CheckSquare className="w-4 h-4" />,
    iconColor: 'text-rose-400',
    description:
      'Scans the page against the selectors defined in config/pages.json. Verifies that mandatory elements exist and are interactable.',
    details: [
      'Executes parallel soft assertions (expect.soft) across required contracts',
      'Reports missing required elements as Failed and missing optional elements as Skipped',
      'Captures error snapshots with highlighted element locations upon failure',
    ],
  },
  {
    id: 'performance',
    stageNum: 1,
    title: 'Performance Benchmark (Web Vitals)',
    subtitle: 'Core Web Vitals (LCP, INP, CLS) and navigation waterfall timing',
    icon: <Activity className="w-4 h-4" />,
    iconColor: 'text-blue-400',
    description:
      'Runs cold-cache and warm-cache navigation cycles across browsers. Measures Core Web Vitals, scripted INP interaction latencies, asset payloads, and CPU times.',
    details: [
      'Measures LCP (Largest Contentful Paint), INP (Interaction to Next Paint), and CLS',
      'Records TTFB, FCP, DOM Content Loaded, and full page load waterfalls',
      'Profiles script execution, long tasks, and JS heap memory allocations',
    ],
  },
  {
    id: 'accessibility',
    stageNum: 1,
    title: 'Accessibility Audit (WCAG 2.1)',
    subtitle: 'Automated axe-core compliance scans for A and AA rules',
    icon: <Eye className="w-4 h-4" />,
    iconColor: 'text-purple-400',
    description:
      'Runs non-invasive automated accessibility checks on clean page loads using axe-core without injecting artifacts into performance profiles.',
    details: [
      'Checks color contrast, missing alt attributes, unlabelled buttons, and ARIA landmarks',
      'Categorizes violations by Critical, Serious, Moderate, and Minor severity',
      'Pinpoints offending DOM node selectors and exact failure remediation tips',
    ],
  },
  // Stage 2
  {
    id: 'analyze',
    stageNum: 2,
    title: 'Statistical Analysis & Aggregation',
    subtitle: 'Compute p50/p75/p95 percentiles, health scores, and trend baselines',
    icon: <BarChart2 className="w-4 h-4" />,
    iconColor: 'text-amber-400',
    description:
      'Processes raw run results from Stage 1. Calculates statistical distributions, scores, performance bottlenecks, and appends historical trend markers.',
    details: [
      'Computes statistical percentiles (median p50, 75th percentile, 95th percentile)',
      'Generates attribution insights for render-blocking scripts and LCP candidates',
      'Produces consolidated aggregated reports and updates history files',
    ],
  },
  // Stage 3
  {
    id: 'pipeline',
    stageNum: 3,
    title: 'Dashboard Validation & Synchronization',
    subtitle: 'Verify test suite integrity and atomically sync live dashboard JSON',
    icon: <ShieldCheck className="w-4 h-4" />,
    iconColor: 'text-emerald-400',
    mandatory: true,
    description:
      'Validates that all executed test manifests are structurally consistent and uncorrupted, then atomically syncs data into the Pulse dashboard.',
    details: [
      'Guarantees zero corrupted or partial data files reach the dashboard',
      'Atomically updates public/data/index.json and public/data/pages/*.json',
      'Mandatory step to guarantee tests finished successfully before refreshing UI',
    ],
  },
];

export const CustomTestRunModal: React.FC<CustomTestRunModalProps> = ({
  isOpen,
  onClose,
  onRunCustom,
  isRunning,
  pageLabel,
  targetPage,
  onTargetPageChange,
  availablePages,
  targetBrowser,
  onTargetBrowserChange,
  targetMode,
  onTargetModeChange,
  runsCount,
  runsDraft,
  runsValidationMsg,
  onRunsInput,
  onCommitRunsInput,
  onStepRuns,
  warmCache,
  onWarmCacheToggle,
  headedMode,
  onHeadedToggle,
}) => {
  const [stages, setStages] = useState<CustomRunStages>({
    probe: true,
    elements: true,
    performance: true,
    accessibility: true,
    analyze: true,
    pipeline: true,
  });

  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  if (!isOpen) return null;

  const toggleStage = (key: keyof CustomRunStages) => {
    if (key === 'pipeline') return; // Mandatory
    setStages((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSelectAllStage1 = (enable: boolean) => {
    setStages((prev) => ({
      ...prev,
      probe: enable,
      elements: enable,
      performance: enable,
      accessibility: enable,
    }));
  };

  const stage1SelectedCount = [
    stages.probe,
    stages.elements,
    stages.performance,
    stages.accessibility,
  ].filter(Boolean).length;

  const hasAnyExecution = stage1SelectedCount > 0 || stages.analyze;

  const handleStart = () => {
    if (!hasAnyExecution || isRunning) return;
    onRunCustom({
      ...stages,
      pipeline: true, // Always mandatory
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-run-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRunning) onClose();
      }}
    >
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/70 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 id="custom-run-title" className="text-base font-bold text-white flex items-center gap-2">
                Configure Custom Test Run
              </h2>
              <p className="text-xs text-slate-400">
                Target: <span className="font-semibold text-emerald-400">{pageLabel}</span> · Configure execution parameters &amp; pipeline stages
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isRunning}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            aria-label="Close custom test run modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Execution Parameters Bar (2 rows, 3 columns - clean & spacious) */}
        <div className="px-6 py-3.5 bg-slate-950/90 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 items-end text-xs shrink-0">
          {/* Row 1, Col 1: Target Page */}
          <div className="flex flex-col gap-1 min-w-0">
            <label
              htmlFor="custom-page-select"
              className="flex items-center justify-between text-[11px] font-semibold text-slate-300"
            >
              <span>Target Page</span>
              <span className="text-[10px] font-mono text-slate-400">PAGE=</span>
            </label>
            <select
              id="custom-page-select"
              disabled={isRunning}
              value={targetPage}
              onChange={(e) => onTargetPageChange(e.target.value)}
              className="w-full cursor-pointer px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 truncate"
            >
              <option value="all">All {availablePages.length} Pages</option>
              {availablePages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          </div>

          {/* Row 1, Col 2: Browser Engine */}
          <div className="flex flex-col gap-1 min-w-0">
            <label
              htmlFor="custom-browser-select"
              className="flex items-center justify-between text-[11px] font-semibold text-slate-300"
            >
              <span>Browser Engine</span>
              <span className="text-[10px] font-mono text-slate-400">--project</span>
            </label>
            <select
              id="custom-browser-select"
              disabled={isRunning}
              value={targetBrowser}
              onChange={(e) => onTargetBrowserChange(e.target.value)}
              className="w-full cursor-pointer px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 truncate"
            >
              {BROWSER_TARGETS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          {/* Row 1, Col 3: Auth Session */}
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
              <span>Auth Session</span>
              <span className="text-[10px] font-mono text-slate-400">
                MODE={targetMode}
              </span>
            </div>
            <div
              role="group"
              aria-label="Auth Session Mode"
              className="inline-flex h-[32px] w-full rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs shadow-xs"
            >
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onTargetModeChange('public')}
                className={`flex-1 rounded-md px-2 py-0.5 font-medium transition-all ${
                  targetMode === 'public'
                    ? 'bg-slate-100 text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Public
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onTargetModeChange('auth')}
                className={`flex-1 rounded-md px-2 py-0.5 font-medium transition-all ${
                  targetMode === 'auth'
                    ? 'bg-amber-500 text-slate-950 shadow-xs font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Auth
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onTargetModeChange('both')}
                className={`flex-1 rounded-md px-2 py-0.5 font-medium transition-all ${
                  targetMode === 'both'
                    ? 'bg-emerald-500 text-slate-950 shadow-xs font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Both
              </button>
            </div>
          </div>

          {/* Row 2, Col 1: Samples */}
          <div className="flex flex-col gap-1 min-w-0">
            <label
              htmlFor="custom-runs-input"
              className="flex items-center justify-between text-[11px] font-semibold text-slate-300"
            >
              <span>Samples</span>
              <span
                className={`text-[10px] font-mono ${
                  runsValidationMsg ? 'text-rose-400 font-semibold' : 'text-slate-400'
                }`}
              >
                {runsValidationMsg || 'RUNS=1–10'}
              </span>
            </label>
            <div
              className={`flex items-center h-[32px] rounded-lg bg-slate-900 border overflow-hidden ${
                runsValidationMsg ? 'border-rose-500' : 'border-slate-700'
              }`}
            >
              <button
                type="button"
                disabled={isRunning || runsCount <= 1}
                onClick={() => onStepRuns(-1)}
                aria-label="Decrease runs"
                className="px-2.5 py-1 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition-colors h-full flex items-center justify-center"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                id="custom-runs-input"
                type="number"
                min={1}
                max={10}
                disabled={isRunning}
                value={runsDraft}
                onChange={(e) => onRunsInput(e.target.value)}
                onBlur={onCommitRunsInput}
                className="w-full text-center bg-transparent text-slate-100 font-mono text-xs py-1 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button
                type="button"
                disabled={isRunning || runsCount >= 10}
                onClick={() => onStepRuns(1)}
                aria-label="Increase runs"
                className="px-2.5 py-1 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition-colors h-full flex items-center justify-center"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Row 2, Col 2: Warm Cache */}
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
              <span>Warm Cache</span>
              <span className="text-[10px] font-mono text-slate-400">
                WARM_CACHE={warmCache ? '1' : '0'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={warmCache}
              disabled={isRunning}
              onClick={onWarmCacheToggle}
              className={`flex items-center justify-between h-[32px] px-3 rounded-lg border text-xs transition-colors ${
                warmCache
                  ? 'bg-amber-950/50 border-amber-700 text-amber-100 font-semibold'
                  : 'bg-slate-900 border-slate-700 text-slate-300 font-medium'
              }`}
            >
              <span>{warmCache ? 'Warm On' : 'Cold Baseline'}</span>
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  warmCache ? 'bg-amber-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                    warmCache ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>

          {/* Row 2, Col 3: Headed Window */}
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
              <span>Headed Window</span>
              <span className="text-[10px] font-mono text-slate-400">
                {headedMode ? '--headed' : 'headless'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={headedMode}
              disabled={isRunning}
              onClick={onHeadedToggle}
              className={`flex items-center justify-between h-[32px] px-3 rounded-lg border text-xs transition-colors ${
                headedMode
                  ? 'bg-indigo-950/50 border-indigo-700 text-indigo-100 font-semibold'
                  : 'bg-slate-900 border-slate-700 text-slate-300 font-medium'
              }`}
            >
              <span>{headedMode ? 'Headed' : 'Headless'}</span>
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  headedMode ? 'bg-indigo-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                    headedMode ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>

        {/* Content body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Stage 1 Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-400 text-xs font-mono font-bold">
                  1
                </span>
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
                  Stage 1: Collection &amp; Execution
                </h3>
                <span className="text-[11px] text-slate-400">({stage1SelectedCount}/4 selected)</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleSelectAllStage1(true)}
                  className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold"
                >
                  Select All
                </button>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={() => handleSelectAllStage1(false)}
                  className="text-xs text-slate-400 hover:text-slate-300"
                >
                  Deselect All
                </button>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {STAGE_OPTIONS.filter((s) => s.stageNum === 1).map((opt) => {
                const isChecked = Boolean(stages[opt.id]);
                return (
                  <div
                    key={opt.id}
                    className={`relative flex flex-col justify-between p-3.5 rounded-xl border transition-all ${
                      isChecked
                        ? 'border-indigo-500/50 bg-indigo-950/20 shadow-xs'
                        : 'border-slate-800 bg-slate-950/40 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleStage(opt.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-indigo-500 focus:ring-indigo-500 focus:ring-offset-slate-900"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`${opt.iconColor} shrink-0`}>{opt.icon}</span>
                          <span className="text-xs font-semibold text-white leading-tight">
                            {opt.title}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400 leading-normal line-clamp-2">
                          {opt.subtitle}
                        </p>
                      </div>
                    </label>

                    {/* Pop-up info button */}
                    <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between">
                      <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider">
                        {isChecked ? 'Enabled' : 'Disabled'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTooltip(activeTooltip === opt.id ? null : opt.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 transition-colors"
                        title="View details and purpose"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>What is this?</span>
                      </button>
                    </div>

                    {/* Floating Info Pop-up */}
                    {activeTooltip === opt.id && (
                      <div className="absolute inset-x-2 top-2 z-20 rounded-xl border border-indigo-500/60 bg-slate-950 p-3.5 shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95">
                        <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
                          <span className="text-xs font-bold text-white flex items-center gap-1.5">
                            <span className={opt.iconColor}>{opt.icon}</span>
                            {opt.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTooltip(null)}
                            className="text-slate-400 hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                          {opt.description}
                        </p>
                        <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
                          {opt.details.map((d, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="text-indigo-400 shrink-0 font-bold">•</span>
                              <span>{d}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Stage 2 Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-500/20 text-amber-400 text-xs font-mono font-bold">
                  2
                </span>
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
                  Stage 2: Statistical Analysis &amp; Aggregation
                </h3>
              </div>
            </div>

            {(() => {
              const opt = STAGE_OPTIONS.find((s) => s.id === 'analyze')!;
              const isChecked = Boolean(stages.analyze);
              return (
                <div
                  className={`relative flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                    isChecked
                      ? 'border-amber-500/50 bg-amber-950/20 shadow-xs'
                      : 'border-slate-800 bg-slate-950/40 opacity-70 hover:opacity-100'
                  }`}
                >
                  <label className="flex items-start gap-3 cursor-pointer select-none min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleStage('analyze')}
                      className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-amber-500 focus:ring-offset-slate-900"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`${opt.iconColor} shrink-0`}>{opt.icon}</span>
                        <span className="text-xs font-semibold text-white">{opt.title}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400 leading-normal">
                        {opt.subtitle}
                      </p>
                    </div>
                  </label>

                  <div className="ml-3 shrink-0 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTooltip(activeTooltip === 'analyze' ? null : 'analyze')}
                      className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 transition-colors"
                      title="View details and purpose"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Details</span>
                    </button>
                  </div>

                  {/* Floating Info Pop-up */}
                  {activeTooltip === 'analyze' && (
                    <div className="absolute inset-x-2 top-2 z-20 rounded-xl border border-amber-500/60 bg-slate-950 p-3.5 shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span className={opt.iconColor}>{opt.icon}</span>
                          {opt.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveTooltip(null)}
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                        {opt.description}
                      </p>
                      <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
                        {opt.details.map((d, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-amber-400 shrink-0 font-bold">•</span>
                            <span>{d}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Stage 3 Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-mono font-bold">
                  3
                </span>
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
                  Stage 3: Dashboard Synchronization &amp; Validation
                </h3>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40">
                  Mandatory
                </span>
              </div>
            </div>

            {(() => {
              const opt = STAGE_OPTIONS.find((s) => s.id === 'pipeline')!;
              return (
                <div className="relative flex items-center justify-between p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-950/20 shadow-xs">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`${opt.iconColor} shrink-0`}>{opt.icon}</span>
                        <span className="text-xs font-semibold text-white">{opt.title}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400 leading-normal">
                        {opt.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="ml-3 shrink-0 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTooltip(activeTooltip === 'pipeline' ? null : 'pipeline')}
                      className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300 transition-colors"
                      title="View details and purpose"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Details</span>
                    </button>
                  </div>

                  {/* Floating Info Pop-up */}
                  {activeTooltip === 'pipeline' && (
                    <div className="absolute inset-x-2 top-2 z-20 rounded-xl border border-emerald-500/60 bg-slate-950 p-3.5 shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span className={opt.iconColor}>{opt.icon}</span>
                          {opt.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveTooltip(null)}
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                        {opt.description}
                      </p>
                      <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
                        {opt.details.map((d, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-emerald-400 shrink-0 font-bold">•</span>
                            <span>{d}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isRunning}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleStart}
            disabled={!hasAnyExecution || isRunning}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 transition-colors"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Start Custom Test Run</span>
          </button>
        </div>
      </div>
    </div>
  );
};

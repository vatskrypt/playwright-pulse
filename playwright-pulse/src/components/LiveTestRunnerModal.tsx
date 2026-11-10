import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Play,
  RefreshCw,
  CheckCircle2,
  Cpu,
  Eye,
  CheckSquare,
  Compass,
  Database,
  Trash2,
  KeyRound,
  FileText,
  Flame,
  Monitor,
  SlidersHorizontal,
  Square,
  AlertOctagon,
  HelpCircle,
  Terminal,
  Copy,
  Check,
  Code2,
} from 'lucide-react';
import {
  TestRunRequest,
  TestRunStatus,
  TestRunnerActionType,
} from '../data/testRunnerClient';
import { SaveAuthGuideModal } from './SaveAuthGuideModal';

interface LiveTestRunnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: TestRunStatus | null;
  onRunTest: (req: TestRunRequest) => void;
  onAbort?: () => void;
  currentPageId: string;
  currentPageName?: string;
  selectedBrowser: string;
  availablePages?: { id: string; name: string }[];
  defaultRuns?: number;
  defaultWarmCache?: boolean;
  defaultHeaded?: boolean;
  onChangeRuns?: (runs: number) => void;
  onChangeWarmCache?: (warm: boolean) => void;
  onChangeHeaded?: (headed: boolean) => void;
  isStaticHost?: boolean;
}

const DEFAULT_PAGES = [
  { id: 'vest-call', name: 'VestCall' },
  { id: 'vest-folio', name: 'VestFolio' },
  { id: 'vest-fire', name: 'VestFire' },
  { id: 'vest-studio', name: 'VestStudio' },
  { id: 'vest-monitor', name: 'VestMonitor' },
  { id: 'vest-home', name: 'VestMind Home' },
];

const BROWSER_TARGETS = [
  { value: 'all', label: 'All Browsers (Config Default)' },
  { value: 'chromium', label: 'chromium (Throttled CDP)' },
  { value: 'chromium-unthrottled', label: 'chromium-unthrottled' },
  { value: 'firefox', label: 'firefox' },
  { value: 'webkit', label: 'webkit' },
];

const PROJECT_DIR = 'C:\\files\\apps\\vestmind-testing-dash\\playwright-perf';

/**
 * Builds copyable terminal commands with explicit "cd" into the test suite project directory.
 * Formats commands for either Windows PowerShell or POSIX Bash / CMD.
 */
function buildTerminalCommand(
  action: TestRunnerActionType,
  options: {
    pageId: string;
    browser: string;
    runs: number;
    warmCache: boolean;
    headed: boolean;
    shell: 'powershell' | 'bash';
    projectDir?: string;
  }
): string {
  const dir = options.projectDir || PROJECT_DIR;
  const page = options.pageId;
  const browser = options.browser;
  const runs = options.runs;
  const warm = options.warmCache;
  const headed = options.headed;
  const isPw = options.shell === 'powershell';

  const pwExtra: string[] = [];
  if (browser && browser !== 'all') pwExtra.push(`--project=${browser}`);
  if (headed) pwExtra.push('--headed');
  const pwFlags = pwExtra.length > 0 ? ` -- ${pwExtra.join(' ')}` : '';

  if (isPw) {
    const cdCmd = `cd "${dir}"`;
    switch (action) {
      case 'all':
        return `${cdCmd}; npm run all; npm run emit-dashboard`;
      case 'vitals': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`$env:PAGE="${page}"`);
        envs.push(`$env:RUNS="${runs}"`);
        if (warm) envs.push(`$env:WARM_CACHE="1"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run test:perf${pwFlags}; npm run emit-dashboard`;
      }
      case 'accessibility': {
        const envStr = page && page !== 'all' ? `$env:PAGE="${page}"; ` : '';
        return `${cdCmd}; ${envStr}npm run test:a11y${pwFlags}; npm run emit-dashboard`;
      }
      case 'elements': {
        const envStr = page && page !== 'all' ? `$env:PAGE="${page}"; ` : '';
        return `${cdCmd}; ${envStr}npm run test:elements${pwFlags}; npm run emit-dashboard`;
      }
      case 'probe':
        return `${cdCmd}; npm run probe${pwFlags}; npm run emit-dashboard`;
      case 'page': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`$env:PAGE="${page}"`);
        envs.push(`$env:RUNS="${runs}"`);
        if (warm) envs.push(`$env:WARM_CACHE="1"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run test:elements${pwFlags}; npm run test:perf${pwFlags}; npm run test:a11y${pwFlags}; npm run emit-dashboard`;
      }
      case 'discover': {
        const p = page === 'all' ? 'vest-call' : page;
        return `${cdCmd}; npm run discover -- --page ${p} --allow-prod${headed ? ' --headed' : ''}`;
      }
      case 'discover-fast': {
        const p = page === 'all' ? 'vest-call' : page;
        return `${cdCmd}; npm run discover -- --page ${p} --no-monitor --allow-prod${headed ? ' --headed' : ''}`;
      }
      case 'auth-build':
        return `${cdCmd}; npm run auth:build`;
      case 'auth-save':
        return `${cdCmd}; npm run auth:save`;
      case 'report':
        return `${cdCmd}; npm run report; npm run emit-dashboard`;
      case 'clean-results':
        return `${cdCmd}; npm run clean:results; npm run emit-dashboard:sample`;
      case 'clean':
        return `${cdCmd}; npm run clean`;
      case 'emit-sample':
        return `${cdCmd}; npm run emit-dashboard:sample`;
      case 'emit-dashboard':
      default:
        return `${cdCmd}; npm run emit-dashboard`;
    }
  } else {
    // POSIX Bash / CMD style
    const cdCmd = `cd "${dir}"`;
    switch (action) {
      case 'all':
        return `${cdCmd} && npm run all && npm run emit-dashboard`;
      case 'vitals': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`PAGE=${page}`);
        envs.push(`RUNS=${runs}`);
        if (warm) envs.push(`WARM_CACHE=1`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run test:perf${pwFlags} && npm run emit-dashboard`;
      }
      case 'accessibility': {
        const envStr = page && page !== 'all' ? `PAGE=${page} ` : '';
        return `${cdCmd} && ${envStr}npm run test:a11y${pwFlags} && npm run emit-dashboard`;
      }
      case 'elements': {
        const envStr = page && page !== 'all' ? `PAGE=${page} ` : '';
        return `${cdCmd} && ${envStr}npm run test:elements${pwFlags} && npm run emit-dashboard`;
      }
      case 'probe':
        return `${cdCmd} && npm run probe${pwFlags} && npm run emit-dashboard`;
      case 'page': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`PAGE=${page}`);
        envs.push(`RUNS=${runs}`);
        if (warm) envs.push(`WARM_CACHE=1`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run test:elements${pwFlags} && npm run test:perf${pwFlags} && npm run test:a11y${pwFlags} && npm run emit-dashboard`;
      }
      case 'discover': {
        const p = page === 'all' ? 'vest-call' : page;
        return `${cdCmd} && npm run discover -- --page ${p} --allow-prod${headed ? ' --headed' : ''}`;
      }
      case 'discover-fast': {
        const p = page === 'all' ? 'vest-call' : page;
        return `${cdCmd} && npm run discover -- --page ${p} --no-monitor --allow-prod${headed ? ' --headed' : ''}`;
      }
      case 'auth-build':
        return `${cdCmd} && npm run auth:build`;
      case 'auth-save':
        return `${cdCmd} && npm run auth:save`;
      case 'report':
        return `${cdCmd} && npm run report && npm run emit-dashboard`;
      case 'clean-results':
        return `${cdCmd} && npm run clean:results && npm run emit-dashboard:sample`;
      case 'clean':
        return `${cdCmd} && npm run clean`;
      case 'emit-sample':
        return `${cdCmd} && npm run emit-dashboard:sample`;
      case 'emit-dashboard':
      default:
        return `${cdCmd} && npm run emit-dashboard`;
    }
  }
}

/**
 * Reusable Hoverable Help Tooltip Component
 * Displays rich explanatory text immediately on hover without clicking or layout shift.
 */
interface HoverHelpTooltipProps {
  title: string;
  description: string;
  points?: string[];
  iconColor?: string;
}

const HoverHelpTooltip: React.FC<HoverHelpTooltipProps> = ({
  title,
  description,
  points,
  iconColor = 'text-sky-500',
}) => {
  return (
    <div className="relative group">
      <div
        className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-help"
        aria-label={title}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </div>
      <div className="absolute right-0 top-full mt-1.5 z-50 w-72 sm:w-80 p-3.5 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl text-xs text-slate-300 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150 space-y-1.5 backdrop-blur-md">
        <div className="font-bold text-slate-100 flex items-center gap-1.5 pb-1 border-b border-slate-800">
          <HelpCircle className={`w-3.5 h-3.5 ${iconColor}`} />
          <span>{title}</span>
        </div>
        <p className="leading-relaxed text-[11px] text-slate-300">
          {description}
        </p>
        {points && points.length > 0 && (
          <ul className="list-disc list-inside space-y-0.5 text-[10px] text-slate-400">
            {points.map((pt, i) => (
              <li key={i}>{pt}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export const LiveTestRunnerModal: React.FC<LiveTestRunnerModalProps> = ({
  isOpen,
  onClose,
  status,
  onRunTest,
  onAbort,
  currentPageId,
  currentPageName = 'Current Page',
  selectedBrowser,
  availablePages = DEFAULT_PAGES,
  defaultRuns = 5,
  defaultWarmCache = false,
  defaultHeaded = false,
  onChangeRuns,
  onChangeWarmCache,
  onChangeHeaded,
  isStaticHost = false,
}) => {
  const logsEndRef = useRef<HTMLDivElement | null>(null);

  const [targetPage, setTargetPage] = useState<string>(currentPageId);
  const [targetBrowser, setTargetBrowser] = useState<string>(selectedBrowser || 'chromium');
  const [runsCount, setRunsCount] = useState<number>(defaultRuns);
  const [warmCache, setWarmCache] = useState<boolean>(defaultWarmCache);
  const [headedMode, setHeadedMode] = useState<boolean>(defaultHeaded);
  const [isAuthGuideOpen, setIsAuthGuideOpen] = useState<boolean>(false);

  // Shell dialect for copied commands (default to PowerShell on Windows)
  const [shellType, setShellType] = useState<'powershell' | 'bash'>('powershell');
  // Tracks previewed action command in the terminal banner
  const [previewAction, setPreviewAction] = useState<TestRunnerActionType>('vitals');
  // Copy state for main terminal header button
  const [copiedTerminalCmd, setCopiedTerminalCmd] = useState<boolean>(false);
  // Copy state for individual action buttons (stores action key)
  const [copiedActionKey, setCopiedActionKey] = useState<string | null>(null);

  const isRunning = Boolean(status?.isRunning);
  const logs = status?.logs || [];

  // Sync defaults when modal opens or selected product/browser changes
  useEffect(() => {
    setTargetPage(currentPageId);
  }, [currentPageId]);

  useEffect(() => {
    setTargetBrowser(selectedBrowser || 'chromium');
  }, [selectedBrowser]);

  useEffect(() => {
    setRunsCount(defaultRuns);
  }, [defaultRuns]);

  useEffect(() => {
    setWarmCache(defaultWarmCache);
  }, [defaultWarmCache]);

  useEffect(() => {
    setHeadedMode(defaultHeaded);
  }, [defaultHeaded]);

  // Keep preview action in sync with active runner action if executing
  useEffect(() => {
    if (status?.type) {
      setPreviewAction(status.type);
    }
  }, [status?.type]);

  useEffect(() => {
    if (isOpen) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, status?.logs]);

  // Keyboard shortcut: Ctrl+C (when no text selected) to abort running tests
  useEffect(() => {
    if (!isOpen || !isRunning) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        const selection = window.getSelection()?.toString();
        if (!selection) {
          e.preventDefault();
          onAbort?.();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isRunning, onAbort]);

  if (!isOpen) return null;

  const handleRunsChange = (val: number) => {
    const clamped = Math.max(1, Math.min(10, val || 1));
    setRunsCount(clamped);
    onChangeRuns?.(clamped);
  };

  const handleWarmCacheToggle = () => {
    const next = !warmCache;
    setWarmCache(next);
    onChangeWarmCache?.(next);
  };

  const triggerAction = (type: TestRunnerActionType, overridePage?: string) => {
    setPreviewAction(type);
    onRunTest({
      type,
      pageId: overridePage !== undefined ? overridePage : targetPage,
      browser: targetBrowser,
      runs: runsCount,
      warmCache,
      headed: headedMode,
    });
  };

  const copyTextToClipboard = async (text: string, actionKey?: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }

      if (actionKey) {
        setCopiedActionKey(actionKey);
        setTimeout(() => setCopiedActionKey(null), 2000);
      } else {
        setCopiedTerminalCmd(true);
        setTimeout(() => setCopiedTerminalCmd(false), 2000);
      }
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
    }
  };

  const getCmdForAction = (action: TestRunnerActionType, overridePage?: string) => {
    return buildTerminalCommand(action, {
      pageId: overridePage !== undefined ? overridePage : targetPage,
      browser: targetBrowser,
      runs: runsCount,
      warmCache,
      headed: headedMode,
      shell: shellType,
      projectDir: PROJECT_DIR,
    });
  };

  const resolvedPageObj = availablePages.find((p) => p.id === targetPage);
  const resolvedPageLabel =
    targetPage === 'all'
      ? `All ${availablePages.length} Pages`
      : resolvedPageObj?.name || currentPageName || targetPage;

  // Currently displayed command in the terminal banner
  const activeTerminalCommand = getCmdForAction(
    status?.type || previewAction,
    status?.pageId
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-[96vw] xl:max-w-7xl h-[92vh] max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        
        {/* ========================================================
            TOP HEADER: Title + Running Status + Close Button
           ======================================================== */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 shrink-0">
          <div className="flex items-center gap-3">
            <div
              className={`p-2 rounded-lg ${
                isRunning
                  ? 'bg-amber-600 animate-pulse text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {isRunning ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <SlidersHorizontal className="w-4 h-4" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  VestMind Monitoring Suite — Control Center &amp; Terminal Runner
                </h3>
                {isRunning ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold uppercase tracking-wider animate-pulse flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span>Running: {status?.type}</span>
                  </span>
                ) : status?.aborted ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 font-semibold flex items-center gap-1">
                    <AlertOctagon className="w-3 h-3" />
                    <span>Run Aborted</span>
                  </span>
                ) : (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-semibold">
                    Ready
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-mono">
                Working directory: <code className="text-slate-700 dark:text-slate-300 font-semibold">{PROJECT_DIR}</code>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Quick Abort button in top header if running */}
            {isRunning && onAbort && (
              <button
                type="button"
                onClick={onAbort}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors animate-pulse"
                title="Abort running execution (Ctrl+C)"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Abort Run</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Close Runner Window"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ========================================================
            EXECUTION PARAMETERS BAR (Page, Browser, Runs, Cache, Headed)
           ======================================================== */}
        <div className="px-6 py-2.5 bg-slate-100/90 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center text-xs shrink-0">
          {/* 1. Target Page Selector */}
          <div className="flex flex-col gap-0.5">
            <label
              htmlFor="runner-page-select"
              className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase"
            >
              Target Page (PAGE=)
            </label>
            <select
              id="runner-page-select"
              disabled={isRunning}
              value={targetPage}
              onChange={(e) => setTargetPage(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="all">All {availablePages.length} Pages (Unset)</option>
              {availablePages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          </div>

          {/* 2. Browser Target Dropdown (--project=) */}
          <div className="flex flex-col gap-0.5">
            <label
              htmlFor="runner-browser-select"
              className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase"
            >
              Browser Target (--project)
            </label>
            <select
              id="runner-browser-select"
              disabled={isRunning}
              value={targetBrowser}
              onChange={(e) => setTargetBrowser(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              {BROWSER_TARGETS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Run Count (RUNS=1..10) */}
          <div className="flex flex-col gap-0.5">
            <label
              htmlFor="runner-runs-input"
              className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase"
            >
              Run Count (RUNS=1–10)
            </label>
            <input
              id="runner-runs-input"
              type="number"
              min={1}
              max={10}
              disabled={isRunning}
              value={runsCount}
              onChange={(e) => handleRunsChange(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          {/* 4. Toggle Warm Cache (WARM_CACHE=1) */}
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase">
              Cache Mode (WARM_CACHE)
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={warmCache}
              disabled={isRunning}
              onClick={handleWarmCacheToggle}
              className={`flex items-center justify-between px-3 py-1.5 rounded-lg border font-mono text-xs transition-colors ${
                warmCache
                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-semibold'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Flame
                  className={`w-3.5 h-3.5 ${
                    warmCache ? 'text-amber-500 fill-amber-500' : 'text-slate-400'
                  }`}
                />
                <span>{warmCache ? 'WARM_CACHE=1' : 'Cold Baseline (0)'}</span>
              </span>
              <span
                className={`w-2 h-2 rounded-full ${
                  warmCache ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              />
            </button>
          </div>

          {/* 5. Toggle Headed Mode (--headed) */}
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase">
              Visual Mode (--headed)
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={headedMode}
              disabled={isRunning}
              onClick={() => {
                const next = !headedMode;
                setHeadedMode(next);
                onChangeHeaded?.(next);
              }}
              className={`flex items-center justify-between px-3 py-1.5 rounded-lg border font-mono text-xs transition-colors ${
                headedMode
                  ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-200 font-semibold'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Monitor
                  className={`w-3.5 h-3.5 ${
                    headedMode ? 'text-sky-500' : 'text-slate-400'
                  }`}
                />
                <span>{headedMode ? 'Headed Window' : 'Headless'}</span>
              </span>
              <span
                className={`w-2 h-2 rounded-full ${
                  headedMode ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              />
            </button>
          </div>
        </div>

        {/* ========================================================
            SIDE-BY-SIDE MAIN VIEW:
            LEFT: Action Buttons (Groups 1, 2, 3) - Full Height & Generous
            RIGHT: Terminal Screen + Copy Command Banner + Abort / Close
           ======================================================== */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          
          {/* --------------------------------------------------------
              LEFT COLUMN: 5 Columns (Generous, Non-collapsed button list)
             -------------------------------------------------------- */}
          <div className="lg:col-span-5 flex flex-col h-full overflow-y-auto p-4 gap-4 bg-slate-50 dark:bg-slate-950/70 border-r border-slate-200 dark:border-slate-800">
            
            {/* GROUP 1: Core Test & Audit Commands */}
            <div className="space-y-2 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Play className="w-3.5 h-3.5 text-emerald-500 fill-current" />
                  <span>1. Core Test &amp; Audit ({resolvedPageLabel})</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">6 Commands</span>
              </div>

              <div className="flex flex-col gap-2">
                {/* 1.1 Run All Tests */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('all', 'all')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Run All Tests (Full Suite)</span>
                    </span>
                    <span className="text-[10px] font-mono bg-emerald-700/80 px-1.5 py-0.5 rounded text-emerald-100">
                      all stages
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Run All Tests (Full Suite)"
                    description="Executes the entire end-to-end monitoring pipeline sequentially across all configured pages and browsers, compiling summary reports and updating dashboard indices."
                    points={[
                      'Phase 2: Capabilities Probe',
                      'Phase 1: Element Baselines',
                      'Phase 3: Core Web Vitals (INP, LCP, CLS)',
                      'Phase 6: Accessibility Audits (WCAG)',
                      'Phase 7: Dashboard JSON Aggregation',
                    ]}
                    iconColor="text-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('all');
                      copyTextToClipboard(getCmdForAction('all', 'all'), 'all');
                    }}
                    title="Copy terminal command for Run All Tests"
                    className="p-2 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'all' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 1.2 Run Performance Benchmark */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('vitals')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>
                        Run Performance Benchmark ({runsCount} {runsCount === 1 ? 'run' : 'runs'}
                        {warmCache ? ', Warm' : ''})
                      </span>
                    </span>
                    <span className="text-[10px] font-mono bg-blue-700/80 px-1.5 py-0.5 rounded text-blue-100">
                      INP · LCP · CLS
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Performance Benchmark (Web Vitals)"
                    description="Runs isolated cold-cache browser sessions to measure Core Web Vitals, Navigation Timing breakdowns, and network footprint. Dispatches scripted interactions for genuine INP measurement."
                    points={[
                      'LCP, INP, CLS, TTFB, and FCP',
                      'CDP Network & CPU throttling on Chromium',
                      'Navigation timing waterfall (DNS, TCP, TLS, TTFB, DOM)',
                      'Cold baseline vs optional WARM_CACHE=1 mode',
                    ]}
                    iconColor="text-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('vitals');
                      copyTextToClipboard(getCmdForAction('vitals'), 'vitals');
                    }}
                    title="Copy terminal command for Performance Benchmark"
                    className="p-2 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'vitals' ? (
                      <Check className="w-3.5 h-3.5 text-blue-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 1.3 Run A11y Audit */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('accessibility')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-white bg-purple-600 hover:bg-purple-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Eye className="w-3.5 h-3.5" />
                      <span>Run A11y Audit</span>
                    </span>
                    <span className="text-[10px] font-mono bg-purple-700/80 px-1.5 py-0.5 rounded text-purple-100">
                      axe-core WCAG
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Accessibility Audit (WCAG)"
                    description="Scans the page using @axe-core/playwright on a clean load to detect WCAG 2.0 / 2.1 A and AA compliance issues without distorting performance metrics."
                    points={[
                      'Categorized by Critical, Serious, Moderate, and Minor',
                      'Surfaces affected selectors and failure summaries',
                      'Runs in isolated fresh load to preserve timing accuracy',
                    ]}
                    iconColor="text-purple-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('accessibility');
                      copyTextToClipboard(getCmdForAction('accessibility'), 'accessibility');
                    }}
                    title="Copy terminal command for A11y Audit"
                    className="p-2 text-slate-500 hover:text-purple-600 dark:hover:text-purple-400 bg-slate-100 dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'accessibility' ? (
                      <Check className="w-3.5 h-3.5 text-purple-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 1.4 Run Element Check */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('elements')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Run Element Check</span>
                    </span>
                    <span className="text-[10px] font-mono bg-rose-700/80 px-1.5 py-0.5 rounded text-rose-100">
                      Phase 1 baseline
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Run Element Check (Phase 1 Baseline)"
                    description="Rapidly verifies that all baseline DOM selectors defined in config/pages.json are present, visible, and interactable on the page before running heavier tests."
                    points={[
                      'Uses parallel soft assertions (expect.soft)',
                      'Catches broken selectors, missing nodes, and layout shifts',
                      'Fast checkup: completes in ~5–10 seconds',
                    ]}
                    iconColor="text-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('elements');
                      copyTextToClipboard(getCmdForAction('elements'), 'elements');
                    }}
                    title="Copy terminal command for Element Check"
                    className="p-2 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'elements' ? (
                      <Check className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 1.5 Probe Browser Capabilities */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('probe', 'all')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Probe Browser Capabilities</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      CDP + APIs
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Probe Browser Capabilities"
                    description="Boots Chromium, Firefox, and WebKit in the background to feature-detect what APIs and speed meters each engine genuinely supports, ensuring metric honesty."
                    points={[
                      'Validates CDP network and CPU throttling',
                      'Checks supported PerformanceObserver entry types',
                      'Prevents faked metrics or false assumptions',
                    ]}
                    iconColor="text-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('probe');
                      copyTextToClipboard(getCmdForAction('probe', 'all'), 'probe');
                    }}
                    title="Copy terminal command for Browser Capabilities"
                    className="p-2 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'probe' ? (
                      <Check className="w-3.5 h-3.5 text-indigo-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 1.6 Run All Stages for Target Page */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('page')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Play className="w-3.5 h-3.5 text-emerald-500 fill-current" />
                      <span>Run All Stages for {resolvedPageLabel}</span>
                    </span>
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                      elements + perf + a11y
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title={`Run All Stages for ${resolvedPageLabel}`}
                    description={`Executes the full test lifecycle specifically for ${resolvedPageLabel}: Element Baseline verification, Performance Benchmarking (with INP interactions), and Accessibility WCAG audit.`}
                    points={[
                      'Runs test:elements for selector stability',
                      'Runs test:perf with interaction INP measurement',
                      'Runs test:a11y with WCAG rule grouping',
                      'Refreshes dashboard JSON automatically',
                    ]}
                    iconColor="text-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('page');
                      copyTextToClipboard(getCmdForAction('page'), 'page');
                    }}
                    title="Copy terminal command for All Stages on page"
                    className="p-2 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'page' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* GROUP 2: Interactive DOM Discovery & Auth Session */}
            <div className="space-y-2 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-teal-500" />
                  <span>2. DOM Discovery &amp; Auth Session</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">4 Commands</span>
              </div>

              <div className="flex flex-col gap-2">
                {/* 2.1 Discover Dynamic DOM */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() =>
                      triggerAction('discover', targetPage === 'all' ? currentPageId : targetPage)
                    }
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Compass className="w-3.5 h-3.5 text-teal-500" />
                      <span>Discover Dynamic DOM</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      15s Mutation Scan
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Discover Dynamic DOM (15s Mutation Observer)"
                    description="Launches a live browser session with a 15-second DOM MutationObserver to detect interactive components rendered after client-side hydration or animations."
                    points={[
                      'Generates resilient locators (data-testid, ARIA roles, IDs)',
                      'Evaluates locator uniqueness to prevent test flakiness',
                      'Saves candidate elements to approve in the DOM Discovery tab',
                    ]}
                    iconColor="text-teal-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('discover');
                      copyTextToClipboard(
                        getCmdForAction('discover', targetPage === 'all' ? currentPageId : targetPage),
                        'discover'
                      );
                    }}
                    title="Copy terminal command for Discover Dynamic DOM"
                    className="p-2 text-slate-500 hover:text-teal-600 dark:hover:text-teal-400 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'discover' ? (
                      <Check className="w-3.5 h-3.5 text-teal-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 2.2 Fast Static Scan */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() =>
                      triggerAction(
                        'discover-fast',
                        targetPage === 'all' ? currentPageId : targetPage
                      )
                    }
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Compass className="w-3.5 h-3.5 text-sky-500" />
                      <span>Fast Static Scan (--no-monitor)</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      instant AST
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Fast Static Scan (--no-monitor)"
                    description="Rapidly analyzes elements present at initial page load without waiting through the 15-second dynamic mutation monitoring window. Ideal for quick reviews."
                    points={[
                      'Completes in under 3 seconds',
                      'Scans immediate landmarks, forms, and navigation buttons',
                      'Skips delayed transitions and late-loading widgets',
                    ]}
                    iconColor="text-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('discover-fast');
                      copyTextToClipboard(
                        getCmdForAction('discover-fast', targetPage === 'all' ? currentPageId : targetPage),
                        'discover-fast'
                      );
                    }}
                    title="Copy terminal command for Fast Static Scan"
                    className="p-2 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'discover-fast' ? (
                      <Check className="w-3.5 h-3.5 text-sky-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 2.3 Build Auth (.env) */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('auth-build', 'all')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                      <span>Build Auth (.env)</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      from VEST_TOKEN
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Build Auth State (.env)"
                    description="Generates .auth/vest.json containing both vestmindSSOToken and portfolioPulseToken for https://vestmind.in from your secret VEST_TOKEN environment variable."
                    points={[
                      'Reads VEST_TOKEN safely without printing to logs',
                      'Preflights expiration date before testing',
                      'Allows protected pages (VestStudio/VestMonitor) to run',
                    ]}
                    iconColor="text-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('auth-build');
                      copyTextToClipboard(getCmdForAction('auth-build', 'all'), 'auth-build');
                    }}
                    title="Copy terminal command for Build Auth (.env)"
                    className="p-2 text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'auth-build' ? (
                      <Check className="w-3.5 h-3.5 text-amber-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 2.4 Save Auth (CDP 9222) */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setIsAuthGuideOpen(true)}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <KeyRound className="w-3.5 h-3.5 text-orange-500" />
                      <span>Save Auth (CDP 9222)</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      guided export
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Save Auth State via CDP (Port 9222)"
                    description="Connects over Chrome DevTools Protocol to an existing browser window logged into VestMind via Google SSO and saves the active session state into .auth/vest.json."
                    points={[
                      'Respects Google sign-in and OTP security policies',
                      'Exports localStorage tokens without automating logins',
                      'Opens step-by-step launch instructions modal',
                    ]}
                    iconColor="text-orange-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('auth-save');
                      copyTextToClipboard(getCmdForAction('auth-save', 'all'), 'auth-save');
                    }}
                    title="Copy terminal command for Save Auth (CDP)"
                    className="p-2 text-slate-500 hover:text-orange-600 dark:hover:text-orange-400 bg-slate-100 dark:bg-slate-800 hover:bg-orange-50 dark:hover:bg-orange-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'auth-save' ? (
                      <Check className="w-3.5 h-3.5 text-orange-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* GROUP 3: Dashboard Data, Reports & History Cleanup */}
            <div className="space-y-2 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-emerald-500" />
                  <span>3. Dashboard Data &amp; Maintenance</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">4 Commands</span>
              </div>

              <div className="flex flex-col gap-2">
                {/* 3.1 Refresh Dashboard Data */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('emit-dashboard', 'all')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Refresh Dashboard Data</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      emit-dashboard
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Refresh Dashboard Data (emit-dashboard)"
                    description="Parses all raw benchmark JSON files in results/, calculates medians, percentiles, and deltas, and writes updated index.json and page files to reports/dashboard/."
                    points={[
                      'Validates aggregated JSON data against TypeScript schema',
                      'Calculates cross-browser deltas and cold-run medians',
                      'Syncs files directly into public/data/ for live dashboard UI',
                    ]}
                    iconColor="text-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('emit-dashboard');
                      copyTextToClipboard(getCmdForAction('emit-dashboard', 'all'), 'emit-dashboard');
                    }}
                    title="Copy terminal command for Refresh Dashboard Data"
                    className="p-2 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'emit-dashboard' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 3.2 Load Mock Demo Data */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('emit-sample', 'all')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Database className="w-3.5 h-3.5 text-sky-500" />
                      <span>Load Mock Demo Data</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      offline samples
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Load Mock Demo Data"
                    description="Generates a full set of realistic mock benchmark runs and history trends across all 6 pages and browser targets without needing real network requests."
                    points={[
                      'Enables full UI evaluation offline',
                      'Populates 30-run history charts and regressions',
                      'Useful for reviewing UI layout and charts instantly',
                    ]}
                    iconColor="text-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('emit-sample');
                      copyTextToClipboard(getCmdForAction('emit-sample', 'all'), 'emit-sample');
                    }}
                    title="Copy terminal command for Load Mock Demo Data"
                    className="p-2 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'emit-sample' ? (
                      <Check className="w-3.5 h-3.5 text-sky-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 3.3 Generate HTML/MD Report */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('report', 'all')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Generate HTML/MD Report</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      reports/
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Generate HTML & Markdown Reports"
                    description="Compiles all aggregated metrics into standalone human-readable reports: reports/summary.md and interactive reports/summary.html with comparison tables."
                    points={[
                      'Standalone shareable HTML file',
                      'Highlights deltas vs previous run batches',
                      'Cross-browser comparison tables with marked fallbacks',
                    ]}
                    iconColor="text-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('report');
                      copyTextToClipboard(getCmdForAction('report', 'all'), 'report');
                    }}
                    title="Copy terminal command for Generate HTML/MD Report"
                    className="p-2 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'report' ? (
                      <Check className="w-3.5 h-3.5 text-indigo-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 3.4 Clear History / Results */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => triggerAction('clean-results', 'all')}
                    className="flex-1 flex items-center justify-between px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      <span>Clear History / Results</span>
                    </span>
                    <span className="text-[10px] font-mono text-rose-500">
                      clean:results
                    </span>
                  </button>
                  <HoverHelpTooltip
                    title="Clear History & Results"
                    description="Deletes all raw test result JSON files in results/ and reports/ to reset performance benchmarks to a clean initial state."
                    points={[
                      'Removes results/* and reports/* data',
                      'Emits clean sample dashboard baselines',
                      'Does not touch element configs or tests',
                    ]}
                    iconColor="text-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAction('clean-results');
                      copyTextToClipboard(getCmdForAction('clean-results', 'all'), 'clean-results');
                    }}
                    title="Copy terminal command for Clear History"
                    className="p-2 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                  >
                    {copiedActionKey === 'clean-results' ? (
                      <Check className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* --------------------------------------------------------
              RIGHT COLUMN: 7 Columns (Terminal Screen & Command Banner)
             -------------------------------------------------------- */}
          <div className="lg:col-span-7 flex flex-col h-full bg-slate-950 text-slate-200 min-h-0 border-l border-slate-900">
            
            {/* Terminal Header Bar */}
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-mono font-bold text-slate-200 uppercase tracking-wider">
                  Live Terminal Execution
                </span>
                {isRunning && (
                  <span className="flex items-center gap-1 text-[11px] font-mono font-semibold text-amber-400 bg-amber-950/70 border border-amber-800 px-2 py-0.5 rounded-md animate-pulse">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span>Running</span>
                  </span>
                )}
              </div>

              {/* Action Controls in Terminal Header */}
              <div className="flex items-center gap-2">
                {/* Shell Type Selector Toggle (PowerShell vs Bash) */}
                <div className="inline-flex rounded-lg p-0.5 bg-slate-800 border border-slate-700 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => setShellType('powershell')}
                    className={`px-2 py-0.5 rounded-md transition-colors ${
                      shellType === 'powershell'
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="Generate PowerShell syntax (Windows default)"
                  >
                    PowerShell
                  </button>
                  <button
                    type="button"
                    onClick={() => setShellType('bash')}
                    className={`px-2 py-0.5 rounded-md transition-colors ${
                      shellType === 'bash'
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="Generate Bash / CMD syntax"
                  >
                    Bash / CMD
                  </button>
                </div>

                {/* Primary "Copy Terminal Command" Button */}
                <button
                  type="button"
                  onClick={() => copyTextToClipboard(activeTerminalCommand)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-all ${
                    copiedTerminalCmd
                      ? 'bg-emerald-600 text-white font-bold ring-2 ring-emerald-400'
                      : 'bg-emerald-600/90 hover:bg-emerald-600 text-white hover:shadow-md'
                  }`}
                  title="Copies complete runnable terminal command including cd C:\files\apps\vestmind-testing-dash\playwright-perf"
                >
                  {copiedTerminalCmd ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied to Clipboard!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Terminal Command</span>
                    </>
                  )}
                </button>

                {/* Abort button if running */}
                {isRunning && onAbort && (
                  <button
                    type="button"
                    onClick={onAbort}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors"
                    title="Abort test execution (Ctrl+C)"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Abort</span>
                  </button>
                )}

                {/* Close Button in Terminal Header */}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title="Close Runner Window"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {isStaticHost && (
              <div className="px-4 py-2 bg-indigo-950/70 border-b border-indigo-800/70 text-[11px] text-indigo-200 flex items-center justify-between gap-2 shrink-0">
                <span>
                  <strong className="text-indigo-100">Static / CI Hosted Mode:</strong> Remote Playwright execution is handled by GitHub Actions (<code className="text-indigo-300">.github/workflows/perf-audit.yml</code>). Click any command to preview and copy it for your local terminal.
                </span>
              </div>
            )}

            {/* Command Preview Banner */}
            <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex items-center gap-2 overflow-hidden flex-1">
                <Code2 className="w-4 h-4 text-sky-400 shrink-0" />
                <div className="font-mono text-[11px] truncate text-slate-300">
                  <span className="text-slate-500 font-semibold select-none">
                    {shellType === 'powershell' ? 'PS> ' : '$ '}
                  </span>
                  <span className="text-sky-300 selection:bg-sky-800">{activeTerminalCommand}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => copyTextToClipboard(activeTerminalCommand)}
                className="shrink-0 flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-medium rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-colors"
                title="Copy this terminal command"
              >
                {copiedTerminalCmd ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            {/* Streaming Terminal Output */}
            <div className="flex-1 overflow-y-auto p-4 font-mono text-xs space-y-1 min-h-0 bg-slate-950">
              {logs.length === 0 ? (
                <div className="text-slate-500 text-center py-16 space-y-2">
                  <Terminal className="w-8 h-8 text-slate-700 mx-auto" />
                  <div className="text-slate-400 font-medium">Ready for execution</div>
                  <div className="text-[11px] text-slate-600 max-w-md mx-auto leading-relaxed">
                    Click any command on the left to run in the background, or click{' '}
                    <strong className="text-emerald-400">"Copy Terminal Command"</strong> to run directly in your own terminal window with full visible headed browser windows.
                  </div>
                </div>
              ) : (
                logs.map((log, idx) => (
                  <div
                    key={idx}
                    className={`${
                      log.startsWith('[Runner]') || log.startsWith('$')
                        ? log.includes('aborted') || log.includes('⛔')
                          ? 'text-rose-400 font-bold'
                          : 'text-emerald-400 font-semibold'
                        : log.includes('passed') || log.includes('ok ')
                        ? 'text-slate-200'
                        : log.includes('failed') ||
                          log.includes('ERR') ||
                          log.includes('[STDERR]')
                        ? 'text-rose-400 font-semibold'
                        : log.includes('Aggregator') || log.includes('Synced')
                        ? 'text-sky-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {log}
                  </div>
                ))
              )}
              <div ref={logsEndRef} />
            </div>

            {/* Terminal Footer Bar */}
            <div className="px-4 py-2.5 bg-slate-900 border-t border-slate-800 flex items-center justify-between text-xs shrink-0">
              <div className="flex items-center gap-2">
                {isRunning ? (
                  <span className="flex items-center gap-1.5 text-amber-400 font-semibold">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Executing backend step...</span>
                  </span>
                ) : status?.aborted ? (
                  <span className="flex items-center gap-1.5 text-rose-400 font-semibold">
                    <AlertOctagon className="w-3.5 h-3.5" />
                    <span>
                      Aborted at{' '}
                      {status.finishedAt
                        ? new Date(status.finishedAt).toLocaleTimeString()
                        : 'just now'}
                    </span>
                  </span>
                ) : status?.finishedAt ? (
                  <span className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      Completed (exit {status.exitCode ?? 0}) at{' '}
                      {new Date(status.finishedAt).toLocaleTimeString()}
                    </span>
                  </span>
                ) : (
                  <span className="text-slate-400 font-mono text-[11px]">
                    Directory: {PROJECT_DIR}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isRunning && onAbort && (
                  <button
                    type="button"
                    onClick={onAbort}
                    className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white font-medium rounded-md transition-colors"
                  >
                    Abort (Ctrl+C)
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium rounded-md transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Guided Save Auth Modal Popup */}
      <SaveAuthGuideModal
        isOpen={isAuthGuideOpen}
        onClose={() => setIsAuthGuideOpen(false)}
        onSaveAuth={() => triggerAction('auth-save', 'all')}
        isRunning={isRunning}
      />
    </div>
  );
};

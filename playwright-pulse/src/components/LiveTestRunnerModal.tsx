import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  SlidersHorizontal,
  Square,
  AlertOctagon,
  XCircle,
  HelpCircle,
  Terminal,
  Copy,
  Check,
  Code2,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  FolderOpen,
  Download,
  ArrowDown,
  Minus,
  Plus,
  Clock,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import {
  TestRunRequest,
  TestRunStatus,
  TestRunnerActionType,
  fetchResultsCount,
  getReportFileUrl,
  openReportFolder,
  stopDiscoverWatch,
} from '../data/testRunnerClient';
import { SaveAuthGuideModal } from './SaveAuthGuideModal';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

interface LiveTestRunnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: TestRunStatus | null;
  onRunTest: (req: TestRunRequest) => void;
  onAbort?: () => void;
  currentPageId: string;
  currentPageName?: string;
  selectedBrowser: string;
  defaultMode?: 'public' | 'auth' | 'both';
  availablePages?: { id: string; name: string }[];
  defaultRuns?: number;
  defaultWarmCache?: boolean;
  defaultHeaded?: boolean;
  targetPage?: string;
  onTargetPageChange?: (page: string) => void;
  onChangeRuns?: (runs: number) => void;
  onChangeWarmCache?: (warm: boolean) => void;
  onChangeHeaded?: (headed: boolean) => void;
  isStaticHost?: boolean;
}

interface ActionLastRun {
  action: TestRunnerActionType;
  label: string;
  status: 'passed' | 'failed' | 'running';
  timestamp: number;
  durationMs?: number;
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
const LAST_RUNS_STORAGE_KEY = 'vm_runner_last_runs_v1';

const ACTION_DISPLAY_NAMES: Record<TestRunnerActionType, string> = {
  all: 'Run All Tests',
  'full-monitor': 'Full Monitoring Run',
  vitals: 'Performance Benchmark',
  accessibility: 'A11y Audit',
  elements: 'Element Check',
  probe: 'Probe Capabilities',
  page: 'Run All Stages',
  discover: 'Discover Dynamic DOM',
  'discover-fast': 'Fast Static Scan',
  'discover-watch': 'Interactive DOM Watch',
  'auth-build': 'Build Auth (.env)',
  'auth-save': 'Save Auth (CDP 9222)',
  'emit-dashboard': 'Refresh Dashboard Data',
  'emit-sample': 'Load Mock Demo Data',
  report: 'Generate HTML/MD Report',
  'clean-results': 'Clear History / Results',
  clean: 'Clean All Outputs',
};

const ALL_PAGES_ACTIONS = new Set<TestRunnerActionType>([
  'all',
  'full-monitor',
  'probe',
  'auth-build',
  'emit-dashboard',
  'emit-sample',
  'report',
  'clean-results',
  'clean',
]);

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900';

/**
 * Builds copyable terminal commands with explicit "cd" into the test suite project directory.
 * Formats commands for either Windows PowerShell or POSIX Bash / CMD.
 */
function buildTerminalCommand(
  action: TestRunnerActionType,
  options: {
    pageId: string;
    browser: string;
    mode?: 'public' | 'auth' | 'both';
    runs: number;
    watchMinutes?: number;
    warmCache: boolean;
    headed: boolean;
    shell: 'powershell' | 'bash' | 'cmd';
    projectDir?: string;
  }
): string {
  const dir = options.projectDir || PROJECT_DIR;
  const page = options.pageId;
  const browser = options.browser;
  const mode = options.mode;
  const runs = options.runs;
  const watchMins = Math.max(1, Math.min(10, Math.round(options.watchMinutes ?? 2)));
  const warm = options.warmCache;
  const headed = options.headed;
  const isPw = options.shell === 'powershell';
  const pwExtra: string[] = [];
  if (browser && browser !== 'all') pwExtra.push(`--project=${browser}`);
  if (headed) pwExtra.push('--headed');
  const pwFlags = pwExtra.length > 0 ? ` -- ${pwExtra.join(' ')}` : '';

  if (options.shell === 'cmd') {
    const cdCmd = `cd /d "${dir}"`;
    const envs: string[] = [];
    if (page && page !== 'all') envs.push(`set "PAGE=${page}"`);
    if (mode && mode !== 'both') envs.push(`set "MODE=${mode}"`);
    if (action === 'vitals' || action === 'page') envs.push(`set "RUNS=${runs}"`);
    if (warm && (action === 'vitals' || action === 'page')) envs.push('set "WARM_CACHE=1"');
    const prefix = [cdCmd, ...envs].join(' && ');
    const scripts: Partial<Record<TestRunnerActionType, string>> = {
      all: 'npm run all && npm run emit-dashboard', vitals: `npm run test:perf${pwFlags} && npm run emit-dashboard`, accessibility: `npm run test:a11y${pwFlags} && npm run emit-dashboard`, elements: `npm run test:elements${pwFlags} && npm run emit-dashboard`, probe: `npm run probe${pwFlags} && npm run emit-dashboard`, page: `npm run test:elements${pwFlags} && npm run test:perf${pwFlags} && npm run test:a11y${pwFlags} && npm run emit-dashboard`, discover: `npm run discover -- --page ${page === 'all' ? 'vest-call' : page}${mode && mode !== 'both' ? ` --mode ${mode}` : ''} --allow-prod${headed ? ' --headed' : ''}`, 'discover-fast': `npm run discover -- --page ${page === 'all' ? 'vest-call' : page}${mode && mode !== 'both' ? ` --mode ${mode}` : ''} --no-monitor --allow-prod${headed ? ' --headed' : ''}`, 'discover-watch': `npm run discover -- --page ${page === 'all' ? 'vest-call' : page}${mode && mode !== 'both' ? ` --mode ${mode}` : ''} --interactive --watch-mins ${watchMins} --allow-prod --headed`, 'auth-build': 'npm run auth:build', 'auth-save': 'npm run auth:save', 'emit-dashboard': 'npm run emit-dashboard', 'emit-sample': 'npm run emit-dashboard:sample', report: 'npm run report && npm run emit-dashboard', 'clean-results': 'npm run clean:results && npm run emit-dashboard:sample', clean: 'npm run clean'
    };
    return `${prefix} && ${scripts[action] ?? 'npm run full:monitor'}`;
  }

  if (isPw) {
    const cdCmd = `cd "${dir}"`;
    switch (action) {
      case 'full-monitor': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`$env:PAGE="${page}"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run full:monitor`;
      }
      case 'all': {
        if (mode === 'both') {
          return `${cdCmd}; $env:MODE="public"; npm run all; $env:MODE="auth"; npm run all; npm run emit-dashboard`;
        }
        const envs: string[] = [];
        if (mode) envs.push(`$env:MODE="${mode}"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run all; npm run emit-dashboard`;
      }
      case 'vitals': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`$env:PAGE="${page}"`);
        envs.push(`$env:RUNS="${runs}"`);
        if (warm) envs.push(`$env:WARM_CACHE="1"`);
        const baseEnv = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        if (mode === 'both') {
          return `${cdCmd}; ${baseEnv}$env:MODE="public"; npm run test:perf${pwFlags}; $env:MODE="auth"; npm run test:perf${pwFlags}; npm run emit-dashboard`;
        }
        if (mode) envs.push(`$env:MODE="${mode}"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run test:perf${pwFlags}; npm run emit-dashboard`;
      }
      case 'accessibility': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`$env:PAGE="${page}"`);
        const baseEnv = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        if (mode === 'both') {
          return `${cdCmd}; ${baseEnv}$env:MODE="public"; npm run test:a11y${pwFlags}; $env:MODE="auth"; npm run test:a11y${pwFlags}; npm run emit-dashboard`;
        }
        if (mode) envs.push(`$env:MODE="${mode}"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run test:a11y${pwFlags}; npm run emit-dashboard`;
      }
      case 'elements': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`$env:PAGE="${page}"`);
        const baseEnv = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        if (mode === 'both') {
          return `${cdCmd}; ${baseEnv}$env:MODE="public"; npm run test:elements${pwFlags}; $env:MODE="auth"; npm run test:elements${pwFlags}; npm run emit-dashboard`;
        }
        if (mode) envs.push(`$env:MODE="${mode}"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run test:elements${pwFlags}; npm run emit-dashboard`;
      }
      case 'probe':
        return `${cdCmd}; npm run probe${pwFlags}; npm run emit-dashboard`;
      case 'page': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`$env:PAGE="${page}"`);
        envs.push(`$env:RUNS="${runs}"`);
        if (warm) envs.push(`$env:WARM_CACHE="1"`);
        const baseEnv = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        if (mode === 'both') {
          return `${cdCmd}; ${baseEnv}$env:MODE="public"; npm run test:elements${pwFlags}; npm run test:perf${pwFlags}; npm run test:a11y${pwFlags}; $env:MODE="auth"; npm run test:elements${pwFlags}; npm run test:perf${pwFlags}; npm run test:a11y${pwFlags}; npm run emit-dashboard`;
        }
        if (mode) envs.push(`$env:MODE="${mode}"`);
        const envStr = envs.length > 0 ? `${envs.join('; ')}; ` : '';
        return `${cdCmd}; ${envStr}npm run test:elements${pwFlags}; npm run test:perf${pwFlags}; npm run test:a11y${pwFlags}; npm run emit-dashboard`;
      }
      case 'discover': {
        const p = page === 'all' ? 'vest-call' : page;
        const modeFlag = mode && mode !== 'both' ? ` --mode ${mode}` : '';
        return `${cdCmd}; npm run discover -- --page ${p}${modeFlag} --allow-prod${headed ? ' --headed' : ''}`;
      }
      case 'discover-watch': {
        const p = page === 'all' ? 'vest-call' : page;
        const modeFlag = mode && mode !== 'both' ? ` --mode ${mode}` : '';
        return `${cdCmd}; npm run discover -- --page ${p}${modeFlag} --interactive --watch-mins ${watchMins} --allow-prod --headed`;
      }
      case 'discover-fast': {
        const p = page === 'all' ? 'vest-call' : page;
        const modeFlag = mode && mode !== 'both' ? ` --mode ${mode}` : '';
        return `${cdCmd}; npm run discover -- --page ${p}${modeFlag} --no-monitor --allow-prod${headed ? ' --headed' : ''}`;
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
    const cdCmd = `cd "${dir}"`;
    switch (action) {
      case 'full-monitor': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`PAGE=${page}`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run full:monitor`;
      }
      case 'all': {
        const envs: string[] = [];
        if (mode && mode !== 'both') envs.push(`MODE=${mode}`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run all && npm run emit-dashboard`;
      }
      case 'vitals': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`PAGE=${page}`);
        if (mode && mode !== 'both') envs.push(`MODE=${mode}`);
        envs.push(`RUNS=${runs}`);
        if (warm) envs.push(`WARM_CACHE=1`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run test:perf${pwFlags} && npm run emit-dashboard`;
      }
      case 'accessibility': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`PAGE=${page}`);
        if (mode && mode !== 'both') envs.push(`MODE=${mode}`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run test:a11y${pwFlags} && npm run emit-dashboard`;
      }
      case 'elements': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`PAGE=${page}`);
        if (mode && mode !== 'both') envs.push(`MODE=${mode}`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run test:elements${pwFlags} && npm run emit-dashboard`;
      }
      case 'probe':
        return `${cdCmd} && npm run probe${pwFlags} && npm run emit-dashboard`;
      case 'page': {
        const envs: string[] = [];
        if (page && page !== 'all') envs.push(`PAGE=${page}`);
        if (mode && mode !== 'both') envs.push(`MODE=${mode}`);
        envs.push(`RUNS=${runs}`);
        if (warm) envs.push(`WARM_CACHE=1`);
        const envStr = envs.length > 0 ? `${envs.join(' ')} ` : '';
        return `${cdCmd} && ${envStr}npm run test:elements${pwFlags} && npm run test:perf${pwFlags} && npm run test:a11y${pwFlags} && npm run emit-dashboard`;
      }
      case 'discover': {
        const p = page === 'all' ? 'vest-call' : page;
        const modeFlag = mode && mode !== 'both' ? ` --mode ${mode}` : '';
        return `${cdCmd} && npm run discover -- --page ${p}${modeFlag} --allow-prod${headed ? ' --headed' : ''}`;
      }
      case 'discover-watch': {
        const p = page === 'all' ? 'vest-call' : page;
        const modeFlag = mode && mode !== 'both' ? ` --mode ${mode}` : '';
        return `${cdCmd} && npm run discover -- --page ${p}${modeFlag} --interactive --watch-mins ${watchMins} --allow-prod --headed`;
      }
      case 'discover-fast': {
        const p = page === 'all' ? 'vest-call' : page;
        const modeFlag = mode && mode !== 'both' ? ` --mode ${mode}` : '';
        return `${cdCmd} && npm run discover -- --page ${p}${modeFlag} --no-monitor --allow-prod${headed ? ' --headed' : ''}`;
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

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0.0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`;
  const mins = Math.floor(totalSec / 60);
  const remSec = Math.round(totalSec % 60);
  return `${mins}m ${remSec}s`;
}

function formatTimeAgo(ts: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 15) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function loadSavedRuns(): Record<string, ActionLastRun> {
  try {
    const raw = localStorage.getItem(LAST_RUNS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Reusable Hoverable & Focusable Help Tooltip Component.
 * Uses group/help so opening applies only when this trigger is hovered or focused.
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
    <div className="relative group/help">
      <button
        type="button"
        title="Explain command"
        aria-label={`Explain command: ${title}`}
        className={`p-2 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-help ${FOCUS_RING}`}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      <div className="absolute right-0 top-full mt-1.5 z-50 w-72 sm:w-80 p-3.5 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl text-xs text-slate-300 opacity-0 pointer-events-none group-hover/help:opacity-100 group-hover/help:pointer-events-auto group-focus-within/help:opacity-100 group-focus-within/help:pointer-events-auto transition-opacity duration-150 space-y-1.5 backdrop-blur-md">
        <div className="font-bold text-slate-100 flex items-center gap-1.5 pb-1 border-b border-slate-800">
          <HelpCircle className={`w-3.5 h-3.5 ${iconColor}`} />
          <span>{title}</span>
        </div>
        <p className="leading-relaxed text-[11px] text-slate-300">{description}</p>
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

interface RowSecondaryActionsProps {
  actionKey: string;
  actionLabel: string;
  tooltipTitle: string;
  tooltipDescription: string;
  tooltipPoints?: string[];
  tooltipColor?: string;
  copied: boolean;
  onCopy: () => void;
}

const RowSecondaryActions: React.FC<RowSecondaryActionsProps> = ({
  tooltipTitle,
  tooltipDescription,
  tooltipPoints,
}) => {
  const tooltipId = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const group = anchorRef.current?.parentElement;
    if (!group) return;
    const rowButton = group.querySelector('button');
    rowButton?.setAttribute('aria-describedby', tooltipId);
    const show = (immediate = false) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        const rect = group.getBoundingClientRect();
        const width = 320;
        const left = Math.min(window.innerWidth - width - 12, rect.right + 16);
        setPosition({ top: Math.max(12, Math.min(window.innerHeight - 240, rect.top)), left: Math.max(12, left) });
      }, immediate ? 0 : 300);
    };
    const hide = () => { if (timerRef.current) clearTimeout(timerRef.current); setPosition(null); };
    const hoverIn = () => show(false);
    const focusIn = () => show(true);
    group.addEventListener('mouseenter', hoverIn);
    group.addEventListener('mouseleave', hide);
    group.addEventListener('focusin', focusIn);
    group.addEventListener('focusout', hide);
    return () => { rowButton?.removeAttribute('aria-describedby'); hide(); group.removeEventListener('mouseenter', hoverIn); group.removeEventListener('mouseleave', hide); group.removeEventListener('focusin', focusIn); group.removeEventListener('focusout', hide); };
  }, [tooltipId]);
  return <><span ref={anchorRef} className="hidden" />{position && createPortal(<div id={tooltipId} role="tooltip" style={position} className="pointer-events-none fixed z-[100] w-80 rounded-xl border border-slate-700 bg-slate-900 p-4 text-[13px] text-slate-200 shadow-2xl motion-safe:animate-in motion-safe:fade-in"><div className="font-semibold text-white">{tooltipTitle}</div><p className="mt-1 leading-5 text-slate-300">{tooltipDescription}</p>{tooltipPoints?.length ? <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-300">{tooltipPoints.slice(0,3).map(point => <li key={point}>{point}</li>)}</ul> : null}</div>, document.body)}</>;
};

const LOG_REPORT_PATH_REGEX =
  /((?:[A-Za-z]:\\[^\s"'<>]+?|(?:reports|test-results|results)[\\/][^\s"'<>]+?)\.(?:json|md|html|png))/gi;

const LOG_PREFIX_REGEX =
  /^(\[Runner WARN\]|\[Runner ERR\]|\[Runner\]|\[DOM Watch[^\]]*\]|\[DOM Discovery\]|\[STDERR\]|PS>|\$)\s*(.*)$/;

export const LiveTestRunnerModal: React.FC<LiveTestRunnerModalProps> = ({
  isOpen,
  onClose,
  status,
  onRunTest,
  onAbort,
  currentPageId,
  currentPageName = 'Current Page',
  selectedBrowser,
  defaultMode = 'public',
  availablePages = DEFAULT_PAGES,
  defaultRuns = 5,
  defaultWarmCache = false,
  defaultHeaded = false,
  targetPage: controlledTargetPage,
  onTargetPageChange,
  onChangeRuns,
  onChangeWarmCache,
  onChangeHeaded,
  isStaticHost = false,
}) => {
  const logsContainerRef = useRef<HTMLDivElement | null>(null);
  const logsEndRef = useRef<HTMLDivElement | null>(null);
  const group1Ref = useRef<HTMLDivElement | null>(null);
  const group2Ref = useRef<HTMLDivElement | null>(null);
  const group3Ref = useRef<HTMLDivElement | null>(null);

  const [internalTargetPage, setInternalTargetPage] = useState<string>(controlledTargetPage ?? 'all');
  const targetPage = controlledTargetPage ?? internalTargetPage;

  const setTargetPage = (page: string) => {
    setInternalTargetPage(page);
    onTargetPageChange?.(page);
  };
  const [targetBrowser, setTargetBrowser] = useState<string>(selectedBrowser || 'chromium');
  const [targetMode, setTargetMode] = useState<'public' | 'auth' | 'both'>(defaultMode);
  const [runsCount, setRunsCount] = useState<number>(defaultRuns);
  const [runsDraft, setRunsDraft] = useState<string>(String(defaultRuns));
  const [runsValidationMsg, setRunsValidationMsg] = useState<string | null>(null);
  const [warmCache, setWarmCache] = useState<boolean>(defaultWarmCache);
  const [headedMode, setHeadedMode] = useState<boolean>(defaultHeaded);
  const [watchMinutes, setWatchMinutes] = useState<number>(2);
  const [stoppingWatch, setStoppingWatch] = useState<boolean>(false);
  const [isAuthGuideOpen, setIsAuthGuideOpen] = useState<boolean>(false);

  // Shell dialect for copied commands (default to PowerShell on Windows)
  const [shellType, setShellType] = useState<'powershell' | 'bash' | 'cmd'>('powershell');
  const [pendingRun, setPendingRun] = useState<{ type: TestRunnerActionType; overridePage?: string; overrideWatchMinutes?: number } | null>(null);
  const pendingRowRef = useRef<HTMLElement | null>(null);
  const pendingDialogRef = useRef<HTMLDivElement | null>(null);
  // Tracks previewed action command in the terminal banner
  const [previewAction, setPreviewAction] = useState<TestRunnerActionType>('vitals');
  // Expandable terminal header command bar
  const [isCmdExpanded, setIsCmdExpanded] = useState<boolean>(false);
  // Copy states
  const [copiedTerminalCmd, setCopiedTerminalCmd] = useState<boolean>(false);
  const [copiedLogs, setCopiedLogs] = useState<boolean>(false);
  const [copiedActionKey, setCopiedActionKey] = useState<string | null>(null);

  // Clear History confirmation dialog + existing file count
  const [confirmClearOpen, setConfirmClearOpen] = useState<boolean>(false);
  const [resultsCount, setResultsCount] = useState<number>(0);

  // Terminal output state: clear offset & auto-scroll tracking
  const [clearedLogCount, setClearedLogCount] = useState<number>(0);
  const [autoScroll, setAutoScroll] = useState<boolean>(true);
  const [isAtBottom, setIsAtBottom] = useState<boolean>(true);

  // Left-panel section highlight
  const [activeNavSection, setActiveNavSection] = useState<1 | 2 | 3>(1);

  // Live clock for elapsed duration & "time ago" badges
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  // Last-run status history per action
  const [lastRuns, setLastRuns] = useState<Record<string, ActionLastRun>>(() => loadSavedRuns());

  const isRunning = Boolean(status?.isRunning);
  const isDiscoverSessionRunning =
    isRunning && (status?.type === 'discover-watch' || status?.type === 'discover');
  const rawLogs = status?.logs || [];
  const isPass = (status?.exitCode ?? 0) === 0;
  const containerRef = useModalFocusTrap({ isOpen, onClose: !isRunning ? onClose : undefined });

  useEffect(() => {
    if (!isRunning) {
      setStoppingWatch(false);
    }
  }, [isRunning]);

  // Reset cleared offset if a fresh run replaced logs
  useEffect(() => {
    if (rawLogs.length < clearedLogCount) {
      setClearedLogCount(0);
    }
  }, [rawLogs.length, clearedLogCount]);

  useEffect(() => {
    setClearedLogCount(0);
  }, [status?.startedAt]);

  const visibleLogs = useMemo(
    () => rawLogs.slice(clearedLogCount),
    [rawLogs, clearedLogCount]
  );

  // Sync defaults whenever modal transitions to open
  const prevIsOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current && !isRunning) {
      if (!controlledTargetPage) {
        setTargetPage('all');
      }
      setTargetBrowser(selectedBrowser || 'chromium');
      setTargetMode(defaultMode);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, isRunning, controlledTargetPage, selectedBrowser, defaultMode]);

  useEffect(() => {
    setRunsCount(defaultRuns);
    setRunsDraft(String(defaultRuns));
  }, [defaultRuns]);

  useEffect(() => {
    setWarmCache(defaultWarmCache);
  }, [defaultWarmCache]);

  useEffect(() => {
    setHeadedMode(defaultHeaded);
  }, [defaultHeaded]);

  // Keep preview action in sync with active runner action
  useEffect(() => {
    if (status?.type) {
      setPreviewAction(status.type);
    }
  }, [status?.type]);

  // Fetch existing result file count on open and after runs finish
  useEffect(() => {
    if (!isOpen || isStaticHost) return;
    let active = true;
    fetchResultsCount().then((cnt) => {
      if (active) setResultsCount(cnt);
    });
    return () => {
      active = false;
    };
  }, [isOpen, isRunning, status?.finishedAt, isStaticHost]);

  // Live ticker while modal is open (fast 250ms while running for duration, 15s when idle for "time ago")
  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const interval = setInterval(
      () => setNowMs(Date.now()),
      isRunning ? 250 : 15000
    );
    return () => clearInterval(interval);
  }, [isOpen, isRunning]);

  // Track last-run status history from live status transitions
  useEffect(() => {
    if (!status?.type) return;
    const action = status.type;
    const startedMs = status.startedAt ? new Date(status.startedAt).getTime() : Date.now();
    const finishedMs = status.finishedAt ? new Date(status.finishedAt).getTime() : null;

    setLastRuns((prev) => {
      const nextStatus: ActionLastRun['status'] = status.isRunning
        ? 'running'
        : status.exitCode === 0 && !status.aborted
        ? 'passed'
        : 'failed';
      const ts = finishedMs || startedMs || Date.now();
      const durationMs =
        finishedMs && startedMs ? Math.max(0, finishedMs - startedMs) : prev[action]?.durationMs;

      const existing = prev[action];
      if (
        existing &&
        existing.status === nextStatus &&
        existing.timestamp === ts &&
        existing.durationMs === durationMs
      ) {
        return prev;
      }

      const updated: Record<string, ActionLastRun> = {
        ...prev,
        [action]: {
          action,
          label: ACTION_DISPLAY_NAMES[action] || action,
          status: nextStatus,
          timestamp: ts,
          durationMs,
        },
      };
      try {
        localStorage.setItem(LAST_RUNS_STORAGE_KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, [status?.type, status?.isRunning, status?.finishedAt, status?.exitCode, status?.aborted, status?.startedAt]);

  // Auto-scroll terminal output when enabled
  useEffect(() => {
    if (isOpen && autoScroll) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setIsAtBottom(true);
    }
  }, [isOpen, visibleLogs.length, autoScroll]);

  const handleLogsScroll = () => {
    const el = logsContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 36;
    setIsAtBottom(nearBottom);
    if (nearBottom && !autoScroll) {
      setAutoScroll(true);
    } else if (!nearBottom && autoScroll) {
      setAutoScroll(false);
    }
  };

  const jumpToLatestLogs = () => {
    setAutoScroll(true);
    setIsAtBottom(true);
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleRunsInput = (raw: string) => {
    setRunsDraft(raw);
    if (raw.trim() === '') {
      setRunsValidationMsg('Enter 1–10');
      return;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
      setRunsValidationMsg('Must be 1–10');
      return;
    }
    setRunsValidationMsg(null);
    setRunsCount(parsed);
    onChangeRuns?.(parsed);
  };

  const commitRunsInput = () => {
    const parsed = Number(runsDraft);
    const clamped = Number.isFinite(parsed)
      ? Math.max(1, Math.min(10, Math.round(parsed)))
      : 1;
    setRunsCount(clamped);
    setRunsDraft(String(clamped));
    setRunsValidationMsg(null);
    onChangeRuns?.(clamped);
  };

  const stepRuns = (delta: number) => {
    const next = Math.max(1, Math.min(10, runsCount + delta));
    setRunsCount(next);
    setRunsDraft(String(next));
    setRunsValidationMsg(null);
    onChangeRuns?.(next);
  };

  const handleWarmCacheToggle = () => {
    const next = !warmCache;
    setWarmCache(next);
    onChangeWarmCache?.(next);
  };

  const executeAction = (
    type: TestRunnerActionType,
    overridePage?: string,
    overrideWatchMinutes?: number
  ) => {
    setPreviewAction(type);
    const mins = overrideWatchMinutes ?? watchMinutes;
    onRunTest({
      type,
      pageId: overridePage !== undefined ? overridePage : targetPage,
      browser: type === 'full-monitor' ? 'all' : targetBrowser,
      mode: type === 'full-monitor' ? undefined : targetMode,
      runs: runsCount,
      watchMinutes: type === 'discover-watch' ? mins : undefined,
      warmCache,
      headed: headedMode,
    });
  };

  const triggerAction = (type: TestRunnerActionType, overridePage?: string, overrideWatchMinutes?: number) => {
    pendingRowRef.current = document.activeElement as HTMLElement;
    setPreviewAction(type);
    setPendingRun({ type, overridePage, overrideWatchMinutes });
  };

  const closePendingRun = () => {
    setPendingRun(null);
    requestAnimationFrame(() => pendingRowRef.current?.focus());
  };

  useEffect(() => {
    if (!pendingRun) return;
    const dialog = pendingDialogRef.current;
    if (!dialog) return;
    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog.addEventListener('keydown', handleTab);
    return () => dialog.removeEventListener('keydown', handleTab);
  }, [pendingRun]);

  const handleStopAndSaveWatch = async () => {
    if (stoppingWatch) return;
    setStoppingWatch(true);
    try {
      await stopDiscoverWatch();
    } catch {
      setStoppingWatch(false);
    }
  };

  const runPreviewedAction = () => {
    if (isRunning || isAuthGuideOpen || confirmClearOpen) return;
    if (previewAction === 'clean-results') {
      setConfirmClearOpen(true);
      return;
    }
    if (previewAction === 'auth-save') {
      setIsAuthGuideOpen(true);
      return;
    }
    if (
      previewAction === 'discover' ||
      previewAction === 'discover-fast' ||
      previewAction === 'discover-watch'
    ) {
      triggerAction(previewAction, targetPage === 'all' ? currentPageId : targetPage);
      return;
    }
    if (previewAction === 'full-monitor') {
      triggerAction('full-monitor', targetPage);
      return;
    }
    triggerAction(
      previewAction,
      ALL_PAGES_ACTIONS.has(previewAction) ? 'all' : undefined
    );
  };

  // Global modal keyboard shortcuts: Ctrl+C (abort), Ctrl+Enter (run selected), Escape (close confirm/modal)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingRun) {
          e.preventDefault();
          closePendingRun();
          return;
        }
        if (confirmClearOpen) {
          e.preventDefault();
          setConfirmClearOpen(false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && isRunning) {
        const selection = window.getSelection()?.toString();
        if (!selection) {
          e.preventDefault();
          onAbort?.();
        }
        return;
      }

      if (!pendingRun && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const rows = Array.from(document.querySelectorAll<HTMLElement>('.control-center .runner-command-list .group > button:first-child:not([disabled])'));
        const current = rows.indexOf(document.activeElement as HTMLElement);
        if (current >= 0) {
          e.preventDefault();
          rows[(current + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (pendingRun && !isStaticHost) {
          const run = pendingRun;
          setPendingRun(null);
          if (run.type === 'clean-results') setConfirmClearOpen(true);
          else if (run.type === 'auth-save') setIsAuthGuideOpen(true);
          else executeAction(run.type, run.overridePage, run.overrideWatchMinutes);
          return;
        }
        runPreviewedAction();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Compute detected JSON & MD report URLs from logs with sensible fallbacks
  const { jsonReportUrl, mdReportUrl } = useMemo(() => {
    let foundJson: string | null = null;
    let foundMd: string | null = null;

    for (let i = rawLogs.length - 1; i >= 0; i--) {
      const line = rawLogs[i];
      const matches = line.match(LOG_REPORT_PATH_REGEX);
      if (!matches) continue;
      for (const m of matches) {
        if (!foundJson && m.toLowerCase().endsWith('.json')) {
          foundJson = m;
        }
        if (!foundMd && m.toLowerCase().endsWith('.md')) {
          foundMd = m;
        }
      }
      if (foundJson && foundMd) break;
    }

    return {
      jsonReportUrl: isStaticHost
        ? '/data/index.json'
        : getReportFileUrl(foundJson || 'reports/aggregated.json'),
      mdReportUrl: getReportFileUrl(foundMd || 'reports/summary.md'),
    };
  }, [rawLogs, isStaticHost]);

  // Overall last run for left panel footer
  const overallLastRun = useMemo(() => {
    const entries = Object.values(lastRuns);
    if (entries.length === 0) return null;
    return entries.sort((a, b) => b.timestamp - a.timestamp)[0];
  }, [lastRuns]);

  if (!isOpen) return null;

  const copyTextToClipboard = async (
    text: string,
    target: 'header' | 'logs' | string
  ) => {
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

      if (target === 'header') {
        setCopiedTerminalCmd(true);
        setTimeout(() => setCopiedTerminalCmd(false), 2000);
      } else if (target === 'logs') {
        setCopiedLogs(true);
        setTimeout(() => setCopiedLogs(false), 2000);
      } else {
        setCopiedActionKey(target);
        setTimeout(() => setCopiedActionKey(null), 2000);
      }
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
    }
  };

  const handleSaveLog = () => {
    if (visibleLogs.length === 0) return;
    const blob = new Blob([visibleLogs.join('\n') + '\n'], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vestmind-runner-${new Date().toISOString().replace(/[:.]/g, '-')}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const getCmdForAction = (
    action: TestRunnerActionType,
    overridePage?: string,
    overrideWatchMins?: number
  ) => {
    return buildTerminalCommand(action, {
      pageId: overridePage !== undefined ? overridePage : targetPage,
      browser: targetBrowser,
      mode: targetMode,
      runs: runsCount,
      watchMinutes: overrideWatchMins ?? watchMinutes,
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

  const activeTerminalCommand = getCmdForAction(
    status?.type || previewAction,
    status?.pageId,
    status?.watchMinutes
  );

  // Elapsed timing calculations
  const startedMs = status?.startedAt ? new Date(status.startedAt).getTime() : null;
  const finishedMs = status?.finishedAt ? new Date(status.finishedAt).getTime() : null;
  const elapsedMs =
    startedMs !== null
      ? Math.max(0, (isRunning ? nowMs : finishedMs ?? nowMs) - startedMs)
      : null;

  const scrollToSection = (section: 1 | 2 | 3) => {
    setActiveNavSection(section);
    const ref = section === 1 ? group1Ref : section === 2 ? group2Ref : group3Ref;
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderLastRunBadge = (actionKey: TestRunnerActionType) => {
    const info = lastRuns[actionKey];
    if (!info) return null;

    if (info.status === 'running' && isRunning && status?.type === actionKey) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0">
          <RefreshCw className="w-2.5 h-2.5 animate-spin" />
          <span>Running</span>
        </span>
      );
    }

    const isPass = info.status === 'passed';
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium shrink-0 ${
          isPass
            ? 'bg-emerald-950/70 text-emerald-200 border border-emerald-700/60'
            : 'bg-rose-950/70 text-rose-200 border border-rose-700/60'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            isPass ? 'bg-emerald-400' : 'bg-rose-400'
          }`}
        />
        <span className="truncate">
          {isPass ? 'Passed' : 'Failed'} {formatTimeAgo(info.timestamp, nowMs)}
        </span>
      </span>
    );
  };

  const renderLogContentWithLinks = (text: string, keyPrefix: string) => {
    if (isStaticHost) return text;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    const regex = new RegExp(LOG_REPORT_PATH_REGEX.source, 'gi');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(text.slice(lastIndex, match.index));
      }
      const matchedPath = match[1];
      parts.push(
        <a
          key={`${keyPrefix}-${match.index}`}
          href={getReportFileUrl(matchedPath)}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open ${matchedPath} in new tab`}
          className="inline-flex items-center gap-0.5 underline decoration-sky-400/70 underline-offset-2 text-sky-300 hover:text-sky-200 font-semibold"
        >
          <span>{matchedPath}</span>
          <ExternalLink className="w-2.5 h-2.5 inline shrink-0" />
        </a>
      );
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
      parts.push(text.slice(lastIndex));
    }
    return parts.length > 0 ? parts : text;
  };

  const renderLogLine = (line: string, idx: number) => {
    const prefixMatch = line.match(LOG_PREFIX_REGEX);
    const prefix = prefixMatch ? prefixMatch[1] : null;
    const body = prefixMatch ? prefixMatch[2] : line;

    const lower = line.toLowerCase();
    const isErr =
      prefix === '[STDERR]' ||
      prefix === '[Runner ERR]' ||
      lower.includes('aborted') ||
      lower.includes('⛔') ||
      lower.includes('failed') ||
      lower.includes('error:') ||
      /exit(?:ed with)? code [1-9]/i.test(line);

    const isWarn =
      !isErr &&
      (prefix === '[Runner WARN]' ||
        lower.includes('warn') ||
        lower.includes('⚠') ||
        lower.includes('deprecated') ||
        lower.includes('skipped') ||
        lower.includes('expired'));

    const isSuccess =
      !isErr &&
      !isWarn &&
      (lower.includes('passed') ||
        lower.includes('✓') ||
        lower.includes('completed') ||
        lower.includes('successfully') ||
        lower.includes('ok ') ||
        /exit(?:ed with)? code 0/i.test(line));

    const isWatchProgress =
      !isErr && !isWarn && Boolean(prefix && prefix.startsWith('[DOM Watch'));

    const bodyClass = isErr
      ? 'text-rose-400 font-medium'
      : isWarn
      ? 'text-amber-300'
      : isWatchProgress
      ? 'text-teal-300 font-medium'
      : isSuccess
      ? 'text-emerald-400'
      : 'text-slate-300';

    const prefixClass =
      prefix === '[STDERR]' || prefix === '[Runner ERR]'
        ? 'text-rose-500/80 font-semibold mr-1.5'
        : prefix === '[Runner WARN]'
        ? 'text-amber-500/80 font-semibold mr-1.5'
        : prefix && prefix.startsWith('[DOM Watch')
        ? 'text-teal-400 font-semibold mr-1.5'
        : 'text-slate-500 font-semibold mr-1.5 select-none';

    return (
      <div key={idx} className="leading-relaxed break-words">
        {prefix && <span className={prefixClass}>{prefix}</span>}
        <span className={bodyClass}>
          {renderLogContentWithLinks(body, `line-${idx}`)}
        </span>
      </div>
    );
  };

  const neutralRowClass = `flex-1 flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-750 border border-slate-300 dark:border-slate-700/80 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left ${FOCUS_RING}`;
  const neutralTagClass =
    'text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700 shrink-0';
  const primaryTagClass =
    'text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-800/90 text-slate-200 border border-slate-700 shrink-0';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="runner-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-xs"
    >
      <div
        ref={containerRef}
        className="control-center relative bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-[96vw] xl:max-w-7xl h-[92vh] max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="sr-only" aria-live="polite">{isRunning ? `${ACTION_DISPLAY_NAMES[status?.type || previewAction]} running` : status?.finishedAt ? `${ACTION_DISPLAY_NAMES[status.type || previewAction]} finished` : 'Runner ready'}</div>
        {/* ========================================================
            TOP HEADER: Title + Live Run Status + Stop + Close
           ======================================================== */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50 dark:bg-[#19253B] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`p-2 rounded-lg shrink-0 ${
                isRunning
                  ? 'bg-amber-600 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {isRunning ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <SlidersHorizontal className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 id="runner-modal-title" className="text-sm font-bold text-slate-900 dark:text-[#F1F5F9]">
                  VestMind Monitoring Suite — Control Center
                </h3>
                {isRunning ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950 text-amber-200 border border-amber-700 font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span>
                      Running: {status?.type}
                      {elapsedMs !== null ? ` (${formatDurationMs(elapsedMs)})` : ''}
                    </span>
                  </span>
                ) : status?.aborted ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950 text-rose-200 border border-rose-700 font-semibold flex items-center gap-1">
                    <AlertOctagon className="w-3 h-3" />
                    <span>
                      Stopped{elapsedMs !== null ? ` · ${formatDurationMs(elapsedMs)}` : ''}
                    </span>
                  </span>
                ) : status?.finishedAt ? (
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded font-semibold flex items-center gap-1 border ${
                      isPass
                        ? 'bg-emerald-950 text-emerald-200 border-emerald-700'
                        : 'bg-rose-950 text-rose-200 border-rose-700'
                    }`}
                  >
                    {isPass ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                    <span>
                      {isPass ? 'Passed' : `Exit ${status.exitCode ?? 1}`}
                      {elapsedMs !== null ? ` · ${formatDurationMs(elapsedMs)}` : ''}
                    </span>
                  </span>
                ) : (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800 font-semibold">
                    Ready
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                Workspace: <code className="text-slate-700 dark:text-slate-300 font-semibold">{PROJECT_DIR}</code>
              </p>
              {(isRunning || status?.finishedAt) && (
                <div className="mt-1.5 w-full max-w-xl" aria-label="Runner progress">
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400 mb-1">
                    <span>{status?.currentLabel || 'Preparing run'}</span>
                    <span>{status?.currentStep ?? 0}/{status?.totalSteps ?? 0} · {status?.progressPercent ?? 0}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={status?.progressPercent ?? 0}>
                    <div className={`h-full transition-all duration-300 ${(status?.exitCode ?? 0) === 0 && status?.finishedAt ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${Math.max(0, Math.min(100, status?.progressPercent ?? 0))}%` }} />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDiscoverSessionRunning && (
              <button
                type="button"
                disabled={stoppingWatch}
                onClick={handleStopAndSaveWatch}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white shadow-xs transition-colors ${FOCUS_RING}`}
                title="Gracefully end DOM watch and save all captured elements"
              >
                {stoppingWatch ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{stoppingWatch ? 'Saving...' : 'Stop & Save Scan'}</span>
              </button>
            )}

            {isRunning && onAbort && (
              <button
                type="button"
                onClick={onAbort}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors ${FOCUS_RING}`}
                title="Stop running execution (Ctrl+C)"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            )}

            {/* Status indicator icon in top right: Checkmark for pass, cross for fail */}
            {!isRunning && status?.finishedAt && (
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                  isPass
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-600/60'
                    : 'bg-rose-950/80 text-rose-300 border-rose-600/60'
                }`}
                title={isPass ? 'Execution completed successfully (Passed)' : `Execution failed with exit code ${status.exitCode ?? 1}`}
              >
                {isPass ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Passed</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>Failed (Exit {status.exitCode ?? 1})</span>
                  </>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Runner Window"
              className={`p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${FOCUS_RING}`}
              title="Close Runner Window (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ========================================================
            EXECUTION PARAMETERS BAR (Plain-language labels + flags)
           ======================================================== */}
        <div className="px-6 py-2.5 bg-slate-100/90 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end text-xs shrink-0">
          {/* 1. Target Page */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="runner-page-select"
              className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200"
            >
              <span>Target Page</span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">PAGE=</span>
            </label>
            <select
              id="runner-page-select"
              disabled={isRunning}
              value={targetPage}
              onChange={(e) => setTargetPage(e.target.value)}
              className={`relative z-10 cursor-pointer px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono text-xs ${FOCUS_RING}`}
            >
              <option value="all" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">All {availablePages.length} Pages</option>
              {availablePages.map((p) => (
                <option key={p.id} value={p.id} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          </div>

          {/* 2. Browser */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="runner-browser-select"
              className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200"
            >
              <span>Browser Engine</span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">--project</span>
            </label>
            <select
              id="runner-browser-select"
              disabled={isRunning}
              value={targetBrowser}
              onChange={(e) => setTargetBrowser(e.target.value)}
              className={`relative z-10 cursor-pointer px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono text-xs ${FOCUS_RING}`}
            >
              {BROWSER_TARGETS.map((b) => (
                <option key={b.value} value={b.value} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Auth Session / Mode Selector (Public, Authenticated, Both) */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              <span>Auth Session</span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                MODE={targetMode}
              </span>
            </div>
            <div
              role="group"
              aria-label="Auth Session Mode"
              className="inline-flex h-[34px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5 text-xs shadow-xs"
            >
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setTargetMode('public')}
                title="Public mode (clean context, no authentication state sent)"
                className={`flex-1 rounded-md px-2 py-1 font-medium transition-all ${FOCUS_RING} ${
                  targetMode === 'public'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Public
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setTargetMode('auth')}
                title="Authenticated mode enabled (sends .auth/vest.json storageState)"
                className={`flex-1 rounded-md px-2 py-1 font-medium transition-all ${FOCUS_RING} ${
                  targetMode === 'auth'
                    ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Auth
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setTargetMode('both')}
                title="Test both Public and Authenticated modes"
                className={`flex-1 rounded-md px-2 py-1 font-medium transition-all ${FOCUS_RING} ${
                  targetMode === 'both'
                    ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Both
              </button>
            </div>
          </div>

          {/* 4. Runs 1-10 Stepper with validation */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="runner-runs-input"
              className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200"
            >
              <span>Samples</span>
              <span
                className={`text-[10px] font-mono ${
                  runsValidationMsg
                    ? 'text-rose-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {runsValidationMsg || 'RUNS=1–10'}
              </span>
            </label>
            <div
              className={`flex items-center rounded-lg bg-white dark:bg-slate-950 border overflow-hidden ${
                runsValidationMsg
                  ? 'border-rose-500'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <button
                type="button"
                disabled={isRunning || runsCount <= 1}
                onClick={() => stepRuns(-1)}
                aria-label="Decrease runs"
                title="Decrease run count"
                className={`px-2 py-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors ${FOCUS_RING}`}
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                id="runner-runs-input"
                type="number"
                min={1}
                max={10}
                disabled={isRunning}
                value={runsDraft}
                onChange={(e) => handleRunsInput(e.target.value)}
                onBlur={commitRunsInput}
                aria-label="Number of runs between 1 and 10"
                className="w-full text-center bg-transparent text-slate-900 dark:text-slate-100 font-mono text-xs py-1.5 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button
                type="button"
                disabled={isRunning || runsCount >= 10}
                onClick={() => stepRuns(1)}
                aria-label="Increase runs"
                title="Increase run count"
                className={`px-2 py-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors ${FOCUS_RING}`}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 5. Cache Switch (Cold Baseline vs Warm Cache) */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              <span>Warm Cache</span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                WARM_CACHE={warmCache ? '1' : '0'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={warmCache}
              disabled={isRunning}
              onClick={handleWarmCacheToggle}
              title="Toggle between isolated Cold Baseline (Off) and Warm Cache (On)"
              className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                warmCache
                  ? 'bg-amber-950/50 border-amber-700 text-amber-100 font-semibold'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium'
              } ${FOCUS_RING}`}
            >
              <span>{warmCache ? 'Warm On' : 'Cold Baseline'}</span>
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  warmCache ? 'bg-amber-500' : 'bg-slate-400 dark:bg-slate-700'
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

          {/* 6. Headed Window Switch */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              <span>Headed Window</span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {headedMode ? '--headed' : 'headless'}
              </span>
            </div>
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
              title="Show visible browser window while running tests"
              className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                headedMode
                  ? 'bg-sky-950/50 border-sky-700 text-sky-100 font-semibold'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium'
              } ${FOCUS_RING}`}
            >
              <span>{headedMode ? 'Visible' : 'Headless'}</span>
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  headedMode ? 'bg-sky-500' : 'bg-slate-400 dark:bg-slate-700'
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

        {/* ========================================================
            SIDE-BY-SIDE MAIN VIEW:
            LEFT: Sticky Nav + Command List + Summary Footer
            RIGHT: Terminal Screen + Report Links
           ======================================================== */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* LEFT COLUMN */}
          <div className="lg:col-span-5 flex flex-col h-full min-h-0 bg-slate-50 dark:bg-slate-950/80 border-r border-slate-200 dark:border-slate-800">
            {/* Sticky Section Jump Nav */}
            <nav
              aria-label="Command categories"
              className="sticky top-0 z-10 flex items-center gap-1.5 px-4 py-2 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 shrink-0"
            >
              {(
                [
                  { id: 1, label: '1. Tests' },
                  { id: 2, label: '2. Discovery & Auth' },
                  { id: 3, label: '3. Maintenance' },
                ] as const
              ).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    activeNavSection === sec.id
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  } ${FOCUS_RING}`}
                >
                  {sec.label}
                </button>
              ))}
            </nav>

            {/* Scrollable Command Groups */}
            <div className="runner-command-list flex-1 overflow-y-auto runner-scrollbar p-4 space-y-4 min-h-0">
              {/* GROUP 1: Core Test & Audit Commands */}
              <div
                ref={group1Ref}
                className="space-y-2 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs scroll-mt-3"
              >
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Play className="w-3.5 h-3.5 text-emerald-500 fill-current" />
                    <span>1. Core Test &amp; Audit ({resolvedPageLabel})</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">6 Commands</span>
                </div>

                <div className="flex flex-col gap-2">
                  {/* 1.1 Full Monitoring Run */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('full-monitor', targetPage)}
                      className={`flex-1 flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left ${FOCUS_RING}`}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Play className="w-3.5 h-3.5 fill-current shrink-0 text-emerald-300" />
                        <span className="truncate">Full Monitoring Run</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('full-monitor')}
                        <span className={primaryTagClass}>Full Suite</span>
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-200/70 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="full-monitor"
                      actionLabel="Full Monitoring Run"
                      tooltipTitle="Full Monitoring Run"
                      tooltipDescription="Collects all configured monitoring coverage, analyzes the generated batch, validates diagnostics, synchronizes local dashboard data, and refreshes the dashboard only after successful validation."
                      tooltipPoints={[
                        'Phase 2: Capabilities Probe',
                        'Phase 1: Element Baselines',
                        'Phase 3: Core Web Vitals (INP, LCP, CLS)',
                        'Phase 6: Accessibility Audits (WCAG)',
                        'Phase 7: Dashboard JSON Aggregation',
                      ]}
                      tooltipColor="text-emerald-400"
                      copied={copiedActionKey === 'full-monitor'}
                      onCopy={() => {
                        setPreviewAction('full-monitor');
                        copyTextToClipboard(getCmdForAction('full-monitor', 'all'), 'full-monitor');
                      }}
                    />
                  </div>

                  {/* 1.2 Run Performance Benchmark */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('vitals')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Play className="w-3.5 h-3.5 fill-current shrink-0 text-blue-400" />
                        <span className="truncate">
                          Performance ({runsCount} {runsCount === 1 ? 'run' : 'runs'}
                          {warmCache ? ', Warm' : ''})
                        </span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('vitals')}
                        <span className={primaryTagClass}>Core Vitals</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="vitals"
                      actionLabel="Performance Benchmark"
                      tooltipTitle="Performance Benchmark (Web Vitals)"
                      tooltipDescription="Runs isolated browser sessions to measure Core Web Vitals, Navigation Timing breakdowns, and network footprint with scripted INP interactions."
                      tooltipPoints={[
                        'LCP, INP, CLS, TTFB, and FCP',
                        'CDP Network & CPU throttling on Chromium',
                        'Navigation timing waterfall & payload bytes',
                      ]}
                      tooltipColor="text-blue-400"
                      copied={copiedActionKey === 'vitals'}
                      onCopy={() => {
                        setPreviewAction('vitals');
                        copyTextToClipboard(getCmdForAction('vitals'), 'vitals');
                      }}
                    />
                  </div>

                  {/* 1.3 Run A11y Audit */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('accessibility')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Eye className="w-3.5 h-3.5 shrink-0 text-purple-400" />
                        <span className="truncate">Run A11y Audit</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('accessibility')}
                        <span className={primaryTagClass}>WCAG Audit</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="accessibility"
                      actionLabel="Run A11y Audit"
                      tooltipTitle="Accessibility Audit (WCAG)"
                      tooltipDescription="Scans the page using @axe-core/playwright on a clean load to detect WCAG 2.0 / 2.1 A and AA compliance issues without distorting performance metrics."
                      tooltipPoints={[
                        'Categorized by Critical, Serious, Moderate, and Minor',
                        'Surfaces affected selectors and failure summaries',
                      ]}
                      tooltipColor="text-purple-400"
                      copied={copiedActionKey === 'accessibility'}
                      onCopy={() => {
                        setPreviewAction('accessibility');
                        copyTextToClipboard(getCmdForAction('accessibility'), 'accessibility');
                      }}
                    />
                  </div>

                  {/* 1.4 Run Element Check */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('elements')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <CheckSquare className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                        <span className="truncate">Run Element Check</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('elements')}
                        <span className={primaryTagClass}>DOM Baseline</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="elements"
                      actionLabel="Run Element Check"
                      tooltipTitle="Run Element Check (Phase 1 Baseline)"
                      tooltipDescription="Verifies that all baseline DOM selectors defined in config/pages.json are present, visible, and interactable."
                      tooltipPoints={[
                        'Uses parallel soft assertions (expect.soft)',
                        'Catches broken selectors and missing nodes in ~5–10s',
                      ]}
                      tooltipColor="text-rose-400"
                      copied={copiedActionKey === 'elements'}
                      onCopy={() => {
                        setPreviewAction('elements');
                        copyTextToClipboard(getCmdForAction('elements'), 'elements');
                      }}
                    />
                  </div>

                  {/* 1.5 Probe Browser Capabilities */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('probe', 'all')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Cpu className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span className="truncate">Probe Browser Capabilities</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('probe')}
                        <span className={neutralTagClass}>Engine Probe</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="probe"
                      actionLabel="Probe Browser Capabilities"
                      tooltipTitle="Probe Browser Capabilities"
                      tooltipDescription="Boots Chromium, Firefox, and WebKit to feature-detect what APIs and speed meters each engine genuinely supports."
                      tooltipPoints={[
                        'Validates CDP throttling support',
                        'Checks supported PerformanceObserver entry types',
                      ]}
                      tooltipColor="text-indigo-400"
                      copied={copiedActionKey === 'probe'}
                      onCopy={() => {
                        setPreviewAction('probe');
                        copyTextToClipboard(getCmdForAction('probe', 'all'), 'probe');
                      }}
                    />
                  </div>

                  {/* 1.6 Run All Stages for Target Page */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('page')}
                      className={`flex-1 flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-100 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 border border-emerald-300 dark:border-emerald-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left ${FOCUS_RING}`}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Play className="w-3.5 h-3.5 text-emerald-500 fill-current shrink-0" />
                        <span className="truncate">All Stages: {resolvedPageLabel}</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('page')}
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-200 text-emerald-950 dark:bg-emerald-900 dark:text-emerald-100 border border-emerald-400/40 shrink-0">
                          Single Page
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="page"
                      actionLabel={`Run All Stages for ${resolvedPageLabel}`}
                      tooltipTitle={`Run All Stages for ${resolvedPageLabel}`}
                      tooltipDescription={`Executes Element Baseline verification, Performance Benchmarking, and Accessibility WCAG audit specifically for ${resolvedPageLabel}.`}
                      tooltipPoints={[
                        'Runs test:elements, test:perf, and test:a11y',
                        'Refreshes dashboard JSON automatically',
                      ]}
                      tooltipColor="text-emerald-400"
                      copied={copiedActionKey === 'page'}
                      onCopy={() => {
                        setPreviewAction('page');
                        copyTextToClipboard(getCmdForAction('page'), 'page');
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* GROUP 2: Interactive DOM Discovery & Auth Session */}
              <div
                ref={group2Ref}
                className="space-y-2 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs scroll-mt-3"
              >
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-teal-400" />
                    <span>2. DOM Discovery &amp; Auth Session</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">5 Commands</span>
                </div>

                <div className="flex flex-col gap-2">
                  {/* 2.0 Interactive Watch (Configurable 1–10m @ 0.5s polling, stops on command) */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() =>
                        triggerAction(
                          'discover-watch',
                          targetPage === 'all' ? currentPageId : targetPage
                        )
                      }
                      className={`flex-1 flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-teal-950 dark:text-teal-100 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/70 border border-teal-300 dark:border-teal-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left ${FOCUS_RING}`}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Compass className="w-3.5 h-3.5 text-teal-500 dark:text-teal-400 shrink-0" />
                        <span className="truncate">
                          Interactive Watch (max {watchMinutes}m)
                        </span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('discover-watch')}
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-teal-200 text-teal-950 dark:bg-teal-900 dark:text-teal-100 border border-teal-400/40 shrink-0">
                          0.5s Watch
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-teal-400/80 shrink-0" />
                      </div>
                    </button>

                    {/* Configurable max watch duration stepper (1–10m) */}
                    <div
                      className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 overflow-hidden shrink-0"
                      title="Max interactive watch duration (1–10 minutes)"
                    >
                      <button
                        type="button"
                        disabled={isRunning || watchMinutes <= 1}
                        onClick={() => setWatchMinutes((m) => Math.max(1, m - 1))}
                        aria-label="Decrease watch minutes"
                        title="Decrease watch duration"
                        className={`px-1.5 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors ${FOCUS_RING}`}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-1.5 font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 select-none">
                        {watchMinutes}m
                      </span>
                      <button
                        type="button"
                        disabled={isRunning || watchMinutes >= 10}
                        onClick={() => setWatchMinutes((m) => Math.min(10, m + 1))}
                        aria-label="Increase watch minutes"
                        title="Increase watch duration"
                        className={`px-1.5 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors ${FOCUS_RING}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <RowSecondaryActions
                      actionKey="discover-watch"
                      actionLabel="Interactive Watch"
                      tooltipTitle="Interactive DOM Watch (Configurable 1–10m @ 0.5s)"
                      tooltipDescription="Opens a visible browser window and scans for newly rendered elements, dropdowns, modals, and tabs every 0.5 seconds while you click around. Ends cleanly on your command and saves everything seen."
                      tooltipPoints={[
                        'Adjustable 1–10 minute max ceiling (default 2m)',
                        'Scans DOM every 0.5s so closed mid-session overlays are kept',
                        'Click "Stop & Save Scan", close browser, or Ctrl+C anytime',
                      ]}
                      tooltipColor="text-teal-400"
                      copied={copiedActionKey === 'discover-watch'}
                      onCopy={() => {
                        setPreviewAction('discover-watch');
                        copyTextToClipboard(
                          getCmdForAction(
                            'discover-watch',
                            targetPage === 'all' ? currentPageId : targetPage
                          ),
                          'discover-watch'
                        );
                      }}
                    />
                  </div>

                  {/* 2.1 Discover Dynamic DOM */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() =>
                        triggerAction('discover', targetPage === 'all' ? currentPageId : targetPage)
                      }
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Compass className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                        <span className="truncate">Discover Dynamic DOM</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('discover')}
                        <span className={neutralTagClass}>15s Observer</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="discover"
                      actionLabel="Discover Dynamic DOM"
                      tooltipTitle="Discover Dynamic DOM (15s Mutation Observer)"
                      tooltipDescription="Launches a browser session with a 15-second MutationObserver to detect interactive components and overlays rendered after hydration."
                      tooltipPoints={[
                        'Generates resilient locators & region metadata',
                        'Saves candidate elements to approve in DOM Discovery',
                      ]}
                      tooltipColor="text-teal-400"
                      copied={copiedActionKey === 'discover'}
                      onCopy={() => {
                        setPreviewAction('discover');
                        copyTextToClipboard(
                          getCmdForAction('discover', targetPage === 'all' ? currentPageId : targetPage),
                          'discover'
                        );
                      }}
                    />
                  </div>

                  {/* 2.2 Fast Static Scan */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() =>
                        triggerAction(
                          'discover-fast',
                          targetPage === 'all' ? currentPageId : targetPage
                        )
                      }
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">Fast Static Scan</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('discover-fast')}
                        <span className={neutralTagClass}>Static Scan</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="discover-fast"
                      actionLabel="Fast Static Scan"
                      tooltipTitle="Fast Static Scan (--no-monitor)"
                      tooltipDescription="Analyzes elements present at initial page load without waiting through the 15-second mutation window."
                      tooltipPoints={[
                        'Completes in under 3 seconds',
                        'Skips delayed transitions and late-loading widgets',
                      ]}
                      tooltipColor="text-sky-400"
                      copied={copiedActionKey === 'discover-fast'}
                      onCopy={() => {
                        setPreviewAction('discover-fast');
                        copyTextToClipboard(
                          getCmdForAction('discover-fast', targetPage === 'all' ? currentPageId : targetPage),
                          'discover-fast'
                        );
                      }}
                    />
                  </div>

                  {/* 2.3 Build Auth (.env) */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('auth-build', 'all')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">Build Auth (.env)</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('auth-build')}
                        <span className={neutralTagClass}>Token Build</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="auth-build"
                      actionLabel="Build Auth (.env)"
                      tooltipTitle="Build Auth State (.env)"
                      tooltipDescription="Generates .auth/vest.json containing vestmindSSOToken and portfolioPulseToken from your secret VEST_TOKEN env variable."
                      tooltipPoints={[
                        'Reads VEST_TOKEN safely without printing to logs',
                        'Allows protected pages to run',
                      ]}
                      tooltipColor="text-amber-400"
                      copied={copiedActionKey === 'auth-build'}
                      onCopy={() => {
                        setPreviewAction('auth-build');
                        copyTextToClipboard(getCmdForAction('auth-build', 'all'), 'auth-build');
                      }}
                    />
                  </div>

                  {/* 2.4 Save Auth (CDP 9222) */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('auth-save', 'all')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <KeyRound className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        <span className="truncate">Save Auth (CDP 9222)</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('auth-save')}
                        <span className={neutralTagClass}>Session Export</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="auth-save"
                      actionLabel="Save Auth (CDP 9222)"
                      tooltipTitle="Save Auth State via CDP (Port 9222)"
                      tooltipDescription="Connects over Chrome DevTools Protocol to an existing browser logged into VestMind and exports .auth/vest.json."
                      tooltipPoints={[
                        'Respects Google sign-in and OTP security policies',
                        'Opens step-by-step launch instructions modal',
                      ]}
                      tooltipColor="text-orange-400"
                      copied={copiedActionKey === 'auth-save'}
                      onCopy={() => {
                        setPreviewAction('auth-save');
                        copyTextToClipboard(getCmdForAction('auth-save', 'all'), 'auth-save');
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* GROUP 3: Dashboard Data & Maintenance */}
              <div
                ref={group3Ref}
                className="space-y-2 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs scroll-mt-3"
              >
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-emerald-400" />
                    <span>3. Dashboard Data &amp; Maintenance</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">4 Commands</span>
                </div>

                <div className="flex flex-col gap-2">
                  {/* 3.1 Refresh Dashboard Data */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('emit-dashboard', 'all')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <RefreshCw className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">Refresh Dashboard Data</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('emit-dashboard')}
                        <span className={neutralTagClass}>Sync Metrics</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="emit-dashboard"
                      actionLabel="Refresh Dashboard Data"
                      tooltipTitle="Refresh Dashboard Data"
                      tooltipDescription="Parses raw benchmark JSON files in results/, computes medians and deltas, and syncs index.json and page data into public/data/."
                      tooltipColor="text-emerald-400"
                      copied={copiedActionKey === 'emit-dashboard'}
                      onCopy={() => {
                        setPreviewAction('emit-dashboard');
                        copyTextToClipboard(
                          getCmdForAction('emit-dashboard', 'all'),
                          'emit-dashboard'
                        );
                      }}
                    />
                  </div>

                  {/* 3.2 Load Mock Demo Data */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('emit-sample', 'all')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">Load Mock Demo Data</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('emit-sample')}
                        <span className={neutralTagClass}>Demo Data</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="emit-sample"
                      actionLabel="Load Mock Demo Data"
                      tooltipTitle="Load Mock Demo Data"
                      tooltipDescription="Generates realistic offline mock benchmark runs and history trends across all 6 pages."
                      tooltipColor="text-sky-400"
                      copied={copiedActionKey === 'emit-sample'}
                      onCopy={() => {
                        setPreviewAction('emit-sample');
                        copyTextToClipboard(getCmdForAction('emit-sample', 'all'), 'emit-sample');
                      }}
                    />
                  </div>

                  {/* 3.3 Generate HTML/MD Report — consistent neutral fill, no selected tint */}
                  <div className="group flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => triggerAction('report', 'all')}
                      className={neutralRowClass}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <FileText className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span className="truncate">Generate HTML/MD Report</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {renderLastRunBadge('report')}
                        <span className={neutralTagClass}>HTML &amp; MD</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                    <RowSecondaryActions
                      actionKey="report"
                      actionLabel="Generate HTML/MD Report"
                      tooltipTitle="Generate HTML & Markdown Reports"
                      tooltipDescription="Compiles aggregated metrics into standalone human-readable reports: reports/summary.md and reports/summary.html."
                      tooltipColor="text-indigo-400"
                      copied={copiedActionKey === 'report'}
                      onCopy={() => {
                        setPreviewAction('report');
                        copyTextToClipboard(getCmdForAction('report', 'all'), 'report');
                      }}
                    />
                  </div>

                  {/* 3.4 Clear History / Results — separated with extra spacing & confirm dialog */}
                  <div className="mt-4 pt-3.5 border-t border-slate-200 dark:border-slate-800/90">
                    <div className="group flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => triggerAction('clean-results', 'all')}
                        className={`flex-1 flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-800 disabled:opacity-50 rounded-lg shadow-xs transition-colors text-left ${FOCUS_RING}`}
                      >
                        <span className="flex items-center gap-2 min-w-0 flex-1">
                          <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span className="truncate">
                            Clear History / Results ({resultsCount})
                          </span>
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {renderLastRunBadge('clean-results')}
                          <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-rose-200 text-rose-950 dark:bg-rose-900/90 dark:text-rose-100 border border-rose-400/40 shrink-0">
                            Reset Data
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-rose-400/80 shrink-0" />
                        </div>
                      </button>
                      <RowSecondaryActions
                        actionKey="clean-results"
                        actionLabel="Clear History / Results"
                        tooltipTitle="Clear History & Results"
                        tooltipDescription="Deletes all raw test result JSON files in results/ and reports/ to reset benchmarks after confirmation."
                        tooltipColor="text-rose-400"
                        copied={copiedActionKey === 'clean-results'}
                        onCopy={() => {
                          setPreviewAction('clean-results');
                          copyTextToClipboard(
                            getCmdForAction('clean-results', 'all'),
                            'clean-results'
                          );
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Pinned Left-Panel Footer: Last-run Summary + Keyboard Hint */}
            <div className="shrink-0 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/95 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0 text-slate-600 dark:text-slate-300">
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {overallLastRun ? (
                  <span className="truncate">
                    <span className="font-semibold">Last:</span> {overallLastRun.label} ·{' '}
                    <span
                      className={
                        overallLastRun.status === 'passed'
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : overallLastRun.status === 'running'
                          ? 'text-amber-500 font-semibold'
                          : 'text-rose-500 dark:text-rose-400 font-semibold'
                      }
                    >
                      {overallLastRun.status === 'passed'
                        ? 'Passed'
                        : overallLastRun.status === 'running'
                        ? 'Running'
                        : 'Failed'}
                    </span>
                    {overallLastRun.durationMs !== undefined
                      ? ` (${formatDurationMs(overallLastRun.durationMs)})`
                      : ''}{' '}
                    · {formatTimeAgo(overallLastRun.timestamp, nowMs)}
                  </span>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400 truncate">
                    No runs recorded yet in this browser
                  </span>
                )}
              </div>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0 hidden sm:inline">
                Ctrl+Enter to run
              </span>
            </div>
          </div>

          {/* --------------------------------------------------------
              RIGHT COLUMN: Terminal Screen + Expandable Command + Report Actions
             -------------------------------------------------------- */}
          <div className="lg:col-span-7 flex flex-col h-full bg-slate-950 text-slate-200 min-h-0 border-l border-slate-900 relative">
            {/* Terminal Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-mono font-bold text-slate-100 uppercase tracking-wider">
                  Live Terminal Output
                </span>
              </div>

              {/* Action Controls in Terminal Header */}
              <div className="flex items-center gap-2 flex-wrap">
                {/* Shell Type Selector Toggle */}
                <div className="inline-flex rounded-lg p-0.5 bg-slate-800 border border-slate-700 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => setShellType('powershell')}
                    className={`px-2 py-0.5 rounded-md transition-colors ${
                      shellType === 'powershell'
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    } ${FOCUS_RING}`}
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
                    } ${FOCUS_RING}`}
                    title="Generate Bash syntax"
                  >
                    Bash
                  </button>
                  <button type="button" onClick={() => setShellType('cmd')} className={`px-2 py-0.5 rounded-md transition-colors ${shellType === 'cmd' ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'} ${FOCUS_RING}`} title="Generate Windows Command Prompt syntax">CMD</button>
                </div>

                {/* Single Primary "Copy Terminal Command" Button */}
                <button
                  type="button"
                  onClick={() => copyTextToClipboard(activeTerminalCommand, 'header')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-all ${
                    copiedTerminalCmd
                      ? 'bg-emerald-600 text-white font-bold ring-2 ring-emerald-400'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  } ${FOCUS_RING}`}
                  title={`Copies full command: ${activeTerminalCommand}`}
                >
                  {copiedTerminalCmd ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Terminal Command</span>
                    </>
                  )}
                </button>

                {/* Stop & Save button for interactive DOM watch */}
                {isDiscoverSessionRunning && (
                  <button
                    type="button"
                    disabled={stoppingWatch}
                    onClick={handleStopAndSaveWatch}
                    className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white shadow-xs transition-colors ${FOCUS_RING}`}
                    title="Gracefully end DOM watch and save captured elements"
                  >
                    {stoppingWatch ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3" />
                    )}
                    <span>{stoppingWatch ? 'Saving...' : 'Stop & Save'}</span>
                  </button>
                )}

                {/* Stop button if running */}
                {isRunning && onAbort && (
                  <button
                    type="button"
                    onClick={onAbort}
                    className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors ${FOCUS_RING}`}
                    title="Stop running test (Ctrl+C)"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Stop</span>
                  </button>
                )}
              </div>
            </div>

            {isStaticHost && (
              <div className="px-4 py-2 bg-indigo-950/70 border-b border-indigo-800/70 text-[11px] text-indigo-200 flex items-center justify-between gap-2 shrink-0">
                <span>
                  <strong className="text-indigo-100">Static / CI Hosted Mode:</strong> Remote
                  Playwright execution is handled by GitHub Actions (
                  <code className="text-indigo-300">.github/workflows/perf-audit.yml</code>). Click
                  any command to preview and copy it for your local terminal.
                </span>
              </div>
            )}

            {/* Expandable Command Preview Banner (click to wrap, full-text tooltip, no duplicate Copy) */}
            <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-start justify-between gap-2 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setIsCmdExpanded((prev) => !prev)}
                aria-expanded={isCmdExpanded}
                title={activeTerminalCommand}
                className={`flex items-start gap-2 flex-1 min-w-0 text-left rounded-md px-1.5 py-1 hover:bg-slate-800/80 transition-colors cursor-pointer ${FOCUS_RING}`}
              >
                <Code2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div
                  className={`font-mono text-[11px] flex-1 min-w-0 text-slate-300 ${
                    isCmdExpanded ? 'whitespace-pre-wrap break-all' : 'truncate'
                  }`}
                >
                  <span className="text-slate-500 font-semibold select-none">
                    {shellType === 'powershell' ? 'PS> ' : shellType === 'cmd' ? 'C:\\> ' : '$ '}
                  </span>
                  <span className="text-sky-300 selection:bg-sky-800">
                    {activeTerminalCommand}
                  </span>
                </div>
                <span className="text-slate-400 shrink-0 mt-0.5" aria-hidden="true">
                  {isCmdExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>
            </div>

            {/* Terminal Log Toolbar (Clear / Copy Log / Save Log / Auto-scroll) */}
            <div className="px-4 py-1.5 bg-slate-900/60 border-b border-slate-800/80 flex items-center justify-between gap-2 text-[11px] shrink-0">
              <div className="flex items-center gap-2 text-slate-400 font-mono">
                <span>{visibleLogs.length} lines</span>
                <span className="text-slate-700">·</span>
                <button
                  type="button"
                  onClick={() => setAutoScroll((prev) => !prev)}
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                    autoScroll
                      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                      : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                  } ${FOCUS_RING}`}
                  title="Toggle automatic scroll to latest line"
                >
                  Auto-scroll: {autoScroll ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={visibleLogs.length === 0}
                  onClick={() => setClearedLogCount(rawLogs.length)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 disabled:opacity-40 transition-colors ${FOCUS_RING}`}
                  title="Clear visible terminal output"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear output</span>
                </button>

                <button
                  type="button"
                  disabled={visibleLogs.length === 0}
                  onClick={() => copyTextToClipboard(visibleLogs.join('\n'), 'logs')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 disabled:opacity-40 transition-colors ${FOCUS_RING}`}
                  title="Copy terminal output to clipboard"
                >
                  {copiedLogs ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy log</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={visibleLogs.length === 0}
                  onClick={handleSaveLog}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 disabled:opacity-40 transition-colors ${FOCUS_RING}`}
                  title="Download terminal output as .log file"
                >
                  <Download className="w-3 h-3" />
                  <span>Save log</span>
                </button>
              </div>
            </div>

            {/* Streaming Terminal Output */}
            <div
              ref={logsContainerRef}
              onScroll={handleLogsScroll}
              className="flex-1 overflow-y-auto runner-scrollbar p-4 font-mono text-xs space-y-1 min-h-0 bg-slate-950 relative"
            >
              {visibleLogs.length === 0 ? (
                <div className="text-slate-500 text-center py-16 space-y-2">
                  <Terminal className="w-8 h-8 text-slate-700 mx-auto" />
                  <div className="text-slate-300 font-medium">Ready for execution</div>
                  <div className="text-[11px] text-slate-500 max-w-md mx-auto leading-relaxed">
                    Click any command on the left to execute, press{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      Ctrl+Enter
                    </kbd>{' '}
                    to run the previewed command, or copy it for your own terminal.
                  </div>
                </div>
              ) : (
                visibleLogs.map((log, idx) => renderLogLine(log, idx))
              )}
              <div ref={logsEndRef} />
            </div>

            {/* Floating "Jump to latest" Button when scrolled up */}
            {!isAtBottom && visibleLogs.length > 0 && (
              <div className="absolute bottom-14 right-6 z-20">
                <button
                  type="button"
                  onClick={jumpToLatestLogs}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg border border-emerald-400/50 transition-all ${FOCUS_RING}`}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>Jump to latest</span>
                </button>
              </div>
            )}

            {/* Terminal Footer Bar: Completion Elapsed + Report Actions + Stop/Close */}
            <div className="px-4 py-2.5 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {isRunning ? (
                  <span className="flex items-center gap-1.5 text-amber-300 font-semibold">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    <span>
                      Executing... {elapsedMs !== null ? `(${formatDurationMs(elapsedMs)})` : ''}
                    </span>
                  </span>
                ) : status?.aborted ? (
                  <span className="flex items-center gap-1.5 text-rose-400 font-semibold">
                    <AlertOctagon className="w-3.5 h-3.5" />
                    <span>
                      Stopped{elapsedMs !== null ? ` after ${formatDurationMs(elapsedMs)}` : ''} ·{' '}
                      {status.finishedAt
                        ? new Date(status.finishedAt).toLocaleTimeString()
                        : 'just now'}
                    </span>
                  </span>
                ) : status?.finishedAt ? (
                  <span
                    className={`flex items-center gap-1.5 font-semibold ${
                      isPass ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {isPass ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                    <span>
                      {isPass ? 'Completed successfully' : `Completed with errors (exit ${status.exitCode ?? 1})`}
                      {elapsedMs !== null ? ` in ${formatDurationMs(elapsedMs)}` : ''} at{' '}
                      {new Date(status.finishedAt).toLocaleTimeString()}
                    </span>
                  </span>
                ) : (
                  <span className="text-slate-400 font-mono text-[11px] truncate">
                    Idle · Press Ctrl+Enter to run preview
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <a
                  href={jsonReportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-medium transition-colors ${FOCUS_RING}`}
                  title="Open latest JSON report in a new tab"
                >
                  <FileText className="w-3 h-3 text-sky-400" />
                  <span>Open JSON report</span>
                </a>

                {!isStaticHost && (
                  <>
                    <a
                      href={mdReportUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-medium transition-colors ${FOCUS_RING}`}
                      title="Open Markdown report in a new tab"
                    >
                      <FileText className="w-3 h-3 text-indigo-400" />
                      <span>Open MD report</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => openReportFolder('reports')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-medium transition-colors ${FOCUS_RING}`}
                      title="Open reports/ directory in system file explorer"
                    >
                      <FolderOpen className="w-3 h-3 text-amber-400" />
                      <span>Open folder</span>
                    </button>
                  </>
                )}

                {isDiscoverSessionRunning && (
                  <button
                    type="button"
                    disabled={stoppingWatch}
                    onClick={handleStopAndSaveWatch}
                    className={`px-3 py-1 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-semibold rounded-md transition-colors ${FOCUS_RING}`}
                  >
                    {stoppingWatch ? 'Saving...' : 'Stop & Save Scan'}
                  </button>
                )}

                {isRunning && onAbort && (
                  <button
                    type="button"
                    onClick={onAbort}
                    className={`px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-md transition-colors ${FOCUS_RING}`}
                  >
                    Stop (Ctrl+C)
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className={`px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium rounded-md border border-slate-700 transition-colors ${FOCUS_RING}`}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================
            CONFIRM DIALOG: Clear History / Results ("Delete N result files?")
           ======================================================== */}
        {pendingRun && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 p-4" onMouseDown={(event) => event.target === event.currentTarget && closePendingRun()}>
            <div ref={pendingDialogRef} role="dialog" aria-modal="true" aria-labelledby="confirm-run-title" className="w-full max-w-[560px] rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
              <div className="flex items-start gap-3"><span className="rounded-lg border border-emerald-800 bg-emerald-950 p-2 text-emerald-300"><Play className="h-5 w-5" /></span><div><h3 id="confirm-run-title" className="text-lg font-bold">Run {ACTION_DISPLAY_NAMES[pendingRun.type]}?</h3><p className="mt-1 text-sm text-slate-300">Review the active configuration and exact terminal command before starting this run.</p></div></div>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">{[targetPage, targetBrowser, targetMode === 'both' ? 'Both Modes' : targetMode === 'auth' ? 'Auth' : 'Public', `${runsCount} runs`, warmCache ? 'Warm cache' : 'Cold cache', headedMode ? 'Headed' : 'Headless'].map(value => <span key={value} className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono text-slate-200">{value}</span>)}</div>
              <div className="mt-4 inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs"><button type="button" onClick={() => setShellType('powershell')} className={`rounded px-3 py-1.5 ${shellType === 'powershell' ? 'bg-emerald-500 font-bold text-slate-950' : 'text-slate-300'}`}>PowerShell</button><button type="button" onClick={() => setShellType('bash')} className={`rounded px-3 py-1.5 ${shellType === 'bash' ? 'bg-emerald-500 font-bold text-slate-950' : 'text-slate-300'}`}>Bash</button><button type="button" onClick={() => setShellType('cmd')} className={`rounded px-3 py-1.5 ${shellType === 'cmd' ? 'bg-emerald-500 font-bold text-slate-950' : 'text-slate-300'}`}>CMD</button></div>
              <div className="relative mt-3 rounded-xl border border-slate-700 bg-slate-950 p-4 pr-20"><code className="block whitespace-pre-wrap break-words font-mono text-xs leading-5 text-emerald-200">{getCmdForAction(pendingRun.type, pendingRun.overridePage)}</code><button type="button" onClick={() => copyTextToClipboard(getCmdForAction(pendingRun.type, pendingRun.overridePage), `confirm-${pendingRun.type}`)} className="absolute right-2 top-2 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs hover:bg-slate-700">{copiedActionKey === `confirm-${pendingRun.type}` ? 'Copied' : 'Copy'}</button></div>
              {isStaticHost && <p className="mt-3 text-xs text-amber-200">Remote execution is handled by GitHub Actions. Copy and run locally.</p>}
              <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={closePendingRun} className="h-10 rounded-lg px-4 text-sm font-semibold text-slate-300 hover:bg-slate-800">Cancel</button><button type="button" onClick={() => copyTextToClipboard(getCmdForAction(pendingRun.type, pendingRun.overridePage), `confirm-${pendingRun.type}`)} className="h-10 rounded-lg border border-slate-600 bg-slate-800 px-4 text-sm font-semibold hover:bg-slate-700">Copy command</button>{!isStaticHost && <button autoFocus type="button" onClick={() => { const run = pendingRun; setPendingRun(null); if (run.type === 'clean-results') setConfirmClearOpen(true); else if (run.type === 'auth-save') setIsAuthGuideOpen(true); else executeAction(run.type, run.overridePage, run.overrideWatchMinutes); }} className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950 hover:bg-emerald-400"><Play className="h-4 w-4 fill-current" />Run <kbd className="rounded border border-emerald-800/40 bg-emerald-700/20 px-1.5 py-0.5 font-mono text-[11px]">Ctrl+Enter</kbd></button>}</div>
            </div>
          </div>
        )}

        {confirmClearOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-results-dialog-title"
            className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          >
            <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-5 space-y-4 text-slate-100">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-rose-950 border border-rose-800 text-rose-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4
                    id="clear-results-dialog-title"
                    className="text-sm font-bold text-white"
                  >
                    Delete {resultsCount} result {resultsCount === 1 ? 'file' : 'files'}?
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    This permanently removes all raw run JSON files in{' '}
                    <code className="text-rose-300">results/</code> and{' '}
                    <code className="text-rose-300">reports/</code> and resets dashboard trends to
                    clean sample baselines. Element configs are untouched.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors ${FOCUS_RING}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearOpen(false);
                    executeAction('clean-results', 'all');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors ${FOCUS_RING}`}
                >
                  Delete {resultsCount} {resultsCount === 1 ? 'File' : 'Files'}
                </button>
              </div>
            </div>
          </div>
        )}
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

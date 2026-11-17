import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  FileWarning,
  Info,
  Database,
  Play,
} from 'lucide-react';
import { Header } from './components/Header';
import { ProductTabs } from './components/ProductTabs';
import { ProductHeroSummaryV2 as ProductHeroSummary } from './components/ProductHeroSummaryV2';
import { PerformanceMetricsCard } from './components/PerformanceMetricsCard';
import { PerformanceWaterfall } from './components/PerformanceWaterfall';
import { ErrorsList } from './components/ErrorsList';
import { EcosystemComparison } from './components/EcosystemComparison';
import { PlaywrightTraceModal } from './components/PlaywrightTraceModal';
import { PlaywrightScriptModal } from './components/PlaywrightScriptModal';
import { LiveTestRunnerModal } from './components/LiveTestRunnerModal';
import { ExportModal } from './components/ExportModal';
import { DiscoveryViewer } from './components/DiscoveryViewer';
import { CommandPalette, PaletteCommand } from './components/CommandPalette';
import { ShortcutsCheatSheet } from './components/ShortcutsCheatSheet';
import { LoginScreen } from './components/LoginScreen';
import { TopBottlenecksCard, SectionInsightsStrip } from './components/InsightsPanel';
import type { ExplainResult } from './ai/types';
import { getInsightsForPage } from './insights';
import { formatAllPagesInsightsMarkdown, formatPageInsightsMarkdown } from './insights/exportMarkdown';
import { INITIAL_PRODUCTS } from './data/mockProductsData';
import {
  fetchAuthStatus,
  logoutDashboard,
} from './data/authClient';
import {
  isDemoMode,
  loadMonitorData,
  MonitorLoadError,
} from './data/loadMonitorData';
import { adaptMonitorData } from './data/adaptMonitorData';
import {
  fetchTestRunnerStatus,
  triggerTestRun,
  abortTestRun,
  TestRunRequest,
  TestRunStatus,
  TestRunnerActionType,
} from './data/testRunnerClient';
import { MonitorBrowser, MonitorDataset } from './types/monitor';
import { ProductItem, PlaywrightErrorItem } from './types/playwright';

export default function App() {
  const demoMode = useMemo(() => isDemoMode(), []);

  // Dashboard Access Gate state
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authEnabled, setAuthEnabled] = useState<boolean>(true);
  const [isStaticHost, setIsStaticHost] = useState<boolean>(false);
  const [userEmail, setUserEmail] = useState<string | undefined>(undefined);

  const checkAuth = useCallback(async () => {
    setAuthChecking(true);
    try {
      const status = await fetchAuthStatus();
      setAuthEnabled(status.authEnabled);
      setIsAuthenticated(status.authenticated);
      setIsStaticHost(!status.hasLocalRunner);
      setUserEmail(status.userEmail);
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const handleLockDashboard = useCallback(async () => {
    await logoutDashboard();
    setIsAuthenticated(false);
    setUserEmail(undefined);
    setDataset(null);
  }, []);

  const [dataset, setDataset] = useState<MonitorDataset | null>(null);
  type GlobalBrowser = MonitorBrowser | 'all';
  const [selection, setSelection] = useState<{
    page: string;
    browser: GlobalBrowser;
    auth: 'public' | 'auth';
  }>(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const browserParam = params?.get('browser');
    const authParam = params?.get('auth') || params?.get('mode');
    return {
      page: params?.get('page') || (demoMode ? INITIAL_PRODUCTS[0].id : 'vest-call'),
      browser: browserParam === 'all' || browserParam === 'chromium' || browserParam === 'chromium-unthrottled' || browserParam === 'firefox' || browserParam === 'webkit' ? browserParam : 'chromium',
      auth: authParam === 'auth' ? 'auth' : 'public',
    };
  });
  const selectedBrowser = selection.browser;
  const activeMode = selection.auth;
  const selectedProductId = selection.page;
  const setSelectedBrowser = useCallback<React.Dispatch<React.SetStateAction<GlobalBrowser>>>((value) => {
    setSelection((current) => ({ ...current, browser: typeof value === 'function' ? value(current.browser) : value }));
  }, []);
  const setSelectedProductId = useCallback<React.Dispatch<React.SetStateAction<string>>>((value) => {
    setSelection((current) => ({ ...current, page: typeof value === 'function' ? value(current.page) : value }));
  }, []);

  const handleToggleActiveMode = useCallback((newMode: 'public' | 'auth') => {
    setSelection((current) => ({ ...current, auth: newMode }));
  }, []);
  const [demoProducts] = useState<ProductItem[]>(INITIAL_PRODUCTS);
  const [activeView, setActiveView] = useState<
    'dashboard' | 'comparison' | 'discovery'
  >('dashboard');
  const [isLoading, setIsLoading] = useState<boolean>(!demoMode);
  const [loadError, setLoadError] = useState<MonitorLoadError | Error | null>(
    null
  );

  // Benchmark execution parameters (RUNS=1..10, WARM_CACHE=0|1, HEADED=0|1)
  const [runsCount, setRunsCount] = useState<number>(5);
  const [warmCache, setWarmCache] = useState<boolean>(false);
  const [headedMode, setHeadedMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vestmind_headed_mode') === 'true';
    }
    return false;
  });

  const handleToggleHeaded = (val?: boolean) => {
    setHeadedMode((prev) => {
      const next = typeof val === 'boolean' ? val : !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('vestmind_headed_mode', String(next));
      }
      return next;
    });
  };

  // Test Runner state
  const [runnerStatus, setRunnerStatus] = useState<TestRunStatus | null>(null);

  const fetchMonitorDataset = useCallback(async () => {
    if (!isAuthenticated) {
      return;
    }
    if (demoMode) {
      setIsLoading(false);
      setLoadError(null);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await loadMonitorData();
      setDataset(loaded);
      if (loaded.index.pages.length > 0) {
        setSelectedProductId((prev) =>
          loaded.index.pages.some((p) => p.id === prev)
            ? prev
            : loaded.index.pages[0].id
        );
      }
      if (
        loaded.index.browsers.length > 0 &&
        selectedBrowser !== 'all' &&
        !loaded.index.browsers.includes(selectedBrowser)
      ) {
        setSelectedBrowser(loaded.index.browsers[0]);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err : new Error('Failed to load monitor data')
      );
    } finally {
      setIsLoading(false);
    }
  }, [demoMode, selectedBrowser, isAuthenticated]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('pulse_active_mode', activeMode);
    const url = new URL(window.location.href);
    url.searchParams.set('page', selectedProductId);
    url.searchParams.set('browser', selectedBrowser);
    url.searchParams.set('auth', activeMode);
    url.searchParams.delete('mode');
    window.history.replaceState({}, '', url.toString());
  }, [selectedProductId, selectedBrowser, activeMode]);

  useEffect(() => {
    if (isAuthenticated) {
      void fetchMonitorDataset();
    }
  }, [fetchMonitorDataset, isAuthenticated]);

  // Poll runner status only when authenticated and backed by Vite dev server
  useEffect(() => {
    if (!isAuthenticated || isStaticHost) return;
    let interval: NodeJS.Timeout | null = null;

    const checkStatus = async () => {
      try {
        const s = await fetchTestRunnerStatus();
        setRunnerStatus((prev) => {
          // If it just finished running, trigger dataset reload
          if (prev?.isRunning && !s.isRunning) {
            void fetchMonitorDataset();
          }
          return s;
        });
      } catch {
        // Runner endpoint might not be active if not in dev mode
      }
    };

    void checkStatus();
    interval = setInterval(checkStatus, 1500);

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [fetchMonitorDataset, isAuthenticated, isStaticHost]);

  // Dark mode state synced with DOM
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return (
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
      );
    }
    return false;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Modals state
  const [inspectTraceError, setInspectTraceError] =
    useState<PlaywrightErrorItem | null>(null);
  const [isTestRunnerOpen, setIsTestRunnerOpen] = useState(false);
  const [isSpecsModalOpen, setIsSpecsModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  // Waterfall deep-link highlight (e.g. TTFB Server Wait shortcut)
  const waterfallSectionRef = useRef<HTMLDivElement | null>(null);
  const [highlightWaterfallSegment, setHighlightWaterfallSegment] = useState<{
    key: string;
    token: number;
  } | null>(null);

  const handleJumpToServerWait = useCallback(() => {
    setHighlightWaterfallSegment({ key: 'serverWait', token: Date.now() });
    setTimeout(() => {
      waterfallSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 80);
  }, []);

  const products: ProductItem[] = useMemo(() => {
    if (demoMode) {
      return demoProducts;
    }
    if (!dataset) {
      return [];
    }
    const diagnosticBrowser: MonitorBrowser = selectedBrowser === 'all' ? 'chromium' : selectedBrowser;
    const baseProducts = adaptMonitorData(dataset, diagnosticBrowser, activeMode);
    if (selectedBrowser !== 'all') return baseProducts;
    const errorsByPage = new Map<string, PlaywrightErrorItem[]>();
    for (const browser of dataset.index.browsers) {
      for (const product of adaptMonitorData(dataset, browser, activeMode)) {
        const existing = errorsByPage.get(product.id) || [];
        errorsByPage.set(product.id, [...existing, ...product.errors]);
      }
    }
    return baseProducts.map((product) => ({ ...product, errors: errorsByPage.get(product.id) || [] }));
  }, [demoMode, demoProducts, dataset, selectedBrowser, activeMode]);

  // Auto-fallback: on Dashboard/Comparison, if current page is not available in activeMode, pick the first one that is
  useEffect(() => {
    if (activeView === 'discovery') return;
    if (products.length > 0) {
      const current = products.find((p) => p.id === selectedProductId);
      if (current && current.isAvailableInActiveMode === false) {
        const availablePage = products.find((p) => p.isAvailableInActiveMode !== false);
        if (availablePage) {
          setSelectedProductId(availablePage.id);
        }
      }
    }
  }, [activeMode, activeView, products, selectedProductId]);

  const currentProduct =
    products.find((p) => p.id === selectedProductId) || products[0];

  const isSample = Boolean(!demoMode && dataset?.index.sample === true);

  const handleToggleDarkMode = () => {
    setDarkMode((prev) => !prev);
  };

  const handleAbortTest = useCallback(async () => {
    try {
      await abortTestRun();
      const s = await fetchTestRunnerStatus();
      setRunnerStatus(s);
    } catch (err) {
      console.error('Failed to abort test run:', err);
    }
  }, []);

  // Global Ctrl+C handler to abort tests when running (if no text selected)
  useEffect(() => {
    if (!runnerStatus?.isRunning) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        const selection = window.getSelection()?.toString();
        if (!selection) {
          e.preventDefault();
          void handleAbortTest();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [runnerStatus?.isRunning, handleAbortTest]);

  const handleTriggerRequest = async (req: TestRunRequest) => {
    setIsTestRunnerOpen(true);
    if (isStaticHost) {
      return;
    }
    try {
      await triggerTestRun(req);
    } catch (err) {
      console.error('Trigger test error:', err);
    }
  };

  const handleTriggerAction = (
    type: TestRunnerActionType,
    customRuns?: number,
    customWarmCache?: boolean
  ) => {
    const isGlobalAction =
      type === 'all' ||
      type === 'probe' ||
      type === 'emit-dashboard' ||
      type === 'emit-sample' ||
      type === 'clean-results' ||
      type === 'clean' ||
      type === 'report' ||
      type === 'auth-build' ||
      type === 'auth-save';

    void handleTriggerRequest({
      type,
      pageId: isGlobalAction ? undefined : selectedProductId,
      browser: selectedBrowser,
      mode: activeMode,
      runs: customRuns ?? runsCount,
      warmCache: customWarmCache ?? warmCache,
      headed: headedMode,
    });
  };

  const availablePageOptions = useMemo(() => {
    if (dataset?.index.pages && dataset.index.pages.length > 0) {
      return dataset.index.pages.map((p) => ({ id: p.id, name: p.name }));
    }
    return products.map((p) => ({ id: p.id, name: p.name }));
  }, [dataset, products]);

  const globalBrowserOptions = useMemo<Array<GlobalBrowser>>(
    () => ['all', ...(dataset?.index.browsers?.length ? dataset.index.browsers : ['chromium', 'chromium-unthrottled', 'firefox', 'webkit'] as MonitorBrowser[])],
    [dataset]
  );
  const diagnosticBrowser: MonitorBrowser = selectedBrowser === 'all' ? 'chromium' : selectedBrowser;

  const currentPageInsights = useMemo(() => {
    const pageReport = dataset?.pages?.[currentProduct?.id ?? ''] ?? currentProduct?.monitorReport;
    const historyReport = dataset?.history?.[currentProduct?.id ?? ''] ?? currentProduct?.monitorHistory;
    return getInsightsForPage({
      pageReport,
      historyReport,
      browser: diagnosticBrowser,
      mode: activeMode,
      activeBrowserFilter: selectedBrowser === 'all' ? undefined : selectedBrowser,
    }).insights;
  }, [dataset, currentProduct, activeMode, diagnosticBrowser, selectedBrowser]);

  const downloadMarkdown = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const [aiResult, setAiResult] = useState<ExplainResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const handleExplainAi = async (force = false, cacheOnly = false) => {
    if (!currentProduct) return;
    if (isStaticHost) {
      if (cacheOnly) return;
      setAiLoading(true);
      try {
        const res = await fetch('/data/ai-insights.json');
        if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
          const all = (await res.json()) as Record<string, ExplainResult>;
          const key = `${currentProduct.id}:${activeMode}:${diagnosticBrowser}`;
          if (all?.[key]) {
            setAiResult(all[key]);
            return;
          }
        }
        setAiResult({
          ok: false,
          reason: 'disabled',
          message: 'Pre-generated AI insights not found. Add GEMINI_API_KEY to GitHub Secrets and run the audit workflow.',
        });
      } catch {
        setAiResult({
          ok: false,
          reason: 'disabled',
          message: 'Pre-generated AI insights not available on this static host.',
        });
      } finally {
        setAiLoading(false);
      }
      return;
    }
    if (!cacheOnly) setAiLoading(true);
    try {
      const res = await fetch('/api/insights/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pageId: currentProduct.id,
          browser: diagnosticBrowser,
          mode: activeMode,
          force,
          cacheOnly,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as ExplainResult;
        if (!cacheOnly || data.ok || data.reason === 'disabled') {
          setAiResult(data);
        }
      } else if (!cacheOnly) {
        setAiResult({
          ok: false,
          reason: 'disabled',
          message: 'Live AI Explain is only available in local dev mode.',
        });
      }
    } catch {
      if (!cacheOnly) {
        setAiResult({ ok: false, reason: 'unavailable', message: 'Network error contacting AI endpoint.' });
      }
    } finally {
      if (!cacheOnly) setAiLoading(false);
    }
  };

  useEffect(() => {
    setAiResult(null);
    if (!currentProduct?.id) return;
    if (isStaticHost) {
      fetch('/data/ai-insights.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((all) => {
          const key = `${currentProduct.id}:${activeMode}:${diagnosticBrowser}`;
          if (all && all[key]) {
            setAiResult(all[key] as ExplainResult);
          }
        })
        .catch(() => {
          // ignore if not pre-generated
        });
      return;
    }
    void handleExplainAi(false, true);
  }, [currentProduct?.id, diagnosticBrowser, activeMode, isStaticHost]);

  const handleExportPageInsights = () => {
    if (!currentProduct) return;
    const aiPayload = aiResult?.ok ? { data: aiResult.data, meta: aiResult.meta } : null;
    const md = formatPageInsightsMarkdown(currentProduct.name, diagnosticBrowser, currentPageInsights, aiPayload);
    downloadMarkdown(`insights-${currentProduct.id}-${diagnosticBrowser}.md`, md);
  };

  const handleExportAllInsights = () => {
    const entries = products.map((p) => {
      const pageReport = dataset?.pages?.[p.id] ?? p.monitorReport;
      const historyReport = dataset?.history?.[p.id] ?? p.monitorHistory;
      return {
        pageName: p.name,
        browser: diagnosticBrowser,
        insights: getInsightsForPage({
          pageReport,
          historyReport,
          browser: diagnosticBrowser,
          mode: activeMode,
          activeBrowserFilter: selectedBrowser === 'all' ? undefined : selectedBrowser,
        }).insights,
      };
    });
    const md = formatAllPagesInsightsMarkdown(entries);
    downloadMarkdown(`insights-all-pages-${diagnosticBrowser}.md`, md);
  };
  const isAnotherModalOpen = Boolean(inspectTraceError || isTestRunnerOpen || isSpecsModalOpen || isExportModalOpen || isShortcutsOpen);

  const paletteCommands = useMemo<PaletteCommand[]>(() => [
    ...availablePageOptions.map((page, index) => ({ id: `page-${page.id}`, label: page.name, group: 'Pages' as const, hint: index < 6 ? String(index + 1) : undefined, keywords: page.id, run: () => setSelectedProductId(page.id) })),
    ...globalBrowserOptions.map((browser) => ({ id: `browser-${browser}`, label: browser === 'all' ? 'All browsers' : browser, group: 'Browsers' as const, hint: 'B', run: () => setSelectedBrowser(browser) })),
    { id: 'run-page', label: 'Run Page Tests', group: 'Actions' as const, hint: 'R', run: () => handleTriggerAction('page') },
    { id: 'run-performance', label: 'Run Performance Benchmark', group: 'Actions' as const, run: () => handleTriggerAction('vitals') },
    { id: 'run-a11y', label: 'Run A11y Audit', group: 'Actions' as const, run: () => handleTriggerAction('accessibility') },
    { id: 'run-elements', label: 'Run Element Check', group: 'Actions' as const, run: () => handleTriggerAction('elements') },
    { id: 'run-all', label: 'Run All', group: 'Actions' as const, hint: 'Shift R', run: () => handleTriggerAction('all') },
    { id: 'toggle-auth', label: 'Toggle Public / Authenticated', group: 'Actions' as const, hint: 'A', run: () => handleToggleActiveMode(activeMode === 'public' ? 'auth' : 'public') },
    { id: 'view-monitors', label: 'Monitors', group: 'Views' as const, run: () => setActiveView('dashboard') },
    { id: 'view-overview', label: 'Overview', group: 'Views' as const, run: () => setActiveView('comparison') },
    { id: 'view-discovery', label: 'DOM Discovery', group: 'Views' as const, run: () => setActiveView('discovery') },
    { id: 'view-specs', label: 'Specs', group: 'Views' as const, run: () => setIsSpecsModalOpen(true) },
    { id: 'export-report', label: 'Export Telemetry & Contract Data (JSON)', group: 'Actions' as const, keywords: 'export download json report telemetry contract', run: () => setIsExportModalOpen(true) },
  ], [availablePageOptions, globalBrowserOptions, activeMode, setSelectedProductId, setSelectedBrowser, handleToggleActiveMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isAuthenticated) return;
      const target = event.target as HTMLElement | null;
      const isTyping = target?.matches('input, textarea, select, [contenteditable="true"]');
      const hasOpenModal = Boolean(document.querySelector('[aria-modal="true"]'));
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (!isAnotherModalOpen && !hasOpenModal) { event.preventDefault(); setIsCommandPaletteOpen(true); }
        return;
      }
      if (isCommandPaletteOpen || isAnotherModalOpen || hasOpenModal || isTyping || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key;
      if (/^[1-6]$/.test(key)) {
        const page = availablePageOptions[Number(key) - 1];
        if (page) { event.preventDefault(); setSelectedProductId(page.id); }
      } else if (key === '[' || key === ']') {
        event.preventDefault();
        const index = Math.max(0, availablePageOptions.findIndex((page) => page.id === selectedProductId));
        const delta = key === ']' ? 1 : -1;
        const next = availablePageOptions[(index + delta + availablePageOptions.length) % availablePageOptions.length];
        if (next) setSelectedProductId(next.id);
      } else if (key.toLowerCase() === 'b') {
        event.preventDefault();
        const index = globalBrowserOptions.indexOf(selectedBrowser);
        setSelectedBrowser(globalBrowserOptions[(index + 1) % globalBrowserOptions.length]);
      } else if (key.toLowerCase() === 'a') {
        event.preventDefault(); handleToggleActiveMode(activeMode === 'public' ? 'auth' : 'public');
      } else if (key.toLowerCase() === 'r') {
        event.preventDefault(); handleTriggerAction(event.shiftKey ? 'all' : 'page');
      } else if (key === '?') {
        event.preventDefault(); setIsShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMode, availablePageOptions, globalBrowserOptions, selectedBrowser, selectedProductId, isAnotherModalOpen, isCommandPaletteOpen, isAuthenticated, handleToggleActiveMode, setSelectedBrowser, setSelectedProductId]);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-7 h-7 text-emerald-600 dark:text-emerald-400 animate-spin mb-3" />
        <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
          Verifying dashboard session…
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <LoginScreen
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        onAuthenticated={(email) => {
          setIsAuthenticated(true);
          if (email) {
            setUserEmail(email);
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-150">
      {/* 1. Top Bar */}
      <Header
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        onLockDashboard={authEnabled ? handleLockDashboard : undefined}
        userEmail={userEmail}
        activeMode={activeMode}
        onToggleActiveMode={handleToggleActiveMode}
        onRunAllTests={() => handleTriggerAction('all')}
        onAbortTest={handleAbortTest}
        onOpenSuiteControls={() => setIsTestRunnerOpen(true)}
        onRefreshDashboardData={() =>
          isStaticHost
            ? void fetchMonitorDataset()
            : handleTriggerAction('emit-dashboard')
        }
        onOpenSpecsModal={() => setIsSpecsModalOpen(true)}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        activeView={activeView}
        setActiveView={setActiveView}
        isDemo={demoMode}
        isSample={isSample}
        isStaticHost={isStaticHost}
        isTestRunning={Boolean(runnerStatus?.isRunning)}
      />

      {/* Explicit Demo / Sample Data Banner */}
      {demoMode && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 px-4 py-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900 text-amber-950 dark:text-amber-100">
                DEMO DATA
              </span>
              <span>
                Showing mock demonstration data because <code>?demo=1</code> is
                set in the URL. Remove <code>?demo=1</code> to view real
                Playwright monitor output.
              </span>
            </div>
            <a
              href={window.location.pathname}
              className="font-mono font-semibold underline hover:no-underline shrink-0"
            >
              Exit Demo Mode
            </a>
          </div>
        </div>
      )}

      {!demoMode && isSample && (
        <div className="bg-sky-50 dark:bg-sky-950/60 border-b border-sky-200 dark:border-sky-800 px-4 py-2 text-xs text-sky-900 dark:text-sky-200">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Info className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              <span className="font-mono font-semibold px-1.5 py-0.5 rounded bg-sky-200/70 dark:bg-sky-900 text-sky-950 dark:text-sky-100">
                sample data
              </span>
              <span>
                <code>index.json</code> is marked with <code>sample: true</code>.
                Click <strong>Run All Tests</strong> or open{' '}
                <strong>Suite Controls</strong> to capture real Playwright
                measurements.
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleTriggerAction('emit-dashboard')}
              className="font-mono font-semibold underline hover:no-underline shrink-0"
            >
              Refresh Real Data (emit-dashboard)
            </button>
          </div>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-16 flex flex-col items-center justify-center text-center">
          <RefreshCw className="w-8 h-8 text-emerald-600 dark:text-emerald-400 animate-spin mb-3" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Loading Monitor Contract Data…
          </h2>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1">
            Fetching /data/index.json, /data/pages/*.json, and
            /data/history/*.json
          </p>
        </main>
      )}

      {/* Clear Error State (No silent fallback to mock data) */}
      {!isLoading && loadError && (
        <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-12">
          <div
            role="alert"
            className="bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-800 rounded-xl p-6 shadow-xs space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 shrink-0">
                {loadError instanceof MonitorLoadError &&
                loadError.kind === 'schema_mismatch' ? (
                  <AlertTriangle className="w-6 h-6" />
                ) : (
                  <FileWarning className="w-6 h-6" />
                )}
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Monitor Data Load Failed
                  </h2>
                  {loadError instanceof MonitorLoadError && (
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                      {loadError.kind}
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  {loadError.message}
                </p>
              </div>
            </div>

            {loadError instanceof MonitorLoadError && (
              <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs font-mono space-y-1 text-slate-700 dark:text-slate-300">
                <div>
                  <span className="text-slate-500">File: </span>
                  <span className="font-semibold">{loadError.file}</span>
                </div>
                {loadError.expectedSchemaVersion !== undefined && (
                  <div>
                    <span className="text-slate-500">
                      Expected schemaVersion:{' '}
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      {loadError.expectedSchemaVersion}
                    </span>
                    <span className="text-slate-500"> · Actual: </span>
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      {JSON.stringify(loadError.actualSchemaVersion)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={() => void fetchMonitorDataset()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Loading Data</span>
              </button>
              <button
                onClick={() => handleTriggerAction('emit-dashboard')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run emit-dashboard</span>
              </button>
              <button
                onClick={() => handleTriggerAction('emit-sample')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Load Sample Data (emit-dashboard:sample)</span>
              </button>
              <a
                href="?demo=1"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors font-mono"
              >
                View Mock Demo (?demo=1)
              </a>
            </div>
          </div>
        </main>
      )}

      {/* Normal Dashboard Content */}
      {!isLoading && !loadError && currentProduct && (
        <>
          {/* 2. Five Product Tabs Navigation */}
          {activeView === 'dashboard' && (
            <ProductTabs
              products={products}
              selectedProductId={currentProduct.id}
              onSelectProduct={(id) => setSelectedProductId(id)}
              activeMode={activeMode}
              availableBrowsers={globalBrowserOptions}
              selectedBrowser={selectedBrowser}
              onSelectBrowser={(browser) => setSelectedBrowser(browser)}
            />
          )}

          {/* 3. Main Content Container */}
          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
            {activeView === 'dashboard' ? (
              <>
                {/* Product Hero & Execution Summary */}
                <ProductHeroSummary
                  product={currentProduct}
                  onOpenRunnerForProduct={() => setIsTestRunnerOpen(true)}
                  onOpenSpecsModal={() => setIsSpecsModalOpen(true)}
                  availableBrowsers={dataset?.index.browsers}
                  selectedBrowser={diagnosticBrowser}
                  onRunPageTests={() => handleTriggerAction('page')}
                  onRunElements={() => handleTriggerAction('elements')}
                  onDiscoverDom={() => handleTriggerAction('discover')}
                  onViewDiscoveredDom={() => setActiveView('discovery')}
                  onProbeCapabilities={() => handleTriggerAction('probe')}
                  onAbortTest={handleAbortTest}
                  isTestRunning={Boolean(runnerStatus?.isRunning)}
                  onElementsUpdated={fetchMonitorDataset}
                />

                {/* Top 3 Bottlenecks Insights Card */}
                <TopBottlenecksCard
                  insights={currentPageInsights}
                  onExportPage={handleExportPageInsights}
                  onExportAll={handleExportAllInsights}
                  aiResult={aiResult}
                  aiLoading={aiLoading}
                  onExplainAi={(force) => void handleExplainAi(Boolean(force), false)}
                  hasRequiredAiData={Boolean(
                    (() => {
                      const pageRep = dataset?.pages?.[currentProduct?.id ?? ''] ?? currentProduct?.monitorReport;
                      const br =
                        pageRep?.variants?.[activeMode]?.browsers?.[diagnosticBrowser] ??
                        pageRep?.browsers?.[diagnosticBrowser];
                      if (!br) return false;
                      const hasVital = Object.values(br.vitals ?? {}).some((v) => v?.status === 'measured');
                      const hasNav = br.navigation?.total?.status === 'measured';
                      return hasVital || hasNav;
                    })()
                  )}
                  isStaticHost={isStaticHost}
                  onRunRequiredTests={() => handleTriggerAction('page')}
                />

                {/* Core Web Vitals & Real-Time Performance Section */}
                <PerformanceMetricsCard
                  performance={currentProduct.performance}
                  browserName={diagnosticBrowser}
                  pageId={currentProduct.id}
                  pageName={currentProduct.name}
                  pageUrl={currentProduct.url}
                  historicalRuns={currentProduct.historicalRuns}
                  runsCount={runsCount}
                  onChangeRunsCount={setRunsCount}
                  warmCache={warmCache}
                  onToggleWarmCache={() => setWarmCache((prev) => !prev)}
                  onRunVitals={(runs, warm) =>
                    handleTriggerAction('vitals', runs, warm)
                  }
                  onAbortTest={handleAbortTest}
                  onJumpToServerWait={handleJumpToServerWait}
                  isTestRunning={Boolean(runnerStatus?.isRunning)}
                />
                <SectionInsightsStrip
                  insights={currentPageInsights}
                  sections={['vitals', 'meta']}
                  label="Core Web Vitals & Data Quality Insights"
                />

                {/* Diagnostics Waterfall, Payload Distribution & Historical Trends */}
                <div ref={waterfallSectionRef}>
                  <PerformanceWaterfall
                    performance={currentProduct.performance}
                    historicalRuns={currentProduct.historicalRuns}
                    pageReport={currentProduct.monitorReport}
                    historyReport={currentProduct.monitorHistory}
                    browserName={diagnosticBrowser}
                    highlightSegment={highlightWaterfallSegment}
                  />
                </div>
                <SectionInsightsStrip
                  insights={currentPageInsights}
                  sections={['navigation', 'waterfall', 'loaf']}
                  label="Navigation, Waterfall & LoAF Insights"
                />

                {/* Playwright Test Failures, Locators & Trace Inspector */}
                <ErrorsList
                  errors={currentProduct.errors}
                  productName={currentProduct.name}
                  onOpenTraceModal={(err) => setInspectTraceError(err)}
                  onTriggerRun={() => handleTriggerAction('elements')}
                  onRunA11y={() => handleTriggerAction('accessibility')}
                  onRunElements={() => handleTriggerAction('elements')}
                  onAbortTest={handleAbortTest}
                  isTestRunning={Boolean(runnerStatus?.isRunning)}
                  globalBrowser={selectedBrowser}
                  onSelectBrowser={setSelectedBrowser}
                />
                <SectionInsightsStrip
                  insights={currentPageInsights}
                  sections={['issues']}
                  label="Contract & Runtime Insights"
                />
              </>
            ) : activeView === 'comparison' ? (
              /* Multi-Product Ecosystem Comparison Matrix View */
              <EcosystemComparison
                products={products}
                allPageReports={dataset?.pages}
                selectedBrowser={selectedBrowser}
                onSelectBrowser={setSelectedBrowser}
                onSelectProduct={(id) => {
                  setSelectedProductId(id);
                  setActiveView('dashboard');
                }}
              />
            ) : (
              /* Discovered Dynamic DOM Elements Inspector View */
              <DiscoveryViewer
                initialPageId={selectedProductId}
                activeMode={activeMode}
                onSelectProduct={(id) => {
                  setSelectedProductId(id);
                }}
                onRunScan={(id, mode) => {
                  void handleTriggerRequest({
                    type: 'discover',
                    pageId: id,
                    browser: selectedBrowser,
                    mode: mode || activeMode,
                    runs: runsCount,
                    warmCache: warmCache,
                    headed: headedMode,
                  });
                }}
                onRunInteractiveWatch={(id, mode, watchMinutes) => {
                  void handleTriggerRequest({
                    type: 'discover-watch',
                    pageId: id,
                    browser: selectedBrowser,
                    mode: mode || activeMode,
                    runs: runsCount,
                    watchMinutes: watchMinutes ?? 2,
                    warmCache: warmCache,
                    headed: true,
                  });
                }}
                onRunElements={(id, mode) => {
                  void handleTriggerRequest({
                    type: 'elements',
                    pageId: id,
                    browser: selectedBrowser,
                    mode: mode || activeMode,
                    runs: runsCount,
                    warmCache: warmCache,
                    headed: headedMode,
                  });
                }}
                isTestRunning={Boolean(runnerStatus?.isRunning)}
                isWatchRunning={Boolean(
                  runnerStatus?.isRunning &&
                    (runnerStatus.type === 'discover-watch' || runnerStatus.type === 'discover')
                )}
                isStaticHost={isStaticHost}
              />
            )}
          </main>

          {/* Trace Inspector Modal */}
          <PlaywrightTraceModal
            error={inspectTraceError}
            onClose={() => setInspectTraceError(null)}
          />

          {/* Playwright Spec Script Viewer Modal */}
          <PlaywrightScriptModal
            product={currentProduct}
            isOpen={isSpecsModalOpen}
            onClose={() => setIsSpecsModalOpen(false)}
          />

          {/* Export Report Modal */}
          <ExportModal
            products={products}
            dataset={dataset}
            isOpen={isExportModalOpen}
            onClose={() => setIsExportModalOpen(false)}
          />
        </>
      )}

      {/* Suite Runner & Control Center Modal (Always mounted so it works even on load error state) */}
      <LiveTestRunnerModal
        isOpen={isTestRunnerOpen}
        onClose={() => setIsTestRunnerOpen(false)}
        status={runnerStatus}
        onRunTest={(req) => void handleTriggerRequest(req)}
        onAbort={handleAbortTest}
        currentPageId={selectedProductId}
        currentPageName={currentProduct?.name || selectedProductId}
        selectedBrowser={selectedBrowser}
        defaultMode={activeMode}
        availablePages={availablePageOptions}
        defaultRuns={runsCount}
        defaultWarmCache={warmCache}
        defaultHeaded={headedMode}
        onChangeRuns={setRunsCount}
        onChangeWarmCache={setWarmCache}
        onChangeHeaded={handleToggleHeaded}
        isStaticHost={isStaticHost}
      />

      <CommandPalette
        open={isCommandPaletteOpen}
        commands={paletteCommands}
        onClose={() => setIsCommandPaletteOpen(false)}
      />
      <ShortcutsCheatSheet
        open={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Playwright Pulse
            </span>
            <span className="hidden sm:inline">·</span>
            <span>Synthetic E2E &amp; Performance Monitoring Engine</span>
          </div>

          {/* Rule 7: Lab data footer note */}
          <div className="text-center sm:text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
            <div>
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                Notice: Lab data, not real-user data.
              </span>{' '}
              <span>
                Synthetically captured on fixed hardware and network profiles.
              </span>
            </div>
            <div className="text-slate-400 dark:text-slate-500">
              {products.length} Pages Monitored · chromium ·
              chromium-unthrottled · firefox · webkit
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

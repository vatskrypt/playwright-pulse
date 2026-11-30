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
import { BrowserProfileBar } from './components/BrowserProfileBar';
import { PageView } from './components/PageView';
import { PlaywrightTraceModal } from './components/PlaywrightTraceModal';
import { PlaywrightScriptModal } from './components/PlaywrightScriptModal';
import { LiveTestRunnerModal } from './components/LiveTestRunnerModal';
import { ExportModal } from './components/ExportModal';
import { DiscoveryViewer } from './components/DiscoveryViewer';
import { CommandPalette, PaletteCommand } from './components/CommandPalette';
import { ShortcutsCheatSheet } from './components/ShortcutsCheatSheet';
import { LoginScreen } from './components/LoginScreen';
import { TopBottlenecksCard, SectionInsightsStrip } from './components/InsightsPanel';
import { DiagnosticsOverview } from './components/DiagnosticsOverview';
import { ProfileComparison } from './components/ProfileComparison';
import { LighthouseView } from './features/lighthouse/LighthouseView';
import { BaselinesView } from './features/baselines/BaselinesView';
import { FlowsView } from './features/flows/FlowsView';
import { PageAuditorView } from './features/pageAuditor/PageAuditorView';
import { EmptyDashboardState } from './components/EmptyDashboardState';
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
  loadUnifiedMonitoringData,
  MonitorLoadError,
} from './data/loadMonitorData';
import { adaptMonitorData } from './data/adaptMonitorData';
import { resolveSelectedReport } from './data/selectedReport';
import {
  fetchTestRunnerStatus,
  triggerTestRun,
  abortTestRun,
  TestRunRequest,
  TestRunStatus,
  TestRunnerActionType,
} from './data/testRunnerClient';
import { MonitorBrowser } from './types/monitor';
import type { MonitorDataset, MonitorBrowserPageReport } from './types/monitor';
import { getBrowserReport } from './types/monitorGuards';
import { ProductItem, PlaywrightErrorItem } from './types/playwright';

const parseTimeRange = (value: string | null | undefined): '24h' | '7d' | '30d' | 'all' | undefined => value === '24h' || value === '7d' || value === '30d' || value === 'all' ? value : undefined;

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
    profile?: string;
    cache?: 'cold' | 'warm';
    throttling?: string;
    batch?: string;
    range?: string;
  }>(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const browserParam = params?.get('browser');
    const authParam = params?.get('auth') || params?.get('mode');
    const cacheParam = params?.get('cache');
    return {
      page: params?.get('page') || (demoMode ? INITIAL_PRODUCTS[0].id : 'vest-call'),
      browser: browserParam === 'all' || browserParam === 'chromium' || browserParam === 'chromium-unthrottled' || browserParam === 'firefox' || browserParam === 'webkit' ? browserParam : 'chromium',
      auth: authParam === 'auth' ? 'auth' : 'public',
      profile: params?.get('profile') || undefined,
      cache: cacheParam === 'cold' || cacheParam === 'warm' ? cacheParam : undefined,
      throttling: params?.get('throttling') || undefined,
      batch: params?.get('batch') || undefined,
      range: parseTimeRange(params?.get('range')),
    };
  });
  const selectedBrowser = selection.browser;
  const selectedBrowserRef = useRef(selectedBrowser);
  selectedBrowserRef.current = selectedBrowser;
  const activeMode = selection.auth;
  const selectedProductId = selection.page;
  const selectedProfile = selection.profile;
  const selectedCache = selection.cache;
  const selectedThrottling = selection.throttling;
  const selectedBatch = selection.batch;
  const selectedRange = selection.range;
  const diagnosticBrowser: MonitorBrowser = selectedBrowser === 'all' ? 'chromium' : selectedBrowser;
  const setSelectedBrowser = useCallback<React.Dispatch<React.SetStateAction<GlobalBrowser>>>((value) => {
    setSelection((current) => ({ ...current, browser: typeof value === 'function' ? value(current.browser) : value }));
  }, []);
  const setSelectedProductId = useCallback<React.Dispatch<React.SetStateAction<string>>>((value) => {
    setSelection((current) => ({ ...current, page: typeof value === 'function' ? value(current.page) : value }));
  }, []);
  const setSelectedProfile = useCallback((profile: string | undefined) => setSelection((current) => ({ ...current, profile })), []);
  const setSelectedCache = useCallback((cache: 'cold' | 'warm' | undefined) => setSelection((current) => ({ ...current, cache })), []);
  const setSelectedThrottling = useCallback((throttling: string | undefined) => setSelection((current) => ({ ...current, throttling })), []);
  const setSelectedRange = useCallback((range: string | undefined) => setSelection((current) => ({ ...current, range })), []);

  const handleToggleActiveMode = useCallback((newMode: 'public' | 'auth') => {
    setSelection((current) => ({ ...current, auth: newMode }));
  }, []);
  const [demoProducts] = useState<ProductItem[]>(INITIAL_PRODUCTS);
  const [activeView, setActiveView] = useState<
    'dashboard' | 'comparison' | 'discovery' | 'baselines' | 'profile-comparison' | 'lighthouse' | 'flows' | 'page-auditor'
  >(() => {
    if (typeof window === 'undefined') return 'comparison';
    const path = window.location.pathname.replace(/\/+$/, '');
    if (path === '/overview') return 'comparison';
    if (path === '/monitors') return 'dashboard';
    if (path === '/discovery') return 'discovery';
    if (path === '/baselines') return 'baselines';
    if (path === '/flows') return 'flows';
    if (path === '/lighthouse') return 'lighthouse';
    if (path === '/page-auditor') return 'page-auditor';
    if (path === '/profiles') return 'profile-comparison';

    const viewParam = new URLSearchParams(window.location.search).get('view');
    if (viewParam === 'detail') return 'dashboard';
    if (viewParam === 'discovery') return 'discovery';
    if (viewParam === 'baselines') return 'baselines';
    if (viewParam === 'lighthouse') return 'lighthouse';
    if (viewParam === 'profiles') return 'profile-comparison';
    return 'comparison';
  });
  const [isLoading, setIsLoading] = useState<boolean>(!demoMode);
  const [loadError, setLoadError] = useState<MonitorLoadError | Error | null>(
    null
  );

  // Benchmark execution parameters (RUNS=1..10, WARM_CACHE=0|1, HEADED=0|1)
  const [runsCount, setRunsCount] = useState<number>(5);
  const [warmCache, setWarmCache] = useState<boolean>(false);
  const [runnerTargetPage, setRunnerTargetPage] = useState<string>('all');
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
      let loaded: MonitorDataset;
      try {
        loaded = await loadUnifiedMonitoringData();
      } catch (unifiedError) {
        if (!(unifiedError instanceof Error && /\(404\)/.test(unifiedError.message))) throw unifiedError;
        loaded = await loadMonitorData();
      }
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
        selectedBrowserRef.current !== 'all' &&
        !loaded.index.browsers.includes(selectedBrowserRef.current)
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
  }, [demoMode, isAuthenticated]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('pulse_active_mode', activeMode);
    const url = new URL(window.location.href);

    if (activeView === 'comparison') {
      // Clean Overview route: /overview with no query params
      url.pathname = '/overview';
      url.search = '';
    } else if (activeView === 'dashboard') {
      // Monitors tab: keep page and browser diagnostics details
      url.pathname = '/monitors';
      url.searchParams.set('page', selectedProductId);
      url.searchParams.set('browser', selectedBrowser);
      url.searchParams.set('auth', activeMode);
      if (selectedProfile) url.searchParams.set('profile', selectedProfile); else url.searchParams.delete('profile');
      if (selectedCache) url.searchParams.set('cache', selectedCache); else url.searchParams.delete('cache');
      if (selectedThrottling) url.searchParams.set('throttling', selectedThrottling); else url.searchParams.delete('throttling');
      if (selectedBatch) url.searchParams.set('batch', selectedBatch); else url.searchParams.delete('batch');
      if (selectedRange) url.searchParams.set('range', selectedRange); else url.searchParams.delete('range');
      url.searchParams.delete('view');
    } else {
      url.searchParams.set('page', selectedProductId);
      url.searchParams.set('browser', selectedBrowser);
      url.searchParams.set('auth', activeMode);
      if (selectedProfile) url.searchParams.set('profile', selectedProfile); else url.searchParams.delete('profile');
      if (selectedCache) url.searchParams.set('cache', selectedCache); else url.searchParams.delete('cache');
      if (selectedThrottling) url.searchParams.set('throttling', selectedThrottling); else url.searchParams.delete('throttling');
      if (selectedBatch) url.searchParams.set('batch', selectedBatch); else url.searchParams.delete('batch');
      if (selectedRange) url.searchParams.set('range', selectedRange); else url.searchParams.delete('range');
      if (activeView === 'discovery') url.pathname = '/discovery';
      else if (activeView === 'baselines') url.pathname = '/baselines';
      else if (activeView === 'flows') url.pathname = '/flows';
      else if (activeView === 'profile-comparison') url.pathname = '/profiles';
      else if (activeView === 'lighthouse') url.pathname = '/lighthouse';
      else if (activeView === 'page-auditor') url.pathname = '/page-auditor';
      url.searchParams.delete('view');
    }
    url.searchParams.delete('mode');
    window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
  }, [selectedProductId, selectedBrowser, activeMode, selectedProfile, selectedCache, selectedThrottling, selectedBatch, selectedRange, activeView]);

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname.replace(/\/+$/, '');
      const params = new URLSearchParams(window.location.search);
      const browser = params.get('browser');
      setSelection((current) => ({
        ...current,
        page: params.get('page') || current.page,
        browser: browser === 'all' || browser === 'chromium' || browser === 'chromium-unthrottled' || browser === 'firefox' || browser === 'webkit' ? browser : current.browser,
        auth: params.get('auth') === 'auth' ? 'auth' : params.get('auth') === 'public' ? 'public' : current.auth,
        profile: params.get('profile') || undefined,
        cache: params.get('cache') === 'cold' || params.get('cache') === 'warm' ? params.get('cache') as 'cold' | 'warm' : undefined,
        throttling: params.get('throttling') || undefined,
        batch: params.get('batch') || undefined,
        range: parseTimeRange(params.get('range')),
      }));
      const viewParam = params.get('view');
      if (path === '/overview') {
        setActiveView('comparison');
      } else if (path === '/monitors') {
        setActiveView('dashboard');
      } else if (path === '/discovery') {
        setActiveView('discovery');
      } else if (path === '/baselines') {
        setActiveView('baselines');
      } else if (path === '/flows') {
        setActiveView('flows');
      } else if (path === '/profiles') {
        setActiveView('profile-comparison');
      } else if (path === '/lighthouse') {
        setActiveView('lighthouse');
      } else if (path === '/page-auditor') {
        setActiveView('page-auditor');
      } else {
        setActiveView(
          viewParam === 'detail'
            ? 'dashboard'
            : viewParam === 'discovery'
            ? 'discovery'
            : viewParam === 'baselines'
            ? 'baselines'
            : viewParam === 'profiles'
            ? 'profile-comparison'
            : viewParam === 'lighthouse'
            ? 'lighthouse'
            : viewParam === 'page-auditor'
            ? 'page-auditor'
            : 'comparison'
        );
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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

  // Dark mode state synced with DOM and persisted in localStorage
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('pulse_dark_mode');
      if (saved !== null) {
        return saved === 'true';
      }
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
    try {
      localStorage.setItem('pulse_dark_mode', String(darkMode));
    } catch {}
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

  // Preserve an explicitly selected page. Unavailable variants are rendered as unavailable
  // instead of silently replacing the selection with another page's measurements.

  const currentProduct =
    products.find((p) => p.id === selectedProductId) || products[0];

  const acceptedForCurrentPage = (dataset?.acceptedReports?.[selectedProductId] ?? []).filter((item) =>
    item.identity.mode === activeMode && (selectedBrowser === 'all' || item.identity.browser === selectedBrowser)
  );
  const profileOptions = Array.from(new Set(acceptedForCurrentPage.map((item) => item.identity.profileFingerprint)));
  const activeAccepted = acceptedForCurrentPage.find((item) => item.identity.profileFingerprint === selectedProfile) ?? acceptedForCurrentPage[0];
  const selectedResolution = dataset ? resolveSelectedReport(dataset, {
    pageId: selectedProductId,
    mode: activeMode,
    browser: diagnosticBrowser,
    profileFingerprint: selectedProfile,
    cacheMode: selectedCache,
    throttling: selectedThrottling,
    batchId: selectedBatch,
    timeRange: (selectedRange as '24h' | '7d' | '30d' | 'all' | undefined),
  }) : { kind: 'unavailable' as const, reason: 'Dashboard data is not loaded' };
  const selectedPageProjection = selectedResolution.kind === 'unavailable' ? undefined : selectedResolution.report;

  const selectedReportsByPage = useMemo(() => {
    if (!dataset) return undefined;
    const reports: Record<string, MonitorDataset['pages'][string]> = {};
    for (const product of products) {
      const resolution = resolveSelectedReport(dataset, {
        pageId: product.id,
        mode: activeMode,
        browser: diagnosticBrowser,
        profileFingerprint: product.id === selectedProductId ? selectedProfile : undefined,
        cacheMode: selectedCache,
        throttling: selectedThrottling,
        batchId: selectedBatch,
        timeRange: selectedRange as '24h' | '7d' | '30d' | 'all' | undefined,
      });
      if (resolution.kind !== 'unavailable') {
        const report = resolution.report;
        // Overview cards consume the legacy top-level browser map. Project the
        // currently selected mode there while retaining the full variant map
        // for detail views and comparisons.
        const modeBrowsers = report.variants?.[activeMode]?.browsers;
        reports[product.id] = modeBrowsers ? { ...report, browsers: modeBrowsers } : report;
      }
    }
    return reports;
  }, [dataset, products, activeMode, diagnosticBrowser, selectedProductId, selectedProfile, selectedCache, selectedThrottling, selectedBatch, selectedRange]);

  const scenarioOptions = acceptedForCurrentPage.filter((item) => !selectedProfile || item.identity.profileFingerprint === selectedProfile);
  const cacheOptions = Array.from(new Set(scenarioOptions.map((item) => item.identity.cacheMode).filter((value): value is 'cold' | 'warm' => Boolean(value))));
  const throttlingOptions = Array.from(new Set(scenarioOptions.map((item) => item.identity.throttling).filter((value): value is string => Boolean(value))));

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
      (type === 'full-monitor' && runnerTargetPage === 'all') ||
      type === 'probe' ||
      type === 'emit-dashboard' ||
      type === 'emit-sample' ||
      type === 'clean-results' ||
      type === 'clean' ||
      type === 'report' ||
      type === 'auth-build' ||
      type === 'auth-save';

    const resolvedPageId =
      type === 'full-monitor'
        ? (runnerTargetPage === 'all' ? 'all' : runnerTargetPage)
        : (isGlobalAction ? undefined : selectedProductId);

    void handleTriggerRequest({
      type,
      pageId: resolvedPageId,
      browser: type === 'full-monitor' ? 'all' : selectedBrowser,
      mode: activeMode,
      runs: customRuns ?? runsCount,
      warmCache: customWarmCache ?? warmCache,
      headed: headedMode,
    });
  };

  const availablePageOptions = useMemo(() => {
    return products.map((p) => ({ id: p.id, name: p.name }));
  }, [products]);

  // Check if any tests have been recorded yet across all pages & browsers
  const hasAnyTestRuns = useMemo(() => {
    // 1. If any history points exist in dataset for any page
    if (dataset?.history) {
      for (const pageId of Object.keys(dataset.history)) {
        const hist = dataset.history[pageId];
        if (hist && Array.isArray(hist.points) && hist.points.length > 0) {
          return true;
        }
      }
    }

    // 2. If any page has runs or measured data in pages JSON
    if (dataset?.pages) {
      for (const pageId of Object.keys(dataset.pages)) {
        const page = dataset.pages[pageId];
        if (!page) continue;
        const checkReport = (r?: MonitorBrowserPageReport) => {
          if (!r) return false;
          if ((r.runCount ?? 0) > 0) return true;
          if (r.vitals?.lcp?.status === 'measured' || r.vitals?.inp?.status === 'measured' || r.vitals?.cls?.status === 'measured') return true;
          if (r.elements?.status && r.elements.status !== 'not_measured') return true;
          if (r.accessibility?.status && r.accessibility.status !== 'not_measured') return true;
          return false;
        };
        // Check root browsers
        if (page.browsers) {
          for (const b of Object.keys(page.browsers) as MonitorBrowser[]) {
            if (checkReport(page.browsers[b])) return true;
          }
        }
        // Check variant browsers
        if (page.variants) {
          for (const mode of ['public', 'auth'] as const) {
            const v = page.variants[mode];
            if (v?.browsers) {
              for (const b of Object.keys(v.browsers) as MonitorBrowser[]) {
                if (checkReport(v.browsers[b])) return true;
              }
            }
          }
        }
      }
    }

    // 3. Fallback check adapted products
    return products.some((p) => {
      if ((p.historicalRuns?.length ?? 0) > 0) return true;
      const report = p.monitorReport;
      if (!report) return false;
      const count = typeof report.runCount === 'number' ? report.runCount : 0;
      if (count > 0) return true;
      if (report.vitals?.lcp?.status === 'measured' || report.vitals?.inp?.status === 'measured') return true;
      if (report.elements?.status && report.elements.status !== 'not_measured') return true;
      if (report.accessibility?.status && report.accessibility.status !== 'not_measured') return true;
      return false;
    });
  }, [dataset, products]);

  const handleCloseTestRunner = useCallback(() => {
    setIsTestRunnerOpen(false);
  }, []);

  const globalBrowserOptions = useMemo<Array<GlobalBrowser>>(
    () => ['all', ...(dataset?.index.browsers?.length ? dataset.index.browsers : ['chromium', 'chromium-unthrottled', 'firefox', 'webkit'] as MonitorBrowser[])],
    [dataset]
  );
  const currentPageInsights = useMemo(() => {
    const pageReport = selectedPageProjection ?? currentProduct?.monitorPage;
    const historyReport = dataset?.history?.[currentProduct?.id ?? ''] ?? currentProduct?.monitorHistory;
    return getInsightsForPage({
      pageReport,
      historyReport,
      browser: diagnosticBrowser,
      mode: activeMode,
      activeBrowserFilter: selectedBrowser === 'all' ? undefined : selectedBrowser,
    }).insights;
  }, [dataset, currentProduct, selectedPageProjection, activeMode, diagnosticBrowser, selectedBrowser]);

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
      const pageReport = selectedReportsByPage?.[p.id] ?? p.monitorPage;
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
    { id: 'run-all', label: 'Full Monitoring Run', group: 'Actions' as const, hint: 'Shift R', run: () => handleTriggerAction('full-monitor') },
    { id: 'toggle-auth', label: 'Toggle Public / Authenticated', group: 'Actions' as const, hint: 'A', run: () => handleToggleActiveMode(activeMode === 'public' ? 'auth' : 'public') },
    { id: 'view-monitors', label: 'Monitors', group: 'Views' as const, run: () => setActiveView('dashboard') },
    { id: 'view-overview', label: 'Overview', group: 'Views' as const, run: () => setActiveView('comparison') },
    { id: 'view-discovery', label: 'DOM Discovery', group: 'Views' as const, run: () => setActiveView('discovery') },
    { id: 'view-baselines', label: 'Baselines', group: 'Views' as const, run: () => setActiveView('baselines') },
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
        onRunActivities={() => {
          setRunnerTargetPage(activeView === 'comparison' ? 'all' : (selectedProductId || 'all'));
          setIsTestRunnerOpen(true);
        }}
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
      {activeView !== 'flows' && activeView !== 'page-auditor' && isLoading && (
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
      {activeView !== 'flows' && activeView !== 'page-auditor' && !isLoading && loadError && (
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

      {activeView === 'page-auditor' && <PageAuditorView />}

      {activeView === 'flows' && (
        <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 py-6 sm:px-6">
          <FlowsView
            selectedProductId={selectedProductId}
            onSelectProduct={setSelectedProductId}
            activeMode={activeMode}
            onModeChange={handleToggleActiveMode}
            selectedBrowser={selectedBrowser}
          />
        </main>
      )}

      {/* Normal Dashboard Content */}
      {activeView !== 'flows' && activeView !== 'page-auditor' && !isLoading && !loadError && currentProduct && (
        <>
          {/* 3. Main Content Container */}
          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
            {!hasAnyTestRuns && (activeView === 'comparison' || activeView === 'dashboard') ? (
              <EmptyDashboardState
                pageCount={products.length}
                isStaticHost={isStaticHost}
                onRunActivities={() => {
                  setRunnerTargetPage('all');
                  setIsTestRunnerOpen(true);
                }}
                onOpenBaselines={() => setActiveView('baselines')}
              />
            ) : (
              <>
                {(activeView === 'comparison' || activeView === 'dashboard') && (
                  <BrowserProfileBar products={products} reports={selectedReportsByPage} activeMode={activeMode} onModeChange={handleToggleActiveMode} selectedBrowser={selectedBrowser} browserOptions={globalBrowserOptions} onBrowserChange={setSelectedBrowser} />
                )}
            {profileOptions.length > 1 && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                Performance profile
                <select aria-label="Performance profile" value={activeAccepted?.identity.profileFingerprint ?? ''} onChange={(event) => setSelectedProfile(event.target.value || undefined)} className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900">
                  {profileOptions.map((profile) => <option key={profile} value={profile}>{profile}</option>)}
                </select>
              </label>
            )}
            {(cacheOptions.length > 1 || throttlingOptions.length > 1 || acceptedForCurrentPage.length > 0) && (
              <div aria-label="Report filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                {cacheOptions.length > 1 && <label className="grid gap-1 font-semibold">Cache<select aria-label="Cache mode" value={selectedCache ?? ''} onChange={(event) => setSelectedCache((event.target.value || undefined) as 'cold' | 'warm' | undefined)} className="rounded border px-2 py-1 font-normal"><option value="">Any accepted</option>{cacheOptions.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>}
                {throttlingOptions.length > 1 && <label className="grid gap-1 font-semibold">Throttling<select aria-label="Throttling profile" value={selectedThrottling ?? ''} onChange={(event) => setSelectedThrottling(event.target.value || undefined)} className="max-w-[18rem] rounded border px-2 py-1 font-normal"><option value="">Any accepted</option>{throttlingOptions.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>}
                <label className="grid gap-1 font-semibold">Measured within<select aria-label="Time range" value={selectedRange ?? 'all'} onChange={(event) => setSelectedRange(event.target.value === 'all' ? undefined : event.target.value)} className="rounded border px-2 py-1 font-normal"><option value="all">All accepted timestamps</option><option value="24h">24 hours</option><option value="7d">7 days</option><option value="30d">30 days</option></select></label>
              </div>
            )}
            {activeView === 'dashboard' ? (
              <PageView
                product={currentProduct}
                products={products}
                allPageReports={selectedReportsByPage}
                browserName={diagnosticBrowser}
                activeMode={activeMode}
                isStaticHost={isStaticHost}
                browserReport={(() => {
                  return selectedPageProjection ? getBrowserReport(selectedPageProjection, activeMode, diagnosticBrowser) : undefined;
                })()}
                insights={currentPageInsights}
                isTestRunning={Boolean(runnerStatus?.isRunning)}
                onSelectProduct={(id) => setSelectedProductId(id)}
                onBackToOverview={() => setActiveView('comparison')}
                onCompareProfiles={() => setActiveView('profile-comparison')}
                onOpenTraceModal={(err) => setInspectTraceError(err)}
                onRunA11y={() => handleTriggerAction('accessibility')}
                onRunElements={() => handleTriggerAction('elements')}
                onAbortTest={handleAbortTest}
                selectedBrowser={selectedBrowser}
                onSelectBrowser={setSelectedBrowser}
                onJumpToServerWait={handleJumpToServerWait}
                highlightWaterfallSegment={highlightWaterfallSegment}
              />
            ) : activeView === 'profile-comparison' ? (
              <ProfileComparison pageId={selectedProductId} reports={dataset?.acceptedReports?.[selectedProductId] ?? []} onBack={() => setActiveView('dashboard')} />
            ) : activeView === 'lighthouse' ? (
              <LighthouseView
                products={products}
                dataset={dataset}
                activeMode={activeMode}
                onModeChange={handleToggleActiveMode}
                onSelectProduct={(id) => {
                  setSelectedProductId(id);
                  setActiveView('dashboard');
                }}
              />
            ) : activeView === 'baselines' ? (
              <BaselinesView
                products={products}
                dataset={dataset}
                activeMode={activeMode}
                onModeChange={handleToggleActiveMode}
                onSelectProduct={(id) => {
                  setSelectedProductId(id);
                  setActiveView('dashboard');
                }}
                onOpenDiscovery={(id) => {
                  if (id) setSelectedProductId(id);
                  setActiveView('discovery');
                }}
                onRefreshData={() => void fetchMonitorDataset()}
              />
            ) : activeView === 'comparison' ? (
              /* Multi-Product Ecosystem Comparison Matrix View */
              <>
              <EcosystemComparison
                products={products}
                allPageReports={selectedReportsByPage}
                selectedBrowser={selectedBrowser}
                onSelectProduct={(id) => {
                  setSelectedProductId(id);
                  setActiveView('dashboard');
                }}
                onRunAllTests={() => {
                  void handleTriggerRequest({
                    type: 'vitals',
                    pageId: 'all',
                    browser: selectedBrowser,
                    runs: runsCount,
                    warmCache,
                    headed: headedMode,
                  });
                }}
                onRunPageTest={(pageId) => {
                  void handleTriggerRequest({
                    type: 'vitals',
                    pageId,
                    browser: selectedBrowser,
                    runs: runsCount,
                    warmCache,
                    headed: headedMode,
                  });
                }}
              />
              <DiagnosticsOverview
                products={products}
                reports={selectedReportsByPage}
                activeMode={activeMode}
                onSelect={(id) => {
                  setSelectedProductId(id);
                  setActiveView('dashboard');
                }}
              />
              </>
            ) : (
              /* Discovered Dynamic DOM Elements Inspector View */
              <DiscoveryViewer
                initialPageId={selectedProductId}
                activeMode={activeMode}
                onModeChange={handleToggleActiveMode}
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
              </>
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
        onClose={handleCloseTestRunner}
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
        targetPage={runnerTargetPage}
        onTargetPageChange={setRunnerTargetPage}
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

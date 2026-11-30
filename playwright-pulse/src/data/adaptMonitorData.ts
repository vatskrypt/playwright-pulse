import {
  MonitorBrowser,
  MonitorBrowserPageReport,
  MonitorDataset,
  MonitorElements,
  MonitorHistoryPoint,
  MonitorHistoryReport,
  MonitorMetric,
  MonitorNavigation,
  MonitorPageReport,
  VitalRating,
} from '../types/monitor';
import {
  HistoricalRun,
  PlaywrightErrorItem,
  ProductItem,
  ProductPerformance,
  TestSuiteSummary,
  WebVitalDetail,
} from '../types/playwright';
import { getDefaultDataBaseUrl } from './loadMonitorData';

const PAGE_ICON_MAP: Record<string, string> = {
  'vest-studio': 'Layers',
  'vest-monitor': 'Repeat',
  'vest-call': 'ShoppingBag',
  'vest-folio': 'CreditCard',
  'vest-fire': 'UserCheck',
  'vest-home': 'Home',
};

export const PAGE_BASELINE_ELEMENT_COUNTS: Record<string, number> = {
  'vest-studio': 43,
  'vest-monitor': 93,
  'vest-call': 107,
  'vest-folio': 104,
  'vest-fire': 104,
  'vest-home': 150,
};

function createEmptyMetric(unit: string, reason: string): MonitorMetric {
  return {
    unit,
    status: 'not_measured',
    reason,
    median: null,
    min: null,
    max: null,
    n: 0,
  };
}

function createEmptyBrowserReport(
  browser: MonitorBrowser,
  pageId: string
): MonitorBrowserPageReport {
  const reason = `No report entry for page "${pageId}" on ${browser}`;
  return {
    browser,
    browserVersion: 'unknown',
    throttling: {
      applied: browser === 'chromium',
      reason,
    },
    runCount: 0,
    lastRunAt: null,
    warmCache: false,
    vitals: {
      lcp: createEmptyMetric('ms', reason),
      inp: createEmptyMetric('ms', reason),
      cls: createEmptyMetric('', reason),
      fcp: createEmptyMetric('ms', reason),
      ttfb: createEmptyMetric('ms', reason),
    },
    navigation: {
      total: createEmptyMetric('ms', reason),
      prefetchQueue: createEmptyMetric('ms', reason),
      prefetchQueuePct: createEmptyMetric('%', reason),
      redirect: createEmptyMetric('ms', reason),
      redirectPct: createEmptyMetric('%', reason),
      dns: createEmptyMetric('ms', reason),
      dnsPct: createEmptyMetric('%', reason),
      tcpConnect: createEmptyMetric('ms', reason),
      tcpConnectPct: createEmptyMetric('%', reason),
      tls: createEmptyMetric('ms', reason),
      tlsPct: createEmptyMetric('%', reason),
      serverWait: createEmptyMetric('ms', reason),
      serverWaitPct: createEmptyMetric('%', reason),
      contentDownload: createEmptyMetric('ms', reason),
      contentDownloadPct: createEmptyMetric('%', reason),
      domProcessing: createEmptyMetric('ms', reason),
      domProcessingPct: createEmptyMetric('%', reason),
      loadEvent: createEmptyMetric('ms', reason),
      loadEventPct: createEmptyMetric('%', reason),
      ttfb: createEmptyMetric('ms', reason),
      domInteractive: createEmptyMetric('ms', reason),
      firstPaint: createEmptyMetric('ms', reason),
      layoutAndPaint: createEmptyMetric('ms', reason),
      cdpLayoutDuration: createEmptyMetric('ms', reason),
    },
    footprint: {
      status: 'not_measured',
      reason,
      weight: createEmptyMetric('bytes', reason),
      requests: createEmptyMetric('requests', reason),
      jsBytes: createEmptyMetric('bytes', reason),
      jsPctOfTransfer: createEmptyMetric('%', reason),
      imagesBytes: createEmptyMetric('bytes', reason),
      imagesPctOfTransfer: createEmptyMetric('%', reason),
      cssFontBytes: createEmptyMetric('bytes', reason),
      cssFontPctOfTransfer: createEmptyMetric('%', reason),
      redirectCount: createEmptyMetric('redirects', reason),
      statusDistribution: {
        status: 'not_measured',
        reason,
        '2xx': null,
        '3xx': null,
        '4xx': null,
        '5xx': null,
      },
      slowRequests: [],
    },
    runtime: {
      status: 'not_measured',
      reason,
      errors: [],
      api: {
        status: 'not_measured',
        reason,
        n: 0,
        avgMs: null,
        p95Ms: null,
        p99Ms: null,
        errorRate: null,
        p95LowConfidence: true,
        p99LowConfidence: true,
      },
    },
    accessibility: {
      status: 'not_measured',
      reason,
      bySeverity: {
        critical: null,
        serious: null,
        moderate: null,
        minor: null,
      },
      violations: [],
    },
    elements: {
      status: 'not_measured',
      missing: [],
      reason,
    },
  };
}

export function normalizeNavigation(rawNav: any): MonitorNavigation {
  const get = (key: string, ...aliases: string[]): MonitorMetric => {
    if (!rawNav) return createEmptyMetric('ms', 'No navigation data recorded');
    if (rawNav[key]) return rawNav[key];
    for (const alias of aliases) {
      if (rawNav[alias]) return rawNav[alias];
    }
    return createEmptyMetric('ms', 'Not recorded');
  };

  return {
    total: get('total', 'nav.total'),
    prefetchQueue: get('prefetchQueue', 'nav.segment.prefetchQueue'),
    prefetchQueuePct: get('prefetchQueuePct', 'nav.segment.prefetchQueuePct'),
    redirect: get('redirect', 'nav.segment.redirect'),
    redirectPct: get('redirectPct', 'nav.segment.redirectPct'),
    dns: get('dns', 'nav.segment.dns'),
    dnsPct: get('dnsPct', 'nav.segment.dnsPct'),
    tcpConnect: get('tcpConnect', 'nav.segment.tcpConnect'),
    tcpConnectPct: get('tcpConnectPct', 'nav.segment.tcpConnectPct'),
    tls: get('tls', 'nav.segment.tls'),
    tlsPct: get('tlsPct', 'nav.segment.tlsPct'),
    serverWait: get('serverWait', 'nav.segment.serverWait'),
    serverWaitPct: get('serverWaitPct', 'nav.segment.serverWaitPct'),
    contentDownload: get('contentDownload', 'nav.segment.contentDownload'),
    contentDownloadPct: get('contentDownloadPct', 'nav.segment.contentDownloadPct'),
    domProcessing: get('domProcessing', 'nav.segment.domProcessing'),
    domProcessingPct: get('domProcessingPct', 'nav.segment.domProcessingPct'),
    loadEvent: get('loadEvent', 'nav.segment.loadEvent'),
    loadEventPct: get('loadEventPct', 'nav.segment.loadEventPct'),
    ttfb: get('ttfb', 'nav.milestone.ttfb'),
    domInteractive: get('domInteractive', 'nav.milestone.domInteractive'),
    firstPaint: get('firstPaint', 'nav.milestone.firstPaint'),
    layoutAndPaint: get('layoutAndPaint', 'nav.milestone.layoutAndPaint'),
    cdpLayoutDuration: get('cdpLayoutDuration', 'nav.milestone.cdpLayoutDuration', 'cdpLayout'),
  };
}

function deriveRating(
  metric: MonitorMetric,
  thresholdGood: number,
  thresholdPoor: number
): VitalRating {
  if (metric.rating) {
    return metric.rating;
  }
  if (metric.status !== 'measured' || metric.median === null) {
    return 'needs-improvement';
  }
  if (metric.median <= thresholdGood) {
    return 'good';
  }
  if (metric.median > thresholdPoor) {
    return 'poor';
  }
  return 'needs-improvement';
}

function adaptVitalDetail(
  metric: MonitorMetric,
  thresholdGood: number,
  thresholdPoor: number,
  defaultDescription: string
): WebVitalDetail {
  const isMeasured = metric.status === 'measured' && metric.median !== null;
  const normalizedUnit: 'ms' | 's' | '' =
    metric.unit === 's' ? 's' : metric.unit === '' ? '' : 'ms';

  return {
    value: isMeasured && metric.median !== null ? metric.median : NaN,
    unit: normalizedUnit,
    status: deriveRating(metric, thresholdGood, thresholdPoor),
    thresholdGood,
    thresholdPoor,
    description:
      metric.status !== 'measured'
        ? metric.reason || `Metric is ${metric.status}`
        : defaultDescription,
    trend:
      isMeasured && typeof metric.deltaPct === 'number' ? metric.deltaPct : 0,
    metricContract: metric,
  };
}

function measuredNumberOrNull(metric?: MonitorMetric): number | null {
  if (!metric || metric.status !== 'measured' || metric.median === null) {
    return null;
  }
  return metric.median;
}

export function adaptPerformance(
  report: MonitorBrowserPageReport
): ProductPerformance {
  const { vitals, navigation, footprint } = report;

  const totalLoadMs = measuredNumberOrNull(navigation.total);
  const domInteractiveMs = measuredNumberOrNull(navigation.domInteractive);
  const weightBytes = measuredNumberOrNull(footprint.weight);
  const requests = measuredNumberOrNull(footprint.requests);
  const jsBytes = measuredNumberOrNull(footprint.jsBytes);
  const cssFontBytes = measuredNumberOrNull(footprint.cssFontBytes);
  const imagesBytes = measuredNumberOrNull(footprint.imagesBytes);

  const dnsMs = measuredNumberOrNull(navigation.dns);
  const tlsMs = measuredNumberOrNull(navigation.tls);
  const serverWaitMs = measuredNumberOrNull(navigation.serverWait);
  const downloadMs = measuredNumberOrNull(navigation.contentDownload);
  const domProcessingMs = measuredNumberOrNull(navigation.domProcessing);
  const loadEventMs = measuredNumberOrNull(navigation.loadEvent);

  return {
    lcp: adaptVitalDetail(
      vitals.lcp,
      2500,
      4000,
      'Largest Contentful Paint (lab median across cold-cache runs).'
    ),
    inp: adaptVitalDetail(
      vitals.inp,
      200,
      500,
      'Interaction to Next Paint across configured scripted page interactions.'
    ),
    cls: adaptVitalDetail(
      vitals.cls,
      0.1,
      0.25,
      'Cumulative Layout Shift measured during page load and scripted interactions.'
    ),
    ttfb: adaptVitalDetail(
      vitals.ttfb,
      800,
      1800,
      'Time to First Byte from navigation start to responseStart.'
    ),
    fcp: adaptVitalDetail(
      vitals.fcp,
      1800,
      3000,
      'First Contentful Paint from PerformanceObserver paint entry.'
    ),
    pageLoadTime: totalLoadMs ?? 0,
    domInteractive: domInteractiveMs ?? 0,
    pageSizeKb:
      weightBytes !== null ? Number((weightBytes / 1024).toFixed(1)) : 0,
    requestsCount: requests ?? 0,
    jsBundleKb: jsBytes !== null ? Number((jsBytes / 1024).toFixed(1)) : 0,
    cssBundleKb:
      cssFontBytes !== null ? Number((cssFontBytes / 1024).toFixed(1)) : 0,
    imageKb: imagesBytes !== null ? Number((imagesBytes / 1024).toFixed(1)) : 0,
    networkBreakdown: {
      status2xx: footprint.statusDistribution['2xx'] ?? 0,
      status3xx: footprint.statusDistribution['3xx'] ?? 0,
      status4xx: footprint.statusDistribution['4xx'] ?? 0,
      status5xx: footprint.statusDistribution['5xx'] ?? 0,
      slowRequestsCount: footprint.slowRequests.length,
    },
    timingWaterfall: {
      dns: dnsMs ?? 0,
      tls: tlsMs ?? 0,
      ttfb: serverWaitMs ?? 0,
      download: downloadMs ?? 0,
      domProcessing: domProcessingMs ?? 0,
      render: loadEventMs ?? 0,
    },
    monitorReport: report,
  };
}

export function adaptErrors(
  pageReport: MonitorPageReport,
  report: MonitorBrowserPageReport
): PlaywrightErrorItem[] {
  const items: PlaywrightErrorItem[] = [];
  const timestamp = report.lastRunAt || pageReport.generatedAt;

  // 1. Missing baseline elements
  if (report.elements.status === 'failed') {
    const screenshotUrl = report.elements.screenshotRelPath
      ? /^https?:\/\//i.test(report.elements.screenshotRelPath)
        ? report.elements.screenshotRelPath
        : `${getDefaultDataBaseUrl()}/${report.elements.screenshotRelPath}`
      : undefined;

    report.elements.missing.forEach((missingName, idx) => {
      const detail = report.elements.missingDetails?.find((d) => d.name === missingName);
      const selectorText = detail?.selector;
      items.push({
        id: `${pageReport.pageId}-${report.browser}-element-${idx}`,
        testTitle: `Missing baseline element: ${missingName}`,
        specFile: `tests/elements/${pageReport.pageId}.${pageReport.requiresAuth ? 'auth' : 'public'}.spec.ts`,
        line: 1,
        column: 1,
        severity: 'critical',
        browser: report.browser,
        device: '1280x720',
        errorType: 'ElementNotFound',
        message: selectorText
          ? `Expected element "${missingName}" (selector: "${selectorText}") to be visible on ${report.browser}, but element(s) were not found within timeout.`
          : `Required element "${missingName}" was not found or failed baseline assertion on ${report.browser}.`,
        locator: missingName,
        targetSelector: selectorText,
        screenshotUrl,
        durationMs: 0,
        timestamp,
        stackTrace: `Element baseline check failed on ${report.browser} (${report.browserVersion})\nPage: ${pageReport.url}\nMissing element: ${missingName}${
          selectorText ? `\nSelector: ${selectorText}` : ''
        }`,
        failingStep: `Verify baseline element "${missingName}"`,
        previousStep: `Navigate to ${pageReport.url}`,
        retries: 0,
        consoleLogs: [],
        networkCalls: [],
        snapshotSnippet: '',
        category: 'element',
      });
    });
  }

  // 2. Runtime errors (pageerror, console.error, requestfailed)
  report.runtime.errors.forEach((err, idx) => {
    items.push({
      id: `${pageReport.pageId}-${report.browser}-runtime-${idx}`,
      testTitle: `Runtime ${err.type}: ${err.message.slice(0, 80)}`,
      specFile: `tests/performance.spec.ts`,
      line: 1,
      column: 1,
      severity: err.type === 'pageerror' ? 'critical' : 'high',
      browser: report.browser,
      device: '1280x720',
      errorType: 'RuntimeError',
      message: err.message,
      durationMs: 0,
      timestamp,
      stackTrace: `[${err.type}] (count: ${err.count}) on ${report.browser} (${report.browserVersion})\n${err.message}`,
      failingStep: `Runtime collector (${err.type})`,
      previousStep: `Load ${pageReport.url}`,
      retries: 0,
      consoleLogs: [
        {
          timestamp,
          level: 'error',
          message: err.message,
          source: err.type,
        },
      ],
      networkCalls: [],
      snapshotSnippet: '',
      category: 'runtime',
      occurrenceCount: err.count,
    });
  });

  // 3. Accessibility violations
  report.accessibility.violations.forEach((violation, idx) => {
    const severity =
      violation.impact === 'critical'
        ? 'critical'
        : violation.impact === 'serious'
        ? 'high'
        : 'medium';
    items.push({
      id: `${pageReport.pageId}-${report.browser}-a11y-${idx}`,
      testTitle: `A11y [${violation.id}]: ${violation.description}`,
      specFile: `tests/accessibility.spec.ts`,
      line: 1,
      column: 1,
      severity,
      browser: report.browser,
      device: '1280x720',
      errorType: 'AccessibilityViolation',
      message: violation.description,
      locator: violation.selectors.join(', '),
      durationMs: 0,
      timestamp,
      stackTrace: `Rule: ${violation.id} (${violation.impact})\nWCAG Tags: ${violation.wcagTags.join(
        ', '
      )}\nAffected Selectors:\n${violation.selectors.join('\n')}`,
      failingStep: `axe-core rule "${violation.id}"`,
      previousStep: `Audit ${pageReport.url}`,
      retries: 0,
      consoleLogs: [],
      networkCalls: [],
      snapshotSnippet: '',
      category: 'accessibility',
      wcagTags: violation.wcagTags,
      selectors: violation.selectors,
      affectedNodes: violation.affectedNodes,
      a11yImpact: violation.impact,
    });
  });

  return items;
}

function adaptElementSummary(
  elements: MonitorElements,
  report: MonitorBrowserPageReport,
  batchId: string,
  pageId?: string,
  configuredBaselineCount?: number
): TestSuiteSummary {
  const baselineCount =
    configuredBaselineCount ||
    (pageId && PAGE_BASELINE_ELEMENT_COUNTS[pageId]) ||
    1;
  const missingCount = elements.missing ? elements.missing.length : 0;
  let passed = elements.passed ?? 0;
  let failed = elements.failed ?? 0;
  let skipped = 0;

  if (elements.status === 'passed') {
    failed = elements.failed ?? missingCount;
    passed = elements.passed ?? Math.max(0, baselineCount - failed);
  } else if (elements.status === 'failed') {
    failed = elements.failed ?? Math.max(1, missingCount);
    passed = elements.passed ?? Math.max(0, baselineCount - failed);
  } else if (elements.status === 'skipped') {
    skipped = baselineCount;
  }

  const total = elements.total ?? passed + failed + skipped;
  const passRate =
    total > 0 && elements.status !== 'skipped'
      ? Number(((passed / total) * 100).toFixed(1))
      : 0;

  return {
    total,
    passed,
    failed,
    flaky: 0,
    skipped,
    durationSeconds: 0,
    passRate,
    workersCount: 1,
    lastRunTimestamp: report.lastRunAt || 'Not recorded',
    commitHash: batchId,
    branch: report.browser,
    environment: 'production',
  };
}

function adaptHistory(
  historyReport: MonitorHistoryReport | undefined,
  browser: MonitorBrowser,
  activeMode?: 'public' | 'auth',
  legacyPrimaryMode?: 'public' | 'auth'
): HistoricalRun[] {
  if (!historyReport || !Array.isArray(historyReport.points)) {
    return [];
  }

  const filtered = historyReport.points.filter((pt: MonitorHistoryPoint) => {
    if (pt.browser !== browser) return false;
    if (activeMode) {
      if (pt.mode) {
        return pt.mode === activeMode;
      }
      if (legacyPrimaryMode) {
        return legacyPrimaryMode === activeMode;
      }
    }
    return true;
  });

  return filtered.map((pt: MonitorHistoryPoint) => {
    const lcpMs = typeof pt.metrics.lcp === 'number' ? pt.metrics.lcp : NaN;
    const ttfbMs = typeof pt.metrics.ttfb === 'number' ? pt.metrics.ttfb : NaN;
    const inpMs = typeof pt.metrics.inp === 'number' ? pt.metrics.inp : NaN;
    const totalMs =
      typeof pt.metrics.total === 'number' ? pt.metrics.total : NaN;

    return {
      runId: pt.batchId,
      timestamp: pt.timestamp,
      passRate: 100,
      failedCount: 0,
      lcp: Number.isFinite(lcpMs) ? lcpMs : NaN,
      ttfb: Number.isFinite(ttfbMs) ? ttfbMs : NaN,
      inp: Number.isFinite(inpMs) ? inpMs : NaN,
      durationSeconds: Number.isFinite(totalMs)
        ? Number((totalMs / 1000).toFixed(2))
        : NaN,
      status: 'passed',
      browser: pt.browser,
      runCount: pt.runCount,
      cls: pt.metrics.cls ?? null,
      fcp: pt.metrics.fcp ?? null,
      weightBytes: pt.metrics.weight ?? null,
      requests: pt.metrics.requests ?? null,
    };
  });
}

export function adaptMonitorData(
  dataset: MonitorDataset,
  selectedBrowser: MonitorBrowser,
  activeMode?: 'public' | 'auth'
): ProductItem[] {
  const configuredPages: Array<{ id: string; name: string; url: string; requiresAuth: boolean; supportedModes: Array<'public' | 'auth'> }> = [
    { id: 'vest-home', name: 'VestMind Home', url: 'https://vestmind.in/', requiresAuth: false, supportedModes: ['public', 'auth'] },
    { id: 'vest-call', name: 'VestCall', url: 'https://vestmind.in/stock-intel', requiresAuth: false, supportedModes: ['public', 'auth'] },
    { id: 'vest-folio', name: 'VestFolio', url: 'https://vestmind.in/portfolio-analysis#overview', requiresAuth: false, supportedModes: ['public', 'auth'] },
    { id: 'vest-fire', name: 'VestFire', url: 'https://vestmind.in/fire-number', requiresAuth: false, supportedModes: ['public', 'auth'] },
    { id: 'vest-studio', name: 'VestStudio', url: 'https://vestmind.in/portfolio-studio', requiresAuth: true, supportedModes: ['public', 'auth'] },
    { id: 'vest-monitor', name: 'VestMonitor', url: 'https://vestmind.in/portfolio-monitor', requiresAuth: true, supportedModes: ['public', 'auth'] },
  ];
  const DUAL_PAGES = new Set(['vest-call', 'vest-folio', 'vest-fire', 'vest-studio', 'vest-monitor', 'vest-home']);
  const AUTH_ONLY = new Set<string>();

  const indexed = new Map(dataset.index.pages.map((page) => [page.id, page]));
  const pageEntries = configuredPages.map((configured) => indexed.get(configured.id) ?? configured);
  return pageEntries.map((pageEntry) => {
    const pageReport: MonitorPageReport = dataset.pages[pageEntry.id] ?? {
      schemaVersion: dataset.index.schemaVersion,
      generatedAt: dataset.index.generatedAt,
      pageId: pageEntry.id,
      pageName: pageEntry.name,
      url: pageEntry.url,
      requiresAuth: pageEntry.requiresAuth,
      browsers: {},
    };

    const supportedModes: Array<'public' | 'auth'> =
      pageEntry.supportedModes && pageEntry.supportedModes.length > 0
        ? pageEntry.supportedModes
        : DUAL_PAGES.has(pageEntry.id)
        ? ['public', 'auth']
        : AUTH_ONLY.has(pageEntry.id)
        ? ['auth']
        : ['public'];

    const targetMode: 'public' | 'auth' =
      activeMode || (pageReport.requiresAuth ? 'auth' : 'public');
    const isAvailableInActiveMode = supportedModes.includes(targetMode);

    // Select variant-specific telemetry cleanly without mixing public/auth data
    const legacyMode: 'public' | 'auth' = pageReport.requiresAuth ? 'auth' : 'public';
    let effectiveUrl = pageReport.url || pageEntry.url;
    let effectiveRequiresAuth = targetMode === 'auth';
    let rawBrowserReport: MonitorBrowserPageReport | undefined;

    if (pageReport.variants) {
      const activeVariant = pageReport.variants[targetMode];
      if (activeVariant) {
        effectiveUrl = activeVariant.url || effectiveUrl;
        effectiveRequiresAuth = activeVariant.requiresAuth;
        rawBrowserReport = activeVariant.browsers?.[selectedBrowser];
      }
    } else if (legacyMode === targetMode) {
      effectiveRequiresAuth = pageReport.requiresAuth;
      rawBrowserReport = pageReport.browsers[selectedBrowser];
    }

    const baselineElements =
      pageReport.variants?.[targetMode]?.elements ||
      pageReport.elements ||
      [];

    const effectivePageReport: MonitorPageReport = {
      ...pageReport,
      url: effectiveUrl,
      requiresAuth: effectiveRequiresAuth,
      browsers: rawBrowserReport
        ? { [selectedBrowser]: rawBrowserReport }
        : {},
    };

    const browserReport: MonitorBrowserPageReport = rawBrowserReport
      ? {
          ...rawBrowserReport,
          navigation: normalizeNavigation(rawBrowserReport.navigation),
        }
      : createEmptyBrowserReport(selectedBrowser, pageEntry.id);

    const historyReport = dataset.history[pageEntry.id];
    const errors = adaptErrors(effectivePageReport, browserReport);
    const testSummary = adaptElementSummary(
      browserReport.elements,
      browserReport,
      dataset.index.batchId,
      pageEntry.id,
      baselineElements.length
    );
    const performance = adaptPerformance(browserReport);
    const historicalRuns = adaptHistory(
      historyReport,
      selectedBrowser,
      targetMode,
      legacyMode
    );

    const hasCriticalHealthFinding = errors.some(
      (error) =>
        error.severity === 'critical' ||
        (error.errorType === 'AccessibilityViolation' &&
          (error.a11yImpact === 'serious' || error.a11yImpact === 'critical'))
    );

    let status: 'healthy' | 'degraded' | 'critical' = 'degraded';
    if (hasCriticalHealthFinding || browserReport.elements.status === 'failed') {
      status = 'critical';
    } else if (browserReport.elements.status === 'passed' && errors.length === 0) {
      status = 'healthy';
    } else {
      status = 'degraded';
    }

    const authLabel = effectiveRequiresAuth
      ? 'Requires Auth (.auth/vest.json)'
      : 'Public Page';
    const throttleLabel = browserReport.throttling.applied
      ? 'CDP Throttled Reference'
      : browserReport.throttling.reason || 'Unthrottled';

    return {
      id: pageEntry.id,
      name: pageReport.pageName || pageEntry.name,
      tagline: `${authLabel} · ${selectedBrowser} (${browserReport.browserVersion}) · ${throttleLabel}`,
      url: effectiveUrl,
      iconName: PAGE_ICON_MAP[pageEntry.id] || 'Layers',
      healthScore: 0,
      status,
      testSummary,
      performance,
      errors,
      historicalRuns,
      playwrightSpecs: [],
      baselineElements,
      requiresAuth: effectiveRequiresAuth,
      mode: targetMode,
      supportedModes,
      isAvailableInActiveMode,
      selectedBrowser,
      monitorPage: effectivePageReport,
      monitorReport: browserReport,
      monitorHistory: historyReport,
      monitorIndex: dataset.index,
    };
  });
}

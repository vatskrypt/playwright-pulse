import { ProductItem } from '../types/playwright';
import { MonitorBrowser, MonitorPageReport } from '../types/monitor';

export type PageHealthStatus = 'needs_work' | 'minor_issues' | 'healthy' | 'not_measured' | 'incomplete';

export interface PageFix {
  id: string;
  group: 'inp' | 'lcp' | 'cls' | 'ttfb' | 'nav' | 'weight';
  title: string;
  savingMs: number;
  effortPoints: number;
}

export interface RankedPageOverview {
  product: ProductItem;
  path: string;
  requiresAuth: boolean;
  status: PageHealthStatus;
  statusLabel: string;
  mainProblem: string;
  fixes: PageFix[];
  fixCount: number;
  estimatedSavingMs: number;
  effortPoints: number;
  overBudgetCount: number;
  missingMetrics: string[];
  runCount: number;
  updatedAt: string | null;
  metrics: {
    lcp: number | null;
    inp: number | null;
    cls: number | null;
    ttfb: number | null;
    totalMs: number | null;
    weightBytes: number | null;
  };
}

export const PROFILE_LABELS: Record<MonitorBrowser, string> = {
  chromium: 'Throttled Chromium',
  'chromium-unthrottled': 'Fast Chromium',
  firefox: 'Firefox',
  webkit: 'WebKit',
};

export function formatMsValue(value: number | null): string {
  if (value === null) return 'Not measured';
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
}

export function formatWeightValue(bytes: number | null): string {
  if (bytes === null) return 'Not measured';
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** Formats the page opportunity headline only from explicit diagnostics provenance. */
export function formatOpportunityHeadline(
  hasRun: boolean,
  findingCount: number,
  savingsMs: number | null,
  profileLabel: string,
): string | null {
  if (!hasRun || findingCount === 0) return null;
  if (savingsMs !== null && Number.isFinite(savingsMs) && savingsMs > 0) {
    return `Fixing the top ${findingCount} could make this page up to ~${Math.round(savingsMs)} ms faster on ${profileLabel}.`;
  }
  return 'Potential improvement, not quantified.';
}

export function formatRelativeTime(isoDate: string | null): string {
  if (!isoDate) return 'recently';
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return 'recently';
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function extractPath(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.hash}` || '/';
  } catch {
    return url;
  }
}

export function rankPagesForOverview(
  products: ProductItem[],
  allPageReports: Record<string, MonitorPageReport> | undefined,
  browser: MonitorBrowser
): RankedPageOverview[] {
  const items: RankedPageOverview[] = products.map((product) => {
    const pageReport = allPageReports ? allPageReports[product.id] : product.monitorPage;
    const browserReport = pageReport?.browsers[browser];

    const lcp = browserReport?.vitals.lcp?.status === 'measured' ? browserReport.vitals.lcp.median : null;
    const inp = browserReport?.vitals.inp?.status === 'measured' ? browserReport.vitals.inp.median : null;
    const cls = browserReport?.vitals.cls?.status === 'measured' ? browserReport.vitals.cls.median : null;
    const ttfb = browserReport?.vitals.ttfb?.status === 'measured' ? browserReport.vitals.ttfb.median : null;
    const totalMs = browserReport?.navigation.total?.status === 'measured' ? browserReport.navigation.total.median : null;
    const weightBytes = browserReport?.footprint.weight?.status === 'measured' ? browserReport.footprint.weight.median : null;
    const backendFindings = Array.isArray(browserReport?.diagnostics?.findings) ? browserReport.diagnostics.findings as Array<{ id?: string; title?: string; status?: string; severity?: string }> : null;
    const actionableBackendFindings = backendFindings?.filter((finding) => finding.status === 'actionable') ?? [];

    const missingMetrics: string[] = [];
    if (lcp === null) missingMetrics.push('LCP');
    if (inp === null) missingMetrics.push('INP');
    if (cls === null) missingMetrics.push('CLS');
    if (ttfb === null) missingMetrics.push('TTFB');

    const fixes: PageFix[] = [];
    let overBudgetCount = 0;

    // Backend diagnostics are authoritative when present; legacy metric heuristics are
    // retained only for metrics-only snapshots that predate diagnostics publishing.
    if (backendFindings !== null) {
      for (const finding of actionableBackendFindings) {
        fixes.push({ id: String(finding.id || `finding-${fixes.length + 1}`), group: 'nav', title: String(finding.title || 'Actionable backend finding'), savingMs: 0, effortPoints: 1 });
      }
    }

    if (backendFindings === null) {
    // INP: <= 200ms good, 200-500ms needs work, > 500ms poor
    if (inp !== null && inp > 200) {
      overBudgetCount += 1;
      const excess = inp - 200;
      fixes.push({
        id: 'inp-main-thread',
        group: 'inp',
        title: `Tapping buttons feels slow (INP ${Math.round(inp)} ms, target 200 ms)`,
        savingMs: Math.min(excess, Math.round(inp * 0.6)),
        effortPoints: inp > 500 ? 3 : 2,
      });
    }

    // LCP: <= 2500ms good, 2500-4000ms needs work, > 4000ms poor
    if (lcp !== null && lcp > 2500) {
      overBudgetCount += 1;
      const excess = lcp - 2500;
      fixes.push({
        id: 'lcp-render',
        group: 'lcp',
        title: `Main content loads slowly (LCP ${formatMsValue(lcp)}, target 2.50 s)`,
        savingMs: Math.min(excess, Math.round(lcp * 0.45)),
        effortPoints: lcp > 4000 ? 3 : 2,
      });
    }

    // CLS: <= 0.1 good, 0.1-0.25 needs work, > 0.25 poor
    if (cls !== null && cls > 0.1) {
      overBudgetCount += 1;
      fixes.push({
        id: 'cls-shift',
        group: 'cls',
        title: `Page layout jumps while loading (CLS ${cls.toFixed(3)}, target 0.100)`,
        savingMs: 0,
        effortPoints: 2,
      });
    }

    // TTFB: <= 800ms good, 800-1800ms needs work, > 1800ms poor
    if (ttfb !== null && ttfb > 800) {
      overBudgetCount += 1;
      const excess = ttfb - 800;
      fixes.push({
        id: 'ttfb-server',
        group: 'ttfb',
        title: `Server takes too long to respond (TTFB ${Math.round(ttfb)} ms, target 800 ms)`,
        savingMs: Math.min(excess, Math.round(ttfb * 0.4)),
        effortPoints: 3,
      });
    }

    // Secondary budgets: Nav total > 1500ms or Weight > 1000KB
    if (totalMs !== null && totalMs > 1500) {
      fixes.push({
        id: 'nav-total',
        group: 'nav',
        title: `Full page load takes too long (Nav total ${formatMsValue(totalMs)}, target 1.50 s)`,
        savingMs: Math.min(totalMs - 1500, Math.round(totalMs * 0.3)),
        effortPoints: 2,
      });
    }

    if (weightBytes !== null && weightBytes > 1024 * 1024) {
      fixes.push({
        id: 'weight-heavy',
        group: 'weight',
        title: `Page downloads a lot of data (Weight ${formatWeightValue(weightBytes)}, target 1000 KB)`,
        savingMs: 0,
        effortPoints: 2,
      });
    }
    }

    // Cap estimated savings per metric group (do not sum overlapping fixes in the same group)
    const maxSavingByGroup = new Map<string, number>();
    for (const fix of fixes) {
      const prev = maxSavingByGroup.get(fix.group) ?? 0;
      if (fix.savingMs > prev) maxSavingByGroup.set(fix.group, fix.savingMs);
    }
    const estimatedSavingMs = Array.from(maxSavingByGroup.values()).reduce((a, b) => a + b, 0);
    const effortPoints = fixes.reduce((acc, f) => acc + f.effortPoints, 0);

    let status: PageHealthStatus = 'healthy';
    let statusLabel = 'Healthy';
    let mainProblem = 'All measured metrics are within target.';

    if (backendFindings !== null) {
      const investigationOnly = backendFindings.some((finding) => finding.status !== 'actionable');
      if (fixes.length > 0) {
        status = 'needs_work';
        statusLabel = 'Needs work';
        mainProblem = fixes[0].title;
      } else if (investigationOnly || missingMetrics.length > 0) {
        status = 'incomplete';
        statusLabel = 'Coverage incomplete';
        mainProblem = investigationOnly ? 'Findings require investigation before a fix can be validated.' : `${missingMetrics.join(', ')} not measured yet.`;
      }
    } else if (fixes.length > 0) {
      const hasUrgent =
        (inp !== null && inp > 500) ||
        (lcp !== null && lcp > 4000) ||
        (cls !== null && cls > 0.25) ||
        (ttfb !== null && ttfb > 1800) ||
        overBudgetCount >= 2;
      status = hasUrgent ? 'needs_work' : 'minor_issues';
      statusLabel = hasUrgent ? 'Needs work' : 'Minor issues';
      mainProblem = fixes[0].title;
    } else if (missingMetrics.length > 0 && (lcp === null || inp === null)) {
      status = 'not_measured';
      statusLabel = 'Not measured yet';
      mainProblem = `${missingMetrics.join(', ')} not measured yet.`;
    }

    return {
      product,
      path: extractPath(product.url),
      requiresAuth: Boolean(pageReport?.requiresAuth),
      status,
      statusLabel,
      mainProblem,
      fixes,
      fixCount: fixes.length,
      estimatedSavingMs,
      effortPoints,
      overBudgetCount,
      missingMetrics,
      runCount: browserReport?.runCount ?? 0,
      updatedAt: browserReport?.lastRunAt ?? null,
      metrics: {
        lcp,
        inp,
        cls,
        ttfb,
        totalMs,
        weightBytes,
      },
    };
  });

  // Rank: (a) metrics over budget desc, (b) estimated user-visible savings desc, (c) fewest effort points asc
  return items.sort((a, b) => {
    if (b.overBudgetCount !== a.overBudgetCount) return b.overBudgetCount - a.overBudgetCount;
    if (b.estimatedSavingMs !== a.estimatedSavingMs) return b.estimatedSavingMs - a.estimatedSavingMs;
    if (a.effortPoints !== b.effortPoints) return a.effortPoints - b.effortPoints;
    return a.product.name.localeCompare(b.product.name);
  });
}

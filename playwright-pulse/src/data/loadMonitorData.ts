import {
  EXPECTED_SCHEMA_VERSION,
  MonitorDataset,
  MonitorHistoryPoint,
  MonitorHistoryReport,
  MonitorIndex,
  MonitorPageReport,
  MonitorAcceptedReport,
  UnifiedMonitoringIndex,
  type Mode,
} from "../types/monitor";
import {
  getSupabaseClient,
  getSupabaseStorageUrl,
  isSupabaseConfigured,
} from './supabaseClient';

export async function loadUnifiedMonitoringIndex(baseUrl = '/data'): Promise<UnifiedMonitoringIndex> {
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/monitoring-index.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Unable to load unified monitoring index (${response.status})`);
  const contentType = response.headers.get('content-type') || '';
  // Vite's SPA fallback returns index.html with HTTP 200 when the optional
  // unified artifact is absent. Treat that as absence so legacy loading can
  // proceed; JSON with the wrong shape remains a hard contract failure.
  if (!contentType.toLowerCase().includes('json')) throw new Error('Unable to load unified monitoring index (404)');
  const value = await response.json() as UnifiedMonitoringIndex;
  if ((value.schemaVersion !== 1 && value.schemaVersion !== 2) || !Array.isArray(value.pages)) throw new Error('Invalid unified monitoring index');
  const ids = new Set<string>();
  for (const page of value.pages) {
    if (ids.has(page.pageId)) throw new Error(`Duplicate unified page ${page.pageId}`);
    ids.add(page.pageId);
    const refs = page.accepted ?? (page.latestAccepted ? [page.latestAccepted] : []);
    const identities = new Set<string>();
    for (const ref of refs) {
      if (!ref.reportPath.startsWith('pages/') || ref.reportPath.includes('..') || ref.reportPath.includes('\\') || /^https?:/i.test(ref.reportPath)) throw new Error(`Unsafe report reference for ${page.pageId}`);
      if (!ref.batchId || !ref.profileFingerprint || !ref.measuredAt || !ref.browser || !ref.mode) throw new Error(`Incomplete accepted identity for ${page.pageId}`);
      const key = `${page.pageId}|${ref.mode}|${ref.browser}|${ref.profileFingerprint}|${ref.throttling ?? ''}|${ref.cacheMode ?? ''}`;
      if (identities.has(key)) throw new Error(`Duplicate accepted report identity for ${page.pageId}`);
      identities.add(key);
    }
  }
  return value;
}

export async function loadUnifiedMonitoringData(baseUrl = '/data'): Promise<MonitorDataset> {
  const index = await loadUnifiedMonitoringIndex(baseUrl);
  const pages: Record<string, MonitorPageReport> = {};
  const history: Record<string, MonitorHistoryReport> = {};
  const acceptedReports: Record<string, MonitorAcceptedReport[]> = {};
  await Promise.all(index.pages.map(async (entry) => {
    const unavailable = { schemaVersion: 2, generatedAt: index.generatedAt, pageId: entry.pageId, pageName: entry.pageName, url: entry.url, requiresAuth: entry.mode === 'auth', browsers: {} } as MonitorPageReport;
    const refs = entry.accepted ?? (entry.latestAccepted ? [entry.latestAccepted] : []);
    if (!refs.length) { pages[entry.pageId] = unavailable; acceptedReports[entry.pageId] = []; return; }
    const loaded = await Promise.all(refs.map(async (ref) => {
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/${ref.reportPath}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Missing accepted report for ${entry.pageId}`);
      const report = await response.json() as MonitorPageReport & { batchId?: string; mode?: Mode; browser?: string; profileFingerprint?: string };
      const browserReport = report.browsers?.[ref.browser];
      const reportIdentity = browserReport?.diagnostics;
      if (report.pageId !== entry.pageId || reportIdentity?.batchId !== ref.batchId || (reportIdentity?.profileFingerprint ?? null) !== ref.profileFingerprint) throw new Error(`Accepted report identity mismatch for ${entry.pageId}`);
      return { identity: { ...ref, mode: ref.mode, browser: ref.browser }, report } as MonitorAcceptedReport;
    }));
    acceptedReports[entry.pageId] = loaded;
    pages[entry.pageId] = loaded[0].report;
  }));
  const browsers = Array.from(new Set(index.pages.flatMap((entry) => (entry.accepted ?? (entry.latestAccepted ? [entry.latestAccepted] : [])).map((ref) => ref.browser))));
  return { index: { schemaVersion: 2, generatedAt: index.generatedAt, batchId: '', pages: index.pages.map((p) => ({ id: p.pageId, name: p.pageName, url: p.url, requiresAuth: p.mode === 'auth' })), browsers: browsers.length ? browsers : ['chromium'], runsPerPage: 0, notes: ['Unified monitoring index; page batches remain independent.'] }, pages, history, acceptedReports };
}

export type MonitorLoadErrorKind =
  | "missing_file"
  | "invalid_json"
  | "schema_mismatch"
  | "network_error"
  | "invalid_contract";

export class MonitorLoadError extends Error {
  public readonly kind: MonitorLoadErrorKind;
  public readonly file: string;
  public readonly expectedSchemaVersion?: number;
  public readonly actualSchemaVersion?: unknown;

  constructor(options: {
    kind: MonitorLoadErrorKind;
    file: string;
    message: string;
    expectedSchemaVersion?: number;
    actualSchemaVersion?: unknown;
  }) {
    super(options.message);
    this.name = "MonitorLoadError";
    this.kind = options.kind;
    this.file = options.file;
    this.expectedSchemaVersion = options.expectedSchemaVersion;
    this.actualSchemaVersion = options.actualSchemaVersion;
  }
}

export function isDemoMode(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const params = new URLSearchParams(window.location.search);
  return params.get("demo") === "1";
}

/** Explicit local mode bypasses Supabase even when Vite env credentials exist. */
export function isLocalOnlyMode(): boolean {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    // Local development should reflect the freshly generated public/data files
    // instead of silently showing an older remote Supabase snapshot.
    if (['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) return true;
    if (params.get('localOnly') === '1') return true;
  }
  return String((import.meta as { env?: Record<string, unknown> }).env?.VITE_LOCAL_ONLY ?? '').toLowerCase() === 'true';
}

function assertSchemaVersion(data: unknown, file: string): void {
  if (typeof data !== "object" || data === null) {
    throw new MonitorLoadError({
      kind: "invalid_contract",
      file,
      message: `Invalid contract payload in ${file}: expected a JSON object.`,
    });
  }

  const actual = (data as { schemaVersion?: unknown }).schemaVersion;
  if (actual !== EXPECTED_SCHEMA_VERSION && actual !== 1) {
    throw new MonitorLoadError({
      kind: "schema_mismatch",
      file,
      expectedSchemaVersion: EXPECTED_SCHEMA_VERSION,
      actualSchemaVersion: actual,
      message: `Schema version mismatch in ${file}: expected schemaVersion ${EXPECTED_SCHEMA_VERSION}, received ${
        actual === undefined ? "undefined" : JSON.stringify(actual)
      }.`,
    });
  }
}

async function fetchJsonFile(url: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
    });
  } catch (err) {
    throw new MonitorLoadError({
      kind: "network_error",
      file: url,
      message: `Network error while fetching ${url}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
  }

  if (response.status === 404) {
    throw new MonitorLoadError({
      kind: "missing_file",
      file: url,
      message: `Missing monitor data file: ${url} (HTTP 404). Run "npm run sync-data" or "npm run upload-supabase".`,
    });
  }

  if (!response.ok) {
    throw new MonitorLoadError({
      kind: "network_error",
      file: url,
      message: `Failed to fetch ${url} (HTTP ${response.status} ${response.statusText}).`,
    });
  }

  const rawText = await response.text();
  const trimmed = rawText.trimStart();

  // Vite dev server SPA fallback serves index.html with 200 OK when a file in public/data/ is missing.
  if (
    trimmed.startsWith("<!DOCTYPE") ||
    trimmed.startsWith("<!doctype") ||
    trimmed.startsWith("<html")
  ) {
    throw new MonitorLoadError({
      kind: "missing_file",
      file: url,
      message: `Missing monitor data file: ${url} (received HTML fallback instead of JSON). Run "npm run sync-data" or "npm run upload-supabase".`,
    });
  }

  try {
    return JSON.parse(rawText);
  } catch (err) {
    throw new MonitorLoadError({
      kind: "invalid_json",
      file: url,
      message: `Invalid JSON in ${url}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
  }
}

function normalizeHistoryReport(
  raw: unknown,
  pageId: string,
  file: string,
): MonitorHistoryReport {
  if (Array.isArray(raw)) {
    return {
      schemaVersion: EXPECTED_SCHEMA_VERSION,
      pageId,
      status: raw.length > 0 ? "measured" : "not_measured",
      points: raw as MonitorHistoryPoint[],
    };
  }

  assertSchemaVersion(raw, file);
  const obj = raw as Partial<MonitorHistoryReport>;
  if (!Array.isArray(obj.points)) {
    throw new MonitorLoadError({
      kind: "invalid_contract",
      file,
      message: `Invalid history payload in ${file}: expected "points" array.`,
    });
  }

  return {
    schemaVersion: EXPECTED_SCHEMA_VERSION,
    generatedAt: obj.generatedAt,
    pageId: obj.pageId ?? pageId,
    status: obj.status,
    reason: obj.reason,
    points: obj.points,
  };
}

async function rewriteBrowsersMapScreenshots(
  browsers: MonitorPageReport['browsers']
): Promise<MonitorPageReport['browsers']> {
  if (!browsers || typeof browsers !== 'object') {
    return browsers;
  }

  const clonedBrowsers: Record<string, any> = {};
  for (const [browserKey, browserReport] of Object.entries(browsers)) {
    if (!browserReport) continue;
    let updatedReport = { ...browserReport };

    // Rewrite LCP attribution screenshot
    const lcpRelPath =
      browserReport.vitals?.lcp?.lcpAttribution?.screenshotRelPath;
    if (
      typeof lcpRelPath === 'string' &&
      lcpRelPath.length > 0 &&
      !/^https?:\/\//i.test(lcpRelPath)
    ) {
      updatedReport = {
        ...updatedReport,
        vitals: {
          ...updatedReport.vitals,
          lcp: {
            ...updatedReport.vitals.lcp,
            lcpAttribution: {
              ...updatedReport.vitals.lcp?.lcpAttribution,
              screenshotRelPath: await getSupabaseStorageUrl(lcpRelPath),
            },
          },
        },
      };
    }

    // Rewrite Element baseline failure screenshot
    const elRelPath = browserReport.elements?.screenshotRelPath;
    if (
      typeof elRelPath === 'string' &&
      elRelPath.length > 0 &&
      !/^https?:\/\//i.test(elRelPath)
    ) {
      updatedReport = {
        ...updatedReport,
        elements: {
          ...updatedReport.elements,
          screenshotRelPath: await getSupabaseStorageUrl(elRelPath),
        },
      };
    }

    if (updatedReport.elements?.interactionResults) {
      updatedReport = { ...updatedReport, elements: { ...updatedReport.elements,
        interactionResults: await Promise.all(updatedReport.elements.interactionResults.map(async result => ({ ...result,
          screenshot: result.screenshot?.startsWith('interaction-artifacts/') ? await getSupabaseStorageUrl(result.screenshot) : result.screenshot,
        }))),
      } };
    }
    clonedBrowsers[browserKey] = updatedReport;
  }
  return clonedBrowsers as MonitorPageReport['browsers'];
}

async function rewritePageReportAssetUrlsForSupabase(
  pageReport: MonitorPageReport
): Promise<MonitorPageReport> {
  const updated: MonitorPageReport = {
    ...pageReport,
    browsers: await rewriteBrowsersMapScreenshots(pageReport.browsers),
  };

  if (pageReport.variants && typeof pageReport.variants === 'object') {
    const clonedVariants: Record<string, any> = {};
    for (const [modeKey, variantEntry] of Object.entries(pageReport.variants)) {
      if (!variantEntry) continue;
      clonedVariants[modeKey] = {
        ...variantEntry,
        browsers: await rewriteBrowsersMapScreenshots(variantEntry.browsers),
      };
    }
    updated.variants = clonedVariants as MonitorPageReport['variants'];
  }

  return updated;
}

async function loadMonitorDataFromSupabase(): Promise<MonitorDataset | null> {
  const sb = getSupabaseClient();
  if (!sb || !isSupabaseConfigured()) {
    return null;
  }

  const { data, error } = await sb
    .from('monitor_snapshots')
    .select('index_payload, pages_payload, history_payload')
    .eq('id', 'latest')
    .maybeSingle();

  if (error) {
    throw new MonitorLoadError({
      kind: 'network_error',
      file: 'supabase:public.monitor_snapshots',
      message: `Supabase query failed: ${error.message}. Make sure you ran playwright-pulse/supabase/schema.sql in the Supabase SQL Editor.`,
    });
  }

  if (!data) {
    return null;
  }

  const rawIndex = data.index_payload;
  assertSchemaVersion(rawIndex, 'supabase:monitor_snapshots.index_payload');
  const index = rawIndex as MonitorIndex;

  const rawPagesMap = (data.pages_payload || {}) as Record<string, unknown>;
  const rawHistoryMap = (data.history_payload || {}) as Record<string, unknown>;

  const pages: Record<string, MonitorPageReport> = {};
  const history: Record<string, MonitorHistoryReport> = {};

  for (const pageEntry of index.pages) {
    const rawPage = rawPagesMap[pageEntry.id];
    const rawHistory = rawHistoryMap[pageEntry.id] ?? [];

    if (!rawPage) {
      throw new MonitorLoadError({
        kind: 'invalid_contract',
        file: `supabase:monitor_snapshots.pages_payload.${pageEntry.id}`,
        message: `Missing page report for "${pageEntry.id}" in Supabase snapshot.`,
      });
    }

    assertSchemaVersion(
      rawPage,
      `supabase:monitor_snapshots.pages_payload.${pageEntry.id}`
    );
    pages[pageEntry.id] = await rewritePageReportAssetUrlsForSupabase(
      rawPage as MonitorPageReport
    );
    history[pageEntry.id] = normalizeHistoryReport(
      rawHistory,
      pageEntry.id,
      `supabase:monitor_snapshots.history_payload.${pageEntry.id}`
    );
  }

  return {
    index,
    pages,
    history,
  };
}

export function getDefaultDataBaseUrl(): string {
  const configured = (import.meta as any)?.env?.VITE_DATA_BASE_URL;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "/data";
}

// Keep one in-flight/completed load per dashboard session. The index and page
// payloads are immutable for a published snapshot, so re-fetching all JSON on
// every view transition only adds latency. A full reload still refreshes data.
let monitorDataCache: { key: string; promise: Promise<MonitorDataset> } | null = null;

export async function loadMonitorData(
  baseUrl = getDefaultDataBaseUrl(),
): Promise<MonitorDataset> {
  const cacheKey = `${baseUrl}|${isLocalOnlyMode() ? 'local' : 'remote'}`;
  if (monitorDataCache?.key === cacheKey) return monitorDataCache.promise;
  const loadPromise = loadMonitorDataUncached(baseUrl);
  monitorDataCache = { key: cacheKey, promise: loadPromise };
  loadPromise.catch(() => {
    if (monitorDataCache?.promise === loadPromise) monitorDataCache = null;
  });
  return loadPromise;
}

async function loadMonitorDataUncached(
  baseUrl: string,
): Promise<MonitorDataset> {
  // 1. Try Supabase Postgres first when configured, unless explicitly local-only.
  if (!isLocalOnlyMode() && isSupabaseConfigured()) {
    const sbDataset = await loadMonitorDataFromSupabase();
    if (sbDataset) {
      return sbDataset;
    }
  }

  if (isLocalOnlyMode() && typeof console !== 'undefined') console.info('[loadMonitorData] local-only mode: using static /data');

  // 2. Fallback to static / local /data/*.json files
  const indexUrl = `${baseUrl}/index.json`;
  const rawIndex = await fetchJsonFile(indexUrl);
  assertSchemaVersion(rawIndex, indexUrl);

  const index = rawIndex as MonitorIndex;
  if (!Array.isArray(index.pages) || !Array.isArray(index.browsers)) {
    throw new MonitorLoadError({
      kind: "invalid_contract",
      file: indexUrl,
      message: `Invalid index.json in ${indexUrl}: expected "pages" and "browsers" arrays.`,
    });
  }

  const pages: Record<string, MonitorPageReport> = {};
  const history: Record<string, MonitorHistoryReport> = {};

  const configuredPageIds = ['vest-home', 'vest-call', 'vest-folio', 'vest-fire', 'vest-studio', 'vest-monitor'];
  const allPageIdsToLoad = Array.from(new Set([...index.pages.map((p) => p.id), ...configuredPageIds]));

  await Promise.all(
    allPageIdsToLoad.map(async (pageId) => {
      const pageUrl = `${baseUrl}/pages/${pageId}.json`;
      const historyUrl = `${baseUrl}/history/${pageId}.json`;

      try {
        const [rawPage, rawHistory] = await Promise.all([
          fetchJsonFile(pageUrl),
          fetchJsonFile(historyUrl),
        ]);

        assertSchemaVersion(rawPage, pageUrl);
        const pageReport = rawPage as MonitorPageReport;
        if (
          typeof pageReport.browsers !== "object" ||
          pageReport.browsers === null
        ) {
          throw new MonitorLoadError({
            kind: "invalid_contract",
            file: pageUrl,
            message: `Invalid page report in ${pageUrl}: missing "browsers" map.`,
          });
        }

        pages[pageId] = pageReport;
        history[pageId] = normalizeHistoryReport(
          rawHistory,
          pageId,
          historyUrl,
        );
      } catch (err) {
        // If the page was explicitly listed in index.pages, failing to load is fatal
        if (index.pages.some((p) => p.id === pageId)) {
          throw err;
        }
        // Otherwise, if it was an unindexed configured page and missing, ignore gracefully
      }
    }),
  );

  return {
    index,
    pages,
    history,
  };
}

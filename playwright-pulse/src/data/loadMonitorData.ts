import {
  EXPECTED_SCHEMA_VERSION,
  MonitorDataset,
  MonitorHistoryPoint,
  MonitorHistoryReport,
  MonitorIndex,
  MonitorPageReport,
} from "../types/monitor";
import {
  getSupabaseClient,
  getSupabaseStorageUrl,
  isSupabaseConfigured,
} from './supabaseClient';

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

function rewriteBrowsersMapScreenshots(
  browsers: MonitorPageReport['browsers']
): MonitorPageReport['browsers'] {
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
              screenshotRelPath: getSupabaseStorageUrl(lcpRelPath),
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
          screenshotRelPath: getSupabaseStorageUrl(elRelPath),
        },
      };
    }

    if (updatedReport.elements?.interactionResults) {
      updatedReport = { ...updatedReport, elements: { ...updatedReport.elements,
        interactionResults: updatedReport.elements.interactionResults.map(result => ({ ...result,
          screenshot: result.screenshot?.startsWith('interaction-artifacts/') ? getSupabaseStorageUrl(result.screenshot) : result.screenshot,
        })),
      } };
    }
    clonedBrowsers[browserKey] = updatedReport;
  }
  return clonedBrowsers as MonitorPageReport['browsers'];
}

function rewritePageReportAssetUrlsForSupabase(
  pageReport: MonitorPageReport
): MonitorPageReport {
  const updated: MonitorPageReport = {
    ...pageReport,
    browsers: rewriteBrowsersMapScreenshots(pageReport.browsers),
  };

  if (pageReport.variants && typeof pageReport.variants === 'object') {
    const clonedVariants: Record<string, any> = {};
    for (const [modeKey, variantEntry] of Object.entries(pageReport.variants)) {
      if (!variantEntry) continue;
      clonedVariants[modeKey] = {
        ...variantEntry,
        browsers: rewriteBrowsersMapScreenshots(variantEntry.browsers),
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
    pages[pageEntry.id] = rewritePageReportAssetUrlsForSupabase(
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

export async function loadMonitorData(
  baseUrl = getDefaultDataBaseUrl(),
): Promise<MonitorDataset> {
  // 1. Try Supabase Postgres first when configured
  if (isSupabaseConfigured()) {
    const sbDataset = await loadMonitorDataFromSupabase();
    if (sbDataset) {
      return sbDataset;
    }
  }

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

  await Promise.all(
    index.pages.map(async (pageEntry) => {
      const pageUrl = `${baseUrl}/pages/${pageEntry.id}.json`;
      const historyUrl = `${baseUrl}/history/${pageEntry.id}.json`;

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

      pages[pageEntry.id] = pageReport;
      history[pageEntry.id] = normalizeHistoryReport(
        rawHistory,
        pageEntry.id,
        historyUrl,
      );
    }),
  );

  return {
    index,
    pages,
    history,
  };
}

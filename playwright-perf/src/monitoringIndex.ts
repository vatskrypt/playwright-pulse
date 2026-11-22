import fs from 'node:fs';
import path from 'node:path';

export const MONITORING_INDEX_SCHEMA_VERSION = 1;
export const MONITORING_INDEX_V2_SCHEMA_VERSION = 2;
export const SUPPORTED_MONITORING_BROWSERS = ['chromium', 'chromium-unthrottled', 'firefox', 'webkit'] as const;
export type MonitoringBrowser = typeof SUPPORTED_MONITORING_BROWSERS[number];
export type MonitoringAvailability = 'measured' | 'unavailable' | 'incomplete';

export interface AcceptedPageReference {
  pageId: string;
  pageName: string;
  url: string;
  mode: 'public' | 'auth';
  availability: MonitoringAvailability;
  latestAccepted?: {
    batchId: string;
    browser: string;
    profileFingerprint: string;
    measuredAt: string;
    reportPath: string;
    diagnostics: 'available' | 'unavailable' | 'investigation-only';
    mode?: 'public' | 'auth';
    throttling?: string;
    cacheMode?: 'cold' | 'warm';
    acceptance?: { source: 'validated-manifest' | 'validated-registry'; validatedAt: string };
  };
}

export interface MonitoringIndex {
  schemaVersion: typeof MONITORING_INDEX_SCHEMA_VERSION;
  generatedAt: string;
  pages: AcceptedPageReference[];
}

export interface AcceptedMonitoringReference {
  pageId: string;
  mode: 'public' | 'auth';
  browser: MonitoringBrowser;
  profileFingerprint: string;
  batchId: string;
  measuredAt: string;
  reportPath: string;
  diagnostics: 'available' | 'unavailable' | 'investigation-only';
  /** Canonical aggregation identity fields; additive for v2 compatibility. */
  throttling?: string;
  cacheMode?: 'cold' | 'warm';
  acceptance?: { source: 'validated-manifest' | 'validated-registry'; validatedAt: string };
}

export interface MonitoringIndexV2Page {
  pageId: string;
  pageName: string;
  url: string;
  availability: MonitoringAvailability;
  accepted: AcceptedMonitoringReference[];
}

export interface MonitoringIndexV2 {
  schemaVersion: typeof MONITORING_INDEX_V2_SCHEMA_VERSION;
  generatedAt: string;
  pages: MonitoringIndexV2Page[];
}

function assertNonEmpty(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`Invalid ${label}`);
}

function resolveReport(root: string, reportPath: string): string {
  if (!reportPath || reportPath.includes('\\') || reportPath.split('/').includes('..') || reportPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(reportPath) || /^[a-z]+:/i.test(reportPath)) throw new Error('Unsafe accepted report path');
  const rootPath = path.resolve(root);
  const candidate = path.resolve(rootPath, reportPath);
  if (candidate !== rootPath && !candidate.startsWith(`${rootPath}${path.sep}`)) throw new Error('Accepted report path escapes root');
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) throw new Error('Missing accepted report');
  const realRoot = fs.realpathSync(rootPath);
  const realFile = fs.realpathSync(candidate);
  if (realFile !== realRoot && !realFile.startsWith(`${realRoot}${path.sep}`)) throw new Error('Accepted report symlink escapes root');
  return realFile;
}

function validateReference(reference: AcceptedMonitoringReference, page: MonitoringIndexV2Page, root: string): void {
  if (reference.pageId !== page.pageId) throw new Error(`Accepted report page identity mismatch for ${page.pageId}`);
  if (reference.mode !== 'public' && reference.mode !== 'auth') throw new Error(`Invalid monitoring mode for ${page.pageId}`);
  if (!SUPPORTED_MONITORING_BROWSERS.includes(reference.browser)) throw new Error(`Invalid monitoring browser for ${page.pageId}`);
  assertNonEmpty(reference.profileFingerprint, 'profile fingerprint');
  assertNonEmpty(reference.batchId, 'batch ID');
  if (reference.cacheMode && !['cold', 'warm'].includes(reference.cacheMode)) throw new Error(`Invalid cache mode for ${page.pageId}`);
  if (reference.throttling !== undefined) assertNonEmpty(reference.throttling, 'throttling profile');
  if (reference.acceptance && (reference.acceptance.source !== 'validated-manifest' && reference.acceptance.source !== 'validated-registry' || Number.isNaN(Date.parse(reference.acceptance.validatedAt)))) throw new Error(`Invalid acceptance provenance for ${page.pageId}`);
  if (!Number.isNaN(Date.parse(reference.measuredAt))) { /* valid timestamp */ } else throw new Error(`Invalid measurement timestamp for ${page.pageId}`);
  if (!reference.reportPath || reference.reportPath.includes('\\') || reference.reportPath.split('/').includes('..') || !reference.reportPath.startsWith('pages/')) throw new Error(`Unsafe report reference for ${page.pageId}`);
  let report: string;
  try { report = resolveReport(root, reference.reportPath); } catch (error) { throw new Error(`${error instanceof Error ? error.message : 'Invalid report'} for ${page.pageId}`); }
  let value: Record<string, unknown> & { profile?: { fingerprint?: unknown } };
  try { value = JSON.parse(fs.readFileSync(report, 'utf8')) as Record<string, unknown> & { profile?: { fingerprint?: unknown } }; } catch { throw new Error(`Invalid accepted report for ${page.pageId}`); }
  if (value.pageId !== reference.pageId || value.batchId !== reference.batchId || value.browser !== reference.browser || value.mode !== reference.mode || (value.profileFingerprint ?? value.profile?.fingerprint) !== reference.profileFingerprint) throw new Error(`Accepted report identity mismatch for ${page.pageId}`);
  if (reference.throttling !== undefined && JSON.stringify(value.throttling) !== reference.throttling) throw new Error(`Accepted report throttling mismatch for ${page.pageId}`);
  if (reference.cacheMode !== undefined && value.cacheMode !== reference.cacheMode) throw new Error(`Accepted report cache mode mismatch for ${page.pageId}`);
}

export function validateMonitoringIndexV2(index: MonitoringIndexV2, root: string): void {
  if (index.schemaVersion !== MONITORING_INDEX_V2_SCHEMA_VERSION || !Array.isArray(index.pages)) throw new Error('Invalid monitoring-index v2 schema');
  const pages = new Set<string>();
  const identities = new Set<string>();
  for (const page of index.pages) {
    if (pages.has(page.pageId)) throw new Error(`Duplicate monitoring page ${page.pageId}`);
    pages.add(page.pageId);
    if (!Array.isArray(page.accepted)) throw new Error(`Invalid accepted collection for ${page.pageId}`);
    for (const reference of page.accepted) {
      const identity = `${reference.pageId}|${reference.mode}|${reference.browser}|${reference.profileFingerprint}|${reference.throttling ?? ''}|${reference.cacheMode ?? ''}`;
      if (identities.has(identity)) throw new Error(`Duplicate accepted monitoring identity ${identity}`);
      identities.add(identity);
      validateReference(reference, page, root);
    }
    page.accepted.sort((a, b) => b.measuredAt.localeCompare(a.measuredAt) || b.batchId.localeCompare(a.batchId));
  }
}

export function validateVersionedMonitoringIndex(index: unknown, root: string): void {
  if (!index || typeof index !== 'object' || !('schemaVersion' in index)) throw new Error('Invalid monitoring-index schema');
  const version = (index as { schemaVersion?: unknown }).schemaVersion;
  if (version === MONITORING_INDEX_SCHEMA_VERSION) { validateMonitoringIndex(index as MonitoringIndex, root); return; }
  if (version === MONITORING_INDEX_V2_SCHEMA_VERSION) { validateMonitoringIndexV2(index as MonitoringIndexV2, root); return; }
  throw new Error('Unsupported monitoring-index schema version');
}

export function validateMonitoringIndex(index: MonitoringIndex, root: string): void {
  if (index.schemaVersion !== MONITORING_INDEX_SCHEMA_VERSION || !Array.isArray(index.pages)) throw new Error('Invalid monitoring-index schema');
  const ids = new Set<string>();
  for (const page of index.pages) {
    if (ids.has(page.pageId)) throw new Error(`Duplicate monitoring page ${page.pageId}`);
    ids.add(page.pageId);
    if (page.latestAccepted) {
      const report = resolveReport(root, page.latestAccepted.reportPath);
      const value = JSON.parse(fs.readFileSync(report, 'utf8')) as Record<string, unknown>;
      if (value.pageId !== page.pageId || value.batchId !== page.latestAccepted.batchId || value.browser !== page.latestAccepted.browser) throw new Error(`Accepted report identity mismatch for ${page.pageId}`);
      if (page.latestAccepted.mode !== undefined && value.mode !== page.latestAccepted.mode) throw new Error(`Accepted report mode mismatch for ${page.pageId}`);
      if (page.latestAccepted.profileFingerprint !== undefined && value.profileFingerprint !== page.latestAccepted.profileFingerprint) throw new Error(`Accepted report profile mismatch for ${page.pageId}`);
    }
  }
}

export function activateMonitoringIndex(index: MonitoringIndex, root: string, output: string): void {
  validateMonitoringIndex(index, root);
  const target = path.resolve(root, output);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const staged = `${target}.staged-${process.pid}`;
  fs.writeFileSync(staged, JSON.stringify(index, null, 2));
  fs.renameSync(staged, target);
}

export function activateMonitoringIndexV2(index: MonitoringIndexV2, root: string, output: string): void {
  validateMonitoringIndexV2(index, root);
  const target = path.resolve(root, output);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const staged = `${target}.staged-${process.pid}`;
  try {
    fs.writeFileSync(staged, JSON.stringify(index, null, 2));
    validateMonitoringIndexV2(JSON.parse(fs.readFileSync(staged, 'utf8')) as MonitoringIndexV2, root);
    fs.renameSync(staged, target);
  } catch (error) {
    if (fs.existsSync(staged)) fs.rmSync(staged, { force: true });
    throw error;
  }
}

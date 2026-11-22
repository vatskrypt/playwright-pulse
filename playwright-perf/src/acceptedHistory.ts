import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { assessManifest, type RunManifest } from './batchIntegrity.ts';

export const ACCEPTED_HISTORY_SCHEMA = 1 as const;
export interface AcceptedHistoryIdentity {
  pageId: string; mode: 'public' | 'auth'; browser: string; profileFingerprint: string;
  throttling: string; cacheMode: 'cold' | 'warm';
}
export interface AcceptedHistoryEntry extends AcceptedHistoryIdentity {
  schemaVersion: 1;
  entryId: string;
  batchId: string;
  accepted: true;
  acceptedAt: string;
  artifactPath: string;
  aggregateSchemaVersion: number;
  metric: string;
  metricValue: number;
  unit: string;
  observationScope: string;
  privacy: 'public' | 'sanitized';
}
export interface AcceptedHistoryFile { schemaVersion: 1; identity: AcceptedHistoryIdentity; entries: AcceptedHistoryEntry[]; }
function identityOf(value: AcceptedHistoryIdentity): AcceptedHistoryIdentity { return { pageId: value.pageId, mode: value.mode, browser: value.browser, profileFingerprint: value.profileFingerprint, throttling: value.throttling, cacheMode: value.cacheMode }; }

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`).join(',')}}`;
}
export function historyIdentityKey(identity: AcceptedHistoryIdentity): string { return createHash('sha256').update(stable(identity)).digest('hex').slice(0, 32); }
function validateIdentity(identity: AcceptedHistoryIdentity): void {
  for (const key of ['pageId', 'mode', 'browser', 'profileFingerprint', 'throttling', 'cacheMode'] as const) { const value = identity[key]; if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing accepted-history identity: ${key}`); }
  if (!['public', 'auth'].includes(identity.mode) || !['cold', 'warm'].includes(identity.cacheMode)) throw new Error('Invalid accepted-history mode or cache mode');
}
export function validateAcceptedHistoryEntry(entry: AcceptedHistoryEntry): void {
  if (entry.schemaVersion !== 1 || entry.accepted !== true || !entry.batchId || !entry.entryId || !entry.artifactPath || entry.artifactPath.includes('..')) throw new Error('Invalid accepted-history entry');
  validateIdentity(entry);
  if (!Number.isInteger(entry.aggregateSchemaVersion) || !entry.metric || !Number.isFinite(entry.metricValue) || !entry.unit || !entry.observationScope) throw new Error('Incomplete accepted-history entry');
}
function readFile(file: string): AcceptedHistoryFile {
  const value = JSON.parse(fs.readFileSync(file, 'utf8')) as AcceptedHistoryFile;
  if (value.schemaVersion !== 1 || !value.identity || !Array.isArray(value.entries)) throw new Error('Malformed accepted history');
  validateIdentity(value.identity);
  for (const entry of value.entries) validateAcceptedHistoryEntry(entry);
  return value;
}

export function promoteAcceptedHistory(entry: AcceptedHistoryEntry, options: { root: string; manifest: RunManifest; artifactRoot: string }): AcceptedHistoryFile {
  validateAcceptedHistoryEntry(entry);
  if (options.manifest.batchId !== entry.batchId || options.manifest.state !== 'passed' || assessManifest(options.manifest) !== 'passed') throw new Error(`Batch ${entry.batchId} is not accepted`);
  const artifact = path.resolve(options.artifactRoot, entry.artifactPath);
  if (!artifact.startsWith(path.resolve(options.artifactRoot) + path.sep) || !fs.existsSync(artifact)) throw new Error('Accepted artifact reference is missing or unsafe');
  const key = historyIdentityKey(identityOf(entry));
  const dir = path.resolve(options.root, key);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'history.json');
  let current: AcceptedHistoryFile = { schemaVersion: 1, identity: identityOf(entry), entries: [] };
  if (fs.existsSync(file)) current = readFile(file);
  if (historyIdentityKey(current.identity) !== key) throw new Error('Accepted history identity mismatch');
  const existing = current.entries.find((item) => item.entryId === entry.entryId || item.batchId === entry.batchId);
  if (existing) {
    if (stable(existing) !== stable(entry)) throw new Error('Conflicting accepted-history duplicate');
    return current;
  }
  const next: AcceptedHistoryFile = { ...current, entries: [...current.entries, entry].sort((a, b) => a.acceptedAt.localeCompare(b.acceptedAt)) };
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), { flag: 'wx' });
  fs.renameSync(temp, file);
  return next;
}

export function getPreviousAcceptedHistory(root: string, identity: AcceptedHistoryIdentity, currentBatchId: string): AcceptedHistoryEntry | null {
  validateIdentity(identity);
  const file = path.join(path.resolve(root, historyIdentityKey(identityOf(identity))), 'history.json');
  if (!fs.existsSync(file)) return null;
  const history = readFile(file);
  if (historyIdentityKey(history.identity) !== historyIdentityKey(identityOf(identity))) return null;
  return history.entries.filter((entry) => entry.accepted && entry.batchId !== currentBatchId).sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt))[0] ?? null;
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ImmutableReportIdentity {
  pageId: string;
  mode: 'public' | 'auth';
  browser: string;
  profileFingerprint: string;
  batchId: string;
  throttling?: string;
  cacheMode?: 'cold' | 'warm';
}

function segment(value: string, label: string): string {
  if (!value || !/^[A-Za-z0-9._-]+$/.test(value) || value === '.' || value === '..') throw new Error(`Invalid immutable artifact ${label}`);
  return value;
}

function contained(root: string, relative: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, relative);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error('Immutable artifact path escapes root');
  return resolved;
}

export function immutableReportPath(identity: ImmutableReportIdentity, bytes: Buffer | string): string {
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  return path.posix.join('pages', segment(identity.pageId, 'page'), segment(identity.mode, 'mode'), segment(identity.browser, 'browser'), segment(identity.profileFingerprint, 'profile'), `${segment(identity.batchId, 'batch')}-${digest}.json`);
}

/** Writes an accepted report without allowing an existing immutable path to change. */
export function writeImmutableReportArtifact(root: string, identity: ImmutableReportIdentity, content: Buffer | string): string {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  const relative = immutableReportPath(identity, bytes);
  const target = contained(root, relative);
  const directory = path.dirname(target);
  fs.mkdirSync(directory, { recursive: true });
  if (fs.existsSync(target)) {
    if (!fs.statSync(target).isFile() || !fs.readFileSync(target).equals(bytes)) throw new Error(`Conflicting immutable artifact: ${relative}`);
    return relative;
  }
  const temporary = `${target}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(temporary, bytes, { flag: 'wx' });
  try {
    fs.renameSync(temporary, target);
  } catch (error) {
    if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
    if (fs.existsSync(target) && fs.statSync(target).isFile() && fs.readFileSync(target).equals(bytes)) return relative;
    throw error;
  }
  return relative;
}

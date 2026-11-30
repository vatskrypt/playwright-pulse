import fs from 'node:fs';
import path from 'node:path';
import type { PageAuditRecord, PageAuditStoreOptions } from './types.ts';
export class PageAuditStore {
  private readonly dir: string; private readonly retentionMs: number; private readonly maxAudits: number;
  constructor(options: PageAuditStoreOptions) { this.dir = path.resolve(options.rootDir); this.retentionMs = options.retentionMs ?? 30 * 24 * 60 * 60 * 1000; this.maxAudits = options.maxAudits ?? 100; fs.mkdirSync(this.dir, { recursive: true }); }
  save(record: PageAuditRecord): void { fs.writeFileSync(path.join(this.dir, `${record.auditId}.json`), JSON.stringify(record, null, 2)); this.prune(); }
  get(auditId: string): PageAuditRecord | null { if (!/^[a-f0-9-]{36}$/.test(auditId)) return null; const file = path.join(this.dir, `${auditId}.json`); if (!fs.existsSync(file)) return null; try { return JSON.parse(fs.readFileSync(file, 'utf8')) as PageAuditRecord; } catch { return null; } }
  list(): PageAuditRecord[] { return fs.readdirSync(this.dir).filter((name) => name.endsWith('.json')).map((name) => this.get(name.slice(0, -5))).filter((r): r is PageAuditRecord => Boolean(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  readArtifact(relativePath: string): { path: string; data: Buffer } | null {
    let resolved = path.resolve(this.dir, relativePath);
    if ((!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) && fs.existsSync(path.resolve(this.dir, 'evidence', relativePath))) {
      resolved = path.resolve(this.dir, 'evidence', relativePath);
    }
    if (!resolved.startsWith(`${this.dir}${path.sep}`) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
    return { path: resolved, data: fs.readFileSync(resolved) };
  }
  private prune(): void { const cutoff = Date.now() - this.retentionMs; this.list().forEach((record, index) => { if (Date.parse(record.createdAt) < cutoff || index >= this.maxAudits) fs.rmSync(path.join(this.dir, `${record.auditId}.json`), { force: true }); }); }
}

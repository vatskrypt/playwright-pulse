export type AuditEngine = 'playwright' | 'lighthouse' | 'combined';
export type AuditProfile = 'mobile' | 'desktop';
export type AuditStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'timed_out';
export interface PageAuditConfig { url: string; engine: AuditEngine; profile: AuditProfile; throttled: boolean; runs: number; timeoutMs: number; }
export interface AuditInteraction { action: 'click' | 'hover' | 'scroll'; selector: string; waitMs?: number; }
export interface PageAuditProgress { phase: string; percent: number; message: string; }
export interface PageAuditRecord { schemaVersion: 1; auditId: string; runId: string; createdAt: string; updatedAt: string; status: AuditStatus; config: PageAuditConfig; progress: PageAuditProgress; error?: { code: string; message: string }; artifacts: string[]; }
export interface PageAuditStoreOptions { rootDir: string; retentionMs?: number; maxAudits?: number; }

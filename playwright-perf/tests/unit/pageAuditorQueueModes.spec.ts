import { test, expect } from '@playwright/test';
import { PageAuditQueue } from '../../src/pageAuditor/queue.ts';
import { PageAuditStore } from '../../src/pageAuditor/store.ts';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
test('accepts lighthouse and combined as distinct audit engine modes', async () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-auditor-modes-')); const queue = new PageAuditQueue(new PageAuditStore({ rootDir: dir }), { autoStart: false }); const lighthouse = await queue.create({ url: 'https://example.com', engine: 'lighthouse' }); const combined = await queue.create({ url: 'https://example.com', engine: 'combined' }); expect(lighthouse.config.engine).toBe('lighthouse'); expect(combined.config.engine).toBe('combined'); expect(lighthouse.auditId).not.toBe(combined.auditId); });

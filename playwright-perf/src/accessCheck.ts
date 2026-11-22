import fs from 'node:fs';
import path from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { hasAuthCookies } from './authVerify.ts';
import { assertProductionExecutionAllowed } from './productionGuard.ts';
import { maskDeep } from './mask.ts';

export type AccessOutcome = 'redirected-to-login' | 'login-gate-visible' | 'access-denied' | 'unexpected-app-access' | 'navigation-failed' | 'indeterminate';
export interface AccessCheckResult {
  schemaVersion: 1; category: 'access-check'; batchId?: string; runId: string; pageId: string; mode: 'public'; browser: string; profileFingerprint?: string; requestedUrl: string; redirectChain: string[]; responseStatus: number | null; finalUrl: string; outcome: AccessOutcome; navigationTiming?: { durationMs: number | null; status: 'measured' | 'unavailable' }; timestamp: string; reason?: string;
}

async function classify(finalUrl: string, page: Page): Promise<AccessOutcome> {
  if (/login|signin|auth\/error/i.test(finalUrl)) return 'redirected-to-login';
  const login = page.locator('button:has-text("Sign in"), button:has-text("Login"), a:has-text("Sign in"), a:has-text("Login"), [data-testid="login-gate"]').first();
  return (await login.isVisible().catch(() => false)) ? 'login-gate-visible' : 'indeterminate';
}

export async function collectAccessCheck(page: Page, context: BrowserContext, options: { pageId: string; url: string; browser: string; batchId?: string; profileFingerprint?: string; timeoutMs?: number }): Promise<AccessCheckResult> {
  assertProductionExecutionAllowed(options.url);
  const cookies = await hasAuthCookies(context);
  if (cookies.hasTokens) throw new Error('Access-check context contains authentication state');
  const redirects: string[] = [];
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) redirects.push(frame.url()); });
  const started = Date.now(); let status: number | null = null; let reason: string | undefined;
  try {
    const response = await page.goto(options.url, { waitUntil: 'load', timeout: options.timeoutMs ?? 30000 });
    status = response?.status() ?? null;
  } catch (error) { reason = 'Navigation failed'; }
  const finalUrl = page.url();
  let outcome: AccessOutcome = await classify(finalUrl, page);
  if (reason) outcome = 'navigation-failed';
  else if (status !== null && (status === 401 || status === 403)) outcome = 'access-denied';
  else if (outcome === 'indeterminate') {
    const visible = await page.locator('button:has-text("Sign in"), button:has-text("Login"), a:has-text("Sign in"), a:has-text("Login"), [data-testid="login-gate"]').first().isVisible().catch(() => false);
    outcome = visible ? 'login-gate-visible' : 'unexpected-app-access';
  }
  return { schemaVersion: 1, category: 'access-check', batchId: options.batchId || process.env.PULSE_BATCH_ID, runId: `${options.browser}-${options.pageId}-${Date.now()}`, pageId: options.pageId, mode: 'public', browser: options.browser, ...(options.profileFingerprint ? { profileFingerprint: options.profileFingerprint } : {}), requestedUrl: options.url, redirectChain: redirects, responseStatus: status, finalUrl, outcome, navigationTiming: { durationMs: Date.now() - started, status: 'measured' }, timestamp: new Date().toISOString(), ...(reason ? { reason } : {}) };
}

export function saveAccessCheckResult(result: AccessCheckResult, root = process.cwd()): string {
  const dir = path.join(root, 'results', 'access-check', result.pageId, result.browser);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${result.timestamp.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(maskDeep(result), null, 2));
  return file;
}

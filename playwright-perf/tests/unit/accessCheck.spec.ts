import { test, expect } from '@playwright/test';
import { collectAccessCheck, saveAccessCheckResult } from '../../src/accessCheck.ts';
import { enumerateCoverageMatrix, applyAccessCheckOutcome } from '../../src/coverageMatrix.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('unauthenticated login gate is classified and stored separately', async ({ browser }) => {
  const context = await browser.newContext(); const page = await context.newPage();
  const server = await (await import('node:http')).createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<a href="/login">Sign in</a>'); }).listen(0);
  const port = (server.address() as import('node:net').AddressInfo).port;
  try {
    const result = await collectAccessCheck(page, context, { pageId: 'vest-studio', url: `http://127.0.0.1:${port}/`, browser: 'chromium' });
    expect(result.outcome).toBe('login-gate-visible'); expect(result.category).toBe('access-check');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'access-check-')); try { const file = saveAccessCheckResult(result, root); expect(file).toContain(`${path.sep}results${path.sep}access-check${path.sep}`); } finally { fs.rmSync(root, { recursive: true, force: true }); }
  } finally { await context.close(); server.close(); }
});

test('access-check outcomes update only public access-check cells', () => {
  const matrix = applyAccessCheckOutcome(enumerateCoverageMatrix(), { pageId: 'vest-studio', browserProject: 'chromium', outcome: 'redirected-to-login' });
  const cell = matrix.cells.find(c => c.id === 'vest-studio:public:chromium'); expect(cell?.accessCheckOutcome).toBe('redirected-to-login');
  expect(matrix.cells.find(c => c.id === 'vest-studio:auth:chromium')?.accessCheckOutcome).toBeUndefined();
});

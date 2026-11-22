import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAuthStatePreflight } from '../../src/config.ts';

test('browser-specific state is preferred without exposing its contents', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-preflight-'));
  const shared = path.join(root, 'vest.json');
  const chromium = path.join(root, 'vest-chromium.json');
  fs.writeFileSync(shared, JSON.stringify({ cookies: [], origins: [] }));
  fs.writeFileSync(chromium, JSON.stringify({ cookies: [], origins: [] }));
  try {
    const result = checkAuthStatePreflight({ id: 'x', name: 'X', url: 'https://example.test', requiresAuth: true, storageState: shared, elements: [] }, 'chromium');
    expect(result.shouldSkip).toBe(false); expect(result.browserProject).toBe('chromium'); expect(result.sessionSource).toBe('browser-specific');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

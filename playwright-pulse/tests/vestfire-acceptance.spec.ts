import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const sourceRoot = path.resolve('C:/Users/Sanskar/AppData/Local/Temp/vestfire-local-acceptance-data');
const batchId = 'batch-2026-11-19T18-07-51-854Z-42b3be0d';

function safeSource(relative: string): string {
  const resolved = path.resolve(sourceRoot, relative);
  if (!resolved.startsWith(`${sourceRoot}${path.sep}`)) throw new Error('fixture path traversal rejected');
  return resolved;
}

test('loads isolated VestFire data without Supabase or cross-page substitution', async ({ page }) => {
  const requests: string[] = [];
  await page.on('request', (request) => requests.push(request.url()));
  await page.route('**supabase.co/**', (route) => route.abort('blockedbyclient'));
  await page.route('**/data/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/data/')) {
      return route.continue();
    }
    const relative = url.pathname.replace(/^\/data\/?/, '');
    if (relative === 'index.json') {
      const index = JSON.parse(fs.readFileSync(safeSource('index.json'), 'utf8')) as Record<string, unknown>;
      index.pages = [{ id: 'p1', name: 'VestFire', url: 'https://vestmind.in/fire-number', requiresAuth: false }];
      index.batchId = batchId;
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(index) });
    }
    if (relative === 'pages/p1.json') {
      const pageData = JSON.parse(fs.readFileSync(safeSource('pages/vest-fire.json'), 'utf8')) as Record<string, unknown>;
      pageData.pageId = 'p1';
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(pageData) });
    }
    if (relative === 'history/p1.json') {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 2, pageId: 'p1', points: [] }) });
    }
    return route.abort();
  });
  await page.goto('/loader-fixture.html?localOnly=1');
  const result = page.getByTestId('loader-result');
  await expect(result).toContainText(`"batchId":"${batchId}"`);
  await expect(result).toContainText('"pageId":"p1"');
  expect(requests.some((url) => url.includes('supabase.co'))).toBe(false);
});

import { test, expect } from '@playwright/test';

test('real Vite loader consumes isolated diagnostics without Supabase network', async ({ page }) => {
  const requests: string[] = [];
  let supabaseIntercepts = 0;
  await page.on('request', (r) => requests.push(r.url()));
  await page.route('**supabase.co/**', (route) => { supabaseIntercepts += 1; return route.abort('blockedbyclient'); });
  await page.route('**/data/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 2, batchId: 'b1', generatedAt: '2026-01-01T00:00:00Z', pages: [{ id: 'p1', name: 'Fixture', url: 'https://fixture.test', requiresAuth: false }], browsers: ['chromium'] }) }));
  await page.route('**/data/pages/p1.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 2, pageId: 'p1', pageName: 'Fixture', url: 'https://fixture.test', requiresAuth: false, browsers: {}, diagnostics: { batchId: 'b1', profileFingerprint: 'fp', findings: [{ id: 'f1', rank: 1, culprit: 'hero.css' }], coverageGaps: [] } }) }));
  await page.route('**/data/history/p1.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 2, pageId: 'p1', points: [] }) }));
  await page.goto('/loader-fixture.html?localOnly=1');
  const result = await page.getByTestId('loader-result');
  await expect(result).toContainText('"batchId":"b1"'); await expect(result).toContainText('"findingIds":["f1"]');
  const supabaseRequests = requests.filter((url) => url.includes('supabase.co'));
  expect(supabaseIntercepts).toBe(0);
  expect(supabaseRequests.length).toBe(0);
});

test('unified loader preserves two accepted VestFire profiles and unavailable pages', async ({ page }) => {
  await page.route('**/data/monitoring-index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 2, generatedAt: '2026-01-01T00:00:00Z', pages: [
    { pageId: 'p1', pageName: 'VestFire', url: 'https://fixture.test/fire', availability: 'measured', accepted: [
      { pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp-a', batchId: 'b-a', measuredAt: '2026-01-02T00:00:00Z', reportPath: 'pages/p1-a.json', diagnostics: 'available' },
      { pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp-b', batchId: 'b-b', measuredAt: '2026-01-01T00:00:00Z', reportPath: 'pages/p1-b.json', diagnostics: 'available' },
    ] },
    { pageId: 'p2', pageName: 'VestCall', url: 'https://fixture.test/call', availability: 'unavailable', accepted: [] },
  ] }) }));
  const report = (batchId: string, profileFingerprint: string) => ({ schemaVersion: 2, pageId: 'p1', pageName: 'VestFire', url: 'https://fixture.test/fire', requiresAuth: false, browsers: { chromium: { browser: 'chromium', browserVersion: 'fixture', throttling: { applied: true }, runCount: 1, lastRunAt: '2026-01-01T00:00:00Z', warmCache: false, vitals: {}, navigation: {}, footprint: {}, runtime: {}, accessibility: {}, elements: {}, diagnostics: { batchId, profileFingerprint, findings: [] } } } });
  await page.route('**/data/pages/p1-a.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(report('b-a', 'fp-a')) }));
  await page.route('**/data/pages/p1-b.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(report('b-b', 'fp-b')) }));
  await page.goto('/loader-fixture.html?localOnly=1&unified=1');
  await expect(page.getByTestId('loader-result')).toContainText('"accepted":[{"batchId":"b-a","profileFingerprint":"fp-a"},{"batchId":"b-b","profileFingerprint":"fp-b"}]');
});

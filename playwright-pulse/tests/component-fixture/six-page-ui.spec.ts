import { test, expect } from '@playwright/test';

type Metric = { unit: string; status: 'measured' | 'not_measured'; median: number | null; min: number | null; max: number | null; n: number; reason?: string };

const measured = (value: number, unit = 'ms'): Metric => ({ unit, status: 'measured', median: value, min: value, max: value, n: 1 });
const unavailable = (unit = 'ms'): Metric => ({ unit, status: 'not_measured', median: null, min: null, max: null, n: 0, reason: 'Synthetic fixture: unavailable' });

const pages = [
  ['vest-home', 'VestMind Home', 'https://fixture.test/', false],
  ['vest-call', 'VestCall', 'https://fixture.test/stock-intel', false],
  ['vest-folio', 'VestFolio', 'https://fixture.test/portfolio-analysis#overview', false],
  ['vest-fire', 'VestFire', 'https://fixture.test/fire-number', false],
  ['vest-studio', 'VestStudio', 'https://fixture.test/portfolio-studio', true],
  ['vest-monitor', 'VestMonitor', 'https://fixture.test/portfolio-monitor', true],
] as const;

function report(batchId: string, profileFingerprint: string, fcp: number, browser: 'chromium' | 'firefox') {
  return {
    schemaVersion: 2, pageId: 'vest-fire', pageName: 'VestFire', url: 'https://fixture.test/fire-number', requiresAuth: false,
    browsers: { [browser]: {
      browser, browserVersion: 'fixture', throttling: { applied: browser === 'chromium', profile: { cpuRate: 4, network: 'fixture' } },
      runCount: 1, lastRunAt: '2026-01-01T00:00:00Z', warmCache: false,
      vitals: { fcp: measured(fcp), lcp: unavailable(), inp: unavailable(), cls: measured(0, ''), ttfb: measured(100) },
      navigation: { total: measured(fcp + 100) },
      footprint: { statusDistribution: { '2xx': 1, '3xx': 0, '4xx': 0, '5xx': 0 }, slowRequests: [] },
      runtime: { errors: [] }, accessibility: { violations: [] }, elements: { status: 'passed', missing: [], unexpected: [] },
      diagnostics: { batchId, profileFingerprint, findings: [], coverageGaps: [] },
    } },
  };
}

test('six-page overview keeps accepted profiles and unavailable pages isolated', async ({ page }) => {
  const requests: string[] = [];
  await page.on('request', (request) => requests.push(request.url()));
  await page.route('**supabase.co/**', (route) => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/test-runner/status', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ isRunning: false }) }));
  await page.route('**/data/monitoring-index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    schemaVersion: 2, generatedAt: '2026-01-01T00:00:00Z', pages: pages.map(([pageId, pageName, url, requiresAuth]) => ({
      pageId, pageName, url, mode: requiresAuth ? 'auth' : 'public', availability: pageId === 'vest-fire' ? 'measured' : 'unavailable', accepted: pageId === 'vest-fire' ? [
        { pageId, mode: 'public', browser: 'chromium', profileFingerprint: 'profile-a', batchId: 'batch-a', measuredAt: '2026-01-02T00:00:00Z', reportPath: 'pages/vest-fire-a.json', diagnostics: 'available', cacheMode: 'cold', throttling: 'throttled' },
        { pageId, mode: 'public', browser: 'chromium', profileFingerprint: 'profile-b', batchId: 'batch-b', measuredAt: '2026-01-03T00:00:00Z', reportPath: 'pages/vest-fire-b.json', diagnostics: 'available', cacheMode: 'warm', throttling: 'unthrottled' },
        { pageId, mode: 'public', browser: 'firefox', profileFingerprint: 'profile-firefox', batchId: 'batch-firefox', measuredAt: '2026-01-04T00:00:00Z', reportPath: 'pages/vest-fire-firefox.json', diagnostics: 'available' },
      ] : [],
    })),
  }) }));
  await page.route('**/data/pages/vest-fire-a.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(report('batch-a', 'profile-a', 111, 'chromium')) }));
  await page.route('**/data/pages/vest-fire-b.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(report('batch-b', 'profile-b', 222, 'chromium')) }));
  await page.route('**/data/pages/vest-fire-firefox.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(report('batch-firefox', 'profile-firefox', 333, 'firefox')) }));

  await page.goto('http://127.0.0.1:3100/?localOnly=1&auth=public&page=vest-fire&browser=chromium');
  await expect(page.getByRole('heading', { name: 'Performance overview' })).toBeVisible();
  for (const name of ['VestMind Home', 'VestCall', 'VestFolio', 'VestFire', 'VestStudio', 'VestMonitor']) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }

  await page.getByLabel('Performance profile').selectOption('profile-b');
  await page.getByRole('button', { name: 'Monitors' }).click();
  await expect(page.getByText('222 ms')).toBeVisible();
  await page.goto('http://127.0.0.1:3100/?localOnly=1&view=detail&auth=public&page=vest-fire&browser=chromium&profile=profile-b&cache=warm&throttling=unthrottled&batch=batch-b');
  await expect(page.getByText('222 ms')).toBeVisible();
  await page.reload();
  await expect(page.getByText('222 ms')).toBeVisible();
  await page.getByText('Report provenance').click();
  await expect(page.getByText('batch-b')).toBeVisible();
  await page.getByRole('button', { name: 'Compare reports' }).click();
  await page.screenshot({ path: 'test-results/component-fixture/comparison-1280.png', fullPage: true });
  await expect(page.getByRole('heading', { name: 'Compare accepted reports' })).toBeVisible();
  await expect(page.getByLabel('Comparison report A')).toContainText('batch-a');
  await expect(page.getByLabel('Comparison report B')).toContainText('batch-b');
  await expect(page.getByRole('cell', { name: '111 ms', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '222 ms', exact: true })).toBeVisible();
  await page.getByLabel('Comparison report B').selectOption('batch-firefox');
  await expect(page.getByRole('cell', { name: '333 ms', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Page Detail' }).click();
  await expect(page.getByText('222 ms')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.screenshot({ path: 'test-results/component-fixture/page-detail-1366.png', fullPage: true });
  await page.goto('http://127.0.0.1:3100/?localOnly=1&view=detail&auth=public&page=vest-fire&browser=chromium&profile=profile-b&batch=unknown');
  await expect(page.getByText(/not measured|unavailable|No run/i).first()).toBeVisible();
  await page.goto('http://127.0.0.1:3100/?localOnly=1&auth=public&page=vest-fire&browser=firefox');
  await page.getByRole('button', { name: 'Monitors' }).click();
  await expect(page.getByText('333 ms')).toBeVisible();
  await page.goto('http://127.0.0.1:3100/?localOnly=1&auth=auth&page=vest-studio&browser=chromium');
  await expect(page.getByRole('region', { name: 'Not measured yet' }).getByText('VestStudio')).toBeVisible();
  await expect(page.getByText('Not measured yet').first()).toBeVisible();
  expect(requests.some((url) => url.includes('supabase.co'))).toBe(false);
});

import { test, expect } from '@playwright/test';

test('Page Auditor submits a safe configuration, shows progress, and reloads history', async ({ page }) => {
  const audit = { auditId: '11111111-1111-4111-8111-111111111111', createdAt: '2026-11-30T10:00:00.000Z', status: 'queued', config: { url: 'https://example.com/', engine: 'combined', profile: 'desktop', throttled: true, runs: 1 }, progress: { phase: 'queued', percent: 0, message: 'Audit queued' } };
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: false, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/page-auditor', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, audits: [audit] }) });
    const body = JSON.parse(route.request().postData() || '{}');
    expect(body).toMatchObject({ url: 'https://example.com/', engine: 'playwright', profile: 'mobile', throttled: false, runs: 3 });
    return route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ success: true, audit: { ...audit, config: { ...audit.config, ...body }, progress: { phase: 'queued', percent: 0, message: 'Audit queued' } } }) });
  });
  await page.route('**/api/page-auditor/*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, audit }) }));
  await page.goto('http://127.0.0.1:3100/page-auditor?localOnly=1');
  await expect(page.getByRole('heading', { name: 'Page Auditor' })).toBeVisible();
  await expect(page.getByText('Recent audits')).toBeVisible();
  await expect(page.getByText('https://example.com/')).toHaveCount(1);
  await page.getByLabel('Website URL').fill('https://example.com/');
  await page.getByLabel('Device profile').selectOption('mobile');
  await page.getByLabel('Audit engine').selectOption('playwright');
  await page.getByText('Advanced settings').click();
  await page.getByLabel('Runs').selectOption('3');
  await page.getByLabel('Use throttled diagnostic profile').uncheck();
  await page.getByRole('button', { name: 'Run audit' }).click();
  await expect(page.getByRole('heading', { name: 'Audit progress' })).toBeVisible();
  await expect(page.getByText('Audit queued')).toBeVisible();
  await page.getByRole('button', { name: /https:\/\/example.com/ }).last().click();
  await expect(page.getByLabel('Device profile')).toHaveValue('mobile');
});

test('Page Auditor renders Ranked Top Fixes, Console Errors, and Navigation Diagnostics', async ({ page }) => {
  const audit = { auditId: '22222222-2222-4222-8222-222222222222', createdAt: '2026-11-30T10:00:00.000Z', status: 'completed', artifacts: ['22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111/navigation.json'], config: { url: 'https://example.com/', engine: 'playwright', profile: 'desktop', throttled: true, runs: 1 }, progress: { phase: 'complete', percent: 100, message: 'Completed 1 audit run' } };
  const baselineAudit = { auditId: '33333333-3333-4333-8333-333333333333', createdAt: '2026-11-30T09:00:00.000Z', status: 'completed', artifacts: ['33333333-3333-4333-8333-333333333333/00000000-0000-4000-8000-000000000000/navigation.json'], config: { url: 'https://example.com/v1', engine: 'playwright', profile: 'desktop', throttled: true, runs: 1 }, progress: { phase: 'complete', percent: 100, message: 'Completed 1 audit run' } };
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: false, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/page-auditor', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, audits: [audit, baselineAudit] }) }));
  await page.route('**/api/page-auditor/*/artifacts/**', route => {
    const url = route.request().url();
    if (url.includes('33333333')) {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ metrics: { lcp: { value: 1200 }, cls: { value: 0.05 } }, network: [{ sizes: { encodedBytes: 400 } }] }) });
    }
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        metrics: { lcp: { value: 3500 }, cls: { value: 0.02 }, ttfb: { value: 1200 }, domContentLoaded: { value: 2000 }, loadEvent: { value: 2500 } },
        consoleErrors: [{ text: 'Uncaught TypeError: Cannot read properties of undefined', location: { url: 'https://cdn.example.com/app.js', lineNumber: 42 } }],
        pageErrors: ['Error: Global script crash'],
        network: [
          { url: 'https://cdn.example.com/app.js', type: 'script', status: 200, failed: false, protocol: 'h2', priority: 'High', timing: { startTime: 10, requestStart: 20, responseStart: 80, responseEnd: 130, durationMs: 110 }, sizes: { encodedBytes: 500 } },
          { url: 'https://example.com/style.css', type: 'stylesheet', status: 200, failed: false, timing: { durationMs: 20 }, sizes: { encodedBytes: 50 } },
          { url: 'https://example.com/missing.js', type: 'script', status: null, failed: true, timing: { durationMs: null }, sizes: { encodedBytes: null } }
        ],
        networkAnalysis: {
          resourceDiagnostics: [{ url: 'https://cdn.example.com/app.js', type: 'script', bytes: 500, compression: { encoding: 'br', compressed: true, status: 'measured' }, cache: { cacheControl: 'public, max-age=60', etag: true, status: 'measured' }, font: null, image: null }],
          criticalChains: [{ url: 'https://cdn.example.com/app.js', initiatorUrl: 'https://example.com/', durationMs: 110, renderBlockingCandidate: true }],
          duplicateAndThirdParty: [{ url: 'https://cdn.example.com/app.js', firstParty: false, duplicateCount: 1 }],
          opportunities: { compression: [{ url: 'https://cdn.example.com/app.js' }], caching: [], fonts: [], images: [], postLoadApi: [] },
          guidance: [{ ruleId: 'enable-text-compression', category: 'compression', title: 'Enable text compression (Brotli / Gzip)', description: 'Compressible text resources were served without Content-Encoding headers.', evidence: 'Observed 1 uncompressed text asset totalling 0.5 KB transferred.', recommendation: 'Configure your origin server or CDN to serve Brotli compression.', candidateUrls: ['https://cdn.example.com/app.js'] }]
        },
        cpuTrace: {
          status: 'measured',
          source: 'Chrome DevTools Protocol:Tracing',
          eventCount: 12,
          totalDurationMs: 84,
          longTaskCandidates: [{ name: 'RunTask', durationMs: 84, category: 'devtools.timeline' }],
          activities: [{ name: 'RunTask', inclusiveMs: 84, selfMs: 60, category: 'devtools.timeline', timestampMs: 1, functionName: 'boot', scriptUrl: 'https://example.com/app.js', frameId: 'main' }],
          categories: { 'devtools.timeline': 3 }
        },
        codeCoverage: {
          javascript: { status: 'measured', source: 'Playwright coverage API', totalBytes: 100, usedBytes: 80, unusedCandidates: [{ url: 'https://example.com/app.js', unusedBytes: 20 }] },
          css: { status: 'measured', source: 'Playwright coverage API', totalBytes: 40, usedBytes: 30, unusedCandidates: [] }
        }
      })
    });
  });
  await page.goto('http://127.0.0.1:3100/page-auditor?localOnly=1');
  await page.getByRole('button', { name: /https:\/\/example\.com\/ / }).first().click();

  // 0. Metrics at a glance
  await expect(page.getByRole('heading', { name: 'Metrics at a glance' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Metrics at a glance' }).getByText('3.50 s', { exact: true })).toBeVisible(); // LCP
  await expect(page.getByRole('region', { name: 'Metrics at a glance' }).getByText('1.20 s', { exact: true })).toBeVisible(); // TTFB

  // 1. Ranked Top Fixes Engine
  await expect(page.getByRole('heading', { name: 'Ranked Top Fixes' })).toBeVisible();
  await expect(page.getByText('Prioritized recommendations (P1–P5)')).toBeVisible();

  // 2. Console Errors & Test Failures
  await expect(page.getByRole('heading', { name: 'Console Errors & Test Failures' })).toBeVisible();
  await expect(page.getByText('Runtime JavaScript console errors')).toBeVisible();

  // 3. Navigation Diagnostics & Resource Footprint
  await expect(page.getByRole('heading', { name: 'Navigation Diagnostics & Resource Footprint' })).toBeVisible();
  await expect(page.getByText('Native Navigation Timing segments, payload footprint, and historical batch medians')).toBeVisible();

  // 4. Other diagnostics preserved
  await expect(page.getByRole('heading', { name: 'Resource diagnostics' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'br', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Critical-chain candidates' })).toBeVisible();
  await expect(page.getByText('render-blocking candidate', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Duplicate and third-party requests' })).toBeVisible();
  await expect(page.getByText('third-party', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Measured resource opportunities' })).toBeVisible();
  await page.getByRole('button', { name: /Compression/ }).click();
  await expect(page.getByRole('heading', { name: 'compression candidates' })).toBeVisible();
  await expect(page.locator('table').filter({ hasText: 'Evidence / Detail' }).getByRole('cell', { name: 'https://cdn.example.com/app.js' })).toBeVisible();
  await page.getByRole('button', { name: /Compression/ }).click();
  await expect(page.getByRole('heading', { name: 'compression candidates' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'CPU activity trace' })).toBeVisible();
  await expect(page.getByText('Attributed activities', { exact: true })).toBeVisible();
  await expect(page.getByText('1 / 1', { exact: true })).toBeVisible();
  await page.getByLabel('Activity category').selectOption('devtools.timeline');
  await expect(page.locator('table').filter({ hasText: 'Function' }).getByRole('cell', { name: 'RunTask', exact: true }).first()).toBeVisible();
  await expect(page.locator('table').filter({ hasText: 'Function' }).getByRole('cell', { name: '1 ms', exact: true })).toBeVisible();
  await page.getByLabel('Activity category').selectOption('all');
  await page.getByLabel('Activity sort').selectOption('self');
  await expect(page.locator('table').filter({ hasText: 'Function' }).getByRole('cell', { name: 'RunTask', exact: true }).first()).toBeVisible();
  await page.getByLabel('Activity sort').selectOption('start');
  await expect(page.locator('table').filter({ hasText: 'Function' }).getByRole('cell', { name: 'RunTask', exact: true }).first()).toBeVisible();
  await page.getByLabel('Activity sort').selectOption('inclusive');
  await page.getByLabel('Attributed activities only').check();
  await expect(page.locator('table').filter({ hasText: 'Function' }).getByRole('cell', { name: 'RunTask', exact: true }).first()).toBeVisible();
  await page.getByLabel('Attributed activities only').uncheck();
  await expect(page.getByText('boot', { exact: true })).toBeVisible();
  await expect(page.getByText('https://example.com/app.js', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Code coverage' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Actionable performance guidance' })).toBeVisible();
  await expect(page.getByText('Enable text compression (Brotli / Gzip)')).toBeVisible();
  await expect(page.getByText('Configure your origin server or CDN to serve Brotli compression.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Comparative baseline diffing & regression detection' })).toBeVisible();
  await page.getByLabel('Select baseline audit').selectOption('33333333-3333-4333-8333-333333333333');
  await expect(page.getByText('Overall diff status:')).toBeVisible();
  await expect(page.locator('table').filter({ hasText: 'Baseline' }).getByRole('cell', { name: 'lcp', exact: true })).toBeVisible();
  await expect(page.locator('table').filter({ hasText: 'Baseline' }).getByRole('cell', { name: 'regressed', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stakeholder summary export' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy Markdown summary' })).toBeVisible();
  await page.getByRole('button', { name: 'Copy Markdown summary' }).click();
  await expect(page.getByRole('button', { name: 'Copied summary to clipboard!' })).toBeVisible();

  // Verify removed Multi-Dimension Network Filtering & Sorting controls are NOT present
  await expect(page.getByLabel('Network loading phase')).toHaveCount(0);
  await expect(page.getByLabel('Network request status')).toHaveCount(0);
  await expect(page.getByLabel('Network resource type')).toHaveCount(0);
  await expect(page.getByLabel('Minimum duration')).toHaveCount(0);
  await expect(page.getByLabel('Minimum bytes')).toHaveCount(0);
});

test('Page Auditor renders Lighthouse category scores and report link when available', async ({ page }) => {
  const audit = {
    auditId: '44444444-4444-4444-8444-444444444444',
    createdAt: '2026-11-30T10:00:00.000Z',
    status: 'completed',
    artifacts: [
      '44444444-4444-4444-8444-444444444444/lighthouse/report.lhr.json',
      '44444444-4444-4444-8444-444444444444/lighthouse/report.html'
    ],
    config: { url: 'https://example.com/', engine: 'lighthouse', profile: 'desktop', throttled: true, runs: 1 },
    progress: { phase: 'complete', percent: 100, message: 'Lighthouse audit completed' }
  };
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: false, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/page-auditor', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, audits: [audit] }) }));
  await page.route('**/api/page-auditor/*/artifacts/**', route => {
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        categories: {
          performance: { id: 'performance', title: 'Performance', score: 0.95 },
          accessibility: { id: 'accessibility', title: 'Accessibility', score: 0.88 },
          'best-practices': { id: 'best-practices', title: 'Best Practices', score: 1.0 },
          seo: { id: 'seo', title: 'SEO', score: 0.45 }
        }
      })
    });
  });

  await page.goto('http://127.0.0.1:3100/page-auditor?localOnly=1');
  await page.getByRole('button', { name: /https:\/\/example\.com\/ / }).first().click();

  await expect(page.getByRole('heading', { name: 'Lighthouse audit scores' })).toBeVisible();
  await expect(page.getByText('Performance', { exact: true })).toBeVisible();
  await expect(page.getByText('95', { exact: true })).toBeVisible();
  await expect(page.getByText('Accessibility', { exact: true })).toBeVisible();
  await expect(page.getByText('88', { exact: true })).toBeVisible();
  await expect(page.getByText('Best Practices', { exact: true })).toBeVisible();
  await expect(page.getByText('100', { exact: true })).toBeVisible();
  await expect(page.getByText('SEO', { exact: true })).toBeVisible();
  await expect(page.getByText('45', { exact: true })).toBeVisible();

  const reportLink = page.getByRole('link', { name: 'Open full HTML report ↗' });
  await expect(reportLink).toBeVisible();
  await expect(reportLink).toHaveAttribute('href', /artifacts\/lighthouse\/report\.html/);
});

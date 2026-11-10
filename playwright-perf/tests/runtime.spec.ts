/**
 * @file tests/runtime.spec.ts
 * Verification spec for Phase 5: Runtime and API Health Collector.
 */

import http from 'node:http';
import { test, expect } from '@playwright/test';
import { createRuntimeCollector } from '../src/collectors/runtime.ts';

test.describe('Phase 5: Runtime and API Health Collector', () => {
  let server: http.Server;
  let serverUrl: string;

  test.beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = req.url || '/';

      if (url === '/api/data') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
        return;
      }

      if (url === '/api/error') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal Server Error' }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <!DOCTYPE html>
        <html>
          <body>
            <h1>Runtime Test Page</h1>
            <script>
              // Trigger a console.error
              console.error('Test console error message');

              // Trigger an XHR call
              const xhr = new XMLHttpRequest();
              xhr.open('GET', '/api/data');
              xhr.send();

              // Trigger a failing Fetch call
              fetch('/api/error');

              // Trigger an unhandled page exception
              setTimeout(() => {
                throw new Error('Test uncaught page exception');
              }, 50);
            </script>
          </body>
        </html>
      `);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        serverUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  test('captures page errors, console errors, XHR/fetch calls and latencies', async ({ page }) => {
    const collector = await createRuntimeCollector(page);
    await collector.start();

    // Abort a route to test requestfailed
    await page.route('**/aborted-request', (route) => route.abort());

    await page.goto(`${serverUrl}/`);

    // Trigger an aborted fetch request
    await page.evaluate(() => {
      fetch('/aborted-request').catch(() => {});
    });

    // Settle async operations and setTimeout error
    await page.waitForTimeout(400);

    const runtime = await collector.finish();

    // 1. Page Errors (page.on('pageerror'))
    expect(runtime.pageErrors.length).toBeGreaterThanOrEqual(1);
    const uncaught = runtime.pageErrors.find((e) => e.message.includes('Test uncaught page exception'));
    expect(uncaught).toBeDefined();
    expect(uncaught?.stack).toBeDefined();

    // 2. Console Errors (page.on('console'))
    expect(runtime.consoleErrors.length).toBeGreaterThanOrEqual(1);
    const consoleErr = runtime.consoleErrors.find((c) => c.text.includes('Test console error message'));
    expect(consoleErr).toBeDefined();

    // 3. Failed Requests (page.on('requestfailed'))
    expect(runtime.failedRequests.length).toBeGreaterThanOrEqual(1);
    const aborted = runtime.failedRequests.find((f) => f.url.includes('aborted-request'));
    expect(aborted).toBeDefined();

    // 4. API Calls tracking (XHR + Fetch)
    expect(runtime.apiCalls.totalCalls.status).toBe('measured');
    expect(runtime.apiCalls.totalCalls.value).toBeGreaterThanOrEqual(2);

    expect(runtime.apiCalls.failedCalls.status).toBe('measured');
    expect(runtime.apiCalls.failedCalls.value).toBeGreaterThanOrEqual(1);

    expect(runtime.apiCalls.errorRate.status).toBe('measured');
    expect(runtime.apiCalls.errorRate.value).toBeGreaterThan(0);

    // 5. Raw latencies storage for aggregator percentile calculations
    expect(Array.isArray(runtime.apiCalls.rawLatenciesMs)).toBe(true);
    expect(runtime.apiCalls.sampleCount).toBe(runtime.apiCalls.rawLatenciesMs.length);
  });

  test('handles zero API calls gracefully with not_measured status', async ({ page }) => {
    const collector = await createRuntimeCollector(page);
    await collector.start();

    await page.setContent(`<!DOCTYPE html><html><body><p>Static page</p></body></html>`);
    await page.waitForTimeout(200);

    const runtime = await collector.finish();

    expect(runtime.pageErrors.length).toBe(0);
    expect(runtime.consoleErrors.length).toBe(0);
    expect(runtime.failedRequests.length).toBe(0);

    expect(runtime.apiCalls.totalCalls.value).toBe(0);
    expect(runtime.apiCalls.failedCalls.value).toBe(0);
    expect(runtime.apiCalls.errorRate.value).toBe(0);

    expect(runtime.apiCalls.averageLatencyMs.status).toBe('not_measured');
    expect(runtime.apiCalls.averageLatencyMs.reason).toBe(
      'No XHR or Fetch API requests made during page run'
    );
    expect(runtime.apiCalls.rawLatenciesMs).toEqual([]);
    expect(runtime.apiCalls.sampleCount).toBe(0);
  });
});

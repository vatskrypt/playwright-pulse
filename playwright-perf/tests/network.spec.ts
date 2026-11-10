/**
 * @file tests/network.spec.ts
 * Verification spec for Phase 4: Network and Resource Footprint Collector.
 */

import http from 'node:http';
import { test, expect } from '@playwright/test';
import { createNetworkCollector } from '../src/collectors/network.ts';

test.describe('Phase 4: Network and Resource Footprint Collector', () => {
  let server: http.Server;
  let serverUrl: string;

  test.beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = req.url || '/';

      if (url === '/start') {
        res.writeHead(302, { Location: '/final' });
        res.end();
        return;
      }

      if (url === '/slow.json') {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ delayed: true }));
        }, 200);
        return;
      }

      if (url === '/style.css') {
        res.writeHead(200, { 'Content-Type': 'text/css' });
        res.end('body { color: blue; }');
        return;
      }

      if (url === '/script.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end('console.log("script loaded");');
        return;
      }

      if (url === '/missing.png') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
      }

      if (url === '/final') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head><link rel="stylesheet" href="/style.css"></head>
            <body>
              <h1>Redirected Page</h1>
              <img src="/missing.png" />
              <script src="/script.js"></script>
              <script>
                fetch('/slow.json');
              </script>
            </body>
          </html>
        `);
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <!DOCTYPE html>
        <html>
          <head><link rel="stylesheet" href="/style.css"></head>
          <body>
            <h1>Direct Page</h1>
            <img src="/missing.png" />
            <script src="/script.js"></script>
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

  test('captures requests, calculates sizes, percentages, and status distribution', async ({
    page,
    context,
    browserName,
  }) => {
    const timestamp = new Date().toISOString();
    const collector = await createNetworkCollector(
      context,
      page,
      browserName,
      '1.0',
      1000,
      {
        runNumber: 1,
        runCount: 1,
        timestamp,
      }
    );

    await collector.start();
    await page.goto(`${serverUrl}/`);
    await page.waitForTimeout(400);

    const footprint = await collector.finish();

    // 1. Total Requests
    expect(footprint.totalRequests.status).toBe('measured');
    expect(footprint.totalRequests.value).toBeGreaterThanOrEqual(3);

    // 2. HTTP Status distribution (200 HTML, 200 CSS, 200 JS, 404 image)
    expect(footprint.statusDistribution.status2xx.status).toBe('measured');
    expect(footprint.statusDistribution.status2xx.value).toBeGreaterThanOrEqual(2);
    expect(footprint.statusDistribution.status4xx.status).toBe('measured');
    expect(footprint.statusDistribution.status4xx.value).toBeGreaterThanOrEqual(1);

    // 3. Category Footprint
    expect(footprint.jsSize.requestCount.value).toBeGreaterThanOrEqual(1);
    expect(footprint.cssWebfontSize.requestCount.value).toBeGreaterThanOrEqual(1);
    expect(footprint.imagesMediaSize.requestCount.value).toBeGreaterThanOrEqual(1);

    // 4. Percentage sum (when weights are available)
    if (footprint.totalPageWeightBytes.status === 'measured' && footprint.totalPageWeightBytes.value! > 0) {
      const pctSum =
        (footprint.jsSize.percentage.value || 0) +
        (footprint.cssWebfontSize.percentage.value || 0) +
        (footprint.imagesMediaSize.percentage.value || 0) +
        (footprint.otherSize.percentage.value || 0);
      expect(pctSum).toBeGreaterThanOrEqual(99);
      expect(pctSum).toBeLessThanOrEqual(101);
    }

    // 5. CDP Metrics Honesty
    if (browserName === 'chromium') {
      expect(footprint.cdpPerformanceMetrics.layoutDurationMs.status).toBe('measured');
      expect(footprint.cdpPerformanceMetrics.scriptDurationMs.status).toBe('measured');
    } else {
      expect(footprint.cdpPerformanceMetrics.layoutDurationMs.status).toBe('unavailable');
      expect(footprint.cdpPerformanceMetrics.layoutDurationMs.reason).toContain('Chrome DevTools Protocol');
      expect(footprint.cdpPerformanceMetrics.scriptDurationMs.status).toBe('unavailable');
      expect(footprint.cdpPerformanceMetrics.taskDurationMs.status).toBe('unavailable');
    }

    // 6. Run history
    expect(footprint.runHistory.runNumber).toBe(1);
    expect(footprint.runHistory.runCount).toBe(1);
    expect(footprint.runHistory.timestamp).toBe(timestamp);
  });

  test('detects slow requests and handles HTTP redirects correctly', async ({
    page,
    context,
    browserName,
  }) => {
    const collector = await createNetworkCollector(
      context,
      page,
      browserName,
      '1.0',
      100, // low threshold (100ms) to trigger slow request detection
      { runNumber: 1, runCount: 1, timestamp: new Date().toISOString() }
    );

    await collector.start();

    // Navigate to /start which issues a 302 redirect to /final
    await page.goto(`${serverUrl}/start`);
    await page.waitForTimeout(600);

    const footprint = await collector.finish();

    // Redirect should be counted
    expect(footprint.redirectCount.value).toBeGreaterThanOrEqual(1);

    // Status 3xx should be tracked
    expect(footprint.statusDistribution.status3xx.value).toBeGreaterThanOrEqual(1);

    // Slow request (> 100ms) should be captured
    const slowTarget = footprint.slowRequests.find((r) => r.url.includes('slow.json'));
    expect(slowTarget).toBeDefined();
    expect(slowTarget?.durationMs).toBeGreaterThan(100);
  });
});

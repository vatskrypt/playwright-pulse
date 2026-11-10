/**
 * @file tests/webVitals.spec.ts
 * Verification spec for Phase 3: Core Web Vitals collector and scripted interactions.
 */

import { test, expect } from '@playwright/test';
import {
  getVitalRating,
  injectWebVitals,
  readLCP,
  collectRemainingWebVitals,
} from '../src/collectors/webVitals.ts';
import { runInteractions } from '../src/interactions.ts';

test.describe('Phase 3: Core Web Vitals Ratings', () => {
  test('evaluates CWV thresholds correctly for LCP', () => {
    expect(getVitalRating('lcp', 2000)).toBe('good');
    expect(getVitalRating('lcp', 2500)).toBe('good');
    expect(getVitalRating('lcp', 2501)).toBe('needs-improvement');
    expect(getVitalRating('lcp', 4000)).toBe('needs-improvement');
    expect(getVitalRating('lcp', 4001)).toBe('poor');
  });

  test('evaluates CWV thresholds correctly for INP', () => {
    expect(getVitalRating('inp', 150)).toBe('good');
    expect(getVitalRating('inp', 200)).toBe('good');
    expect(getVitalRating('inp', 201)).toBe('needs-improvement');
    expect(getVitalRating('inp', 500)).toBe('needs-improvement');
    expect(getVitalRating('inp', 501)).toBe('poor');
  });

  test('evaluates CWV thresholds correctly for CLS', () => {
    expect(getVitalRating('cls', 0.05)).toBe('good');
    expect(getVitalRating('cls', 0.1)).toBe('good');
    expect(getVitalRating('cls', 0.101)).toBe('needs-improvement');
    expect(getVitalRating('cls', 0.25)).toBe('needs-improvement');
    expect(getVitalRating('cls', 0.251)).toBe('poor');
  });

  test('evaluates CWV thresholds correctly for FCP and TTFB', () => {
    expect(getVitalRating('fcp', 1500)).toBe('good');
    expect(getVitalRating('fcp', 2000)).toBe('needs-improvement');
    expect(getVitalRating('fcp', 3500)).toBe('poor');

    expect(getVitalRating('ttfb', 600)).toBe('good');
    expect(getVitalRating('ttfb', 1200)).toBe('needs-improvement');
    expect(getVitalRating('ttfb', 2000)).toBe('poor');
  });

  test('returns undefined rating for null or negative values', () => {
    expect(getVitalRating('lcp', null)).toBeUndefined();
    expect(getVitalRating('inp', -1)).toBeUndefined();
  });
});

test.describe('Phase 3: Interactions and Web Vitals In-Browser', () => {
  test('executes scripted interactions (click, type, hover, scroll) and emits events', async ({
    page,
  }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <head><title>Interactions Test</title></head>
        <body style="min-height: 2000px;">
          <input id="test-input" type="text" />
          <button id="test-btn">Click Me</button>
          <div id="test-hover" style="margin-top: 50px;">Hover Me</div>
          <div id="test-scroll" style="margin-top: 1500px;">Scrolled Element</div>
          <div id="log"></div>
          <script>
            const log = document.getElementById('log');
            document.getElementById('test-btn').addEventListener('click', () => {
              log.textContent += ' clicked';
            });
            document.getElementById('test-input').addEventListener('input', (e) => {
              log.textContent += ' input:' + e.target.value;
            });
          </script>
        </body>
      </html>
    `);

    const result = await runInteractions(page, [
      { name: 'Type text', action: 'type', selector: '#test-input', value: 'vest', waitMs: 50 },
      { name: 'Click button', action: 'click', selector: '#test-btn', waitMs: 50 },
      { name: 'Hover target', action: 'hover', selector: '#test-hover', waitMs: 50 },
      { name: 'Scroll element', action: 'scroll', selector: '#test-scroll', waitMs: 50 },
    ]);

    expect(result.executedCount).toBe(4);
    expect(result.steps).toEqual(['Type text', 'Click button', 'Hover target', 'Scroll element']);

    const text = await page.locator('#log').textContent();
    expect(text).toContain('input:vest');
    expect(text).toContain('clicked');
  });

  test('injects web-vitals bundle via addInitScript and initializes __vitals', async ({ page }) => {
    await injectWebVitals(page);
    await page.goto('data:text/html,<!DOCTYPE html><html><body><h1>Heading</h1></body></html>');

    const hasVitals = await page.evaluate(() => {
      return {
        hasWindowVitals: typeof (window as any).webVitals !== 'undefined',
        hasVitalsStore: typeof (window as any).__vitals === 'object' && (window as any).__vitals !== null,
      };
    });

    expect(hasVitals.hasWindowVitals).toBe(true);
    expect(hasVitals.hasVitalsStore).toBe(true);
  });

  test('reports INP as not_measured when no interactions are configured', async ({
    page,
    browserName,
  }) => {
    const browserVersion = '1.0';
    await injectWebVitals(page);
    await page.setContent(`<!DOCTYPE html><html><body><p>No interactions page</p></body></html>`);

    const lcp = await readLCP(page, browserName, browserVersion);
    const vitals = await collectRemainingWebVitals(page, browserName, browserVersion, {
      lcpMetric: lcp,
      hasInteractions: false,
    });

    if (vitals.inp.status === 'unavailable') {
      expect(vitals.inp.reason).toContain("Entry type 'event' not supported");
    } else {
      expect(vitals.inp.status).toBe('not_measured');
      expect(vitals.inp.reason).toBe(
        'No scripted interactions configured in pages.json for this page'
      );
    }
  });

  test('handles empty or missing interactions gracefully in runInteractions', async ({ page }) => {
    const emptyResult = await runInteractions(page, []);
    expect(emptyResult.executedCount).toBe(0);
    expect(emptyResult.steps).toEqual([]);

    const undefinedResult = await runInteractions(page, undefined);
    expect(undefinedResult.executedCount).toBe(0);
    expect(undefinedResult.steps).toEqual([]);
  });
});

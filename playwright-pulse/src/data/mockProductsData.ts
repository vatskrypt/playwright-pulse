import { ProductItem } from '../types/playwright';

export const INITIAL_PRODUCTS: ProductItem[] = [
  {
    id: 'storefront',
    name: 'Commerce Storefront',
    tagline: 'Customer-facing product catalog, search filtering, and PDP gallery',
    url: 'https://store.aurora-tech.io',
    iconName: 'ShoppingBag',
    healthScore: 94,
    status: 'healthy',
    testSummary: {
      total: 48,
      passed: 45,
      failed: 2,
      flaky: 1,
      skipped: 0,
      durationSeconds: 34.2,
      passRate: 93.8,
      workersCount: 4,
      lastRunTimestamp: '10 mins ago',
      commitHash: '7f9c2a1',
      branch: 'main',
      environment: 'production',
    },
    performance: {
      lcp: {
        value: 1.84,
        unit: 's',
        status: 'good',
        thresholdGood: 2.5,
        thresholdPoor: 4.0,
        description: 'Hero product carousel poster image rendering time',
        trend: -4.8,
        breakdown: [
          { label: 'Time to First Byte', value: '280ms', percentage: 15 },
          { label: 'Resource Load Delay', value: '450ms', percentage: 24 },
          { label: 'Resource Load Duration', value: '720ms', percentage: 39 },
          { label: 'Element Render Delay', value: '390ms', percentage: 22 },
        ],
      },
      inp: {
        value: 112,
        unit: 'ms',
        status: 'good',
        thresholdGood: 200,
        thresholdPoor: 500,
        description: 'Variant selector button touch-to-paint responsiveness',
        trend: -12.5,
        breakdown: [
          { label: 'Input Delay', value: '28ms', percentage: 25 },
          { label: 'Processing Duration', value: '54ms', percentage: 48 },
          { label: 'Presentation Delay', value: '30ms', percentage: 27 },
        ],
      },
      cls: {
        value: 0.042,
        unit: '',
        status: 'good',
        thresholdGood: 0.1,
        thresholdPoor: 0.25,
        description: 'Promotional countdown banner layout shift index',
        trend: +0.005,
      },
      ttfb: {
        value: 268,
        unit: 'ms',
        status: 'good',
        thresholdGood: 800,
        thresholdPoor: 1800,
        description: 'Edge CDN cache hit response for dynamic catalog',
        trend: -32,
      },
      fcp: {
        value: 840,
        unit: 'ms',
        status: 'good',
        thresholdGood: 1800,
        thresholdPoor: 3000,
        description: 'Initial structural paint of navigation header and logo',
        trend: -65,
      },
      pageLoadTime: 2180,
      domInteractive: 1240,
      pageSizeKb: 1420,
      requestsCount: 68,
      jsBundleKb: 412,
      cssBundleKb: 68,
      imageKb: 840,
      networkBreakdown: {
        status2xx: 64,
        status3xx: 2,
        status4xx: 1,
        status5xx: 1,
        slowRequestsCount: 2,
      },
      timingWaterfall: {
        dns: 38,
        tls: 45,
        ttfb: 185,
        download: 110,
        domProcessing: 540,
        render: 322,
      },
    },
    errors: [
      {
        id: 'err-sf-001',
        testTitle: 'search-filter.spec.ts > Multi-facet filter by size and price category',
        specFile: 'tests/e2e/storefront/search-filter.spec.ts',
        line: 58,
        column: 21,
        severity: 'critical',
        browser: 'chromium',
        device: 'Desktop Chrome 1920x1080',
        errorType: 'TimeoutError',
        message: 'locator.waitFor: Timeout 5000ms exceeded while waiting for locator(\'div[data-testid="product-card"]\').first() to become visible',
        locator: 'div[data-testid="product-card"]',
        durationMs: 5312,
        timestamp: '12 mins ago',
        previousStep: 'await page.locator(\'button[data-facet="size-xl"]\').click();',
        failingStep: 'await expect(page.locator(\'div[data-testid="product-card"]\').first()).toBeVisible({ timeout: 5000 });',
        stackTrace: `TimeoutError: locator.waitFor: Timeout 5000ms exceeded.
Call log:
  - waiting for locator('div[data-testid="product-card"]').first() to be visible
  -   locator resolved to hidden <div class="opacity-0 transition-opacity" data-testid="product-card">...</div>
    at Object.test (/tests/e2e/storefront/search-filter.spec.ts:58:21)
    at runTest (/node_modules/@playwright/test/lib/worker/workerMain.js:342:19)`,
        retries: 2,
        consoleLogs: [
          { timestamp: '14:22:01.102', level: 'info', message: 'User selected facet filter: size=XL, price_range=100-250' },
          { timestamp: '14:22:01.350', level: 'warn', message: '[FacetSync] API responded in 248ms with 0 cached items' },
          { timestamp: '14:22:05.410', level: 'error', message: 'Uncaught (in promise) TypeError: Cannot read properties of undefined (reading "inventoryStatus")', source: 'bundle-catalog.js:412' },
        ],
        networkCalls: [
          { id: 'req-1', url: '/api/v2/catalog/facets?size=XL&price_max=250', method: 'GET', status: 200, durationMs: 248, sizeKb: 14.2, type: 'fetch' },
          { id: 'req-2', url: '/cdn/images/products/hoodie-xl-front.avif', method: 'GET', status: 404, durationMs: 120, sizeKb: 0.4, type: 'image', failed: true },
        ],
        snapshotSnippet: `<div class="grid grid-cols-4 gap-6 min-h-[400px]">
  <!-- Skeleton loader failed to transition to populated state -->
  <div class="skeleton-shimmer animate-pulse h-64 bg-slate-200"></div>
  <div class="skeleton-shimmer animate-pulse h-64 bg-slate-200"></div>
</div>`,
        aiSuggestedFix: 'The API returned an unexpected null payload for variant inventoryStatus when filtering size XL, causing the client render function to throw before removing the opacity-0 class.',
      },
      {
        id: 'err-sf-002',
        testTitle: 'pdp-gallery.spec.ts > Zoom magnifier modal activates on thumbnail hover',
        specFile: 'tests/e2e/storefront/pdp-gallery.spec.ts',
        line: 82,
        column: 16,
        severity: 'high',
        browser: 'webkit',
        device: 'Desktop Safari 1440x900',
        errorType: 'AssertionError',
        message: 'expect(received).toHaveAttribute(expected) // Expected "data-state": "open", Received "data-state": "closed"',
        locator: 'div[role="dialog"][data-testid="image-zoom-overlay"]',
        durationMs: 3120,
        timestamp: '18 mins ago',
        previousStep: 'await page.locator(\'img[data-testid="pdp-active-image"]\').hover();',
        failingStep: 'await expect(page.locator(\'div[data-testid="image-zoom-overlay"]\')).toHaveAttribute(\'data-state\', \'open\');',
        stackTrace: `AssertionError: expect(received).toHaveAttribute(expected)
Expected value: "open"
Received value: "closed"
    at Object.test (/tests/e2e/storefront/pdp-gallery.spec.ts:82:16)`,
        retries: 1,
        consoleLogs: [
          { timestamp: '14:18:12.441', level: 'info', message: 'Pointer entered PDP image container' },
          { timestamp: '14:18:12.455', level: 'warn', message: 'PointerEvent.pointerType "mouse" not registered in WebKit synthetic touch emulation' },
        ],
        networkCalls: [
          { id: 'req-zoom', url: '/cdn/images/highres/aurora-jacket-4k.webp', method: 'GET', status: 200, durationMs: 412, sizeKb: 142.8, type: 'image' },
        ],
        snapshotSnippet: `<div class="relative overflow-hidden cursor-crosshair">
  <img data-testid="pdp-active-image" src="/aurora-jacket.webp" />
  <div data-testid="image-zoom-overlay" data-state="closed" class="hidden"></div>
</div>`,
        aiSuggestedFix: 'WebKit synthetic hover event did not trigger mouseenter handler due to touch simulation flag. Configure Playwright context with hasTouch: false for desktop WebKit tests.',
      },
    ],
    historicalRuns: [
      { runId: 'run-891', timestamp: 'Today 14:30', passRate: 93.8, failedCount: 2, lcp: 1.84, ttfb: 268, inp: 112, durationSeconds: 34.2, status: 'warning', cls: 0.048, fcp: 1104 },
      { runId: 'run-890', timestamp: 'Today 12:00', passRate: 97.9, failedCount: 1, lcp: 1.76, ttfb: 254, inp: 108, durationSeconds: 31.8, status: 'passed', cls: 0.034, fcp: 1056 },
      { runId: 'run-889', timestamp: 'Today 09:15', passRate: 100, failedCount: 0, lcp: 1.81, ttfb: 260, inp: 115, durationSeconds: 32.1, status: 'passed', cls: 0.04, fcp: 1086 },
      { runId: 'run-888', timestamp: 'Yesterday 21:00', passRate: 95.8, failedCount: 2, lcp: 1.95, ttfb: 290, inp: 124, durationSeconds: 36.4, status: 'warning', cls: 0.07, fcp: 1170 },
      { runId: 'run-887', timestamp: 'Yesterday 17:30', passRate: 100, failedCount: 0, lcp: 1.89, ttfb: 275, inp: 118, durationSeconds: 33.0, status: 'passed', cls: 0.055, fcp: 1134 },
      { runId: 'run-886', timestamp: 'Yesterday 14:00', passRate: 100, failedCount: 0, lcp: 1.82, ttfb: 265, inp: 110, durationSeconds: 32.5, status: 'passed', cls: 0.045, fcp: 1092 },
      { runId: 'run-885', timestamp: 'Yesterday 10:15', passRate: 91.6, failedCount: 4, lcp: 2.15, ttfb: 340, inp: 135, durationSeconds: 41.2, status: 'failed', cls: 0.06, fcp: 1290 },
    ],
    playwrightSpecs: [
      {
        filename: 'tests/e2e/storefront/search-filter.spec.ts',
        title: 'Catalog Facet Filtering & Dynamic Results',
        description: 'Verifies client-side and server-side facet filtering, debounce behavior, and layout stability.',
        code: `import { test, expect } from '@playwright/test';

test.describe('Commerce Storefront - Search & Faceting', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('https://store.aurora-tech.io/catalog/apparel');
    await expect(page.locator('h1')).toHaveText('Apparel & Outerwear');
  });

  test('Multi-facet filter by size and price category', async ({ page }) => {
    // 1. Select size filter facet
    const sizeButton = page.locator('button[data-facet="size-xl"]');
    await sizeButton.click();

    // 2. Select maximum price slider/option
    await page.locator('input[data-testid="price-max-range"]').fill('250');

    // 3. Verify card elements update without layout shift
    const productGrid = page.locator('div[data-testid="product-card"]');
    await expect(productGrid.first()).toBeVisible({ timeout: 5000 });
    
    const count = await productGrid.count();
    expect(count).toBeGreaterThan(0);
  });
});`,
      },
      {
        filename: 'tests/perf/storefront-vitals.perf.ts',
        title: 'Core Web Vitals Metric Collector',
        description: 'Measures LCP, CLS, TTFB and INP using Playwright CDP and PerformanceObserver hooks.',
        code: `import { test, expect } from '@playwright/test';

test('Measure Storefront Core Web Vitals', async ({ page }) => {
  await page.goto('https://store.aurora-tech.io', { waitUntil: 'networkidle' });

  // Extract Navigation Timing & Web Vitals
  const vitals = await page.evaluate(async () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    return {
      ttfb: Math.round(nav.responseStart - nav.requestStart),
      domInteractive: Math.round(nav.domInteractive),
      loadTime: Math.round(nav.loadEventEnd),
    };
  });

  expect(vitals.ttfb).toBeLessThan(800);
  expect(vitals.loadTime).toBeLessThan(3500);
});`,
      },
    ],
  },
  {
    id: 'checkout',
    name: 'Checkout & Payments',
    tagline: 'Multi-step checkout funnel, 3D Secure, Stripe elements, and order processing',
    url: 'https://checkout.aurora-tech.io',
    iconName: 'CreditCard',
    healthScore: 78,
    status: 'degraded',
    testSummary: {
      total: 36,
      passed: 31,
      failed: 4,
      flaky: 1,
      skipped: 0,
      durationSeconds: 48.6,
      passRate: 86.1,
      workersCount: 4,
      lastRunTimestamp: '6 mins ago',
      commitHash: '3e1b899',
      branch: 'release/2.14',
      environment: 'production',
    },
    performance: {
      lcp: {
        value: 2.89,
        unit: 's',
        status: 'needs-improvement',
        thresholdGood: 2.5,
        thresholdPoor: 4.0,
        description: 'Payment iframe container and summary accordion load',
        trend: +14.2,
        breakdown: [
          { label: 'Time to First Byte', value: '410ms', percentage: 14 },
          { label: 'Stripe JS SDK Script Load', value: '1120ms', percentage: 39 },
          { label: 'Iframe Handshake', value: '880ms', percentage: 30 },
          { label: 'Dom Paint', value: '480ms', percentage: 17 },
        ],
      },
      inp: {
        value: 260,
        unit: 'ms',
        status: 'needs-improvement',
        thresholdGood: 200,
        thresholdPoor: 500,
        description: 'Submit order button response time before lock state',
        trend: +24.0,
        breakdown: [
          { label: 'Form Validation Lock', value: '110ms', percentage: 42 },
          { label: 'Tokenization Call', value: '95ms', percentage: 37 },
          { label: 'State Indicator Paint', value: '55ms', percentage: 21 },
        ],
      },
      cls: {
        value: 0.165,
        unit: '',
        status: 'needs-improvement',
        thresholdGood: 0.1,
        thresholdPoor: 0.25,
        description: 'Tax and shipping cost calculated dynamically causing button jump',
        trend: +0.045,
      },
      ttfb: {
        value: 412,
        unit: 'ms',
        status: 'good',
        thresholdGood: 800,
        thresholdPoor: 1800,
        description: 'Server session verification and cart lock endpoint',
        trend: +48,
      },
      fcp: {
        value: 1240,
        unit: 'ms',
        status: 'good',
        thresholdGood: 1800,
        thresholdPoor: 3000,
        description: 'Checkout shell and SSL trust badges paint',
        trend: +120,
      },
      pageLoadTime: 3420,
      domInteractive: 1820,
      pageSizeKb: 1890,
      requestsCount: 92,
      jsBundleKb: 680,
      cssBundleKb: 94,
      imageKb: 220,
      networkBreakdown: {
        status2xx: 84,
        status3xx: 3,
        status4xx: 2,
        status5xx: 3,
        slowRequestsCount: 7,
      },
      timingWaterfall: {
        dns: 42,
        tls: 68,
        ttfb: 310,
        download: 180,
        domProcessing: 840,
        render: 580,
      },
    },
    errors: [
      {
        id: 'err-chk-001',
        testTitle: 'payment-stripe-3ds.spec.ts > Authenticate 3DS challenge modal on high-risk card',
        specFile: 'tests/e2e/checkout/payment-stripe-3ds.spec.ts',
        line: 94,
        column: 12,
        severity: 'critical',
        browser: 'chromium',
        device: 'Desktop Chrome 1920x1080',
        errorType: 'TimeoutError',
        message: 'page.waitForSelector: Timeout 10000ms exceeded waiting for selector "iframe[name^=\'__privateStripeFrame\']"',
        locator: 'iframe[name^="__privateStripeFrame"]',
        durationMs: 10420,
        timestamp: '8 mins ago',
        previousStep: 'await page.locator(\'button[data-testid="complete-order-btn"]\').click();',
        failingStep: 'await page.waitForSelector(\'iframe[name^="__privateStripeFrame"]\', { state: \'attached\', timeout: 10000 });',
        stackTrace: `TimeoutError: page.waitForSelector: Timeout 10000ms exceeded.
Call log:
  - waiting for locator('iframe[name^="__privateStripeFrame"]') to be attached
    at /tests/e2e/checkout/payment-stripe-3ds.spec.ts:94:12`,
        retries: 2,
        consoleLogs: [
          { timestamp: '14:26:40.110', level: 'info', message: 'Order payment intent submitted: pi_3O98293jsd82' },
          { timestamp: '14:26:42.890', level: 'error', message: 'POST https://api.stripe.com/v1/3ds2/authenticate net::ERR_CONNECTION_RESET' },
          { timestamp: '14:26:43.010', level: 'error', message: 'StripeElementsError: Network error occurred during challenge initiation' },
        ],
        networkCalls: [
          { id: 'req-3ds-1', url: '/api/checkout/create-intent', method: 'POST', status: 200, durationMs: 410, sizeKb: 2.1, type: 'fetch' },
          { id: 'req-3ds-2', url: 'https://api.stripe.com/v1/3ds2/authenticate', method: 'POST', status: 504, durationMs: 2890, sizeKb: 0.8, type: 'fetch', failed: true },
        ],
        snapshotSnippet: `<div class="checkout-review-summary p-6 bg-white border border-slate-200">
  <button data-testid="complete-order-btn" disabled class="opacity-50">Processing Payment...</button>
  <div class="stripe-mount-target min-h-[140px]"></div>
</div>`,
        aiSuggestedFix: 'Stripe 3DS challenge frame handshake timed out due to sandbox gateway latency. Implement fallback error UI when 3DS iframe fails to attach within 8s instead of locking the button indefinitely.',
      },
      {
        id: 'err-chk-002',
        testTitle: 'checkout-flow.spec.ts > Recalculate tax when switching shipping postal code to 90210',
        specFile: 'tests/e2e/checkout/checkout-flow.spec.ts',
        line: 42,
        column: 25,
        severity: 'critical',
        browser: 'firefox',
        device: 'Desktop Firefox 1920x1080',
        errorType: 'AssertionError',
        message: 'expect(received).toEqual(expected) // Expected: "$18.42", Received: "$0.00"',
        locator: 'span[data-testid="tax-amount-display"]',
        durationMs: 4210,
        timestamp: '14 mins ago',
        previousStep: 'await page.locator(\'input[name="shippingZip"]\').fill(\'90210\');',
        failingStep: 'await expect(page.locator(\'span[data-testid="tax-amount-display"]\')).toHaveText(\'$18.42\');',
        stackTrace: `AssertionError: Timed out 5000ms waiting for expect(locator).toHaveText(expected)
Locator: locator('span[data-testid="tax-amount-display"]')
Expected string: "$18.42"
Received string: "$0.00"
    at /tests/e2e/checkout/checkout-flow.spec.ts:42:25`,
        retries: 2,
        consoleLogs: [
          { timestamp: '14:20:15.012', level: 'info', message: 'Zip input blurred: 90210' },
          { timestamp: '14:20:15.420', level: 'error', message: 'HTTP 500 TaxJar Rate Service: Internal Server Error' },
        ],
        networkCalls: [
          { id: 'req-tax', url: '/api/checkout/tax-estimate', method: 'POST', status: 500, durationMs: 420, sizeKb: 1.2, type: 'fetch', failed: true },
        ],
        snapshotSnippet: `<div class="order-totals space-y-2">
  <div class="flex justify-between"><span>Subtotal</span><span>$195.00</span></div>
  <div class="flex justify-between"><span>Estimated Tax</span><span data-testid="tax-amount-display">$0.00</span></div>
</div>`,
        aiSuggestedFix: 'Tax estimation microservice returned 500 when passing California zip code with unformatted country code. Ensure countryCode="US" is defaulted in client payload.',
      },
      {
        id: 'err-chk-003',
        testTitle: 'coupon-code.spec.ts > Prevent stacked invalid promo codes with toast error',
        specFile: 'tests/e2e/checkout/coupon-code.spec.ts',
        line: 33,
        column: 18,
        severity: 'high',
        browser: 'webkit',
        device: 'Desktop Safari 1440x900',
        errorType: 'ElementNotFound',
        message: 'locator.click: Target closed while waiting for locator(\'div[role="alert"] button[aria-label="Dismiss"]\')',
        locator: 'div[role="alert"] button[aria-label="Dismiss"]',
        durationMs: 2890,
        timestamp: '22 mins ago',
        previousStep: 'await page.locator(\'input[name="couponCode"]\').fill(\'EXPIRED_SUMMER\');',
        failingStep: 'await page.locator(\'div[role="alert"] button[aria-label="Dismiss"]\').click();',
        stackTrace: `Error: locator.click: Target page, context or browser has been closed
    at /tests/e2e/checkout/coupon-code.spec.ts:33:18`,
        retries: 1,
        consoleLogs: [
          { timestamp: '14:12:05.112', level: 'warn', message: 'Coupon "EXPIRED_SUMMER" rejected: expired 2026-08-31' },
        ],
        networkCalls: [
          { id: 'req-coupon', url: '/api/checkout/apply-coupon', method: 'POST', status: 400, durationMs: 185, sizeKb: 0.5, type: 'fetch' },
        ],
        snapshotSnippet: `<div role="alert" class="toast-error flex items-center justify-between">
  <span>Coupon code has expired</span>
  <!-- Dismiss button lacked accessible label -->
  <button class="close-x">✕</button>
</div>`,
        aiSuggestedFix: 'The dismiss button in the error toast was missing aria-label="Dismiss", causing locator selector mismatch.',
      },
      {
        id: 'err-chk-004',
        testTitle: 'checkout-mobile.spec.ts > Apple Pay sheet displays correct merchant currency on iOS',
        specFile: 'tests/e2e/checkout/checkout-mobile.spec.ts',
        line: 67,
        column: 14,
        severity: 'flaky',
        browser: 'webkit',
        device: 'iPhone 14 Mobile Safari',
        errorType: 'AssertionError',
        message: 'expect(received).toBeTruthy() // Expected ApplePaySession.canMakePayments() to be true',
        locator: 'button[data-testid="apple-pay-quick-checkout"]',
        durationMs: 1980,
        timestamp: '28 mins ago',
        previousStep: 'await page.goto("https://checkout.aurora-tech.io/express");',
        failingStep: 'expect(await page.evaluate(() => window.ApplePaySession?.canMakePayments())).toBeTruthy();',
        stackTrace: `AssertionError: expect(received).toBeTruthy()
Expected: true
Received: undefined
    at /tests/e2e/checkout/checkout-mobile.spec.ts:67:14`,
        retries: 3,
        consoleLogs: [
          { timestamp: '14:06:21.002', level: 'info', message: 'Evaluating ApplePaySession availability' },
        ],
        networkCalls: [],
        snapshotSnippet: `<div><!-- Apple Pay hidden because canMakePayments returned false --></div>`,
        aiSuggestedFix: 'WebKit mobile emulation requires explicit mock injection for window.ApplePaySession before navigation.',
      },
    ],
    historicalRuns: [
      { runId: 'run-891', timestamp: 'Today 14:30', passRate: 86.1, failedCount: 4, lcp: 2.89, ttfb: 412, inp: 260, durationSeconds: 48.6, status: 'failed', cls: 0.072, fcp: 1734 },
      { runId: 'run-890', timestamp: 'Today 12:00', passRate: 88.8, failedCount: 3, lcp: 2.74, ttfb: 395, inp: 245, durationSeconds: 46.2, status: 'warning', cls: 0.055, fcp: 1644 },
      { runId: 'run-889', timestamp: 'Today 09:15', passRate: 94.4, failedCount: 2, lcp: 2.45, ttfb: 360, inp: 210, durationSeconds: 44.0, status: 'warning', cls: 0.02, fcp: 1470 },
      { runId: 'run-888', timestamp: 'Yesterday 21:00', passRate: 97.2, failedCount: 1, lcp: 2.32, ttfb: 340, inp: 195, durationSeconds: 41.5, status: 'passed', cls: 0.06, fcp: 1392 },
      { runId: 'run-887', timestamp: 'Yesterday 17:30', passRate: 100, failedCount: 0, lcp: 2.28, ttfb: 335, inp: 188, durationSeconds: 39.8, status: 'passed', cls: 0.055, fcp: 1368 },
      { runId: 'run-886', timestamp: 'Yesterday 14:00', passRate: 94.4, failedCount: 2, lcp: 2.50, ttfb: 370, inp: 220, durationSeconds: 43.1, status: 'warning', cls: 0.03, fcp: 1500 },
      { runId: 'run-885', timestamp: 'Yesterday 10:15', passRate: 97.2, failedCount: 1, lcp: 2.40, ttfb: 350, inp: 205, durationSeconds: 40.2, status: 'passed', cls: 0.07, fcp: 1440 },
    ],
    playwrightSpecs: [
      {
        filename: 'tests/e2e/checkout/checkout-flow.spec.ts',
        title: 'Full Checkout Funnel & Tax Recalculation',
        description: 'Automates customer shipping entry, tax estimation by zip code, payment form entry, and order completion.',
        code: `import { test, expect } from '@playwright/test';

test.describe('Checkout & Payment Funnel', () => {
  test('Recalculate tax when switching shipping postal code to 90210', async ({ page }) => {
    await page.goto('https://checkout.aurora-tech.io/step1');
    
    // Fill customer shipping details
    await page.locator('input[name="shippingAddress"]').fill('100 Wilshire Blvd');
    await page.locator('input[name="shippingZip"]').fill('90210');
    await page.locator('input[name="shippingZip"]').blur();

    // Tax should calculate automatically via tax service
    const taxDisplay = page.locator('span[data-testid="tax-amount-display"]');
    await expect(taxDisplay).toHaveText('$18.42');
  });
});`,
      },
    ],
  },
  {
    id: 'account',
    name: 'Customer Portal & Auth',
    tagline: 'Passkey & MFA login, session security, order histories, and profile settings',
    url: 'https://account.aurora-tech.io',
    iconName: 'UserCheck',
    healthScore: 98,
    status: 'healthy',
    testSummary: {
      total: 42,
      passed: 41,
      failed: 1,
      flaky: 0,
      skipped: 0,
      durationSeconds: 27.4,
      passRate: 97.6,
      workersCount: 4,
      lastRunTimestamp: '15 mins ago',
      commitHash: '9a4c51d',
      branch: 'main',
      environment: 'production',
    },
    performance: {
      lcp: {
        value: 1.45,
        unit: 's',
        status: 'good',
        thresholdGood: 2.5,
        thresholdPoor: 4.0,
        description: 'Account overview card with recent order receipt',
        trend: -8.1,
        breakdown: [
          { label: 'Time to First Byte', value: '210ms', percentage: 20 },
          { label: 'Profile API Hydration', value: '380ms', percentage: 36 },
          { label: 'Avatar & Badge Paint', value: '290ms', percentage: 27 },
          { label: 'Render Delay', value: '180ms', percentage: 17 },
        ],
      },
      inp: {
        value: 78,
        unit: 'ms',
        status: 'good',
        thresholdGood: 200,
        thresholdPoor: 500,
        description: 'Security tab switch and password toggle interaction',
        trend: -5.4,
      },
      cls: {
        value: 0.015,
        unit: '',
        status: 'good',
        thresholdGood: 0.1,
        thresholdPoor: 0.25,
        description: 'Profile banner and avatar container layout shift',
        trend: -0.002,
      },
      ttfb: {
        value: 195,
        unit: 'ms',
        status: 'good',
        thresholdGood: 800,
        thresholdPoor: 1800,
        description: 'Fast JWT token verification on Edge runtime',
        trend: -15,
      },
      fcp: {
        value: 620,
        unit: 'ms',
        status: 'good',
        thresholdGood: 1800,
        thresholdPoor: 3000,
        description: 'Authenticated layout frame and sidebar navigation',
        trend: -40,
      },
      pageLoadTime: 1680,
      domInteractive: 940,
      pageSizeKb: 920,
      requestsCount: 44,
      jsBundleKb: 310,
      cssBundleKb: 52,
      imageKb: 140,
      networkBreakdown: {
        status2xx: 43,
        status3xx: 1,
        status4xx: 0,
        status5xx: 0,
        slowRequestsCount: 0,
      },
      timingWaterfall: {
        dns: 25,
        tls: 35,
        ttfb: 135,
        download: 85,
        domProcessing: 390,
        render: 210,
      },
    },
    errors: [
      {
        id: 'err-acc-001',
        testTitle: 'auth-oauth-sso.spec.ts > Sign in with Google enterprise workspace SSO',
        specFile: 'tests/e2e/account/auth-oauth-sso.spec.ts',
        line: 71,
        column: 19,
        severity: 'high',
        browser: 'firefox',
        device: 'Desktop Firefox 1920x1080',
        errorType: 'AssertionError',
        message: 'expect(received).toContain(expected) // Expected URL to contain "/account/overview", received "/login?error=state_mismatch"',
        locator: 'url',
        durationMs: 4190,
        timestamp: '16 mins ago',
        previousStep: 'await page.locator(\'button[data-provider="google"]\').click();',
        failingStep: 'await expect(page).toHaveURL(/.*\\/account\\/overview/);',
        stackTrace: `AssertionError: expect(page).toHaveURL()
Expected: /.*\\/account\\/overview/
Received: "https://account.aurora-tech.io/login?error=state_mismatch"
    at /tests/e2e/account/auth-oauth-sso.spec.ts:71:19`,
        retries: 1,
        consoleLogs: [
          { timestamp: '14:14:02.100', level: 'info', message: 'Initiating OAuth2 authorization code grant' },
          { timestamp: '14:14:04.220', level: 'error', message: 'OAuth CSRF state parameter validation failed: cookie "oauth_state" had SameSite=Strict' },
        ],
        networkCalls: [
          { id: 'req-auth-1', url: '/auth/callback/google?code=4%2F0A...&state=invalid', method: 'GET', status: 302, durationMs: 290, sizeKb: 0.3, type: 'fetch' },
        ],
        snapshotSnippet: `<div class="login-box">
  <div class="alert-box text-rose-600">Authentication failed: Security state token mismatch. Please try again.</div>
</div>`,
        aiSuggestedFix: 'OAuth CSRF state cookie was marked SameSite=Strict, preventing browser from sending it on the cross-origin Google redirect back to the callback URL. Change to SameSite=Lax for the oauth_state cookie.',
      },
    ],
    historicalRuns: [
      { runId: 'run-891', timestamp: 'Today 14:30', passRate: 97.6, failedCount: 1, lcp: 1.45, ttfb: 195, inp: 78, durationSeconds: 27.4, status: 'passed', cls: 0.035, fcp: 870 },
      { runId: 'run-890', timestamp: 'Today 12:00', passRate: 100, failedCount: 0, lcp: 1.42, ttfb: 190, inp: 75, durationSeconds: 26.2, status: 'passed', cls: 0.03, fcp: 852 },
      { runId: 'run-889', timestamp: 'Today 09:15', passRate: 100, failedCount: 0, lcp: 1.40, ttfb: 188, inp: 72, durationSeconds: 25.8, status: 'passed', cls: 0.028, fcp: 840 },
      { runId: 'run-888', timestamp: 'Yesterday 21:00', passRate: 100, failedCount: 0, lcp: 1.44, ttfb: 192, inp: 76, durationSeconds: 26.9, status: 'passed', cls: 0.032, fcp: 864 },
      { runId: 'run-887', timestamp: 'Yesterday 17:30', passRate: 95.2, failedCount: 2, lcp: 1.62, ttfb: 220, inp: 90, durationSeconds: 29.5, status: 'warning', cls: 0.06, fcp: 972 },
      { runId: 'run-886', timestamp: 'Yesterday 14:00', passRate: 100, failedCount: 0, lcp: 1.43, ttfb: 189, inp: 74, durationSeconds: 26.0, status: 'passed', cls: 0.029, fcp: 858 },
      { runId: 'run-885', timestamp: 'Yesterday 10:15', passRate: 100, failedCount: 0, lcp: 1.46, ttfb: 194, inp: 77, durationSeconds: 26.7, status: 'passed', cls: 0.034, fcp: 876 },
    ],
    playwrightSpecs: [
      {
        filename: 'tests/e2e/account/auth-oauth-sso.spec.ts',
        title: 'Single Sign-On & Session Retention',
        description: 'Tests OAuth2 callback handlers, token refresh loops, and session preservation across page reloads.',
        code: `import { test, expect } from '@playwright/test';

test('Sign in with Google enterprise workspace SSO', async ({ page }) => {
  await page.goto('https://account.aurora-tech.io/login');
  await page.locator('button[data-provider="google"]').click();
  
  // Verify redirected back with authenticated session
  await expect(page).toHaveURL(/.*\\/account\\/overview/);
  await expect(page.locator('h2[data-testid="welcome-header"]')).toContainText('Welcome back');
});`,
      },
    ],
  },
  {
    id: 'billing',
    name: 'Subscriptions & Invoicing',
    tagline: 'Recurring billing cycles, tier plan switching, proration calculation, and tax invoices',
    url: 'https://billing.aurora-tech.io',
    iconName: 'Repeat',
    healthScore: 89,
    status: 'healthy',
    testSummary: {
      total: 32,
      passed: 30,
      failed: 2,
      flaky: 0,
      skipped: 0,
      durationSeconds: 38.1,
      passRate: 93.75,
      workersCount: 4,
      lastRunTimestamp: '22 mins ago',
      commitHash: '4b8a1c9',
      branch: 'main',
      environment: 'production',
    },
    performance: {
      lcp: {
        value: 2.15,
        unit: 's',
        status: 'good',
        thresholdGood: 2.5,
        thresholdPoor: 4.0,
        description: 'Tier pricing comparison matrix and currency selector',
        trend: +2.1,
        breakdown: [
          { label: 'Time to First Byte', value: '310ms', percentage: 17 },
          { label: 'Invoice History API', value: '720ms', percentage: 38 },
          { label: 'SVG Icon Kit', value: '440ms', percentage: 23 },
          { label: 'Chart Render Delay', value: '410ms', percentage: 22 },
        ],
      },
      inp: {
        value: 145,
        unit: 'ms',
        status: 'good',
        thresholdGood: 200,
        thresholdPoor: 500,
        description: 'Annual vs Monthly discount switch toggle responsiveness',
        trend: -8.0,
      },
      cls: {
        value: 0.038,
        unit: '',
        status: 'good',
        thresholdGood: 0.1,
        thresholdPoor: 0.25,
        description: 'Usage quota progress bar dynamically mounting',
        trend: +0.008,
      },
      ttfb: {
        value: 310,
        unit: 'ms',
        status: 'good',
        thresholdGood: 800,
        thresholdPoor: 1800,
        description: 'Stripe customer portal proxy response time',
        trend: +12,
      },
      fcp: {
        value: 980,
        unit: 'ms',
        status: 'good',
        thresholdGood: 1800,
        thresholdPoor: 3000,
        description: 'Initial structural paint of subscription table',
        trend: -15,
      },
      pageLoadTime: 2540,
      domInteractive: 1420,
      pageSizeKb: 1340,
      requestsCount: 56,
      jsBundleKb: 490,
      cssBundleKb: 62,
      imageKb: 180,
      networkBreakdown: {
        status2xx: 53,
        status3xx: 1,
        status4xx: 1,
        status5xx: 1,
        slowRequestsCount: 3,
      },
      timingWaterfall: {
        dns: 32,
        tls: 52,
        ttfb: 220,
        download: 120,
        domProcessing: 610,
        render: 380,
      },
    },
    errors: [
      {
        id: 'err-bil-001',
        testTitle: 'subscription-upgrade.spec.ts > Calculate prorated refund when downgrading Team to Starter',
        specFile: 'tests/e2e/billing/subscription-upgrade.spec.ts',
        line: 112,
        column: 15,
        severity: 'high',
        browser: 'chromium',
        device: 'Desktop Chrome 1920x1080',
        errorType: 'AssertionError',
        message: 'expect(received).toBeCloseTo(expected, 2) // Expected: -42.85, Received: -42.84',
        locator: 'span[data-testid="prorated-credit-preview"]',
        durationMs: 3840,
        timestamp: '24 mins ago',
        previousStep: 'await page.locator(\'button[data-plan="starter-annual"]\').click();',
        failingStep: 'const credit = await page.locator(\'span[data-testid="prorated-credit-preview"]\').innerText(); expect(parseFloat(credit)).toBeCloseTo(-42.85, 2);',
        stackTrace: `AssertionError: expect(received).toBeCloseTo(expected, 2)
Expected: -42.85
Received: -42.84
    at /tests/e2e/billing/subscription-upgrade.spec.ts:112:15`,
        retries: 2,
        consoleLogs: [
          { timestamp: '14:04:18.230', level: 'info', message: 'Triggered preview proration calculation for subscription sub_194829' },
          { timestamp: '14:04:18.490', level: 'warn', message: 'Day count precision difference: leap year leap day (366 days vs 365 divisor)' },
        ],
        networkCalls: [
          { id: 'req-prorate', url: '/api/billing/proration-preview', method: 'POST', status: 200, durationMs: 260, sizeKb: 3.4, type: 'fetch' },
        ],
        snapshotSnippet: `<div class="proration-breakdown">
  <span>Unused time on current plan:</span>
  <span data-testid="prorated-credit-preview" class="font-mono text-emerald-600">-$42.84</span>
</div>`,
        aiSuggestedFix: 'Frontend rounding calculation used 365.0 days divisor whereas backend Stripe invoice uses exact seconds timestamp difference (366 days in leap year). Update test tolerance or harmonize day divisor.',
      },
      {
        id: 'err-bil-002',
        testTitle: 'invoice-download.spec.ts > Stream PDF tax receipt with binary attachment headers',
        specFile: 'tests/e2e/billing/invoice-download.spec.ts',
        line: 55,
        column: 22,
        severity: 'medium',
        browser: 'firefox',
        device: 'Desktop Firefox 1920x1080',
        errorType: 'NetworkError',
        message: 'page.waitForEvent(\'download\'): Timeout 5000ms exceeded waiting for download event',
        locator: 'a[data-testid="download-pdf-invoice"]',
        durationMs: 5120,
        timestamp: '32 mins ago',
        previousStep: 'await page.locator(\'a[data-testid="download-pdf-invoice"]\').first().click();',
        failingStep: 'const download = await downloadPromise;',
        stackTrace: `TimeoutError: page.waitForEvent('download'): Timeout 5000ms exceeded.
    at /tests/e2e/billing/invoice-download.spec.ts:55:22`,
        retries: 1,
        consoleLogs: [
          { timestamp: '13:58:10.012', level: 'info', message: 'Requested invoice download id=inv_98421' },
          { timestamp: '13:58:14.990', level: 'error', message: 'PDF generator lambda cold start exceeded 4800ms' },
        ],
        networkCalls: [
          { id: 'req-pdf', url: '/api/invoices/inv_98421/pdf', method: 'GET', status: 504, durationMs: 4980, sizeKb: 0.2, type: 'fetch', failed: true },
        ],
        snapshotSnippet: `<div class="invoice-row flex justify-between">
  <span>Invoice #98421</span>
  <a data-testid="download-pdf-invoice" href="/api/invoices/inv_98421/pdf" download>Download PDF</a>
</div>`,
        aiSuggestedFix: 'Serverless PDF rendering service timed out due to cold start. Add warm-up ping or configure longer 10s Playwright download event timeout for PDF generation specs.',
      },
    ],
    historicalRuns: [
      { runId: 'run-891', timestamp: 'Today 14:30', passRate: 93.75, failedCount: 2, lcp: 2.15, ttfb: 310, inp: 145, durationSeconds: 38.1, status: 'warning', cls: 0.03, fcp: 1290 },
      { runId: 'run-890', timestamp: 'Today 12:00', passRate: 96.8, failedCount: 1, lcp: 2.10, ttfb: 305, inp: 140, durationSeconds: 37.0, status: 'passed', cls: 0.025, fcp: 1260 },
      { runId: 'run-889', timestamp: 'Today 09:15', passRate: 100, failedCount: 0, lcp: 2.05, ttfb: 295, inp: 138, durationSeconds: 36.2, status: 'passed', cls: 0.075, fcp: 1230 },
      { runId: 'run-888', timestamp: 'Yesterday 21:00', passRate: 100, failedCount: 0, lcp: 2.12, ttfb: 302, inp: 142, durationSeconds: 37.4, status: 'passed', cls: 0.022, fcp: 1272 },
      { runId: 'run-887', timestamp: 'Yesterday 17:30', passRate: 100, failedCount: 0, lcp: 2.08, ttfb: 298, inp: 139, durationSeconds: 36.8, status: 'passed', cls: 0.078, fcp: 1248 },
      { runId: 'run-886', timestamp: 'Yesterday 14:00', passRate: 93.75, failedCount: 2, lcp: 2.22, ttfb: 325, inp: 152, durationSeconds: 39.5, status: 'warning', cls: 0.045, fcp: 1332 },
      { runId: 'run-885', timestamp: 'Yesterday 10:15', passRate: 100, failedCount: 0, lcp: 2.14, ttfb: 308, inp: 144, durationSeconds: 37.8, status: 'passed', cls: 0.028, fcp: 1284 },
    ],
    playwrightSpecs: [
      {
        filename: 'tests/e2e/billing/subscription-upgrade.spec.ts',
        title: 'Plan Switch & Proration Calculator',
        description: 'Tests upgrade and downgrade paths, credit adjustments, and prorated line items.',
        code: `import { test, expect } from '@playwright/test';

test('Calculate prorated refund when downgrading Team to Starter', async ({ page }) => {
  await page.goto('https://billing.aurora-tech.io/plans');
  await page.locator('button[data-plan="starter-annual"]').click();

  const credit = await page.locator('span[data-testid="prorated-credit-preview"]').innerText();
  expect(parseFloat(credit)).toBeCloseTo(-42.85, 2);
});`,
      },
    ],
  },
  {
    id: 'admin',
    name: 'Operations & Inventory Hub',
    tagline: 'High-density SKU management, virtualized catalog tables, bulk updates, and real-time stock sync',
    url: 'https://admin.aurora-tech.io',
    iconName: 'Layers',
    healthScore: 71,
    status: 'critical',
    testSummary: {
      total: 54,
      passed: 43,
      failed: 8,
      flaky: 3,
      skipped: 0,
      durationSeconds: 62.4,
      passRate: 79.6,
      workersCount: 4,
      lastRunTimestamp: '4 mins ago',
      commitHash: '2f5e881',
      branch: 'staging-sync',
      environment: 'staging',
    },
    performance: {
      lcp: {
        value: 3.92,
        unit: 's',
        status: 'poor',
        thresholdGood: 2.5,
        thresholdPoor: 4.0,
        description: 'Virtualized 10,000-row warehouse inventory data grid initialization',
        trend: +38.5,
        breakdown: [
          { label: 'Time to First Byte', value: '580ms', percentage: 15 },
          { label: 'Inventory JSON Payload (4.8MB)', value: '1850ms', percentage: 47 },
          { label: 'Virtual Dom Build', value: '920ms', percentage: 23 },
          { label: 'Cell Paint Time', value: '570ms', percentage: 15 },
        ],
      },
      inp: {
        value: 485,
        unit: 'ms',
        status: 'poor',
        thresholdGood: 200,
        thresholdPoor: 500,
        description: 'Bulk selection checkbox and batch price inline edit responsiveness',
        trend: +52.0,
        breakdown: [
          { label: 'Main Thread Blocked (Long Task)', value: '340ms', percentage: 70 },
          { label: 'Cell Re-render Loop', value: '105ms', percentage: 22 },
          { label: 'Display Update', value: '40ms', percentage: 8 },
        ],
      },
      cls: {
        value: 0.22,
        unit: '',
        status: 'poor',
        thresholdGood: 0.1,
        thresholdPoor: 0.25,
        description: 'Fixed table header and sticky action bar jumping during async data load',
        trend: +0.09,
      },
      ttfb: {
        value: 580,
        unit: 'ms',
        status: 'good',
        thresholdGood: 800,
        thresholdPoor: 1800,
        description: 'GraphQL aggregate inventory query response',
        trend: +110,
      },
      fcp: {
        value: 1650,
        unit: 'ms',
        status: 'good',
        thresholdGood: 1800,
        thresholdPoor: 3000,
        description: 'Sidebar navigation and warehouse selector dropdown',
        trend: +180,
      },
      pageLoadTime: 4920,
      domInteractive: 2840,
      pageSizeKb: 5420,
      requestsCount: 114,
      jsBundleKb: 1420,
      cssBundleKb: 118,
      imageKb: 280,
      networkBreakdown: {
        status2xx: 98,
        status3xx: 4,
        status4xx: 6,
        status5xx: 6,
        slowRequestsCount: 14,
      },
      timingWaterfall: {
        dns: 48,
        tls: 82,
        ttfb: 450,
        download: 320,
        domProcessing: 1450,
        render: 890,
      },
    },
    errors: [
      {
        id: 'err-adm-001',
        testTitle: 'inventory-bulk-edit.spec.ts > Batch update SKU safety stock threshold across 250 rows',
        specFile: 'tests/e2e/admin/inventory-bulk-edit.spec.ts',
        line: 142,
        column: 20,
        severity: 'critical',
        browser: 'chromium',
        device: 'Desktop Chrome 1920x1080',
        errorType: 'TimeoutError',
        message: 'locator.click: Timeout 10000ms exceeded. Node is not visible or obscured by another element: <div class="toast-backdrop">',
        locator: 'button[data-action="apply-batch-save"]',
        durationMs: 10850,
        timestamp: '5 mins ago',
        previousStep: 'await page.locator(\'input[name="select-all-visible"]\').check();',
        failingStep: 'await page.locator(\'button[data-action="apply-batch-save"]\').click({ timeout: 10000 });',
        stackTrace: `TimeoutError: locator.click: Timeout 10000ms exceeded.
Call log:
  - waiting for locator('button[data-action="apply-batch-save"]')
  -   locator resolved to <button data-action="apply-batch-save">...</button>
  - attempting click action
  -   waiting for element to be visible, enabled and stable
  -   element is not stable: received <div class="toast-backdrop bg-black/40">...</div> intercepts pointer events
    at /tests/e2e/admin/inventory-bulk-edit.spec.ts:142:20`,
        retries: 2,
        consoleLogs: [
          { timestamp: '14:28:12.800', level: 'info', message: 'Selecting 250 rows in TanStack Virtualizer' },
          { timestamp: '14:28:13.200', level: 'warn', message: '[Violation] "click" handler took 342ms of main thread execution' },
          { timestamp: '14:28:13.410', level: 'error', message: 'Uncaught RangeError: Maximum call stack size exceeded in calculateRowDeltas', source: 'inventory-table.tsx:88' },
        ],
        networkCalls: [
          { id: 'req-batch', url: '/api/v1/admin/inventory/batch-update', method: 'PATCH', status: 504, durationMs: 6200, sizeKb: 1.1, type: 'fetch', failed: true },
        ],
        snapshotSnippet: `<div class="relative">
  <div class="toast-backdrop fixed inset-0 bg-black/40 z-50"></div>
  <button data-action="apply-batch-save" class="z-10">Save 250 SKUs</button>
</div>`,
        aiSuggestedFix: 'A lingering error toast backdrop modal from a failed preliminary API call blocked the batch save button. Dismiss the backdrop before triggering the batch save action, or increase z-index.',
      },
      {
        id: 'err-adm-002',
        testTitle: 'virtualized-table-fps.perf.ts > Maintain 60fps scrolling performance during fast wheel events',
        specFile: 'tests/perf/admin/virtualized-table-fps.perf.ts',
        line: 88,
        column: 16,
        severity: 'critical',
        browser: 'chromium',
        device: 'Desktop Chrome 1920x1080',
        errorType: 'AssertionError',
        message: 'expect(droppedFrames).toBeLessThan(10) // Expected: < 10, Received: 44 dropped frames (Long tasks > 50ms detected)',
        locator: 'div[data-testid="virtualized-scroll-container"]',
        durationMs: 7420,
        timestamp: '11 mins ago',
        previousStep: 'await page.locator(\'div[data-testid="virtualized-scroll-container"]\').hover();',
        failingStep: 'expect(metrics.droppedFrames).toBeLessThan(10);',
        stackTrace: `AssertionError: expect(received).toBeLessThan(expected)
Expected: < 10
Received: 44
    at /tests/perf/admin/virtualized-table-fps.perf.ts:88:16`,
        retries: 2,
        consoleLogs: [
          { timestamp: '14:21:44.200', level: 'warn', message: 'Long task detected: 320ms during table scroll listener' },
          { timestamp: '14:21:44.530', level: 'warn', message: 'Long task detected: 185ms during cell formatting' },
        ],
        networkCalls: [],
        snapshotSnippet: `<div data-testid="virtualized-scroll-container" class="overflow-y-auto h-[600px]">
  <!-- 10,000 virtual nodes un-memoized -->
</div>`,
        aiSuggestedFix: 'Inline functions passed to cell renderers in the inventory table are causing un-memoized re-renders of all visible rows during scroll. Wrap cell components in React.memo and use useMemo for row data.',
      },
      {
        id: 'err-adm-003',
        testTitle: 'csv-export.spec.ts > Stream complete catalog export with gzip compression',
        specFile: 'tests/e2e/admin/csv-export.spec.ts',
        line: 62,
        column: 14,
        severity: 'high',
        browser: 'firefox',
        device: 'Desktop Firefox 1920x1080',
        errorType: 'NetworkError',
        message: 'Fetch failed: 502 Bad Gateway while streaming warehouse CSV payload',
        locator: 'button[data-testid="export-csv-btn"]',
        durationMs: 9120,
        timestamp: '19 mins ago',
        previousStep: 'await page.locator(\'button[data-testid="export-csv-btn"]\').click();',
        failingStep: 'await expect(page.locator(\'div[data-testid="export-progress"]\')).toHaveText(\'Complete\');',
        stackTrace: `NetworkError: Fetch failed: 502 Bad Gateway
    at /tests/e2e/admin/csv-export.spec.ts:62:14`,
        retries: 1,
        consoleLogs: [
          { timestamp: '14:15:30.112', level: 'error', message: 'Nginx upstream connection failed: timeout reading from backend cluster' },
        ],
        networkCalls: [
          { id: 'req-csv', url: '/api/v1/admin/export/inventory.csv.gz', method: 'GET', status: 502, durationMs: 8900, sizeKb: 0.1, type: 'fetch', failed: true },
        ],
        snapshotSnippet: `<div class="export-dialog">
  <div class="text-rose-500 font-semibold">Error: Gateway timed out during data generation.</div>
</div>`,
        aiSuggestedFix: 'The CSV export endpoint tries to generate the full 50,000 SKU file synchronously in memory. Offload export to an asynchronous worker queue that emails a presigned S3 download link.',
      },
    ],
    historicalRuns: [
      { runId: 'run-891', timestamp: 'Today 14:30', passRate: 79.6, failedCount: 8, lcp: 3.92, ttfb: 580, inp: 485, durationSeconds: 62.4, status: 'failed', cls: 0.06, fcp: 2352 },
      { runId: 'run-890', timestamp: 'Today 12:00', passRate: 83.3, failedCount: 6, lcp: 3.65, ttfb: 540, inp: 440, durationSeconds: 58.2, status: 'failed', cls: 0.02, fcp: 2190 },
      { runId: 'run-889', timestamp: 'Today 09:15', passRate: 88.9, failedCount: 4, lcp: 3.20, ttfb: 490, inp: 380, durationSeconds: 53.0, status: 'warning', cls: 0.03, fcp: 1920 },
      { runId: 'run-888', timestamp: 'Yesterday 21:00', passRate: 90.7, failedCount: 3, lcp: 2.95, ttfb: 460, inp: 340, durationSeconds: 49.8, status: 'warning', cls: 0.06, fcp: 1770 },
      { runId: 'run-887', timestamp: 'Yesterday 17:30', passRate: 94.4, failedCount: 2, lcp: 2.80, ttfb: 440, inp: 310, durationSeconds: 48.0, status: 'warning', cls: 0.04, fcp: 1680 },
      { runId: 'run-886', timestamp: 'Yesterday 14:00', passRate: 96.3, failedCount: 1, lcp: 2.65, ttfb: 420, inp: 290, durationSeconds: 45.4, status: 'passed', cls: 0.02, fcp: 1590 },
      { runId: 'run-885', timestamp: 'Yesterday 10:15', passRate: 92.6, failedCount: 3, lcp: 3.10, ttfb: 480, inp: 360, durationSeconds: 51.6, status: 'warning', cls: 0.02, fcp: 1860 },
    ],
    playwrightSpecs: [
      {
        filename: 'tests/e2e/admin/inventory-bulk-edit.spec.ts',
        title: 'Batch Inventory Adjustment & Virtualized Table',
        description: 'Simulates bulk checkbox selection across hundreds of rows and multi-item price updates.',
        code: `import { test, expect } from '@playwright/test';

test.describe('Operations Hub - Inventory Table', () => {
  test('Batch update SKU safety stock threshold across 250 rows', async ({ page }) => {
    await page.goto('https://admin.aurora-tech.io/inventory');
    
    // Select all visible virtual items
    await page.locator('input[name="select-all-visible"]').check();
    
    // Trigger bulk update modal
    const batchButton = page.locator('button[data-action="apply-batch-save"]');
    await batchButton.click({ timeout: 10000 });
    
    // Verify toast notification
    await expect(page.locator('div[role="status"]')).toContainText('250 SKUs updated');
  });
});`,
      },
    ],
  },
  {
    id: 'vest-home',
    name: 'VestMind Home',
    tagline: 'Public landing page, value proposition, and feature showcase',
    url: 'https://vestmind.in/',
    iconName: 'Home',
    healthScore: 98,
    status: 'healthy',
    requiresAuth: false,
    testSummary: {
      total: 14,
      passed: 14,
      failed: 0,
      flaky: 0,
      skipped: 0,
      durationSeconds: 12.4,
      passRate: 100,
      workersCount: 1,
      lastRunTimestamp: '1 min ago',
      commitHash: '8a2b3c4',
      branch: 'main',
      environment: 'production',
    },
    performance: {
      lcp: {
        value: 1.15,
        unit: 's',
        status: 'good',
        thresholdGood: 2.5,
        thresholdPoor: 4.0,
        description: 'Hero heading and branding banner load time',
        trend: -6.2,
      },
      inp: {
        value: 75,
        unit: 'ms',
        status: 'good',
        thresholdGood: 200,
        thresholdPoor: 500,
        description: 'Landing CTA button click-to-render responsiveness',
        trend: -8.0,
      },
      cls: {
        value: 0.012,
        unit: '',
        status: 'good',
        thresholdGood: 0.1,
        thresholdPoor: 0.25,
        description: 'Above-the-fold visual layout stability',
        trend: 0,
      },
      ttfb: {
        value: 140,
        unit: 'ms',
        status: 'good',
        thresholdGood: 800,
        thresholdPoor: 1800,
        description: 'Edge CDN initial response time',
        trend: -15,
      },
      fcp: {
        value: 620,
        unit: 'ms',
        status: 'good',
        thresholdGood: 1800,
        thresholdPoor: 3000,
        description: 'First visual paint of hero navigation',
        trend: -4.5,
      },
      pageLoadTime: 1240,
      domInteractive: 580,
      pageSizeKb: 420.5,
      requestsCount: 22,
      jsBundleKb: 180.2,
      cssBundleKb: 45.8,
      imageKb: 194.5,
      networkBreakdown: {
        status2xx: 22,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0,
        slowRequestsCount: 0,
      },
      timingWaterfall: {
        dns: 18,
        tls: 24,
        ttfb: 140,
        download: 95,
        domProcessing: 680,
        render: 28,
      },
    },
    errors: [],
    historicalRuns: [
      { runId: 'run-901', timestamp: 'Today 14:30', passRate: 100, failedCount: 0, lcp: 1.15, ttfb: 140, inp: 75, durationSeconds: 12.4, status: 'passed', cls: 0.04, fcp: 690 },
      { runId: 'run-900', timestamp: 'Today 12:00', passRate: 100, failedCount: 0, lcp: 1.18, ttfb: 145, inp: 78, durationSeconds: 12.8, status: 'passed', cls: 0.045, fcp: 708 },
      { runId: 'run-899', timestamp: 'Today 09:15', passRate: 100, failedCount: 0, lcp: 1.22, ttfb: 152, inp: 82, durationSeconds: 13.1, status: 'passed', cls: 0.052, fcp: 732 },
      { runId: 'run-898', timestamp: 'Yesterday 21:00', passRate: 100, failedCount: 0, lcp: 1.16, ttfb: 142, inp: 76, durationSeconds: 12.5, status: 'passed', cls: 0.042, fcp: 696 },
      { runId: 'run-897', timestamp: 'Yesterday 17:30', passRate: 100, failedCount: 0, lcp: 1.20, ttfb: 148, inp: 80, durationSeconds: 12.9, status: 'passed', cls: 0.048, fcp: 720 },
      { runId: 'run-896', timestamp: 'Yesterday 14:00', passRate: 100, failedCount: 0, lcp: 1.14, ttfb: 138, inp: 74, durationSeconds: 12.2, status: 'passed', cls: 0.038, fcp: 684 },
      { runId: 'run-895', timestamp: 'Yesterday 10:15', passRate: 100, failedCount: 0, lcp: 1.25, ttfb: 155, inp: 85, durationSeconds: 13.5, status: 'passed', cls: 0.055, fcp: 750 },
    ],
    playwrightSpecs: [
      {
        filename: 'tests/e2e/home/landing.spec.ts',
        title: 'Public Landing Page Verification',
        description: 'Validates hero section, navigation links, and unauthenticated access.',
        code: `import { test, expect } from '@playwright/test';

test.describe('VestMind Home Landing Page', () => {
  test('Verify public navigation and hero CTA without authentication', async ({ page }) => {
    await page.goto('https://vestmind.in/');
    await expect(page).toHaveTitle(/VestMind/);
    await expect(page.locator('header')).toBeVisible();
  });
});`,
      },
    ],
  },
];

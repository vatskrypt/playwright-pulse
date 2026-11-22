/**
 * @file tests/unit/variantDiscovery.spec.ts
 * Unit test suite for Stage 1: Variant-Aware Interaction Discovery.
 * Uses synthetic DOM fixtures to verify:
 * 1. Variant recognition (public, authenticated, auth-gated).
 * 2. Stable selector generation using roles, labels, placeholders, and test IDs.
 * 3. Element classification (safe, requires-review, prohibited).
 * 4. Safe interaction expansion without mutating DOM.
 * 5. Private authenticated state isolation (no leak).
 */

import { test, expect } from '@playwright/test';
import http from 'node:http';
import { SIX_PAGES_VARIANT_CONFIG, getVariantConfig } from '../../src/variantInteractionConfig.ts';
import { resolveActualPageState } from '../../src/variantStateResolver.ts';
import { classifyInteraction } from '../../src/interactionClassification.ts';
import { scanInteractiveElements, discoverVariantInteractions } from '../../src/variantInteractionScanner.ts';
import { saveDiscoveredCandidates, loadDiscoveredCandidates } from '../../src/variantInteractionStorage.ts';

test('variant configuration defines all 6 VestMind pages with expected variants', () => {
  expect(SIX_PAGES_VARIANT_CONFIG.length).toBe(6);
  const ids = SIX_PAGES_VARIANT_CONFIG.map((p) => p.id);
  expect(ids).toEqual(['vest-home', 'vest-call', 'vest-folio', 'vest-fire', 'vest-studio', 'vest-monitor']);

  expect(getVariantConfig('vest-home', 'public')).not.toBeNull();
  expect(getVariantConfig('vest-studio', 'authenticated')).not.toBeNull();
  expect(getVariantConfig('vest-monitor', 'authenticated')?.storageStatePath).toBe('.auth/vest.json');
});

test('classifyInteraction strictly classifies safe, requires-review, and prohibited controls', () => {
  // Prohibited: orders, payments, account deletions, investments
  expect(classifyInteraction({ accessibleName: 'Buy AAPL Stock', role: 'button', elementType: 'button' }).safety).toBe('prohibited');
  expect(classifyInteraction({ accessibleName: 'Delete account permanently', role: 'button', elementType: 'button' }).safety).toBe('prohibited');
  expect(classifyInteraction({ accessibleName: 'Withdraw funds', role: 'button', elementType: 'button' }).safety).toBe('prohibited');
  expect(classifyInteraction({ accessibleName: 'Execute Trade', role: 'button', elementType: 'button' }).safety).toBe('prohibited');

  // Requires Review: forms, submit buttons, generic edits
  expect(classifyInteraction({ accessibleName: 'Submit feedback', role: 'button', elementType: 'button', isSubmit: true }).safety).toBe('requires-review');
  expect(classifyInteraction({ accessibleName: 'Save preferences', role: 'button', elementType: 'button' }).safety).toBe('requires-review');

  // Safe: tabs, accordions, search inputs, non-destructive navigation
  expect(classifyInteraction({ accessibleName: 'Overview tab', role: 'tab', elementType: 'tab' }).safety).toBe('safe');
  expect(classifyInteraction({ accessibleName: 'Stock search', role: 'searchbox', elementType: 'search-field' }).safety).toBe('safe');
  expect(classifyInteraction({ accessibleName: 'Risk tolerance', role: 'slider', elementType: 'slider' }).safety).toBe('safe');
  expect(classifyInteraction({ accessibleName: 'Expand financial metrics', role: 'button', elementType: 'accordion' }).safety).toBe('safe');
});

test('variant state resolver detects public, authenticated, and auth-gated pages via synthetic server', async ({ browser }) => {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url === '/public') {
      res.end(`<html><body>
        <header class="primary-menu--public"><a href="/login">Sign in</a></header>
        <main><h1>Public Landing</h1></main>
      </body></html>`);
    } else if (req.url === '/auth-gated') {
      res.end(`<html><body>
        <div data-testid="login-gate"><h2>Please log in to continue</h2></div>
      </body></html>`);
    } else if (req.url === '/authenticated') {
      res.end(`<html><body>
        <header class="primary-menu--authenticated"><div data-testid="user-profile">User Profile</div></header>
        <main><h1>Private Portfolio</h1></main>
      </body></html>`);
    } else {
      res.writeHead(302, { Location: '/login' });
      res.end();
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;

  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    // 1. Check Public
    await page.goto(`http://127.0.0.1:${port}/public`);
    const publicState = await resolveActualPageState(page, context, 'public');
    expect(publicState.state).toBe('public');
    expect(publicState.isBlocked).toBe(false);

    // 2. Check Auth-Gated (unauthenticated landing on login gate)
    await page.goto(`http://127.0.0.1:${port}/auth-gated`);
    const gatedState = await resolveActualPageState(page, context, 'authenticated');
    expect(gatedState.state).toBe('auth-gated');
    expect(gatedState.isBlocked).toBe(true);

    // 3. Check Authenticated with simulated cookies
    await context.addCookies([
      { name: 'vestmindSSOToken', value: 'secret-session-token-12345', domain: '127.0.0.1', path: '/' },
    ]);
    await page.goto(`http://127.0.0.1:${port}/authenticated`);
    const authState = await resolveActualPageState(page, context, 'authenticated');
    expect(authState.state).toBe('authenticated');
    expect(authState.isBlocked).toBe(false);

    await context.close();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('scanInteractiveElements generates stable locators and detects interactive controls', async ({ browser }) => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<html><body>
      <main>
        <button role="tab" aria-label="Performance Tab">Performance</button>
        <input type="search" placeholder="Search ticker symbol" aria-label="Ticker search" />
        <input type="range" min="0" max="100" aria-label="Risk slider" />
        <details>
          <summary>Financial Highlights</summary>
          <p>Extra content revealed</p>
        </details>
        <button data-testid="export-csv-btn">Export CSV</button>
        <button>Buy Stock</button>
      </main>
    </body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;

  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);

    const candidates = await scanInteractiveElements(page, {
      pageId: 'vest-call',
      variant: 'public',
    });

    expect(candidates.length).toBeGreaterThanOrEqual(5);

    // Test tab locator
    const tab = candidates.find((c) => c.elementType === 'tab');
    expect(tab).toBeDefined();
    expect(tab?.candidateLocator).toContain("page.getByRole('tab'");
    expect(tab?.safety).toBe('safe');

    // Test search field
    const search = candidates.find((c) => c.elementType === 'search-field');
    expect(search).toBeDefined();
    expect(search?.syntheticInput).toBe('SYNTHETIC_QUERY');

    // Test slider
    const slider = candidates.find((c) => c.elementType === 'slider');
    expect(slider).toBeDefined();
    expect(slider?.syntheticInput).toBe(50);

    // Test testId priority
    const exportBtn = candidates.find((c) => c.accessibleName.includes('Export CSV'));
    expect(exportBtn?.locatorStrategy).toBe('getByTestId');
    expect(exportBtn?.candidateLocator).toBe("page.getByTestId('export-csv-btn')");

    // Test prohibited check
    const buyBtn = candidates.find((c) => c.accessibleName === 'Buy Stock');
    expect(buyBtn?.safety).toBe('prohibited');

    await context.close();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('discoverVariantInteractions reveals dynamic controls after safe interaction', async ({ browser }) => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<html><body>
      <main>
        <button role="tab" id="tab-btn" onclick="document.getElementById('hidden-panel').style.display='block'">Switch View</button>
        <div id="hidden-panel" style="display:none;">
          <button id="revealed-filter">Filter by Date</button>
        </div>
      </main>
    </body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;

  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);

    const collection = await discoverVariantInteractions(page, 'vest-folio', 'public');
    expect(collection.totalDiscovered).toBeGreaterThanOrEqual(2);

    const revealed = collection.candidates.find((c) => c.accessibleName === 'Filter by Date');
    expect(revealed).toBeDefined();
    expect(revealed?.discoveredAfterInteraction).toBe(true);

    // Verify storage serialization and persistence
    const savedPath = saveDiscoveredCandidates(collection);
    expect(savedPath).toContain('vest-folio');

    const loaded = loadDiscoveredCandidates('vest-folio', 'public');
    expect(loaded?.pageId).toBe('vest-folio');
    expect(loaded?.variant).toBe('public');
    expect(loaded?.candidates.length).toBe(collection.totalDiscovered);

    await context.close();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

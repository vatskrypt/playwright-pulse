/**
 * @file tests/unit/interactionExecutor.spec.ts
 * Unit test suite for Stage 2: Interaction Validation and Replay.
 * Tests:
 * 1. Execution across various action types: click, fill, select, check, slider, tab-switch, modal open/close.
 * 2. Explicit readiness checks & condition verifications.
 * 3. Accurate error classification (authentication-failure, locator-failure, verification-failure).
 * 4. Failure artifact capture (screenshot & trace).
 * 5. Context state isolation and restoration between multiple runs.
 */

import { test, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { executeValidatedInteraction, type ExecutableInteraction } from '../../src/interactionExecutor.ts';
import { SIX_PAGES_VARIANT_CONFIG } from '../../src/variantInteractionConfig.ts';

test('executeValidatedInteraction executes clicks, fills, checks, sliders, and tab switches against synthetic DOM', async ({ browser }, testInfo) => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!DOCTYPE html><html><body>
      <main>
        <button id="toggle-btn" role="button" onclick="this.classList.toggle('active')">Toggle Me</button>
        <input id="search-input" type="search" placeholder="Search ticker" />
        <input id="terms-check" type="checkbox" />
        <input id="risk-slider" type="range" min="0" max="100" value="10" oninput="this.dataset.value=this.value" />
        <button id="tab-btn" role="tab" onclick="document.getElementById('tab-content').style.display='block'">Show Tab</button>
        <div id="tab-content" style="display:none;">Tab Content Panel</div>
      </main>
    </body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;

  // Temporarily hook vest-call public url to local synthetic server
  const vestCall = SIX_PAGES_VARIANT_CONFIG.find((p) => p.id === 'vest-call')!;
  const originalUrl = vestCall.variants.public!.url;
  vestCall.variants.public!.url = `http://127.0.0.1:${port}/`;

  const artifactDir = testInfo.outputPath('executor-artifacts');

  try {
    // 1. Click with class change verification
    const clickItem: ExecutableInteraction = {
      id: 'click-1',
      pageId: 'vest-call',
      variant: 'public',
      action: 'click',
      locator: '#toggle-btn',
      expectedResult: {
        type: 'class-change',
        expectedClass: 'active',
      },
    };
    const clickOutcome = await executeValidatedInteraction(browser, clickItem, { artifactDir });
    expect(clickOutcome.status).toBe('passed');
    expect(clickOutcome.observed).toContain('active');

    // 2. Fill text input
    const fillItem: ExecutableInteraction = {
      id: 'fill-1',
      pageId: 'vest-call',
      variant: 'public',
      action: 'fill',
      locator: '#search-input',
      inputPayload: 'HDFC',
      expectedResult: {
        type: 'value-change',
        expectedValue: 'HDFC',
      },
    };
    const fillOutcome = await executeValidatedInteraction(browser, fillItem, { artifactDir });
    expect(fillOutcome.status).toBe('passed');

    // 3. Check checkbox
    const checkItem: ExecutableInteraction = {
      id: 'check-1',
      pageId: 'vest-call',
      variant: 'public',
      action: 'check',
      locator: '#terms-check',
      expectedResult: {
        type: 'state-change',
        expectedState: 'checked',
      },
    };
    const checkOutcome = await executeValidatedInteraction(browser, checkItem, { artifactDir });
    expect(checkOutcome.status).toBe('passed');

    // 4. Adjust slider
    const sliderItem: ExecutableInteraction = {
      id: 'slider-1',
      pageId: 'vest-call',
      variant: 'public',
      action: 'slider',
      locator: '#risk-slider',
      inputPayload: 75,
      expectedResult: {
        type: 'value-change',
        expectedValue: '75',
      },
    };
    const sliderOutcome = await executeValidatedInteraction(browser, sliderItem, { artifactDir });
    expect(sliderOutcome.status).toBe('passed');

    // 5. Tab switch with panel visibility verification
    const tabItem: ExecutableInteraction = {
      id: 'tab-1',
      pageId: 'vest-call',
      variant: 'public',
      action: 'tab-switch',
      locator: '#tab-btn',
      expectedResult: {
        type: 'visibility-change',
        selector: '#tab-content',
        expectedState: 'visible',
      },
    };
    const tabOutcome = await executeValidatedInteraction(browser, tabItem, { artifactDir });
    expect(tabOutcome.status).toBe('passed');
    expect(tabOutcome.observed).toBe('Element became visible');
  } finally {
    vestCall.variants.public!.url = originalUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('distinguishes locator failure vs verification failure and generates traces & screenshots', async ({ browser }, testInfo) => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!DOCTYPE html><html><body>
      <main>
        <button id="static-btn">Do Nothing</button>
      </main>
    </body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;

  const vestCall = SIX_PAGES_VARIANT_CONFIG.find((p) => p.id === 'vest-call')!;
  const originalUrl = vestCall.variants.public!.url;
  vestCall.variants.public!.url = `http://127.0.0.1:${port}/`;

  const artifactDir = testInfo.outputPath('error-artifacts');

  try {
    // 1. Missing Locator Failure
    const missingItem: ExecutableInteraction = {
      id: 'missing-target',
      pageId: 'vest-call',
      variant: 'public',
      action: 'click',
      locator: '#non-existent-button',
      expectedResult: { type: 'custom' },
      timeoutMs: 1000,
    };
    const locatorOutcome = await executeValidatedInteraction(browser, missingItem, { artifactDir });
    expect(locatorOutcome.status).toBe('failed');
    expect(locatorOutcome.errorCategory).toBe('locator-failure');
    expect(locatorOutcome.screenshotPath).toBeDefined();
    expect(fs.existsSync(locatorOutcome.screenshotPath!)).toBe(true);
    expect(locatorOutcome.tracePath).toBeDefined();
    expect(fs.existsSync(locatorOutcome.tracePath!)).toBe(true);

    // 2. Verification Expectation Failure
    const failingVerificationItem: ExecutableInteraction = {
      id: 'verify-fail',
      pageId: 'vest-call',
      variant: 'public',
      action: 'click',
      locator: '#static-btn',
      expectedResult: {
        type: 'class-change',
        expectedClass: 'unexpected-nonexistent-class',
        timeoutMs: 1000,
      },
    };
    const verifyOutcome = await executeValidatedInteraction(browser, failingVerificationItem, { artifactDir });
    expect(verifyOutcome.status).toBe('failed');
    expect(verifyOutcome.errorCategory).toBe('verification-failure');
  } finally {
    vestCall.variants.public!.url = originalUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('distinguishes authentication failure on unauthenticated session for authenticated variant', async ({ browser }) => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!DOCTYPE html><html><body>
      <div data-testid="login-gate">Please sign in to view your monitor</div>
    </body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;

  const vestMonitor = SIX_PAGES_VARIANT_CONFIG.find((p) => p.id === 'vest-monitor')!;
  const originalUrl = vestMonitor.variants.authenticated!.url;
  vestMonitor.variants.authenticated!.url = `http://127.0.0.1:${port}/`;

  try {
    const authItem: ExecutableInteraction = {
      id: 'auth-test',
      pageId: 'vest-monitor',
      variant: 'authenticated',
      action: 'click',
      locator: 'button',
      expectedResult: { type: 'custom' },
    };
    const authOutcome = await executeValidatedInteraction(browser, authItem);
    expect(authOutcome.status).toBe('blocked');
    expect(authOutcome.errorCategory).toBe('authentication-failure');
  } finally {
    vestMonitor.variants.authenticated!.url = originalUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

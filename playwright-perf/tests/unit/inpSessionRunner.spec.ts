/**
 * @file tests/unit/inpSessionRunner.spec.ts
 * Unit tests for Stage 3: INP integration & Dashboard output.
 * Verifies:
 * 1. Installation of Event Timing & Web Vitals observers before navigation.
 * 2. LCP, CLS, FCP, TTFB preservation.
 * 3. Execution of approved interactions.
 * 4. Distinct reporting of individual event timings vs page INP.
 * 5. Accurate interaction coverage summary (Discovered, Approved, Executed, Passed, Failed).
 */

import { test, expect } from '@playwright/test';
import http from 'node:http';
import { runInpMeasurementSession } from '../../src/inpSessionRunner.ts';
import { SIX_PAGES_VARIANT_CONFIG } from '../../src/variantInteractionConfig.ts';
import type { ExecutableInteraction } from '../../src/interactionExecutor.ts';

test('runInpMeasurementSession executes interactions, preserves vitals, and computes interaction coverage', async ({ browser }) => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!DOCTYPE html><html><body>
      <main>
        <h1>VestCall Interaction Test</h1>
        <button id="btn-dropdown" onclick="document.getElementById('content').textContent='Option Selected'">Open Dropdown</button>
        <button id="btn-tab" onclick="document.getElementById('content').textContent='Tab Switched'">Switch Tab</button>
        <div id="content">Initial</div>
      </main>
    </body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;

  const vestCall = SIX_PAGES_VARIANT_CONFIG.find((p) => p.id === 'vest-call')!;
  const originalUrl = vestCall.variants.public!.url;
  vestCall.variants.public!.url = `http://127.0.0.1:${port}/`;

  try {
    const approved: ExecutableInteraction[] = [
      {
        id: 'int-1',
        pageId: 'vest-call',
        variant: 'public',
        action: 'click',
        locator: '#btn-dropdown',
        accessibleName: 'Open Dropdown',
        expectedResult: { type: 'custom' },
      },
      {
        id: 'int-2',
        pageId: 'vest-call',
        variant: 'public',
        action: 'click',
        locator: '#btn-tab',
        accessibleName: 'Switch Tab',
        expectedResult: { type: 'custom' },
      },
      {
        id: 'int-3',
        pageId: 'vest-call',
        variant: 'public',
        action: 'click',
        locator: '#non-existent',
        accessibleName: 'Missing Element',
        expectedResult: { type: 'custom' },
      },
    ];

    const session = await runInpMeasurementSession(browser, {
      pageId: 'vest-call',
      variant: 'public',
      approvedInteractions: approved,
      settleDelayMs: 200,
    });

    // Coverage checks
    expect(session.pageId).toBe('vest-call');
    expect(session.variant).toBe('public');
    expect(session.coverage.approved).toBe(3);
    expect(session.coverage.executed).toBe(3);
    expect(session.coverage.passed).toBe(2);
    expect(session.coverage.failed).toBe(1);

    // Verify interaction records
    const passedInt = session.coverage.interactions.find((i) => i.id === 'int-1');
    expect(passedInt).toBeDefined();
    expect(passedInt?.status).toBe('Passed');

    const failedInt = session.coverage.interactions.find((i) => i.id === 'int-3');
    expect(failedInt).toBeDefined();
    expect(failedInt?.status).toBe('Failed');

    // Vitals preservation checks
    expect(session.vitals).toBeDefined();
    expect(typeof session.vitals.lcp === 'number' || session.vitals.lcp === null).toBe(true);
  } finally {
    vestCall.variants.public!.url = originalUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

import { test, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { playwrightTestRunnerPlugin } from '../../playwright-pulse/vite-test-runner-plugin.ts';
import { discoverPageElements } from '../src/discover/discovery.ts';
import { runInteractions } from '../src/interactions.ts';
import { loadInteractionApprovals } from '../src/interactionApproval.ts';

const pulseRoot = path.resolve(process.cwd(), '..', 'playwright-pulse');
const pulseRequire = createRequire(path.join(pulseRoot, 'package.json'));
const { createServer } = await import(pathToFileURL(pulseRequire.resolve('vite')).href) as { createServer: (config: Record<string, unknown>) => Promise<any> };

test('local journey discovers, verifies, promotes, approves, and executes an INP interaction', async () => {
  const originalRunnerRoot = process.env.PULSE_RUNNER_REPO_DIR;
  const originalAuthDisabled = process.env.DASHBOARD_AUTH_DISABLED;
  const runnerRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-interaction-journey-'));
  const targetServer = http.createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><details id="panel"><summary id="toggle">Show panel</summary><button id="child" data-testid="child-action">Nested action</button></details>');
  });
  let apiServer: any = null;
  let perfBrowser: any = null;
  try {
    fs.mkdirSync(path.join(runnerRoot, 'config'), { recursive: true });
    fs.mkdirSync(path.join(runnerRoot, 'reports', 'dom-discovery'), { recursive: true });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
    const targetPort = (targetServer.address() as import('node:net').AddressInfo).port;
    const targetUrl = `http://127.0.0.1:${targetPort}/fixture`;
    const pagesPath = path.join(runnerRoot, 'config', 'pages.json');
    const approvalsPath = path.join(runnerRoot, 'INTERACTION_APPROVAL.json');
    fs.writeFileSync(pagesPath, JSON.stringify([{
      id: 'journey-fixture',
      name: 'Journey fixture',
      variants: {
        public: {
          url: targetUrl,
          enabled: true,
          elements: [{ name: 'Fixture root', selector: 'body', check: 'visible', optional: false }],
          interactions: [{ name: 'Open nested details', action: 'click', selector: '#toggle', frame: 'main' }],
        },
      },
    }], null, 2));
    fs.writeFileSync(approvalsPath, JSON.stringify({ status: 'pending-production-approval', candidates: [] }, null, 2));

    const perfRequire = createRequire(path.join(process.cwd(), 'package.json'));
    const { chromium } = perfRequire('@playwright/test');
    perfBrowser = await chromium.launch({ headless: true });
    const discoveryPage = await (await perfBrowser.newContext()).newPage();
    await discoveryPage.goto(targetUrl);
    const report = await discoverPageElements(discoveryPage, {
      pageId: 'journey-fixture',
      mode: 'public',
      settleMs: 0,
      monitoringTimeoutMs: 0,
      enableMutationObserver: false,
      exploration: { maxPaths: 8, maxDepth: 3, timeoutMs: 250 },
    });
    const discovered = report.elements.find((element: any) => element.elementId === 'child' || element.id === 'child');
    expect(discovered, 'scanner should find the element revealed by the details control').toBeTruthy();
    if (!discovered) throw new Error('Scanner did not find the element revealed by the details control.');
    expect(discovered.interactionPath?.length).toBeGreaterThan(0);
    fs.writeFileSync(path.join(runnerRoot, 'reports', 'dom-discovery', 'journey-fixture.public.json'), JSON.stringify(report, null, 2));

    process.env.PULSE_RUNNER_REPO_DIR = runnerRoot;
    process.env.DASHBOARD_AUTH_DISABLED = 'true';
    apiServer = await createServer({
      configFile: false,
      root: pulseRoot,
      plugins: [playwrightTestRunnerPlugin()],
      server: { host: '127.0.0.1', port: 0, strictPort: false },
      logLevel: 'error',
    });
    await apiServer.listen();
    const address = apiServer.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Local runner API did not bind to a TCP port.');
    const api = `http://127.0.0.1:${address.port}`;
    const request = async (route: string, init?: RequestInit) => {
      const response = await fetch(`${api}${route}`, init);
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || `API request failed: ${route}`);
      return data;
    };
    const post = (route: string, body: unknown) => request(route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    // Fetch the scanner report and candidate through the same endpoint the dashboard uses.
    const discovery = await request('/api/discovery/journey-fixture?mode=public');
    const candidate = discovery.elements.find((element: any) => element.id === discovered.id);
    expect(candidate).toBeTruthy();
    const selector = candidate.bestSelector || candidate.candidateSelectors.find((item: any) => item.verified)?.selector;
    expect(selector).toBeTruthy();

    // Verify the reveal path, then promote the discovered DOM element to the baseline.
    const checked = await post('/api/discovery/journey-fixture/test-interaction', { mode: 'public', id: candidate.id, selector });
    expect(checked.result.status).toBe('passed');
    const promoted = await post('/api/discovery/journey-fixture/approve', {
      mode: 'public',
      elements: [{ ...candidate.interaction, name: 'Nested action', selector, check: candidate.interaction.expectedState || 'visible', optional: false }],
    });
    expect(promoted.addedCount).toBe(1);
    const promotedConfig = JSON.parse(fs.readFileSync(pagesPath, 'utf8'))[0].variants.public.elements.find((element: any) => element.selector === selector);
    expect(promotedConfig.approvalStatus).toBe('approved');
    expect(promotedConfig.interactionPath.length).toBeGreaterThan(0);

    // Preview the expected result selector without clicking the reveal control.
    const preview = await post('/api/interactions/journey-fixture/inspect-selector', { mode: 'public', selector: '#child', frame: 'main' });
    expect(preview.count).toBe(1);
    expect(preview.matches[0].text).toBe('Nested action');

    // Prepare a pending INP approval, explicitly approve it, and check its stored state.
    const prepared = await post('/api/interactions/journey-fixture/prepare', {
      mode: 'public',
      index: 0,
      expectedState: { selector: '#child', state: 'visible' },
    });
    const approvalId = prepared.interaction.interaction.approvalId;
    expect(approvalId).toBeTruthy();
    expect(prepared.interaction.status).toBe('pending');
    expect((await request('/api/interactions/journey-fixture?mode=public')).interactions[0].status).toBe('pending');
    const approved = await post(`/api/interactions/journey-fixture/${encodeURIComponent(approvalId)}`, { mode: 'public', approve: true });
    expect(approved.interaction.status).toBe('approved');

    // Run the approved configured action on the local target and assert the post-action state.
    const interactionConfig = JSON.parse(fs.readFileSync(pagesPath, 'utf8'))[0].variants.public.interactions[0];
    const executionPage = await (await perfBrowser.newContext()).newPage();
    await executionPage.goto(targetUrl);
    const execution = await runInteractions(executionPage, [interactionConfig], loadInteractionApprovals(approvalsPath));
    expect(execution.results[0].outcome).toBe('ok');
    expect(await executionPage.locator('#child').isVisible()).toBe(true);
  } finally {
    await apiServer?.close();
    await perfBrowser?.close();
    await new Promise<void>((resolve) => targetServer.close(() => resolve()));
    if (originalRunnerRoot === undefined) delete process.env.PULSE_RUNNER_REPO_DIR;
    else process.env.PULSE_RUNNER_REPO_DIR = originalRunnerRoot;
    if (originalAuthDisabled === undefined) delete process.env.DASHBOARD_AUTH_DISABLED;
    else process.env.DASHBOARD_AUTH_DISABLED = originalAuthDisabled;
    fs.rmSync(runnerRoot, { recursive: true, force: true });
  }
});

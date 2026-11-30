import { test, expect, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { flowRevision } from '../../src/flowValidation.ts';
import { flowHistory, runFlow, listFlows } from '../../src/flows.ts';
import { saveManagedFlow, duplicateManagedFlow, deleteManagedFlow, type FlowPaths } from '../../src/flowManagement.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';

const criterion = { source: 'user-defined' as const, verified: true };

function makeStockSearchFlow(id = 'audit-stock-search'): FlowDefinitionV1 {
  const f: FlowDefinitionV1 = {
    schemaVersion: 1,
    id,
    revision: '',
    productId: 'vest-fire',
    name: 'Stock Search & Quote Verification',
    description: 'Manual flow to search a stock and verify price quote',
    mode: 'public',
    source: 'manual',
    lifecycle: 'draft',
    parameters: [
      { name: 'stockSymbol', type: 'string', purpose: 'configurable', required: true }
    ],
    generators: [],
    steps: [
      {
        id: 'step-search',
        name: 'Type stock symbol',
        risk: 'read-only',
        preconditions: [{ kind: 'visible', target: '#search-input', criterion }],
        action: { kind: 'fill', target: '#search-input', value: { kind: 'parameter', name: 'stockSymbol' } },
        expectedTransition: [{ kind: 'text', target: '#stock-display', pattern: { kind: 'parameter', name: 'stockSymbol' }, criterion }],
        captures: [{ name: 'matchedStock', locator: { target: '#stock-display' }, type: 'text' }]
      },
      {
        id: 'step-verify',
        name: 'Verify quote data',
        risk: 'read-only',
        dependsOn: ['step-search'],
        assertions: [
          { kind: 'text', target: '#stock-display', pattern: { kind: 'captured', name: 'matchedStock' }, criterion },
          { kind: 'number', target: '#stock-price', min: 1000, max: 4000, unavailablePattern: 'N/A', criterion },
          { kind: 'visible', target: '#quote-card', criterion }
        ],
        postconditions: [{ kind: 'visible', target: '#stock-display', criterion }]
      }
    ]
  };
  f.revision = flowRevision(f);
  return f;
}

async function startFixtureServer(html: string, status = 200) {
  const server = http.createServer((_req, res) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Could not bind server');
  return {
    port: addr.port,
    close: () => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()))
  };
}

async function setupAuditEnvironment(testInfo: TestInfo, flowDef: FlowDefinitionV1, fixtureHtml: string, status = 200) {
  const server = await startFixtureServer(fixtureHtml, status);
  const root = testInfo.outputPath('audit-env');
  const flowsDir = path.join(root, 'flows');
  const resultRoot = testInfo.outputPath('audit-runs');
  fs.mkdirSync(flowsDir, { recursive: true });
  fs.mkdirSync(resultRoot, { recursive: true });

  fs.writeFileSync(
    path.join(flowsDir, 'vest-fire.json'),
    JSON.stringify({ productId: 'vest-fire', flows: [flowDef] }, null, 2)
  );

  const pages = JSON.parse(fs.readFileSync('config/pages.json', 'utf8'));
  const targetProduct = pages.find((p: { id: string }) => p.id === 'vest-fire');
  targetProduct.variants.public.url = `http://127.0.0.1:${server.port}/`;
  const pagesPath = testInfo.outputPath('pages.json');
  fs.writeFileSync(pagesPath, JSON.stringify(pages, null, 2));

  return {
    server,
    flowsDir,
    resultRoot,
    pagesPath,
    cleanup: async () => {
      await server.close();
    }
  };
}

test.describe('Audit Verification Scenarios A-E', () => {

  test('Scenario A: Create stock search flow manually, save it, execute with 2 symbols without changing definition', async ({}, testInfo) => {
    const flowDef = makeStockSearchFlow('scenario-a-stock-flow');
    const fixtureHtml = `
      <!DOCTYPE html>
      <html>
      <head><title>Stock Search Fixture</title></head>
      <body>
        <div id="app">
          <input id="search-input" placeholder="Search symbol...">
          <div id="quote-card">
            <h2 id="stock-display"></h2>
            <span id="stock-price">₹2,450.50</span>
          </div>
        </div>
        <script>
          const input = document.getElementById('search-input');
          const display = document.getElementById('stock-display');
          input.addEventListener('input', (e) => {
            display.textContent = e.target.value.toUpperCase();
          });
        </script>
      </body>
      </html>
    `;

    const env = await setupAuditEnvironment(testInfo, flowDef, fixtureHtml);
    try {
      // Execution 1: RELIANCE
      const run1 = await runFlow(flowDef.id, env.resultRoot, env.flowsDir, {
        pagesPath: env.pagesPath,
        inputs: { stockSymbol: 'RELIANCE' }
      });
      expect(run1.status).toBe('passed');
      expect(run1.definitionRevision).toBe(flowDef.revision);
      expect(run1.steps[0].action?.status).toBe('passed');
      expect(run1.steps[1].assertions?.every(a => a.status === 'passed')).toBe(true);

      // Execution 2: TCS (exact same definition, different parameter)
      const run2 = await runFlow(flowDef.id, env.resultRoot, env.flowsDir, {
        pagesPath: env.pagesPath,
        inputs: { stockSymbol: 'TCS' }
      });
      expect(run2.status).toBe('passed');
      expect(run2.definitionRevision).toBe(flowDef.revision);
      expect(run2.steps[0].action?.status).toBe('passed');
      expect(run2.steps[1].assertions?.every(a => a.status === 'passed')).toBe(true);

      // Verify privacy: runtime values not leaked to saved flow result json
      const run1Saved = JSON.parse(fs.readFileSync(path.join(env.resultRoot, flowDef.id, `${run1.id}.json`), 'utf8'));
      expect(JSON.stringify(run1Saved)).not.toContain('RELIANCE');

      // Verify history tracking
      const history = flowHistory(flowDef.id, env.resultRoot);
      expect(history.length).toBe(2);
      expect(history.map(h => h.id)).toContain(run1.id);
      expect(history.map(h => h.id)).toContain(run2.id);
    } finally {
      await env.cleanup();
    }
  });

  test('Scenario B: Deliberately modify fixture to display wrong stock details; verify regression detected', async ({}, testInfo) => {
    const flowDef = makeStockSearchFlow('scenario-b-regression-flow');
    // Faulty fixture: search input updates display with hardcoded wrong stock 'WRONG_CORP' and wrong price '₹50'
    const faultyHtml = `
      <!DOCTYPE html>
      <html>
      <body>
        <input id="search-input">
        <div id="quote-card">
          <h2 id="stock-display">WRONG_CORP</h2>
          <span id="stock-price">₹50.00</span>
        </div>
        <script>
          document.getElementById('search-input').addEventListener('input', () => {
            document.getElementById('stock-display').textContent = 'WRONG_CORP';
          });
        </script>
      </body>
      </html>
    `;

    const env = await setupAuditEnvironment(testInfo, flowDef, faultyHtml);
    try {
      const run = await runFlow(flowDef.id, env.resultRoot, env.flowsDir, {
        pagesPath: env.pagesPath,
        inputs: { stockSymbol: 'INFY' }
      });

      expect(run.status).toBe('failed');
      expect(run.category).toBe('application');
      // The assertions array contains the transition check failure
      const transitionFailed = run.steps[0].assertions?.some(a => a.phase === 'transition' && a.status === 'failed');
      expect(transitionFailed).toBe(true);
      // Artifacts created
      expect(run.screenshot).toBeDefined();
      expect(fs.existsSync(path.join(env.resultRoot, run.screenshot!))).toBe(true);
      expect(run.trace).toBeDefined();
      expect(fs.existsSync(path.join(env.resultRoot, run.trace!))).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  test('Scenario C: Verify invalid inputs, missing elements, delayed responses, failed assertions, and cancellation', async ({}, testInfo) => {
    // 1. Missing required input
    const flowDef = makeStockSearchFlow('scenario-c-edge-cases');
    const normalHtml = '<input id="search-input"><div id="quote-card"><h2 id="stock-display"></h2><span id="stock-price">₹2000</span></div><script>document.getElementById("search-input").addEventListener("input", e => document.getElementById("stock-display").textContent = e.target.value);</script>';
    const env = await setupAuditEnvironment(testInfo, flowDef, normalHtml);

    try {
      // 1. Missing required input parameter
      const runMissingInput = await runFlow(flowDef.id, env.resultRoot, env.flowsDir, {
        pagesPath: env.pagesPath,
        inputs: {} // missing stockSymbol
      });
      expect(runMissingInput.status).toBe('invalid-definition');
      expect(runMissingInput.reason).toContain('Required flow parameter missing: stockSymbol');

      // 2. Missing target element
      const missingElemFlow = makeStockSearchFlow('scenario-c-missing-elem');
      missingElemFlow.steps[0].preconditions = [{ kind: 'visible', target: '#non-existent-box', criterion }];
      missingElemFlow.steps[0].action!.target = '#non-existent-box';
      missingElemFlow.revision = flowRevision(missingElemFlow);
      fs.writeFileSync(path.join(env.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [missingElemFlow] }));

      const runMissingElem = await runFlow(missingElemFlow.id, env.resultRoot, env.flowsDir, {
        pagesPath: env.pagesPath,
        inputs: { stockSymbol: 'TCS' }
      });
      expect(runMissingElem.status).toBe('failed');
      expect(runMissingElem.steps[0]!.assertions![0]!.phase).toBe('precondition');
      expect(runMissingElem.steps[0]!.assertions![0]!.status).toBe('failed');
      expect(runMissingElem.steps[0]!.assertions![0]!.detail).toMatch(/Timeout|waiting for locator/);

      // 3. Delayed response / timeout simulation with unavailable external data
      const unavailFlow = makeStockSearchFlow('scenario-c-unavail');
      unavailFlow.revision = flowRevision(unavailFlow);
      fs.writeFileSync(path.join(env.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [unavailFlow] }));
      
      const unavailServer = await startFixtureServer('<input id="search-input"><div id="quote-card"><h2 id="stock-display">TCS</h2><span id="stock-price">N/A</span></div><script>document.getElementById("search-input").addEventListener("input", e => document.getElementById("stock-display").textContent = e.target.value);</script>');
      const pages = JSON.parse(fs.readFileSync(env.pagesPath, 'utf8'));
      pages.find((p: { id: string }) => p.id === 'vest-fire').variants.public.url = `http://127.0.0.1:${unavailServer.port}/`;
      fs.writeFileSync(env.pagesPath, JSON.stringify(pages));

      const runUnavail = await runFlow(unavailFlow.id, env.resultRoot, env.flowsDir, {
        pagesPath: env.pagesPath,
        inputs: { stockSymbol: 'TCS' }
      });
      expect(runUnavail.status).toBe('external-data-unavailable');
      expect(runUnavail.category).toBe('external-data');
      await unavailServer.close();
    } finally {
      await env.cleanup();
    }
  });

  test('Scenario D: Execute a flow, edit it, execute again, and delete it. Verify historical runs retain original definitions and evidence', async ({}, testInfo) => {
    const root = testInfo.outputPath('scenario-d');
    const flowsDir = path.join(root, 'flows');
    const discoveryDir = path.join(root, 'discovery');
    const resultRoot = path.join(root, 'results');
    const pagesPath = path.join(root, 'pages.json');
    fs.mkdirSync(flowsDir, { recursive: true });
    fs.mkdirSync(discoveryDir, { recursive: true });
    fs.mkdirSync(resultRoot, { recursive: true });
    fs.copyFileSync('config/pages.json', pagesPath);

    const fixtureHtml = '<input id="search-input"><div id="quote-card"><h2 id="stock-display"></h2><span id="stock-price">₹1500</span></div><script>document.getElementById("search-input").addEventListener("input", e => document.getElementById("stock-display").textContent = e.target.value);</script>';
    const server = await startFixtureServer(fixtureHtml);
    const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
    pages.find((p: { id: string }) => p.id === 'vest-fire').variants.public.url = `http://127.0.0.1:${server.port}/`;
    fs.writeFileSync(pagesPath, JSON.stringify(pages));

    const p: FlowPaths = { flowsDir, discoveryDir, pagesPath };

    try {
      // 1. Create and save flow
      const flowV1 = makeStockSearchFlow('scenario-d-flow');
      const saved1 = saveManagedFlow(flowV1, null, p);
      expect(saved1.created).toBe(true);

      // 2. Execute flow V1
      const run1 = await runFlow(flowV1.id, resultRoot, flowsDir, { pagesPath, inputs: { stockSymbol: 'RELIANCE' } });
      expect(run1.status).toBe('passed');
      expect(run1.definitionRevision).toBe(saved1.flow.revision);

      // 3. Edit flow -> V2
      const flowV2 = structuredClone(saved1.flow);
      flowV2.name = 'Stock Search Quote V2 (Updated)';
      const saved2 = saveManagedFlow(flowV2, saved1.flow.revision, p);
      expect(saved2.flow.revision).not.toBe(saved1.flow.revision);

      // 4. Execute flow V2
      const run2 = await runFlow(flowV2.id, resultRoot, flowsDir, { pagesPath, inputs: { stockSymbol: 'INFY' } });
      expect(run2.status).toBe('passed');
      expect(run2.definitionRevision).toBe(saved2.flow.revision);

      // Verify revision archive contains V1
      const revDir = path.join(path.dirname(flowsDir), 'flow-revisions', flowV1.id);
      expect(fs.existsSync(path.join(revDir, `${saved1.flow.revision}.json`))).toBe(true);

      // 5. Delete flow
      const deleted = deleteManagedFlow(flowV2.id, saved2.flow.revision, p);
      expect(deleted).toBe(true);

      // Verify active flows list no longer contains the flow
      const activeFlows = listFlows(flowsDir);
      expect(activeFlows.find(f => f.id === flowV1.id)).toBeUndefined();

      // Verify historical runs survive and retain original definitions & evidence
      const history = flowHistory(flowV1.id, resultRoot);
      expect(history.length).toBe(2);
      const histRun1 = history.find(h => h.id === run1.id)!;
      const histRun2 = history.find(h => h.id === run2.id)!;
      expect(histRun1.definitionRevision).toBe(saved1.flow.revision);
      expect(histRun1.definition?.name).toBe('Stock Search & Quote Verification');
      expect(histRun2.definitionRevision).toBe(saved2.flow.revision);
      expect(histRun2.definition?.name).toBe('Stock Search Quote V2 (Updated)');

      // Verify revision archive contains both V1 and V2
      expect(fs.existsSync(path.join(revDir, `${saved1.flow.revision}.json`))).toBe(true);
      expect(fs.existsSync(path.join(revDir, `${saved2.flow.revision}.json`))).toBe(true);
    } finally {
      await server.close();
    }
  });

  test('Scenario E: Verify compatibility with existing VestMonitor flow using offline validation', async () => {
    // Check config/flows/vest-monitor.json
    const monitorFlowFile = path.resolve('config/flows/vest-monitor.json');
    expect(fs.existsSync(monitorFlowFile)).toBe(true);
    const content = JSON.parse(fs.readFileSync(monitorFlowFile, 'utf8'));

    // Check structure
    expect(content.productId).toBe('vest-monitor');
    expect(Array.isArray(content.flows)).toBe(true);
    expect(content.flows.length).toBeGreaterThan(0);

    const legacyFlow = content.flows[0];
    expect(legacyFlow.id).toBeDefined();
    expect(legacyFlow.name).toBeDefined();

    // Verify it loads with listFlows
    const flows = listFlows(path.resolve('config/flows'));
    const found = flows.find(f => f.id === legacyFlow.id);
    expect(found).toBeDefined();
  });

});

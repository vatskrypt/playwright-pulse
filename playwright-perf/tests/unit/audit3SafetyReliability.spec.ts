import { test, expect, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { executeUnifiedAction, executeUnifiedSteps, FlowExecutionError } from '../../src/unifiedFlowExecution.ts';
import { bindFlowValues } from '../../src/flowValues.ts';
import { flowRevision, validateFlowDefinition } from '../../src/flowValidation.ts';
import { runFlow, flowHistory } from '../../src/flows.ts';
import { saveManagedFlow, deleteManagedFlow, type FlowPaths } from '../../src/flowManagement.ts';
import { applyDiagnosisSuggestions } from '../../src/flowMaintenance.ts';
import { diagnoseFlowRun, type DiagnosisProvider } from '../../src/aiFlowDiagnosis.ts';
import { generateAiFlow, type AiFlowProvider } from '../../src/aiFlowGeneration.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';
import type { ApprovedInteraction } from '../../src/interactionApproval.ts';

const criterion = { source: 'user-defined' as const, verified: true };

async function startServer(html: string) {
  let currentHtml = html;
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(currentHtml);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Could not bind port');
  return {
    port: addr.port,
    setHtml: (h: string) => { currentHtml = h; },
    close: () => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()))
  };
}

async function createEnv(testInfo: TestInfo, initialHtml: string) {
  const srv = await startServer(initialHtml);
  const root = testInfo.outputPath('audit3-env');
  fs.mkdirSync(root, { recursive: true });
  const pagesPath = path.join(root, 'pages.json');
  const pages = JSON.parse(fs.readFileSync('config/pages.json', 'utf8'));
  const vestFire = pages.find((p: { id: string }) => p.id === 'vest-fire');
  vestFire.variants.public.url = `http://127.0.0.1:${srv.port}/`;
  fs.writeFileSync(pagesPath, JSON.stringify(pages, null, 2));

  const flowsDir = path.join(root, 'flows');
  const discoveryDir = path.join(root, 'discovery');
  const resultRoot = path.join(root, 'runs');
  fs.mkdirSync(flowsDir, { recursive: true });
  fs.mkdirSync(discoveryDir, { recursive: true });
  fs.mkdirSync(resultRoot, { recursive: true });

  const paths: FlowPaths = { pagesPath, flowsDir, discoveryDir };
  const approvalsPath = path.join(root, 'approvals.json');
  fs.writeFileSync(approvalsPath, '[]');

  return {
    paths,
    resultRoot,
    approvalsPath,
    setHtml: srv.setHtml,
    close: async () => { await srv.close(); }
  };
}

test.describe('Audit 3 Safety, Security, Edge Cases & Final Integration', () => {

  test('Safety 1: Hard block on financial transactions, submit, login, and payments on local and simulated production', async ({ page }) => {
    await page.setContent(`
      <form id="trade-form">
        <button id="btn-buy" type="button">Buy Stock</button>
        <button id="btn-sell" type="button">Sell Holding</button>
        <button id="btn-pay" type="button">Pay ₹5,000</button>
        <button id="btn-otp" type="button">Submit OTP</button>
        <button id="btn-withdraw" type="button">Withdraw Funds</button>
        <button id="btn-del" type="button">Delete Account</button>
        <input id="pwd-field" type="password">
        <button id="btn-submit" type="submit">Submit Trade</button>
      </form>
    `);

    const flow: FlowDefinitionV1 = {
      schemaVersion: 1, id: 'safety-check', revision: '', productId: 'vest-fire', name: 'Safety',
      description: 'Check blocks', mode: 'public', source: 'manual', lifecycle: 'draft',
      parameters: [], generators: [], steps: []
    };
    flow.revision = flowRevision(flow);
    const bindings = bindFlowValues(flow, {});

    const targets = ['#btn-buy', '#btn-sell', '#btn-pay', '#btn-otp', '#btn-withdraw', '#btn-del', '#btn-submit', '#pwd-field'];
    for (const target of targets) {
      await expect(executeUnifiedAction(page, flow, { kind: 'click', target }, bindings, [], false))
        .rejects.toThrow(/prohibited/i);
    }
  });

  test('Safety 2: Production safety fails closed when permissions, unverified criteria, or approvals are missing', async ({ page }) => {
    await page.setContent('<button id="toggle">Toggle View</button><div id="view" hidden>Ready</div>');
    const flow: FlowDefinitionV1 = {
      schemaVersion: 1, id: 'prod-approval-check', revision: '', productId: 'vest-fire', name: 'Prod approval',
      description: 'Prod check', mode: 'public', source: 'manual', lifecycle: 'draft',
      parameters: [], generators: [], steps: [
        {
          id: 'step-toggle',
          name: 'Toggle',
          risk: 'read-only',
          action: { kind: 'click', target: '#toggle', approvalId: 'unapproved-id', operation: 'toggle' },
          expectedTransition: [{ kind: 'visible', target: '#view', criterion: { source: 'observed', verified: false } }]
        }
      ]
    };
    flow.revision = flowRevision(flow);

    // 1. In draft mode on simulated production, executeUnifiedSteps must reject
    const bindings = bindFlowValues(flow, {});
    const results: any[] = [];
    await expect(executeUnifiedSteps(page, flow, bindings, [], true, results))
      .rejects.toThrow(/Draft flow cannot run against production/i);

    // 2. In reviewed mode without valid approval, executeUnifiedSteps must reject
    flow.lifecycle = 'reviewed';
    flow.revision = flowRevision(flow);
    await expect(executeUnifiedSteps(page, flow, bindings, [], true, results))
      .rejects.toThrow(/Unverified criterion cannot run against production|external approval/i);
  });

  test('Security 1: Prevention of path traversal, arbitrary JavaScript injection, and parameter tampering', async () => {
    const products = [{ id: 'vest-fire', modes: ['public', 'auth'] }];

    // 1. Path traversal in flow ID
    const traversalFlow: any = {
      schemaVersion: 1,
      id: '../../etc/passwd',
      revision: '',
      productId: 'vest-fire',
      name: 'Path Traversal',
      description: 'Attack',
      mode: 'public',
      source: 'manual',
      lifecycle: 'draft',
      parameters: [],
      generators: [],
      steps: [{ id: 'step1', name: 'Step 1', risk: 'read-only' }]
    };
    const valTraversal = validateFlowDefinition(traversalFlow, products);
    expect(valTraversal.valid).toBe(false);
    expect(valTraversal.errors.some(e => e.code === 'invalid-id')).toBe(true);

    // 2. JavaScript execution injection in action
    const jsFlow: any = {
      schemaVersion: 1,
      id: 'js-injection',
      revision: '',
      productId: 'vest-fire',
      name: 'JS Injection',
      description: 'Attack',
      mode: 'public',
      source: 'manual',
      lifecycle: 'draft',
      parameters: [],
      generators: [],
      steps: [{
        id: 'step1',
        name: 'Step 1',
        risk: 'read-only',
        action: { kind: 'evaluate', script: 'alert(1)' }
      }]
    };
    const valJs = validateFlowDefinition(jsFlow, products);
    expect(valJs.valid).toBe(false);
    expect(valJs.errors.some(e => e.code === 'unsupported-action')).toBe(true);

    // 3. Sensitive fixed values or parameters
    const sensitiveParamFlow: any = {
      schemaVersion: 1,
      id: 'param-leak',
      revision: '',
      productId: 'vest-fire',
      name: 'Param Leak',
      description: 'Attack',
      mode: 'public',
      source: 'manual',
      lifecycle: 'draft',
      parameters: [{ name: 'otp', type: 'string', purpose: 'configurable', default: 'secret token' }],
      generators: [],
      steps: [{ id: 'step1', name: 'Step 1', risk: 'read-only', assertions: [{ kind: 'visible', target: '#view', criterion }] }]
    };
    const valParam = validateFlowDefinition(sensitiveParamFlow, products);
    expect(valParam.valid).toBe(false);
    expect(valParam.errors.some(e => e.code === 'sensitive-value')).toBe(true);
  });

  test('Edge Cases: Special characters, Unicode text, currency formatting, zero, and decimals', async ({}, testInfo) => {
    const html = `
      <div id="container">
        <output id="currency">₹ 2,45,000.50</output>
        <output id="unicode">निफ़्टी 50 — Reliance Ltd.™</output>
        <output id="zero">0%</output>
        <output id="negative">-15.75</output>
      </div>
    `;
    const env = await createEnv(testInfo, html);

    const edgeFlow: FlowDefinitionV1 = {
      schemaVersion: 1,
      id: 'edge-cases-flow',
      revision: '',
      productId: 'vest-fire',
      name: 'Edge Cases Verification',
      description: 'Verify numeric parsing and Unicode handling',
      mode: 'public',
      source: 'manual',
      lifecycle: 'draft',
      parameters: [],
      generators: [],
      steps: [
        {
          id: 'verify-edge',
          name: 'Verify Values',
          risk: 'read-only',
          assertions: [
            { kind: 'number', target: '#currency', min: 200000, max: 300000, criterion },
            { kind: 'text', target: '#unicode', pattern: 'निफ़्टी 50 — Reliance Ltd.™', criterion },
            { kind: 'number', target: '#zero', min: 0, max: 10, criterion },
            { kind: 'number', target: '#negative', min: -20, max: 0, criterion }
          ]
        }
      ]
    };
    edgeFlow.revision = flowRevision(edgeFlow);
    fs.writeFileSync(path.join(env.paths.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [edgeFlow] }));

    try {
      const run = await runFlow(edgeFlow.id, env.resultRoot, env.paths.flowsDir, { pagesPath: env.paths.pagesPath });
      expect(run.status).toBe('passed');
      expect(run.steps[0].assertions?.every(a => a.status === 'passed')).toBe(true);
    } finally {
      await env.close();
    }
  });

  test('Section 8 End-to-End Complete Lifecycle: AI Explore -> Review -> Execute -> Regress -> Diagnose -> Maintain', async ({ browser }, testInfo) => {
    // 1. Initial working application
    const goodHtml = `
      <div>
        <input id="symbol-input" aria-label="Stock Symbol" name="symbol-input">
        <output id="quote-price">₹1,250.00</output>
        <output id="quote-symbol"></output>
        <script>
          document.getElementById('symbol-input').oninput = e => {
            document.getElementById('quote-symbol').textContent = e.target.value.toUpperCase();
          };
        </script>
      </div>
    `;
    const env = await createEnv(testInfo, goodHtml);

    try {
      // 2. AI Flow Generation via Mock Provider
      const provider: AiFlowProvider = {
        name: 'e2e-ai-provider',
        async generate(input) {
          const data = JSON.parse(input.user);
          if (input.system.includes('next single')) {
            const completed = data.completed as Array<any>;
            if (!completed.length) {
              const inputCandidate = data.candidates.find((c: any) => c.selector === '#symbol-input') ?? data.candidates[0];
              return JSON.stringify({ steps: [{ candidateId: inputCandidate.id, action: 'fill', value: 'TCS' }] });
            }
            return JSON.stringify({ steps: [] });
          }
          const matched = data.suggestions.filter((s: any) => s.target === '#quote-symbol');
          return JSON.stringify({
            name: 'Stock Search & Quote E2E',
            description: 'Automated functional test for stock search and price check',
            checks: data.steps.map((st: any) => ({ stepId: st.id, suggestionIds: matched.map((m: any) => m.id) })),
            assumptions: ['Symbol display matches the parameter']
          });
        }
      };

      const aiResult = await generateAiFlow({
        productId: 'vest-fire',
        mode: 'public',
        operation: 'Search for stock symbol and verify display'
      }, {
        provider,
        paths: env.paths,
        approvalsPath: env.approvalsPath,
        browser
      });

      expect(aiResult.flow.source).toBe('ai-generated');
      expect(aiResult.flow.lifecycle).toBe('draft');

      // 3. Human Review & Refinement (setting read-only, verified assertions, adding price range check)
      const reviewed = structuredClone(aiResult.flow);
      for (const step of reviewed.steps) {
        step.risk = 'read-only';
        for (const check of step.preconditions ?? []) check.criterion = { source: 'user-defined', verified: true };
        for (const check of step.expectedTransition ?? []) check.criterion = { source: 'user-defined', verified: true };
      }
      reviewed.steps[0].assertions = [
        { kind: 'number', target: '#quote-price', min: 1000, max: 2000, criterion }
      ];
      reviewed.revision = flowRevision(reviewed);

      // 4. Save definition
      fs.writeFileSync(path.join(env.paths.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [reviewed] }));

      // 5. Execute without AI across 2 symbols
      const runSymbol1 = await runFlow(reviewed.id, env.resultRoot, env.paths.flowsDir, {
        pagesPath: env.paths.pagesPath,
        inputs: { stockSymbol: 'INFY' }
      });
      expect(runSymbol1.status).toBe('passed');

      const runSymbol2 = await runFlow(reviewed.id, env.resultRoot, env.paths.flowsDir, {
        pagesPath: env.paths.pagesPath,
        inputs: { stockSymbol: 'TCS' }
      });
      expect(runSymbol2.status).toBe('passed');

      // 6. Introduce deliberate regression (corrupt price quote to ₹50)
      env.setHtml(`
        <div>
          <input id="symbol-input" aria-label="Stock Symbol">
          <output id="quote-price">₹50.00</output>
          <output id="quote-symbol"></output>
          <script>
            document.getElementById('symbol-input').oninput = e => {
              document.getElementById('quote-symbol').textContent = e.target.value.toUpperCase();
            };
          </script>
        </div>
      `);

      const regressedRun = await runFlow(reviewed.id, env.resultRoot, env.paths.flowsDir, {
        pagesPath: env.paths.pagesPath,
        inputs: { stockSymbol: 'INFY' }
      });
      expect(regressedRun.status).toBe('failed');
      expect(regressedRun.category).toBe('application');

      // 7. AI Diagnosis on regressed run
      const diagProvider: DiagnosisProvider = {
        name: 'e2e-diag',
        async generate(input) {
          const data = JSON.parse(input.user);
          const stepEv = data.evidence.find((e: any) => e.source.startsWith('step:')).id;
          return JSON.stringify({
            category: 'application-regression',
            confidence: 'high',
            summary: 'Price dropped to ₹50.00, below min threshold 1000',
            uncertainty: [],
            affectedSteps: [data.definition.steps[0].id],
            evidenceIds: [stepEv],
            suggestions: [
              {
                kind: 'manual-review',
                stepId: data.definition.steps[0].id,
                summary: 'Price regression detected; do not weaken criteria',
                reason: 'Threshold violated',
                evidenceIds: [stepEv]
              }
            ]
          });
        }
      };

      const diagnosis = await diagnoseFlowRun(reviewed.id, regressedRun.id, diagProvider, {
        resultRoot: env.resultRoot,
        paths: env.paths
      });
      expect(diagnosis.category).toBe('application-regression');

      // 8. Maintenance invariant check: applying suggestion does not weaken criteria
      const draft = applyDiagnosisSuggestions(diagnosis, [diagnosis.suggestions[0].id], reviewed);
      expect(draft.steps[0].assertions).toEqual(reviewed.steps[0].assertions); // Assertions strictly preserved!
      expect(draft.lifecycle).toBe('draft');
    } finally {
      await env.close();
    }
  });

});

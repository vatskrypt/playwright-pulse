import { test, expect, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { flowRevision } from '../../src/flowValidation.ts';
import { flowHistory, runFlow } from '../../src/flows.ts';
import { bindFlowValues } from '../../src/flowValues.ts';
import { assertPassedDependencies, checkUnifiedAssertion, executeUnifiedAction, executeUnifiedSteps, productionFlowApprovalIssues, productionFlowApprovalStatus, type FlowStepResult } from '../../src/unifiedFlowExecution.ts';
import type { ApprovedInteraction } from '../../src/interactionApproval.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';
import { createJourneyApproval } from '../../src/journeyApproval.ts';

const criterion = { source: 'user-defined' as const, verified: true };
test('step dependencies require an earlier passed result', () => {
  const step = { dependsOn: ['search'] };
  expect(() => assertPassedDependencies(step, [{ id: 'search', status: 'passed' }])).not.toThrow();
  expect(() => assertPassedDependencies(step, [])).toThrow('Required earlier step search has not passed');
  expect(() => assertPassedDependencies(step, [{ id: 'search', status: 'failed' }])).toThrow('Required earlier step search has not passed');
});
const flow = (): FlowDefinitionV1 => {
  const f: FlowDefinitionV1 = {
    schemaVersion: 1, id: 'local-stock-search', revision: '', productId: 'vest-fire', name: 'Search stock',
    description: 'Local fixture stock search', mode: 'public', source: 'manual', lifecycle: 'draft',
    parameters: [{ name: 'stockSymbol', type: 'string', purpose: 'configurable', required: true }], generators: [],
    steps: [
      { id: 'search', name: 'Search', risk: 'read-only', preconditions: [{ kind: 'visible', target: '#search', criterion }],
        action: { kind: 'fill', target: '#search', value: { kind: 'parameter', name: 'stockSymbol' } },
        expectedTransition: [{ kind: 'text', target: '#result', pattern: { kind: 'parameter', name: 'stockSymbol' }, criterion }],
        captures: [{ name: 'shownSymbol', locator: { target: '#result' }, type: 'text' }] },
      { id: 'verify', name: 'Verify market display', risk: 'read-only', dependsOn: ['search'], assertions: [
        { kind: 'text', target: '#result', pattern: { kind: 'captured', name: 'shownSymbol' }, criterion },
        { kind: 'number', target: '#price', min: 100, max: 200, unavailablePattern: 'data unavailable', criterion },
        { kind: 'consistent', target: '#price', other: { target: '#mirror' }, tolerance: 1, criterion },
      ], postconditions: [{ kind: 'visible', target: '#result', criterion }] },
    ],
  };
  f.revision = flowRevision(f);
  return f;
};

async function fixture(testInfo: TestInfo, definition: FlowDefinitionV1, html?: string, status = 200) {
  const server = http.createServer((_req, response) => {
    response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(html ?? '<input id="search"><output id="result"></output><span id="price">₹150.25</span><span id="mirror">₹150.50</span><script>document.querySelector("#search").addEventListener("input", e => { document.querySelector("#result").textContent = e.target.value; });</script>');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture port unavailable');
  const dir = testInfo.outputPath('definitions');
  const resultRoot = testInfo.outputPath('runs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [definition] }));
  const pages = JSON.parse(fs.readFileSync('config/pages.json', 'utf8'));
  pages.find((p: { id: string }) => p.id === 'vest-fire').variants.public.url = `http://127.0.0.1:${address.port}/`;
  const pagesPath = testInfo.outputPath('pages.json');
  fs.writeFileSync(pagesPath, JSON.stringify(pages));
  return { dir, resultRoot, pagesPath, close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}

test('parameterized local search passes action, assertions, capture, history and exact revision', async ({}, testInfo) => {
  const definition = flow();
  const setup = await fixture(testInfo, definition);
  try {
    const result = await runFlow(definition.id, setup.resultRoot, setup.dir, { pagesPath: setup.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(result.status, result.reason).toBe('passed');
    expect(result.steps[0].action?.status).toBe('passed');
    expect(result.steps[0].assertions?.map(a => a.status)).toEqual(['passed','passed']);
    expect(result.steps[1].assertions?.map(a => a.status)).toEqual(['passed','passed','passed','passed']);
    expect(result.steps.every(s => (s.durationMs ?? -1) >= 0)).toBe(true);
    expect(result.definitionRevision).toBe(definition.revision);
    expect(result.definition).toEqual(definition);
    expect(JSON.stringify(result)).not.toContain('TCS');
    expect(flowHistory(definition.id, setup.resultRoot)[0].id).toBe(result.id);
  } finally { await setup.close(); }
});

test('failed assertion is separate from completed action and keeps screenshot and trace', async ({}, testInfo) => {
  const definition = flow();
  definition.steps[1].assertions![1].min = 0;
  definition.steps[1].assertions![1].max = 120;
  definition.revision = flowRevision(definition);
  const setup = await fixture(testInfo, definition);
  try {
    const result = await runFlow(definition.id, setup.resultRoot, setup.dir, { pagesPath: setup.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(result.status).toBe('failed');
    expect(result.category).toBe('application');
    expect(result.steps[0].action?.status).toBe('passed');
    expect(result.steps[1].assertions?.some(a => a.status === 'failed')).toBe(true);
    expect(result.screenshot && fs.existsSync(path.join(setup.resultRoot, result.screenshot))).toBe(true);
    expect(result.trace && fs.existsSync(path.join(setup.resultRoot, result.trace))).toBe(true);
  } finally { await setup.close(); }
});

test('prohibited action is blocked before interaction', async ({}, testInfo) => {
  const definition = flow();
  definition.steps[0].risk = 'financial';
  definition.revision = flowRevision(definition);
  const setup = await fixture(testInfo, definition);
  try {
    const result = await runFlow(definition.id, setup.resultRoot, setup.dir, { pagesPath: setup.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(result.status).toBe('blocked');
    expect(result.category).toBe('approval');
    expect(result.steps[0].action).toBeUndefined();
  } finally { await setup.close(); }
});

test('unsupported action and stale revision are invalid definitions', async ({}, testInfo) => {
  const definition = flow();
  (definition.steps[0].action as unknown as { kind: string }).kind = 'evaluate';
  definition.revision = flowRevision(definition);
  const setup = await fixture(testInfo, definition);
  try {
    const result = await runFlow(definition.id, setup.resultRoot, setup.dir, { pagesPath: setup.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(result.status).toBe('invalid-definition');
    expect(result.reason).toContain('not supported by existing Playwright interaction primitives');
    expect(result.steps).toHaveLength(0);
  } finally { await setup.close(); }
});

test('external data unavailability is distinct from assertion failure', async ({}, testInfo) => {
  const setup = await fixture(testInfo, flow(), '<input id="search"><output id="result"></output><span id="price">Data unavailable</span><span id="mirror">₹150</span><script>document.querySelector("#search").addEventListener("input", e => document.querySelector("#result").textContent = e.target.value)</script>');
  try {
    const result = await runFlow('local-stock-search', setup.resultRoot, setup.dir, { pagesPath: setup.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(result.status).toBe('external-data-unavailable');
    expect(result.category).toBe('external-data');
  } finally { await setup.close(); }
});

test('production approval is required before click or value entry on a local fixture page', async ({ page }) => {
  const definition = flow();
  const bindings = bindFlowValues(definition, { stockSymbol: 'TCS' });
  await page.setContent('<button id="open">Open</button><input id="search">');
  await expect(executeUnifiedAction(page, definition, { kind: 'click', target: '#open' }, bindings, [], true)).rejects.toThrow('external approval');
  await expect(executeUnifiedAction(page, definition, { kind: 'fill', target: '#search', value: { kind: 'parameter', name: 'stockSymbol' } }, bindings, [], true)).rejects.toThrow('value entry');
  expect(await page.locator('#search').inputValue()).toBe('');
});

test('production readiness names missing approval and unsupported value entry', () => {
  const definition = flow();
  definition.lifecycle = 'reviewed';
  definition.steps.unshift({ id: 'open', name: 'Open Blueprint', risk: 'read-only', action: { kind: 'click', target: '#open' }, expectedTransition: [{ kind: 'visible', target: '#panel', criterion }] });
  const issues = productionFlowApprovalIssues(definition, []);
  expect(issues[0]).toContain('Open Blueprint (open): external approval ID and operation are required');
  expect(issues[1]).toContain('Search (search): production value entry and focus are unsupported');
  expect(productionFlowApprovalStatus(definition, [])).toBe('blocked');
});

test('initial non-read-only request is blocked before flow actions', async ({}, testInfo) => {
  const html = '<input id="search"><output id="result"></output><span id="price">150</span><span id="mirror">150</span><script>fetch("/mutate", { method: "POST", body: "x" }); document.querySelector("#search").addEventListener("input", e => document.querySelector("#result").textContent = e.target.value)</script>';
  const setup = await fixture(testInfo, flow(), html);
  try {
    const result = await runFlow('local-stock-search', setup.resultRoot, setup.dir, { pagesPath: setup.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(result.status).toBe('blocked');
    expect(result.category).toBe('approval');
    expect(result.steps[0]?.action).toBeUndefined();
  } finally { await setup.close(); }
});

test('frame-scoped actions and visible/hidden assertions use the shared locator path', async ({ page }) => {
  const definition = flow();
  const bindings = bindFlowValues(definition, { stockSymbol: 'TCS' });
  await page.setContent('<iframe id="child" srcdoc="<button id=toggle onclick=\'document.querySelector(&quot;#panel&quot;).hidden = false\'>Open</button><div id=panel hidden>Ready</div>"></iframe>');
  const panel = { target: '#panel', framePath: ['iframe#child'], criterion };
  await checkUnifiedAssertion(page, { ...panel, kind: 'hidden' }, bindings);
  await executeUnifiedAction(page, definition, { kind: 'click', target: '#toggle', framePath: ['iframe#child'] }, bindings, [], false);
  await checkUnifiedAssertion(page, { ...panel, kind: 'visible' }, bindings);
});

test('recorded draft with unverified observation cannot execute', async ({}, testInfo) => {
  const definition = JSON.parse(fs.readFileSync('config/flow-examples/converted-stock-search.json', 'utf8'));
  const dir = testInfo.outputPath('recorded-draft');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'vest-monitor.json'), JSON.stringify({ productId: 'vest-monitor', flows: [definition] }));
  const result = await runFlow(definition.id, testInfo.outputPath('recorded-results'), dir);
  expect(result.status).toBe('invalid-definition');
  expect(result.steps).toHaveLength(0);
  expect(result.trace).toBeUndefined();
});

test('login, transaction and prompt submission controls are blocked before a click', async ({ page }) => {
  const definition = flow();
  const bindings = bindFlowValues(definition, { stockSymbol: 'TCS' });
  await page.setContent('<button id="login">Sign in</button><button id="buy">Buy stock</button><button id="send">Send prompt</button>');
  for (const target of ['#login', '#buy', '#send']) {
    await expect(executeUnifiedAction(page, definition, { kind: 'click', target }, bindings, [], false)).rejects.toThrow('prohibited');
  }
});

test('exact external approval and verified transition permit a read-only click on a local page', async ({ page }) => {
  const definition = flow();
  definition.lifecycle = 'reviewed';
  definition.steps = [{ id: 'open', name: 'Open panel', risk: 'read-only', action: { kind: 'click', target: '#open', approvalId: 'approved-open', operation: 'open panel' }, expectedTransition: [{ kind: 'visible', target: '#panel', criterion }] }];
  definition.revision = flowRevision(definition);
  const approval: ApprovedInteraction = { id: 'approved-open', approval: 'approved', page: 'vest-fire', variant: 'public', selector: '#open', frame: 'main', action: 'click', expectedState: { selector: '#panel', state: 'visible' }, productionEligible: true, allowedOperations: ['open panel'], prohibitedOperations: [], safety: 'changes-ui-state' };
  await page.setContent('<button id="open" onclick="document.querySelector(\'#panel\').hidden=false">Open</button><div id="panel" hidden>Panel</div>');
  const results: FlowStepResult[] = [];
  await executeUnifiedSteps(page, definition, bindFlowValues(definition, { stockSymbol: 'TCS' }), [approval], true, results);
  expect(results[0].action?.status).toBe('passed');
  expect(results[0].assertions[0].status).toBe('passed');
  await expect(page.locator('#panel')).toBeVisible();
});

test('journey revision approval runs a bounded fill and click without step approval IDs', async ({ page }) => {
  const definition = flow();
  definition.lifecycle = 'reviewed';
  definition.parameters[0].default = 'TCS';
  definition.steps = [
    { id: 'enter', name: 'Enter symbol', risk: 'read-only', action: { kind: 'fill', target: '#search', value: { kind: 'parameter', name: 'stockSymbol' } }, expectedTransition: [{ kind: 'text', target: '#search', attribute: 'value', pattern: 'TCS', criterion }] },
    { id: 'open', name: 'Open results', risk: 'read-only', action: { kind: 'click', target: '#open' }, expectedTransition: [{ kind: 'visible', target: '#panel', criterion }] },
  ];
  definition.revision = flowRevision(definition);
  const approval = createJourneyApproval(definition, 'Tester', 'https://vestmind.in/test', 'test-account', [{ stepId: 'enter', target: '#search', allowedType: 'enum', allowedValues: ['TCS'] }]);
  await page.setContent('<input id="search"><button id="open" onclick="document.querySelector(\'#panel\').hidden=false">Open</button><div id="panel" hidden>Results</div>');
  const results: FlowStepResult[] = [];
  await executeUnifiedSteps(page, definition, bindFlowValues(definition), [], true, results, approval);
  expect(results.map(result => result.status)).toEqual(['passed', 'passed']);
  await expect(page.locator('#panel')).toBeVisible();
});

test('computed assertion verifies mathematical expressions with tolerance', async ({ page }) => {
  await page.setContent(`
    <div id="initial-balance">₹4,000</div>
    <div id="final-balance">₹6,000</div>
    <div id="off-balance">₹7,500</div>
  `);

  const bindings = {
    parameters: { deposit: '2000' },
    captured: { initialBalance: 4000 },
    generated: {}
  };

  // Test 1: Passing computed assertion: captured.initialBalance + parameter.deposit = 6000
  await expect(
    checkUnifiedAssertion(
      page,
      {
        kind: 'computed',
        target: '#final-balance',
        expression: 'captured.initialBalance + parameter.deposit',
        tolerance: 5,
        criterion
      },
      bindings
    )
  ).resolves.toBeUndefined();

  // Test 2: Failing computed assertion when value is outside tolerance
  await expect(
    checkUnifiedAssertion(
      page,
      {
        kind: 'computed',
        target: '#off-balance',
        expression: 'captured.initialBalance + parameter.deposit',
        tolerance: 5,
        criterion
      },
      bindings
    )
  ).rejects.toThrow(/Computed value mismatch/);
});

test('unavailable page response is an environmental blocker', async ({}, testInfo) => {
  const setup = await fixture(testInfo, flow(), 'Unavailable', 503);
  try {
    const result = await runFlow('local-stock-search', setup.resultRoot, setup.dir, { pagesPath: setup.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(result.status).toBe('blocked');
    expect(result.category).toBe('environment');
    expect(result.reason).toContain('HTTP 503');
  } finally { await setup.close(); }
});

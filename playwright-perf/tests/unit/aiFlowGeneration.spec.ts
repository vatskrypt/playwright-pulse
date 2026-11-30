import { test, expect, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { generateAiFlow, AiFlowGenerationError, type AiFlowProvider } from '../../src/aiFlowGeneration.ts';
import type { FlowPaths } from '../../src/flowManagement.ts';
import { flowRevision } from '../../src/flowValidation.ts';
import { runFlow } from '../../src/flows.ts';

async function fixture(testInfo: TestInfo, html: string) {
  const server = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('No fixture address');
  const root = testInfo.outputPath('ai-flow'); fs.mkdirSync(root, { recursive: true });
  const pagesPath = path.join(root, 'pages.json');
  const pages = JSON.parse(fs.readFileSync('config/pages.json', 'utf8'));
  pages.find((item: { id: string }) => item.id === 'vest-fire').variants.public.url = `http://127.0.0.1:${address.port}/`;
  fs.writeFileSync(pagesPath, JSON.stringify(pages));
  const paths: FlowPaths = { pagesPath, flowsDir: path.join(root, 'flows'), discoveryDir: path.join(root, 'discovery') };
  fs.mkdirSync(paths.flowsDir); fs.mkdirSync(paths.discoveryDir);
  const approvalsPath = path.join(root, 'approvals.json'); fs.writeFileSync(approvalsPath, '[]');
  return { paths, approvalsPath, close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}
const request = { productId: 'vest-fire', mode: 'public' as const, operation: 'Open search and look up a stock symbol', expectedBehavior: 'The search panel opens and the result shows the entered symbol' };

test('AI generates a parameterized, unapproved draft from local discovery and observed checks', async ({ browser }, testInfo) => {
  const local = await fixture(testInfo, '<button id="open" type="button" onclick="document.querySelector(\'#panel\').hidden=false">Open search</button><div id="panel" hidden><input id="stock" aria-label="Stock symbol"><output id="result"></output></div><script>document.querySelector("#stock").oninput=e=>document.querySelector("#result").textContent=e.target.value</script>');
  const progress: string[] = [];
  const provider: AiFlowProvider = { name: 'fixture-ai', async generate(input) {
    const data = JSON.parse(input.user);
    if (input.system.includes('next single')) {
      const completed = data.completed as Array<{ selector: string }>;
      if (!completed.length) { const found = data.candidates.find((item: { label: string }) => item.label === 'Open search'); if (!found) throw new Error(`Open candidate missing: ${JSON.stringify(data.candidates)}`); return JSON.stringify({ steps: [{ candidateId: found.id, action: 'click' }] }); }
      if (completed.length === 1) return JSON.stringify({ steps: [{ candidateId: data.candidates.find((item: { label: string }) => item.label === 'Stock symbol').id, action: 'fill', value: 'TCS' }] });
      return JSON.stringify({ steps: [] });
    }
    return JSON.stringify({ name: 'Search stock', description: 'Open stock search and show the selected symbol', checks: data.steps.map((step: { id: string }) => ({ stepId: step.id, suggestionIds: data.suggestions.filter((item: { stepId: string; target: string }) => item.stepId === step.id && ['#panel','#result'].includes(item.target)).map((item: { id: string }) => item.id) })), assumptions: ['Confirm the result identity requirement'] });
  } };
  try {
    const result = await generateAiFlow(request, { provider, paths: local.paths, approvalsPath: local.approvalsPath, browser, onProgress: event => progress.push(event.phase) });
    expect(result.flow.source).toBe('ai-generated');
    expect(result.flow.parameters.some(parameter => parameter.name === 'stockSymbol')).toBe(true);
    expect(result.flow.steps.map(step => step.action?.kind)).toEqual(['click','fill']);
    expect(result.flow.steps[1].dependsOn).toEqual(['recorded-1']);
    expect(result.flow.steps[1].preconditions?.[0].target).toBe(result.flow.steps[1].action?.target);
    expect(result.flow.steps[1].expectedTransition?.some(check => check.target === '#result' && typeof check.pattern === 'object' && check.pattern.kind === 'parameter')).toBe(true);
    expect(result.flow.steps.flatMap(step => step.expectedTransition ?? []).every(check => check.criterion.source === 'observed' && !check.criterion.verified)).toBe(true);
    expect(result.validation.valid).toBe(true);
    expect(result.validation.executable).toBe(false);
    expect(progress).toContain('complete');
    expect(fs.readdirSync(local.paths.flowsDir)).toEqual([]);
    const reviewed = structuredClone(result.flow);
    for (const step of reviewed.steps) {
      step.risk = 'read-only';
      for (const check of step.preconditions ?? []) check.criterion = { source: 'user-defined', verified: true };
      for (const check of step.expectedTransition ?? []) check.criterion = { source: 'user-defined', verified: true };
    }
    reviewed.revision = flowRevision(reviewed);
    fs.writeFileSync(path.join(local.paths.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [reviewed] }));
    const run = await runFlow(reviewed.id, testInfo.outputPath('runs'), local.paths.flowsDir, { pagesPath: local.paths.pagesPath, approvalsPath: local.approvalsPath, inputs: { stockSymbol: 'INFY' } });
    expect(run.status, run.reason).toBe('passed');
    expect(run.definitionRevision).toBe(reviewed.revision);
  } finally { await local.close(); }
});

test('invalid AI output is rejected before any action', async ({ browser }, testInfo) => {
  const local = await fixture(testInfo, '<button id="open">Open</button>');
  try {
    await expect(generateAiFlow(request, { provider: { name: 'bad', generate: async () => '{bad-json' }, paths: local.paths, approvalsPath: local.approvalsPath, browser })).rejects.toMatchObject({ category: 'invalid-output' } satisfies Partial<AiFlowGenerationError>);
  } finally { await local.close(); }
});

test('AI cannot invent an acceptance check after exploration', async ({ browser }, testInfo) => {
  const local = await fixture(testInfo, '<button id="open" type="button" onclick="document.querySelector(\'#panel\').hidden=false">Open search</button><div id="panel" hidden>Ready</div>');
  const provider: AiFlowProvider = { name: 'invented-check', async generate(input) {
    const data = JSON.parse(input.user);
    if (input.system.includes('next single')) return JSON.stringify({ steps: data.completed.length ? [] : [{ candidateId: data.candidates.find((item: { label: string }) => item.label === 'Open search').id, action: 'click' }] });
    return JSON.stringify({ name: 'Invented', description: 'Bad check', checks: [{ stepId: data.steps[0].id, suggestionIds: ['nonexistent-check'] }], assumptions: [] });
  } };
  try { await expect(generateAiFlow(request, { provider, paths: local.paths, approvalsPath: local.approvalsPath, browser })).rejects.toMatchObject({ category: 'invalid-output' } satisfies Partial<AiFlowGenerationError>); }
  finally { await local.close(); }
});

test('AI keeps discovered iframe context in the generated action and check', async ({ browser }, testInfo) => {
  const local = await fixture(testInfo, `<iframe id="child" srcdoc="<button id='open' type='button' onclick=&quot;document.querySelector('#panel').hidden=false&quot;>Open panel</button><div id='panel' hidden>Ready</div>"></iframe>`);
  const provider: AiFlowProvider = { name: 'iframe-fixture', async generate(input) {
    const data = JSON.parse(input.user);
    if (input.system.includes('next single')) return JSON.stringify({ steps: data.completed.length ? [] : [{ candidateId: data.candidates.find((item: { label: string }) => item.label === 'Open panel').id, action: 'click' }] });
    return JSON.stringify({ name: 'Open frame panel', description: 'Open the panel in the child frame', checks: [{ stepId: data.steps[0].id, suggestionIds: data.suggestions.filter((item: { target: string }) => item.target === '#panel').map((item: { id: string }) => item.id) }], assumptions: [] });
  } };
  try {
    const result = await generateAiFlow({ ...request, operation: 'Open panel inside frame' }, { provider, paths: local.paths, approvalsPath: local.approvalsPath, browser });
    expect(result.flow.steps[0].action?.framePath).toEqual(['iframe#child']);
    expect(result.flow.steps[0].expectedTransition?.[0].framePath).toEqual(['iframe#child']);
  } finally { await local.close(); }
});

test('prohibited interaction is blocked before the click', async ({ browser }, testInfo) => {
  const local = await fixture(testInfo, '<button id="delete" type="button" onclick="window.clicked=true">Delete item</button>');
  const provider: AiFlowProvider = { name: 'bad-plan', async generate(input) { const data = JSON.parse(input.user); return JSON.stringify({ steps: [{ candidateId: data.candidates.find((item: { label: string }) => item.label === 'Delete item').id, action: 'click' }] }); } };
  try { await expect(generateAiFlow(request, { provider, paths: local.paths, approvalsPath: local.approvalsPath, browser })).rejects.toMatchObject({ category: 'blocked' } satisfies Partial<AiFlowGenerationError>); }
  finally { await local.close(); }
});

test('cancelled generation stops before exploration actions', async ({ browser }, testInfo) => {
  const local = await fixture(testInfo, '<button id="open">Open</button>');
  const controller = new AbortController();
  const provider: AiFlowProvider = { name: 'cancelling', async generate() { controller.abort(); return JSON.stringify({ steps: [{ candidateId: 'c1', action: 'click' }] }); } };
  try { await expect(generateAiFlow(request, { provider, paths: local.paths, approvalsPath: local.approvalsPath, browser, signal: controller.signal })).rejects.toMatchObject({ category: 'cancelled' } satisfies Partial<AiFlowGenerationError>); }
  finally { await local.close(); }
});

test('production navigation requires explicit opt-in before the provider or browser runs', async ({ browser }, testInfo) => {
  const local = await fixture(testInfo, '<button id="open">Open</button>');
  const pages = JSON.parse(fs.readFileSync(local.paths.pagesPath, 'utf8'));
  pages.find((item: { id: string }) => item.id === 'vest-fire').variants.public.url = 'https://vestmind.in/fire-number';
  fs.writeFileSync(local.paths.pagesPath, JSON.stringify(pages));
  let called = false;
  const provider: AiFlowProvider = { name: 'never', async generate() { called = true; return '{}'; } };
  try {
    await expect(generateAiFlow(request, { provider, paths: local.paths, approvalsPath: local.approvalsPath, browser })).rejects.toMatchObject({ category: 'blocked' } satisfies Partial<AiFlowGenerationError>);
    expect(called).toBe(false);
  } finally { await local.close(); }
});

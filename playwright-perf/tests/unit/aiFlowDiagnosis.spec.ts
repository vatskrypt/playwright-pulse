import { test, expect, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { diagnoseFlowRun, type DiagnosisProvider } from '../../src/aiFlowDiagnosis.ts';
import { applyDiagnosisSuggestions } from '../../src/flowMaintenance.ts';
import { runFlow } from '../../src/flows.ts';
import { flowRevision } from '../../src/flowValidation.ts';
import type { FlowDefinitionV1, FlowStepV1 } from '../../src/flowSchema.ts';

test.setTimeout(90_000);
async function fixture(info: TestInfo, firstHtml: string) {
  let html = firstHtml;
  const server = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('No port');
  const root = info.outputPath('diagnosis'); fs.mkdirSync(root, { recursive: true });
  const pagesPath = path.join(root, 'pages.json');
  const pages = JSON.parse(fs.readFileSync('config/pages.json', 'utf8'));
  pages.find((item: { id: string }) => item.id === 'vest-fire').variants.public.url = `http://127.0.0.1:${address.port}/`;
  fs.writeFileSync(pagesPath, JSON.stringify(pages));
  const flowsDir = path.join(root, 'flows'), discoveryDir = path.join(root, 'discovery'), resultRoot = path.join(root, 'runs');
  fs.mkdirSync(flowsDir); fs.mkdirSync(discoveryDir);
  fs.writeFileSync(path.join(discoveryDir, 'vest-fire.public.json'), JSON.stringify({ mode: 'public', elements: [{ id: 'new', accessibleName: 'Open result', candidateSelectors: [{ selector: '#new', isUnique: true, isUniqueVisible: true }] }] }));
  return { paths: { pagesPath, flowsDir, discoveryDir }, resultRoot, setHtml: (value: string) => { html = value; }, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}
function definition(id: string, step: FlowStepV1): FlowDefinitionV1 {
  const flow: FlowDefinitionV1 = { schemaVersion: 1, id, revision: '', productId: 'vest-fire', name: `Fixture ${id}`, description: 'Local failure diagnosis fixture', mode: 'public', source: 'manual', lifecycle: 'reviewed', parameters: [], generators: [], steps: [step] };
  flow.revision = flowRevision(flow); return flow;
}
const verified = { source: 'user-defined' as const, verified: true };
const response = (input: { user: string }, category: string, suggestion?: Record<string, unknown>) => {
  const data = JSON.parse(input.user);
  const step = data.definition.steps[0];
  const evidenceId = data.evidence.find((item: { source: string }) => item.source === `step:${step.id}`).id;
  return JSON.stringify({ category, confidence: 'medium', summary: `Failure at ${step.id}`, uncertainty: ['Current UI may differ from the saved discovery report'], affectedSteps: [step.id], evidenceIds: [evidenceId], suggestions: suggestion ? [{ ...suggestion, stepId: step.id, summary: 'Review proposed maintenance', reason: 'Run and discovery differ', evidenceIds: [evidenceId] }] : [] });
};

test('broken locator produces a reviewable locator diff and drops prior approval', async ({}, info) => {
  const local = await fixture(info, '<button id="new">Open result</button><div id="result">Ready</div>');
  const flow = definition('broken-locator', { id: 'open', name: 'Open', risk: 'read-only', action: { kind: 'click', target: '#old', approvalId: 'old-approval', operation: 'open' }, expectedTransition: [{ kind: 'visible', target: '#result', criterion: verified }] });
  fs.writeFileSync(path.join(local.paths.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [flow] }));
  try {
    const run = await runFlow(flow.id, local.resultRoot, local.paths.flowsDir, { pagesPath: local.paths.pagesPath });
    expect(run.status).toBe('failed'); expect(run.steps[0].action?.status).toBe('failed');
    expect(run.screenshot).toBeTruthy(); expect(run.trace).toBeTruthy();
    const provider: DiagnosisProvider = { name: 'fixture', generate: async input => response(input, 'broken-locator', { kind: 'replace-locator', oldTarget: '#old', newTarget: '#new' }) };
    const diagnosis = await diagnoseFlowRun(flow.id, run.id, provider, { resultRoot: local.resultRoot, paths: local.paths });
    expect(diagnosis.confirmed).toBe(false);
    expect(diagnosis.evidence.some(item => item.source === 'screenshot')).toBe(false); // model cited only the failed step
    expect(diagnosis.suggestions[0].newTarget).toBe('#new');
    const draft = applyDiagnosisSuggestions(diagnosis, [diagnosis.suggestions[0].id], flow);
    expect(draft.steps[0].action?.target).toBe('#new');
    expect(draft.steps[0].action?.approvalId).toBeUndefined();
    expect(draft.lifecycle).toBe('draft');
    expect(fs.readFileSync(path.join(local.paths.flowsDir, 'vest-fire.json'), 'utf8')).toContain('#old');
    draft.steps[0].risk = 'read-only'; // explicit user review before local preview
    draft.revision = flowRevision(draft);
    const previewDir = path.join(path.dirname(local.paths.flowsDir), 'preview-flows'); fs.mkdirSync(previewDir);
    fs.writeFileSync(path.join(previewDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [draft] }));
    const preview = await runFlow(draft.id, path.join(path.dirname(local.resultRoot), 'preview-runs'), previewDir, { pagesPath: local.paths.pagesPath });
    expect(preview.status, preview.reason).toBe('passed');
    const invented: DiagnosisProvider = { name: 'invalid', generate: async input => response(input, 'broken-locator', { kind: 'replace-locator', oldTarget: '#old', newTarget: '#invented' }) };
    await expect(diagnoseFlowRun(flow.id, run.id, invented, { resultRoot: local.resultRoot, paths: local.paths })).rejects.toThrow('unverified locator');
  } finally { await local.close(); }
});

test('changed application behaviour is diagnosed against a previous successful run without changing criteria', async ({}, info) => {
  const local = await fixture(info, '<button id="go" onclick="document.querySelector(\'#result\').textContent=\'ready\'">Go</button><div id="result">pending</div>');
  const flow = definition('app-regression', { id: 'check', name: 'Check result', risk: 'read-only', action: { kind: 'click', target: '#go', approvalId: 'fixture-approval', operation: 'open' }, expectedTransition: [{ kind: 'text', target: '#result', pattern: '^ready$', criterion: verified }] });
  fs.writeFileSync(path.join(local.paths.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [flow] }));
  try {
    const good = await runFlow(flow.id, local.resultRoot, local.paths.flowsDir, { pagesPath: local.paths.pagesPath });
    expect(good.status).toBe('passed');
    local.setHtml('<button id="go" onclick="document.querySelector(\'#result\').textContent=\'wrong\'">Go</button><div id="result">pending</div>');
    const bad = await runFlow(flow.id, local.resultRoot, local.paths.flowsDir, { pagesPath: local.paths.pagesPath });
    expect(bad.status).toBe('failed'); expect(bad.steps[0].action?.status).toBe('passed');
    let sawSuccess = false;
    const provider: DiagnosisProvider = { name: 'fixture', generate: async input => { sawSuccess = JSON.parse(input.user).previousSuccessfulRevisions.includes(good.definitionRevision); return response(input, 'application-regression', { kind: 'manual-review' }); } };
    const diagnosis = await diagnoseFlowRun(flow.id, bad.id, provider, { resultRoot: local.resultRoot, paths: local.paths });
    expect(sawSuccess).toBe(true); expect(diagnosis.category).toBe('application-regression');
    const draft = applyDiagnosisSuggestions(diagnosis, [diagnosis.suggestions[0].id], flow);
    expect(draft.steps[0].expectedTransition).toEqual(flow.steps[0].expectedTransition);
  } finally { await local.close(); }
});

test('failed assertion can be classified as criteria issue; invented evidence is rejected', async ({}, info) => {
  const local = await fixture(info, '<div id="result">The correct state</div>');
  const flow = definition('criteria-failure', { id: 'check', name: 'Check text', risk: 'read-only', assertions: [{ kind: 'text', target: '#result', pattern: '^wrong$', criterion: verified }] });
  flow.parameters = [{ name: 'stock', type: 'string', purpose: 'configurable' }, { name: 'note', type: 'string', purpose: 'configurable' }];
  flow.revision = flowRevision(flow);
  fs.writeFileSync(path.join(local.paths.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [flow] }));
  try {
    const run = await runFlow(flow.id, local.resultRoot, local.paths.flowsDir, { pagesPath: local.paths.pagesPath, inputs: { stock: 'TCS', note: 'public fixture' } });
    expect(run.status).toBe('failed'); expect(run.steps[0].assertions?.[0].status).toBe('failed');
    expect(run.runtimeParameters?.stock).toMatch(/^string:sha256:/);
    expect(JSON.stringify(run)).not.toContain('TCS');
    const rejected = await runFlow(flow.id, local.resultRoot, local.paths.flowsDir, { pagesPath: local.paths.pagesPath, inputs: { stock: 'TCS', note: 'token=do-not-store' } });
    expect(rejected.status).toBe('invalid-definition');
    expect(rejected.runtimeParameters?.note).toBe('[redacted]');
    const provider: DiagnosisProvider = { name: 'fixture', generate: async input => response(input, 'incorrect-criteria', { kind: 'manual-review' }) };
    const diagnosis = await diagnoseFlowRun(flow.id, run.id, provider, { resultRoot: local.resultRoot, paths: local.paths });
    expect(diagnosis.category).toBe('incorrect-criteria'); expect(diagnosis.confirmed).toBe(false);
    const invalid: DiagnosisProvider = { name: 'invalid', generate: async input => JSON.stringify({ ...JSON.parse(response(input, 'incorrect-criteria')), evidenceIds: ['fabricated'] }) };
    await expect(diagnoseFlowRun(flow.id, run.id, invalid, { resultRoot: local.resultRoot, paths: local.paths })).rejects.toThrow('unavailable evidence');
  } finally { await local.close(); }
});

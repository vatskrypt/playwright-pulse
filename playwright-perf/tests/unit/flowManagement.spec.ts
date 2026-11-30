import { test, expect, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { deleteManagedFlow, discoverySelectors, duplicateManagedFlow, importRecording, legacyFlowToDraft, listRecordings, renameManagedFlow, reorderManagedFlows, reviewManagedFlow, saveManagedFlow, type FlowPaths } from '../../src/flowManagement.ts';
import { flowRevision } from '../../src/flowValidation.ts';
import { flowHistory, listFlows, runFlow, type FlowDefinition } from '../../src/flows.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';

function paths(testInfo: TestInfo): FlowPaths {
  const root = testInfo.outputPath('management');
  const flowsDir = path.join(root, 'flows');
  const discoveryDir = path.join(root, 'discovery');
  fs.mkdirSync(flowsDir, { recursive: true }); fs.mkdirSync(discoveryDir, { recursive: true });
  const pagesPath = path.join(root, 'pages.json');
  fs.copyFileSync('config/pages.json', pagesPath);
  return { flowsDir, discoveryDir, pagesPath };
}
function manual(): FlowDefinitionV1 {
  const flow: FlowDefinitionV1 = { schemaVersion: 1, id: 'vest-fire-manual-check', revision: '', productId: 'vest-fire', name: 'Check heading', description: 'Local heading check', mode: 'public', source: 'manual', lifecycle: 'draft', parameters: [], generators: [], steps: [{ id: 'heading', name: 'Heading', risk: 'read-only', assertions: [{ kind: 'visible', target: 'h1', criterion: { source: 'user-defined', verified: true } }] }] };
  flow.revision = flowRevision(flow); return flow;
}

test('create, edit, reload, duplicate, reorder and delete preserve history', async ({}, testInfo) => {
  const p = paths(testInfo);
  const first = saveManagedFlow(manual(), null, p);
  expect(first.created).toBe(true);
  expect(listFlows(p.flowsDir).map(flow => flow.id)).toEqual([first.flow.id]);
  const resultRoot = testInfo.outputPath('history');
  const historyDir = path.join(resultRoot, first.flow.id);
  fs.mkdirSync(historyDir, { recursive: true });
  fs.writeFileSync(path.join(historyDir, '2026-11-26.json'), JSON.stringify({ id: 'old-run', flowId: first.flow.id, startedAt: '2026-11-26' }));
  const edited = structuredClone(first.flow); edited.name = 'Check visible heading';
  const updated = saveManagedFlow(edited, first.flow.revision, p);
  expect(updated.flow.revision).not.toBe(first.flow.revision);
  const revisionDir = path.join(path.dirname(p.flowsDir), 'flow-revisions', first.flow.id);
  expect(JSON.parse(fs.readFileSync(path.join(revisionDir, `${first.flow.revision}.json`), 'utf8')).name).toBe(first.flow.name);
  expect((listFlows(p.flowsDir)[0] as FlowDefinitionV1).name).toBe('Check visible heading');
  expect(() => saveManagedFlow(edited, first.flow.revision, p)).toThrow('changed since');
  const copy = duplicateManagedFlow(first.flow.id, p);
  expect(copy.id).not.toBe(first.flow.id);
  expect(copy.lifecycle).toBe('draft');
  expect(reorderManagedFlows('vest-fire', [copy.id, first.flow.id], [first.flow.id, copy.id], p)).toEqual([copy.id, first.flow.id]);
  expect(listFlows(p.flowsDir).map(flow => flow.id)).toEqual([copy.id, first.flow.id]);
  expect(() => reorderManagedFlows('vest-fire', [first.flow.id, copy.id], [first.flow.id, copy.id], p)).toThrow('changed');
  expect(() => reorderManagedFlows('not-a-product', [], [], p)).toThrow('Product does not exist');
  expect(deleteManagedFlow(first.flow.id, updated.flow.revision, p)).toBe(true);
  expect(fs.existsSync(path.join(revisionDir, `${updated.flow.revision}.json`))).toBe(true);
  expect(listFlows(p.flowsDir).map(flow => flow.id)).toEqual([copy.id]);
  expect(flowHistory(first.flow.id, resultRoot)[0].id).toBe('old-run');
});

test('renaming changes only the display name and keeps review, revisions and history', async ({}, testInfo) => {
  const p = paths(testInfo);
  const saved = saveManagedFlow(manual(), null, p).flow;
  const reviewed = reviewManagedFlow(saved.id, saved.revision, p);
  const resultRoot = testInfo.outputPath('history');
  const historyDir = path.join(resultRoot, reviewed.id);
  fs.mkdirSync(historyDir, { recursive: true });
  fs.writeFileSync(path.join(historyDir, 'run.json'), JSON.stringify({ id: 'old-run', flowId: reviewed.id, startedAt: '2026-11-26' }));
  const renamed = renameManagedFlow(reviewed.id, '  Open stock research  ', reviewed.revision, p) as FlowDefinitionV1;
  expect(renamed.id).toBe(reviewed.id);
  expect(renamed.name).toBe('Open stock research');
  expect(renamed.lifecycle).toBe('reviewed');
  expect(renamed.steps).toEqual(reviewed.steps);
  expect(renamed.revision).not.toBe(reviewed.revision);
  expect(flowHistory(reviewed.id, resultRoot)[0].id).toBe('old-run');
  expect((listFlows(p.flowsDir)[0] as FlowDefinitionV1).name).toBe('Open stock research');
  expect(fs.existsSync(path.join(path.dirname(p.flowsDir), 'flow-revisions', reviewed.id, `${reviewed.revision}.json`))).toBe(true);
  expect(() => renameManagedFlow(reviewed.id, 'Another name', reviewed.revision, p)).toThrow('changed since');
  expect(() => renameManagedFlow(reviewed.id, '', renamed.revision, p)).toThrow('between 1 and 120');
  const second = manual(); second.id = 'vest-fire-second'; second.name = 'Another flow';
  saveManagedFlow(second, null, p);
  expect(() => renameManagedFlow(reviewed.id, 'another flow', renamed.revision, p)).toThrow('already exists');
});

test('discovery recording imports as a draft, is refined and runs on a local fixture', async ({}, testInfo) => {
  const p = paths(testInfo);
  const recording = { mode: 'public', recordedInteractions: [
    { name: 'Open search', action: 'click', selector: '#open', timestampMs: 1, expectedState: { selector: '#search', state: 'visible' } },
    { name: 'Type stock symbol', action: 'type', selector: '#stock-search', value: 'RELIANCE', timestampMs: 2, expectedState: { selector: '#result', state: 'visible' } },
  ], elements: [{ id: 'result', accessibleName: 'Search result', frameSelector: '', candidateSelectors: [{ selector: '#result', isUnique: true }] }] };
  const recordingFile = path.join(p.discoveryDir, 'vest-fire.public.json');
  fs.writeFileSync(recordingFile, JSON.stringify(recording));
  const before = fs.readFileSync(recordingFile);
  expect(listRecordings(p)).toEqual([{ id: 'vest-fire.public', productId: 'vest-fire', mode: 'public', count: 2 }]);
  expect(discoverySelectors('vest-fire', 'public', p)[0].selector).toBe('#result');
  const imported = importRecording('vest-fire.public', 'vest-fire-recorded-search', p);
  expect(imported.flow.steps.map(step => step.action?.kind)).toEqual(['click', 'fill']);
  expect(imported.flow.parameters[0].name).toBe('stockSymbol');
  expect(imported.validation.executable).toBe(false);
  expect(imported.issues.some(issue => issue.code === 'missing-acceptance')).toBe(true);
  expect(fs.readFileSync(recordingFile).equals(before)).toBe(true);
  const refined = structuredClone(imported.flow);
  for (const step of refined.steps) { step.risk = 'read-only'; for (const check of step.expectedTransition ?? []) check.criterion = { source: 'user-defined', verified: true }; }
  refined.steps[1].assertions = [{ kind: 'text', target: '#result', pattern: { kind: 'parameter', name: 'stockSymbol' }, criterion: { source: 'user-defined', verified: true } }];
  const saved = saveManagedFlow(refined, null, p);
  expect(saved.validation.executable).toBe(true);
  expect((listFlows(p.flowsDir)[0] as FlowDefinitionV1).source).toBe('recorded');
  const server = http.createServer((_request, response) => { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end('<button id="open" onclick="document.querySelector(\'#search\').hidden=false">Open</button><div id="search" hidden><input id="stock-search"></div><output id="result"></output><script>document.querySelector("#stock-search").addEventListener("input", e => document.querySelector("#result").textContent=e.target.value)</script>'); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('Local server address unavailable');
    const pages = JSON.parse(fs.readFileSync(p.pagesPath, 'utf8'));
    pages.find((item: { id: string }) => item.id === 'vest-fire').variants.public.url = `http://127.0.0.1:${address.port}/`;
    fs.writeFileSync(p.pagesPath, JSON.stringify(pages));
    const run = await runFlow(saved.flow.id, testInfo.outputPath('runs'), p.flowsDir, { pagesPath: p.pagesPath, inputs: { stockSymbol: 'TCS' } });
    expect(run.status, run.reason).toBe('passed');
    expect(run.steps.map(step => step.action?.status)).toEqual(['passed','passed']);
    expect(run.definitionRevision).toBe(saved.flow.revision);
    expect(JSON.stringify(run)).not.toContain('TCS');
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});

test('editing legacy flow produces a version 1 draft without changing its original file', async ({}, testInfo) => {
  const p = paths(testInfo);
  const legacy: FlowDefinition = { id: 'legacy-check', productId: 'vest-fire', name: 'Legacy check', mode: 'public', actions: [{ id: 'heading', name: 'Heading', checks: [{ kind: 'visible', selector: 'h1' }] }] };
  fs.writeFileSync(path.join(p.flowsDir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [legacy] }));
  const before = fs.readFileSync(path.join(p.flowsDir, 'vest-fire.json'));
  const draft = legacyFlowToDraft(legacy);
  expect(draft.steps[0].assertions?.[0].kind).toBe('visible');
  expect(draft.lifecycle).toBe('draft');
  expect(fs.readFileSync(path.join(p.flowsDir, 'vest-fire.json')).equals(before)).toBe(true);
  const saved = saveManagedFlow(draft, flowRevision(legacy), p);
  expect(saved.flow.schemaVersion).toBe(1);
});

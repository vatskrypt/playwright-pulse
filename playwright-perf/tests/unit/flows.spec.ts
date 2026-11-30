import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { blockedFlowReason, checkFlowRule, deleteFlow, flowHistory, listFlows, runFlow, type FlowDefinition } from '../../src/flows.ts';

test('VestMonitor flow has a stable ordered journey', () => {
  const flow = listFlows().find(item => item.id === 'vest-monitor-chat-toggle-v1') as FlowDefinition;
  expect(flow?.productId).toBe('vest-monitor');
  expect(flow?.mode).toBe('auth');
  expect(flow?.actions.map(step => step.id)).toEqual(['initial', 'open', 'close']);
});

test('market checks accept changing values within tolerance and reject inconsistent values', async ({ page }) => {
  await page.setContent('<span id="a">₹1,234.50</span><span id="b">₹1,235.00</span><span id="missing">Data unavailable</span>');
  await checkFlowRule(page, { kind: 'number', selector: '#a', min: 1000, max: 2000 });
  await checkFlowRule(page, { kind: 'consistent', selector: '#a', otherSelector: '#b', tolerance: 1 });
  await expect(checkFlowRule(page, { kind: 'consistent', selector: '#a', otherSelector: '#b', tolerance: 0.1 })).rejects.toThrow('differ');
  await expect(checkFlowRule(page, { kind: 'number', selector: '#missing', unavailablePattern: 'data unavailable' })).rejects.toThrow('External data unavailable');
});

test('empty portfolio is a blocked prerequisite', async ({ page }) => {
  const flow = listFlows().find(item => item.id === 'vest-monitor-chat-toggle-v1')!;
  await page.setContent('<h1>Nothing to watch yet</h1>');
  expect(await blockedFlowReason(page, flow)).toMatch(/needs a portfolio/);
});

test('blocked preflight is recorded separately from assertion failures', async () => {
  const resultRoot = path.resolve('test-results', 'flow-unit');
  const previous = process.env.ALLOW_PRODUCTION_TESTS;
  delete process.env.ALLOW_PRODUCTION_TESTS;
  try {
    const run = await runFlow('vest-monitor-chat-toggle-v1', resultRoot);
    expect(run.status).toBe('blocked');
    expect(run.steps[0].status).toBe('blocked');
    expect(run.screenshot).toBeUndefined();
    expect(flowHistory(run.flowId, resultRoot).some(item => item.id === run.id)).toBe(true);
  } finally {
    if (previous === undefined) delete process.env.ALLOW_PRODUCTION_TESTS;
    else process.env.ALLOW_PRODUCTION_TESTS = previous;
  }
});

test('deleteFlow removes only the selected definition from its product file', async ({}, testInfo) => {
  const dir = testInfo.outputPath('flows');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'sample-product.json');
  const definition = (id: string) => ({ id, name: id, mode: 'public', actions: [{ id: 'check', name: 'Check page', checks: [] }] });
  fs.writeFileSync(file, JSON.stringify({ productId: 'sample-product', flows: [definition('first-flow'), definition('second-flow')] }));

  expect(deleteFlow('first-flow', dir)).toBe(true);
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).flows.map((flow: { id: string }) => flow.id)).toEqual(['second-flow']);
  expect(deleteFlow('first-flow', dir)).toBe(false);
  expect(listFlows(dir).map(flow => flow.id)).toEqual(['second-flow']);
});

test('invalid legacy flow is rejected before a browser or run file is created', async ({}, testInfo) => {
  const dir = testInfo.outputPath('invalid-flow-definitions');
  const results = testInfo.outputPath('invalid-flow-results');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'vest-fire.json'), JSON.stringify({ productId: 'vest-fire', flows: [
    { id: 'invalid-flow', name: 'Invalid', mode: 'public', actions: [{ id: 'click', name: 'Click', action: 'click', selector: '#button', checks: [] }] },
  ] }));
  await expect(runFlow('invalid-flow', results, dir)).rejects.toThrow('Invalid flow definition');
  expect(fs.existsSync(results)).toBe(false);
});

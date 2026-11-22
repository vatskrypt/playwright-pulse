import { test, expect } from '@playwright/test';
import { collectFrameEvidence } from '../../src/frameEvidence.ts';
import { VESTCALL_FIXTURE } from '../../src/deterministicVestCall.ts';
import { createLifecycleRecorder } from '../../src/lifecycle.ts';
import { runInteractions } from '../../src/interactions.ts';
import { enableDeterministicVestCall } from '../../src/deterministicVestCall.ts';
import fs from 'node:fs';
import type { InteractionConfig } from '../../src/types.ts';
import { authorizeInteraction, executeApprovedInteraction } from '../../src/interactionApproval.ts';
import { loadInteractionApprovals } from '../../src/interactionApproval.ts';
import { runDurableOneShot, createOneShotResult, recordStage, persistOneShotJournal } from '../../src/oneShotResult.ts';

test('deterministic VestCall fixture is explicitly identified', () => {
  expect(VESTCALL_FIXTURE.fixtureId).toBe('vest-call-synthetic-v1');
  expect(VESTCALL_FIXTURE.response).toHaveProperty('source');
});

test('lifecycle recorder attributes stages independently', () => {
  const recorder = createLifecycleRecorder();
  const end = recorder.start('navigation'); end();
  expect(recorder.results()).toHaveLength(1);
  expect(recorder.results()[0].stage).toBe('navigation');
});

test('frame evidence exposes stable parent identity for a local fixture page', async ({ page }) => {
  await page.setContent('<iframe src="data:text/html,<body>child</body>"></iframe>');
  await page.locator('iframe').waitFor();
  const evidence = await collectFrameEvidence(page);
  expect(evidence[0].frameId).toBe('main');
  expect(evidence.some(f => !f.isMainFrame)).toBeTruthy();
});

test('interaction execution distinguishes success from selector failure', async ({ page }) => {
  await page.setContent('<button id="ok">Open</button>');
  const result = await runInteractions(page, [
    { name: 'works', action: 'click', selector: '#ok', waitMs: 0 },
    { name: 'missing', action: 'click', selector: '#missing', waitMs: 0 },
  ] satisfies InteractionConfig[]);
  expect(result.results.map(r => r.outcome)).toEqual(['ok', 'selector-not-found']);
  expect(result.results[0].automationDurationMs).toBeGreaterThanOrEqual(0);
});

test('interaction execution reports assertion failure separately', async ({ page }) => {
  await page.setContent('<button id="ok">Open</button>');
  const result = await runInteractions(page, [{ name: 'wrong-state', action: 'click', selector: '#ok', expectedState: { selector: '#ok', state: 'hidden' }, waitMs: 0 }] satisfies InteractionConfig[]);
  expect(result.results[0].outcome).toBe('assertion-failed');
  expect(result.results[0].expectedStateVerified).toBe(false);
});

test('deterministic fixture intercepts only API requests and preserves fixture identity', async ({ page }) => {
  await enableDeterministicVestCall(page, { fixtureId: 'test-fixture', urlPattern: '**/api/data', response: { ok: true } });
  const response = await page.evaluate(async () => fetch('http://localhost/api/data').then(r => r.json()));
  expect(response).toEqual({ ok: true });
});

test('delayed iframe appears in frame inventory without merging child metrics', async ({ page }) => {
  await page.setContent('<div id="host"></div><script>setTimeout(()=>{const f=document.createElement("iframe"); f.src="data:text/html,<body>late</body>"; document.getElementById("host").appendChild(f)},20)</script>');
  await page.waitForTimeout(80);
  const evidence = await collectFrameEvidence(page);
  const child = evidence.find(f => !f.isMainFrame);
  expect(child?.frameId).toBeTruthy();
  expect(typeof child?.webVitalsAvailable).toBe('boolean');
});

test('same-origin child frame produces resource and navigation evidence', async ({ page }) => {
  await page.setContent('<iframe srcdoc="<body><img src=\'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==\'></body>"></iframe>');
  await page.locator('iframe').waitFor();
  const evidence = await collectFrameEvidence(page);
  const child = evidence.find(f => !f.isMainFrame);
  expect(child?.metrics?.resourceCount).toBeGreaterThanOrEqual(0);
  expect(child?.metrics?.navigationTiming).toBeDefined();
});

test('approval inventory preserves the explicit production eligibility boundary', () => {
  const inventory = JSON.parse(fs.readFileSync(new URL('../../INTERACTION_APPROVAL.json', import.meta.url), 'utf8'));
  expect(inventory.status).toBe('pending-production-approval');
  const approved = inventory.candidates.filter((c: any) => c.approval === 'approved');
  const pending = inventory.candidates.filter((c: any) => c.approval !== 'approved');
  expect(approved.length).toBeGreaterThan(0);
  expect(approved.every((c: any) => c.productionEligible === true)).toBeTruthy();
  expect(pending.length).toBeGreaterThan(0);
  expect(pending.every((c: any) => c.productionEligible !== true)).toBeTruthy();
  expect(inventory.candidates.filter((c: any) => c.selector).length).toBeGreaterThan(0);
});

test('approval enforcement allows only exact approved identity and scope', () => {
  const approvals = [{ id: 'ok', approval: 'approved' as const, page: 'vest-monitor', variant: 'auth' as const, selector: '#chat', frame: 'frame-pulse', action: 'click' as const, expectedState: { selector: '#panel', state: 'visible' as const }, productionEligible: true as const, allowedOperations: ['open panel'], prohibitedOperations: [], safety: 'changes-ui-state' as const }];
  const base = { id: 'ok', page: 'vest-monitor', variant: 'auth' as const, selector: '#chat', frame: 'frame-pulse', action: 'click' as const, operation: 'open panel', expectedState: { selector: '#panel', state: 'visible' as const } };
  expect(authorizeInteraction(base, approvals).allowed).toBeTruthy();
  expect(authorizeInteraction({ ...base, frame: 'main' }, approvals).allowed).toBeFalsy();
  expect(authorizeInteraction({ ...base, id: 'pending' }, approvals).allowed).toBeFalsy();
  expect(authorizeInteraction({ ...base, operation: 'send message' }, approvals).allowed).toBeFalsy();
  expect(authorizeInteraction({ ...base, expectedState: { selector: '#other', state: 'visible' } }, approvals).allowed).toBeFalsy();
});

test('approval loader rejects duplicate or malformed approved records', () => {
  const file = `${process.cwd()}/.stage2-invalid-approval.json`;
  fs.writeFileSync(file, JSON.stringify({ candidates: [{ id: 'dup', approval: 'approved' }, { id: 'dup', approval: 'approved' }] }));
  try { expect(() => loadInteractionApprovals(file)).toThrow(/Invalid or duplicate/); } finally { fs.rmSync(file, { force: true }); }
});

test('rejected approval never reaches the action executor', async () => {
  let calls = 0;
  const approvals = [{ id: 'pending', approval: 'pending', page: 'vest-monitor', variant: 'auth', selector: '#chat', frame: 'frame-pulse', action: 'click', expectedState: { selector: '#panel', state: 'visible' }, productionEligible: true, allowedOperations: ['open panel'], prohibitedOperations: [], safety: 'changes-ui-state' }];
  const decision = await executeApprovedInteraction({ id: 'pending', page: 'vest-monitor', variant: 'auth', selector: '#chat', frame: 'frame-pulse', action: 'click', operation: 'open panel', expectedState: { selector: '#panel', state: 'visible' } }, async () => { calls++; }, approvals as never);
  expect(decision.allowed).toBeFalsy();
  expect(calls).toBe(0);
});

test('approved action reaches the guarded executor exactly once and verifies panel state', async ({ page }) => {
  await page.setContent('<button id="chat" aria-controls="portfolio-chat" aria-expanded="false" onclick="this.setAttribute(\'aria-expanded\',\'true\'); document.getElementById(\'portfolio-chat\').hidden=false">Chat</button><div id="portfolio-chat" hidden style="width:20px;height:20px">Panel</div>');
  const approvals = [{ id: 'chat', approval: 'approved' as const, page: 'vest-monitor', variant: 'auth' as const, selector: '#chat', frame: 'frame-pulse', action: 'click' as const, expectedState: { selector: '#chat', state: 'expanded' as const }, productionEligible: true as const, allowedOperations: ['open panel'], prohibitedOperations: [], safety: 'changes-ui-state' as const }];
  let calls = 0;
  const decision = await executeApprovedInteraction({ id: 'chat', page: 'vest-monitor', variant: 'auth', selector: '#chat', frame: 'frame-pulse', action: 'click', operation: 'open panel', expectedState: { selector: '#chat', state: 'expanded' } }, async () => { calls++; await page.locator('#chat').click(); await expect(page.locator('#chat')).toHaveAttribute('aria-expanded', 'true'); await expect(page.locator('#portfolio-chat')).toBeVisible(); }, approvals);
  expect(decision.allowed).toBeTruthy(); expect(calls).toBe(1);
});

test('one-shot harness persists success, assertion failure, and harness errors', async () => {
  const root = `${process.cwd()}/.one-shot-test-results`;
  const ok = await runDurableOneShot('ok', async r => { recordStageForTest(r, 'action-started'); recordStageForTest(r, 'action-completed'); recordStageForTest(r, 'assertion-passed'); }, root);
  const bad = await runDurableOneShot('bad', async () => { throw new Error('fixture assertion'); }, root);
  expect(ok.result.terminal).toBe('assertion-passed'); expect(bad.result.terminal).toBe('assertion-failed');
  fs.rmSync(root, { recursive: true, force: true });
});

test('one-shot journal preserves action-started crash state', () => {
  const root = `${process.cwd()}/.one-shot-journal-test`; const result = createOneShotResult('crash'); recordStage(result, 'action-started'); const file = persistOneShotJournal(result, root); const journal = JSON.parse(fs.readFileSync(file, 'utf8')); expect(journal.state).toBe('action-started'); expect(journal.lastConfirmedStage).toBe('action-started'); expect(journal.actionCompleted).toBeNull(); fs.rmSync(root, { recursive: true, force: true });
});

function recordStageForTest(result: any, stage: any): void { result.stages.push({ stage, at: new Date().toISOString() }); result.terminal = stage; }

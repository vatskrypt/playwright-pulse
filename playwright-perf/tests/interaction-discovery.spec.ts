import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test as base, expect } from '@playwright/test';
import { discoverPageElements } from '../src/discover/discovery.ts';
import { guardDiscoveryPage, replayInteractionPath, sameLogicalUrl, sameLogicalRequestUrl } from '../src/interactionReplay.ts';
import { verifyInteractionElement } from '../src/verifyInteractionElement.ts';
import { approveDiscoveredElements } from '../src/discover/approval.ts';
import { getAllPages } from '../src/config.ts';

const test = base.extend<{ fixture: (html: string) => Promise<string> }>({
  fixture: async ({}, use) => {
    let content = '';
    const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(content); });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/fixture`;
    try { await use(async html => { content = html; return url; }); }
    finally { await new Promise<void>(resolve => server.close(() => resolve())); }
  },
});
const options = { pageId: 'fixture', settleMs: 0, monitoringTimeoutMs: 0, enableMutationObserver: false,
  exploration: { maxPaths: 8, maxDepth: 3, timeoutMs: 150 } };

test('records hover-only children, hidden inventory and stable repeated-scan identity', async ({ page, fixture }) => {
  const url = await fixture(`<style>#panel {display:none} #menu:hover #panel{display:block}</style>
    <div id="menu" role="button" tabindex="0" aria-haspopup="true" aria-controls="panel">Products
    <div id="panel"><a id="child" href="/other">Product</a></div></div><button id="hidden" hidden>Hidden</button>`);
  await page.goto(url);
  const report = await discoverPageElements(page, options);
  const child = report.elements.find(el => el.elementId === 'child')!;
  expect(child).toMatchObject({ initialVisibility: 'hidden', discoveryState: 'interaction-required', pathValidation: 'validated', approvalStatus: 'unapproved' });
  expect(child.interactionPath?.[0].action).toBe('hover');
  expect(report.elements.find(el => el.elementId === 'hidden')?.pathValidation).toBe('not-validated');
  expect(await page.locator('#child').isVisible()).toBe(false);
  const again = await discoverPageElements(page, options);
  expect(again.elements.find(el => el.elementId === 'child')?.id).toBe(child.id);
  expect(new Set(report.elements.map(el => el.id)).size).toBe(report.elements.length);
});

test('records nested click paths and modal content', async ({ page, fixture }) => {
  await page.goto(await fixture(`<button type="button" id="open" aria-controls="panel" aria-expanded="false" onclick="panel.hidden=false">Open menu</button>
    <div id="panel" hidden><button type="button" id="modal" aria-controls="dialog" aria-haspopup="dialog" onclick="dialog.showModal()">Open dialog</button></div>
    <dialog id="dialog"><button type="button" id="inside">Inside</button></dialog>`));
  const report = await discoverPageElements(page, options);
  const child = report.elements.find(el => el.elementId === 'inside')!;
  expect(child.pathValidation).toBe('validated');
  expect(child.interactionPath?.filter(step => step.action === 'click')).toHaveLength(2);
});

test('captures delayed content and skips destructive or ambiguous controls', async ({ page, fixture }) => {
  await page.goto(await fixture(`<button type="button" id="open" aria-controls="panel" aria-expanded="false" onclick="setTimeout(()=>panel.hidden=false,20)">Open</button>
    <div id="panel" hidden><button id="late">Late</button></div>
    <button type="button" id="delete" aria-controls="panel" aria-expanded="false" onclick="document.body.dataset.deleted='yes'">Delete account</button>
    <button type="button" id="unknown">Unknown action</button>`));
  const report = await discoverPageElements(page, options);
  expect(report.elements.find(el => el.elementId === 'late')?.pathValidation).toBe('validated');
  expect(JSON.stringify(report.interactionDiscovery?.attempts)).not.toContain('#delete');
  expect(await page.locator('body').getAttribute('data-deleted')).toBeNull();
});

test('supports frame-scoped focus and explicitly approved fill paths', async ({ page, fixture }) => {
  await page.goto(await fixture(`<iframe id="frame" srcdoc="<input id='q' oninput='document.getElementById(&quot;result&quot;).hidden=false'><button id='result' hidden>Result</button>"></iframe>`));
  const report = await discoverPageElements(page, { ...options, exploration: { ...options.exploration,
    approvedPaths: [[{ action: 'fill', target: '#q', framePath: ['iframe#frame'], value: 'sample' }]] } });
  const result = report.elements.find(el => el.elementId === 'result')!;
  expect(result.pathValidation).toBe('validated');
  expect(result.interactionPath?.[0]).toMatchObject({ action: 'fill', framePath: ['iframe#frame'] });
});

test('replay rejects missing and ambiguous prerequisites with match counts', async ({ page, fixture }) => {
  await page.goto(await fixture('<button>A</button><button>B</button>'));
  const guard = await guardDiscoveryPage(page);
  try {
    const ambiguous = await replayInteractionPath(page, [{ action: 'click', target: 'button', timeoutMs: 100 }], guard);
    expect(ambiguous.success).toBe(false); expect(ambiguous.steps[0].matchCount).toBe(2);
    const missing = await replayInteractionPath(page, [{ action: 'hover', target: '#missing', timeoutMs: 100 }], guard);
    expect(missing.success).toBe(false); expect(missing.steps[0].matchCount).toBe(0);
  } finally { await guard.dispose(); }
});

for (const [name, script] of [
  ['history', "history.pushState({},'', '/destination')"],
  ['document', "location.href='/destination'"],
  ['popup', "window.open('/destination')"],
] as const) {
  test(`blocks ${name} navigation before accepting discovery results`, async ({ page, fixture }) => {
    const url = await fixture(`<button type="button" id="go" onclick="${script}">Go</button>`);
    await page.goto(url);
    const report = await discoverPageElements(page, { ...options, exploration: { maxPaths: 1, timeoutMs: 100,
      approvedPaths: [[{ action: 'click', target: '#go', timeoutMs: 200 }]] } });
    expect(report.interactionDiscovery?.attempts[0].success).toBe(false);
    expect(page.url()).toBe(url);
    expect(page.context().pages()).toHaveLength(1);
  });
}

test('URL policy rejects path/origin/query changes and permits only configured exceptions', () => {
  const url = 'https://example.invalid/page?q=one';
  expect(sameLogicalUrl(url, 'https://other.invalid/page?q=one')).toBe(false);
  expect(sameLogicalUrl(url, 'https://example.invalid/other?q=one')).toBe(false);
  expect(sameLogicalUrl(url, `${url}#tab`)).toBe(false);
  expect(sameLogicalUrl(`${url}#tab`, url)).toBe(false);
  expect(sameLogicalUrl(`${url}#tab`, `${url}#other`)).toBe(false);
  expect(sameLogicalRequestUrl(`${url}#tab`, url)).toBe(true);
  expect(sameLogicalRequestUrl(`${url}#tab`, 'https://other.invalid/page?q=one')).toBe(false);
  expect(sameLogicalUrl(url, 'https://example.invalid/page?q=two')).toBe(false);
  expect(sameLogicalUrl(url, 'https://example.invalid/page?q=two#tab', { allowHashChanges: true, allowedQueryParameters: ['q'] })).toBe(true);
});

test('hash boundaries survive fresh verification loads and reject direct fragment changes', async ({ page, fixture }) => {
  const url = await fixture('<button id="visible">Visible</button><button id="hash" onclick="location.hash=\'other\'">Change hash</button>');
  await page.goto(`${url}#section`);
  const result = await verifyInteractionElement(page, { name: 'Visible', selector: '#visible', interactionPath: [] }, 300);
  expect(result.status).toBe('passed');
  expect(result.url).toBe(`${url}#section`);
  const guard = await guardDiscoveryPage(page);
  try {
    await replayInteractionPath(page, [{ action: 'click', target: '#hash' }], guard);
    await expect.poll(() => guard.violations.length).toBeGreaterThan(0);
    await expect(guard.assert()).rejects.toThrow(/URL change/);
  } finally { await guard.dispose(); }
});

test('scroll exploration reveals lazy content', async ({ page, fixture }) => {
  await page.goto(await fixture(`<div style="height:1800px"></div><button type="button" id="target">Section</button><button id="lazy" hidden>Lazy</button>
    <script>addEventListener('scroll',()=>{document.getElementById('lazy').hidden=false})</script>`));
  const report = await discoverPageElements(page, { ...options, exploration: { maxPaths: 2, timeoutMs: 200 } });
  const lazy = report.elements.find(el => el.elementId === 'lazy')!;
  expect(lazy.pathValidation, JSON.stringify(report.interactionDiscovery)).toBe('validated');
  expect(report.elements.filter(el => el.elementId === 'lazy')).toHaveLength(1);
  expect(lazy.interactionPath?.[0].action).toBe('scrollIntoView');
});

test('blocks write requests and frame navigation during replay', async ({ page, fixture }) => {
  await page.goto(await fixture(`<button id="write" onclick="fetch('/delete',{method:'POST'}).catch(()=>{})">Write</button>
    <button id="navigate" onclick="document.getElementById('frame').removeAttribute('srcdoc');document.getElementById('frame').src='/destination'">Frame</button>
    <iframe id="frame" srcdoc="<button>Inside</button>"></iframe>`));
  for (const target of ['#write', '#navigate']) {
    const guard = await guardDiscoveryPage(page);
    try {
      await replayInteractionPath(page, [{ action: 'click', target }], guard);
      await expect.poll(() => guard.violations.length).toBeGreaterThan(0);
      await expect(guard.assert()).rejects.toThrow(/Blocked|Unexpected/);
    } finally { await guard.dispose(); }
  }
});

test('discovers native accordion, popover and local tab controls', async ({ page, fixture }) => {
  await page.goto(await fixture(`<details><summary id="summary">Expand section</summary><button id="accordion-child">Accordion child</button></details>
    <button id="popover-trigger" popovertarget="popover">Open popup</button><div id="popover" popover><button id="popover-child">Popup child</button></div>
    <button id="tab" role="tab" aria-selected="false" aria-controls="tab-panel" onclick="document.getElementById('tab-panel').hidden=false">Local tab</button>
    <div id="tab-panel" hidden><button id="tab-child">Tab child</button></div>`));
  const report = await discoverPageElements(page, { ...options, exploration: { ...options.exploration, maxPaths: 4 } });
  for (const id of ['accordion-child', 'popover-child', 'tab-child']) {
    const element = report.elements.find(el => el.elementId === id)!;
    expect(element.pathValidation, id).toBe('validated');
    expect(element.interactionPath?.[0]?.action, id).toBe('click');
  }
});

test('CLI through tsx writes interaction-aware reports in an isolated directory', async ({ fixture }) => {
  const url = await fixture(`<details><summary id="summary">Expand</summary><button id="child">Child</button></details>`);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-discovery-cli-'));
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [
      path.resolve('node_modules/tsx/dist/cli.mjs'), path.resolve('scripts/discover.ts'),
      '--url', url, '--explore', '--no-monitor', '--settle=1',
    ], { cwd: temporary, timeout: 30000 });
    expect(stdout).toContain('Discovery Summary');
    const report = JSON.parse(fs.readFileSync(path.join(temporary, 'reports/dom-discovery/custom-page.public.json'), 'utf8'));
    expect(report.elements.find((el: any) => el.elementId === 'child')).toMatchObject({
      pathValidation: 'validated', discoveryState: 'interaction-required', approvalStatus: 'unapproved',
    });
    expect(report.interactionDiscovery.attempts.some((attempt: any) => attempt.success)).toBe(true);
    expect(fs.readFileSync(path.join(temporary, 'reports/dom-discovery/custom-page.public.md'), 'utf8')).toContain('Interaction Discovery');
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});

test('rejects mixing manual watch and automatic paths', async ({ page }) => {
  await expect(discoverPageElements(page, { ...options, interactiveWatch: true })).rejects.toThrow(/separately/);
});

test('semantic identity survives reordering when no test IDs or DOM IDs exist', async ({ page, fixture }) => {
  const url = await fixture('<main><button>Alpha</button><button>Beta</button></main>');
  await page.goto(url);
  const first = await discoverPageElements(page, { ...options, exploration: { maxPaths: 0 } });
  await page.evaluate(() => document.querySelector('main')!.prepend(document.querySelectorAll('button')[1]));
  const second = await discoverPageElements(page, { ...options, exploration: { maxPaths: 0 } });
  expect(second.elements.find(el => el.identityText === 'Alpha')?.id).toBe(first.elements.find(el => el.identityText === 'Alpha')?.id);
});

test('stop signal retains inventory and reports remaining paths without executing them', async ({ page, fixture }) => {
  await page.goto(await fixture('<details><summary>Expand</summary><button>Child</button></details>'));
  const report = await discoverPageElements(page, { ...options, shouldStop: () => true });
  expect(report.interactionDiscovery?.attempts).toHaveLength(0);
  expect(report.interactionDiscovery?.truncated).toBe(true);
  expect(report.elements.some(el => el.identityText === 'Child')).toBe(true);
});

test('verification replays discovered hover paths and isolates failed prerequisites', async ({ page, fixture }) => {
  await page.goto(await fixture(`<style>#child{display:none}#menu:hover #child{display:block}</style>
    <div id="menu" role="button" tabindex="0" aria-haspopup="true">Menu<button id="child">Child</button></div>`));
  const report = await discoverPageElements(page, { ...options, exploration: { maxPaths: 1, timeoutMs: 200 } });
  const child = report.elements.find(element => element.elementId === 'child')!;
  const baseline = { name: 'Child', selector: child.selector!, interactionPath: child.interactionPath, framePath: child.framePath, expectedState: 'visible' as const };
  expect((await verifyInteractionElement(page, baseline, 300)).status).toBe('passed');
  const blocked = await verifyInteractionElement(page, { ...baseline, interactionPath: [{ action: 'hover', target: '#missing', timeoutMs: 100 }] }, 300);
  expect(blocked.status).toBe('blocked');
  expect(blocked.steps[0].matchCount).toBe(0);
  expect((await verifyInteractionElement(page, baseline, 300)).status).toBe('passed');
  expect(await page.locator('#child').isVisible()).toBe(false);
});

test('verification distinguishes missing targets, ambiguity and attached hidden elements', async ({ page, fixture }, testInfo) => {
  await page.goto(await fixture('<button>A</button><button>B</button><div id="hidden" hidden>Hidden</div>'));
  const missing = await verifyInteractionElement(page, { name: 'Missing', selector: '#missing' }, 100, testInfo.outputPath('missing'));
  expect(missing.status).toBe('failed'); expect(missing.actualState).toBe('detached');
  expect(fs.existsSync(missing.screenshot!)).toBe(true);
  expect(fs.existsSync(missing.trace!)).toBe(true);
  const ambiguous = await verifyInteractionElement(page, { name: 'Ambiguous', selector: 'button' }, 100);
  expect(ambiguous.status).toBe('failed');
  expect(ambiguous.matchCount).toBe(2);
  const attached = await verifyInteractionElement(page, { name: 'Hidden', selector: '#hidden', expectedState: 'attached' }, 100);
  expect(attached.status).toBe('passed'); expect(attached.actualState).toBe('hidden');
});

test('discovery approval preserves canonical paths and preview CLI replays them without modifying the baseline', async ({ page, fixture }) => {
  const url = await fixture('<details><summary id="open">Expand</summary><button id="child">Child</button></details>');
  await page.goto(url);
  const report = await discoverPageElements(page, { ...options, exploration: { maxPaths: 1 } });
  const child = report.elements.find(el => el.elementId === 'child')!;
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-phase5-'));
  try {
    fs.mkdirSync(path.join(temporary, 'config'));
    fs.mkdirSync(path.join(temporary, 'reports/dom-discovery'), { recursive: true });
    const file = path.join(temporary, 'config/pages.json');
    fs.writeFileSync(file, JSON.stringify([{ id: 'fixture', name: 'Fixture', variants: {
      public: { url, elements: [], enabled: false }, auth: { url, elements: [], enabled: false },
    } }]));
    fs.writeFileSync(path.join(temporary, 'reports/dom-discovery/fixture.public.json'), JSON.stringify(report));
    const candidate = { ...child, name: 'Child', selector: child.selector!, triggeredBy: undefined };
    expect(approveDiscoveredElements('fixture', [candidate], 'public', file).addedCount).toBe(1);
    expect(approveDiscoveredElements('fixture', [candidate], 'public', file).addedCount).toBe(0);
    const loaded = getAllPages(file, 'public')[0].elements[0];
    expect(loaded.interactionPath).toEqual(child.interactionPath);
    expect(loaded.approvalStatus).toBe('approved');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))[0].variants.auth.elements).toHaveLength(0);
    const before = fs.readFileSync(file, 'utf8');
    const rescanned = await discoverPageElements(page, { ...options, exploration: { maxPaths: 1 } });
    const rescannedChild = rescanned.elements.find(el => el.id === child.id)!;
    expect(rescannedChild).toBeDefined();
    expect(approveDiscoveredElements('fixture', [{ ...rescannedChild, name: 'Child', selector: rescannedChild.selector!, triggeredBy: undefined }], 'public', file).addedCount).toBe(0);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(getAllPages(file, 'public')[0].elements[0].approvalStatus).toBe('approved');
    const result = await promisify(execFile)(process.execPath, [path.resolve('node_modules/tsx/dist/cli.mjs'),
      path.resolve('scripts/testInteraction.ts'), 'fixture', 'public', child.id, child.selector!], { cwd: temporary, timeout: 30000 });
    expect(JSON.parse(result.stdout).result.status).toBe('passed');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});

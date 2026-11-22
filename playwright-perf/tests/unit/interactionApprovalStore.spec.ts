import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { listInteractionApprovalEntries, prepareInteractionApproval, setInteractionApproval } from '../../src/interactionApprovalStore.ts';
import { runInteractions } from '../../src/interactions.ts';

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'interaction-approval-'));
  const pagesPath = path.join(directory, 'pages.json');
  const approvalsPath = path.join(directory, 'INTERACTION_APPROVAL.json');
  fs.writeFileSync(pagesPath, JSON.stringify([{ id: 'sample', variants: { public: { interactions: [
    { name: 'Open panel', action: 'click', selector: '#open' },
    { name: 'Type query', action: 'type', selector: '#query', expectedState: { selector: '#query', state: 'visible' } },
  ] } } }]), 'utf8');
  fs.writeFileSync(approvalsPath, JSON.stringify({ candidates: [] }), 'utf8');
  return { directory, pagesPath, approvalsPath };
}

test('legacy configured steps can be prepared, explicitly approved, and executed against a local page', async ({ page }) => {
  const files = fixture();
  try {
    const prepared = prepareInteractionApproval('sample', 'public', 0, { selector: '#panel', state: 'visible' }, files.pagesPath, files.approvalsPath);
    expect(prepared?.interaction.approvalId).toMatch(/^sample-public-/);
    expect(prepared?.interaction.operation).toBe('click configured target');
    expect(prepared?.status).toBe('pending');
    expect(prepared?.canApprove).toBeTruthy();
    const candidate = JSON.parse(fs.readFileSync(files.approvalsPath, 'utf8')).candidates[0];
    expect(candidate.approval).toBe('pending');
    expect(candidate.productionEligible).toBeUndefined();

    const approved = setInteractionApproval('sample', 'public', prepared!.interaction.approvalId, true, files.pagesPath, files.approvalsPath);
    expect(approved?.status).toBe('approved');

    await page.setContent('<button id="open" aria-expanded="false" onclick="document.querySelector(\'#panel\').hidden=false">Open</button><div id="panel" hidden>Panel</div>');
    const approvalCandidates = JSON.parse(fs.readFileSync(files.approvalsPath, 'utf8')).candidates;
    const run = await runInteractions(page, [{
      ...prepared!.interaction,
      pageId: 'sample',
      mode: 'public',
    }], approvalCandidates);
    expect(run.results[0].outcome).toBe('ok');
    await expect(page.locator('#panel')).toBeVisible();
  } finally {
    fs.rmSync(files.directory, { recursive: true, force: true });
  }
});

test('preparation rejects missing assertions without changing config', () => {
  const files = fixture();
  try {
    expect(() => prepareInteractionApproval('sample', 'public', 0, undefined, files.pagesPath, files.approvalsPath)).toThrow(/expected result/i);
    const page = JSON.parse(fs.readFileSync(files.pagesPath, 'utf8'))[0];
    expect(page.variants.public.interactions[0].approvalId).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(files.approvalsPath, 'utf8')).candidates).toHaveLength(0);
  } finally {
    fs.rmSync(files.directory, { recursive: true, force: true });
  }
});

test('configured step IDs are stable when preparation is repeated', () => {
  const files = fixture();
  try {
    const first = prepareInteractionApproval('sample', 'public', 1, undefined, files.pagesPath, files.approvalsPath);
    const second = prepareInteractionApproval('sample', 'public', 1, undefined, files.pagesPath, files.approvalsPath);
    expect(second?.interaction.approvalId).toBe(first?.interaction.approvalId);
    expect(listInteractionApprovalEntries('sample', 'public', files.pagesPath, files.approvalsPath)).toHaveLength(2);
  } finally {
    fs.rmSync(files.directory, { recursive: true, force: true });
  }
});

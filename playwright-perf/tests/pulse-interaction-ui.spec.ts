import { test, expect } from '@playwright/test';

test('Pulse wraps paths, tests interactions and includes canonical metadata in approval', async ({ page }) => {
  test.skip(!process.env.PULSE_TEST_URL, 'Requires an explicitly started local Pulse fixture server');
  const selector = '[data-testid="' + 'long-selector-'.repeat(15) + '"]';
  const metadata = { id: 'el-fixture', pageId: 'fixture', mode: 'public', elementSchemaVersion: 1,
    interactionPath: [{ action: 'hover', target: '#menu' }], framePath: [], expectedState: 'visible',
    initialVisibility: 'hidden', discoveryState: 'interaction-required', pathValidation: 'validated',
    approvalStatus: 'unapproved', urlPolicy: { allowHashChanges: false, allowedQueryParameters: [] }, reviewReasons: [], selectorCandidates: [selector] };
  let approved: any;
  let configuredInteraction: any = { name: 'Open dialog', action: 'click', selector: '#open' };
  let approvalStatus: 'missing' | 'pending' | 'approved' = 'missing';
  await page.route('**/api/pages', route => route.fulfill({ json: { success: true, pages: [{ id: 'fixture', name: 'Fixture', url: 'http://fixture.local', supportedModes: ['public'], elementCount: 0, hasDiscoveryReport: true }] } }));
  await page.route('**/api/interactions/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET') {
      return route.fulfill({ json: { success: true, interactions: [{ interaction: configuredInteraction, index: 0, status: approvalStatus, canApprove: true, reason: null, safety: 'changes-ui-state', allowedOperations: approvalStatus === 'missing' ? [] : ['click configured target'], prohibitedOperations: [], candidateReason: null }] } });
    }
    if (url.pathname.endsWith('/inspect-selector')) return route.fulfill({ json: { success: true, selector: '#panel', count: 1, unique: true, matches: [{ tag: 'div', id: 'panel', role: 'dialog', accessibleName: 'Details', text: 'Sample dialog', visible: false }] } });
    if (url.pathname.endsWith('/prepare')) {
      configuredInteraction = { ...configuredInteraction, approvalId: 'fixture-public-dialog', expectedState: request.postDataJSON().expectedState, operation: 'click configured target' };
      approvalStatus = 'pending';
      return route.fulfill({ json: { success: true, interaction: { interaction: configuredInteraction } } });
    }
    approvalStatus = request.postDataJSON().approve ? 'approved' : 'pending';
    return route.fulfill({ json: { success: true, interaction: { interaction: configuredInteraction, status: approvalStatus } } });
  });
  await page.route('**/api/discovery/**', async route => {
    if (route.request().url().endsWith('/approve')) { approved = route.request().postDataJSON(); return route.fulfill({ json: { success: true, addedCount: 1 } }); }
    if (route.request().url().endsWith('/test-interaction')) return route.fulfill({ json: { success: true, result: { status: 'passed', actualState: 'visible', expectedState: 'visible', durationMs: 35, matchCount: 1, steps: [], url: 'http://fixture.local' } } });
    return route.fulfill({ json: { success: true, pageId: 'fixture', hasDiscoveryReport: true, monitoredElementCount: 0, discoveredElementCount: 1, approvedCount: 0, unapprovedCount: 1,
      elements: [{ id: 'el-fixture', text: 'Child', tagName: 'button', role: 'button', frameContext: 'main', region: 'main-content', bestSelector: selector, interaction: metadata, candidateSelectors: [{ selector, strategy: 'data-testid', isUnique: true, verified: true }], isAlreadyMonitored: false }],
    } });
  });
  await page.goto(`${process.env.PULSE_TEST_URL}/tests/interaction-ui.html`);
  const table = page.locator('.dom-elements-table');
  await expect(table).toBeVisible();
  await page.getByText('Interaction Path · Not Run', { exact: true }).click();
  await expect(page.getByText('hover:', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Test Interaction', exact: true }).click();
  await expect(page.getByText('Interaction Path · Passed', { exact: true })).toBeVisible();
  for (const width of [390, 768, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `table overflow at ${width}`).toBe(true);
  }
  await table.locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: /Approve/i }).first().click();
  await expect.poll(() => approved?.elements?.length).toBe(1);
  expect(approved.elements[0].interactionPath).toEqual(metadata.interactionPath);
  expect(approved.elements[0].id).toBe('el-fixture');

  await expect(page.getByRole('heading', { name: 'Configured INP interactions' })).toBeVisible();
  await page.getByRole('button', { name: 'Set up approval' }).click();
  await page.getByPlaceholder('Selector for the resulting element').fill('#panel');
  await page.getByLabel('Expected state').selectOption('visible');
  await page.getByRole('button', { name: 'Preview selector' }).click();
  await expect(page.getByText('One match on the loaded page.')).toBeVisible();
  await page.getByRole('button', { name: 'Create pending candidate' }).click();
  await expect(page.getByRole('button', { name: 'Approve for INP runs' })).toBeEnabled();
  await page.getByRole('button', { name: 'Approve for INP runs' }).click();
  await expect(page.getByText('approved', { exact: true })).toBeVisible();
});

test('verification displays blocked prerequisites and diagnostic artifact links', async ({ page }) => {
  test.skip(!process.env.PULSE_TEST_URL, 'Requires an explicitly started local Pulse fixture server');
  await page.goto(`${process.env.PULSE_TEST_URL}/tests/interaction-ui.html?baseline=1`);
  await expect(page.getByText('Blocked', { exact: true })).toBeVisible();
  await page.getByText('Interaction Path · Blocked', { exact: true }).click();
  await expect(page.getByText('Step 1: hover #missing-menu', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View screenshot' })).toHaveAttribute('href', '/data/interaction-artifacts/fixture.png');
  await expect(page.getByRole('link', { name: 'Download trace (local server)' })).toHaveAttribute('href', /report-file/);
});

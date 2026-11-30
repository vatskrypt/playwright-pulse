import { test, expect } from '@playwright/test';

test('Flows page switches between product details with the page dropdown', async ({ page }) => {
  const names = [
    ['vest-studio', 'VestStudio'], ['vest-monitor', 'VestMonitor'], ['vest-call', 'VestCall'],
    ['vest-folio', 'VestFolio'], ['vest-fire', 'VestFire'], ['vest-home', 'VestMind Home'],
  ];
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    products: names.map(([id, name]) => ({ id, name, modes: ['public', 'auth'] })),
    flows: [{ id: 'vest-monitor-chat-toggle-v1', name: 'Open and close portfolio chat', productId: 'vest-monitor', mode: 'auth', history: [], running: false }],
  }) }));

  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-call');
  await expect(page.getByRole('heading', { name: 'Flows' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'VestCall' })).toBeVisible();
  await expect(page.getByText('No flows configured')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run all' })).toBeDisabled();

  await page.getByRole('button', { name: 'VestCall' }).click();
  const menu = page.getByRole('listbox', { name: 'Switch page' });
  await expect(menu.getByRole('option')).toHaveCount(6);
  await menu.getByRole('option', { name: /VestMonitor/ }).click();
  await expect(page.getByRole('heading', { name: 'Open and close portfolio chat' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run all' })).toBeEnabled();
  await expect(page).toHaveURL(/page=vest-monitor/);

  await page.getByRole('button', { name: 'VestMonitor' }).click();
  await page.getByRole('listbox', { name: 'Switch page' }).getByRole('option', { name: /VestMind Home/ }).click();
  await expect(page.getByText('No flows configured')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open and close portfolio chat' })).toHaveCount(0);
});

test('Delete confirms removal and refreshes the selected page', async ({ page }) => {
  let configured = true;
  let deletes = 0;
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    products: [{ id: 'vest-monitor', name: 'VestMonitor', modes: ['auth'] }],
    flows: configured ? [{ id: 'vest-monitor-chat-toggle-v1', name: 'Open and close portfolio chat', productId: 'vest-monitor', mode: 'auth', history: [], running: false }] : [],
    archived: configured ? [] : [{ flowId: 'vest-monitor-chat-toggle-v1', productId: 'vest-monitor', history: [{ id: 'past-run', startedAt: '2026-11-25T10:00:00.000Z', status: 'failed', steps: [], screenshot: 'vest-monitor-chat-toggle-v1/past-run.png' }] }],
  }) }));
  await page.route('**/api/flows/vest-monitor-chat-toggle-v1', route => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    deletes++;
    configured = false;
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
  });
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-monitor');
  await expect(page.getByRole('heading', { name: 'Open and close portfolio chat' })).toBeVisible();

  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Delete Open and close portfolio chat' }).click();
  expect(deletes).toBe(0);
  await expect(page.getByRole('heading', { name: 'Open and close portfolio chat' })).toBeVisible();

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete Open and close portfolio chat' }).click();
  await expect(page.getByText('No flows configured')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Past run files were kept');
  await expect(page.getByText('Archived run history')).toBeVisible();
  await page.getByText('vest-monitor-chat-toggle-v1 · 1 recent runs').click();
  await expect(page.getByRole('link', { name: 'Screenshot' })).toBeVisible();
  expect(deletes).toBe(1);
});

test('versioned flow accepts a parameter and shows separate action and assertion outcomes', async ({ page }) => {
  let inputs: Record<string, unknown> | undefined;
  let completed = false;
  const flow = { id: 'stock-search', name: 'Search stock', productId: 'vest-fire', mode: 'public', schemaVersion: 1, revision: 'abc123456789', lifecycle: 'draft', parameters: [{ name: 'stockSymbol', type: 'string', purpose: 'configurable', default: 'RELIANCE' }], running: false };
  const run = { id: 'local-run', startedAt: '2026-11-26T10:00:00.000Z', status: 'passed', category: 'application', durationMs: 42, definitionRevision: 'abc123456789', steps: [{ id: 'search', name: 'Search', status: 'passed', durationMs: 42, action: { kind: 'fill', status: 'passed', durationMs: 12 }, assertions: [{ phase: 'transition', index: 0, kind: 'text', status: 'passed', durationMs: 30 }] }] };
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [{ id: 'vest-fire', name: 'VestFire', modes: ['public'] }], flows: [{ ...flow, history: completed ? [run] : [] }] }) }));
  await page.route('**/api/flows/run', async route => { inputs = JSON.parse(route.request().postData() ?? '{}').inputs; completed = true; await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ run }) }); });
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-fire');
  await page.getByRole('textbox', { name: /stockSymbol/ }).fill('TCS');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByText('Action fill: passed')).toBeVisible();
  await expect(page.getByText('transition text: passed')).toBeVisible();
  await expect(page.getByText(/Executed revision abc123456789/)).toBeVisible();
  expect(inputs).toEqual({ stockSymbol: 'TCS' });
});

test('manual editor creates, validates, saves and reloads a flow', async ({ page }) => {
  let saved: any;
  const validation = { valid: true, executable: true, errors: [], warnings: [] };
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows/discovery**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ selectors: [{ id: 'heading', name: 'Calculator heading', selector: 'h1', framePath: [] }] }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [{ id: 'vest-fire', name: 'VestFire', modes: ['public'] }], flows: saved ? [{ ...saved, currentRevision: saved.revision, editorFlow: saved, validation, approvalStatus: 'not-required', history: [], running: false }] : [] }) }));
  await page.route('**/api/flows/validate', route => { const flow = JSON.parse(route.request().postData() ?? '{}').flow; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ flow: { ...flow, revision: 'preview-revision' }, validation }) }); });
  await page.route('**/api/flows/save', route => { const body = JSON.parse(route.request().postData() ?? '{}'); saved = { ...body.flow, revision: 'saved-revision', lifecycle: 'draft' }; return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ flow: saved, validation, created: true }) }); });
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-fire');
  await page.getByRole('button', { name: 'Create Manually' }).click();
  const editor = page.getByRole('region', { name: 'Flow editor' });
  await editor.getByRole('textbox', { name: 'Flow name' }).fill('Check FIRE heading');
  await editor.getByRole('textbox', { name: 'Description' }).fill('The heading is visible');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await editor.locator('details').first().locator('summary').click();
  await editor.getByRole('textbox', { name: 'Step name' }).fill('Heading is visible');
  await editor.getByRole('button', { name: 'Add check' }).nth(2).click();
  await editor.getByRole('combobox', { name: 'Choose from DOM discovery' }).first().selectOption('0');
  await editor.getByRole('checkbox', { name: 'I reviewed this expected behavior' }).check();
  await editor.getByRole('button', { name: 'Validate' }).click();
  await expect(editor.getByText('Ready for local run')).toBeVisible();
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check FIRE heading' })).toBeVisible();
  expect(saved.steps[0].assertions[0].target).toBe('h1');
  await editor.getByRole('button', { name: 'Close editor' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('textbox', { name: 'Flow name' })).toHaveValue('Check FIRE heading');
});

test('recording import opens a draft with review findings and ordered steps', async ({ page }) => {
  const imported = { schemaVersion: 1, id: 'vest-fire-recorded', revision: 'draft-revision', productId: 'vest-fire', name: 'Recorded flow', description: 'Review recording', mode: 'public', source: 'recorded', lifecycle: 'draft', parameters: [], generators: [], steps: [
    { id: 'recorded-1', name: 'Open search', risk: 'unknown', action: { kind: 'click', target: '#open' }, expectedTransition: [{ kind: 'visible', target: '#search', criterion: { source: 'observed', verified: false } }] },
    { id: 'recorded-2', name: 'Open result', risk: 'unknown', action: { kind: 'click', target: '#result' } },
  ] };
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [{ id: 'vest-fire', name: 'VestFire', modes: ['public'] }], flows: [] }) }));
  await page.route('**/api/flows/recordings', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ recordings: [{ id: 'vest-fire.public', productId: 'vest-fire', mode: 'public', count: 2 }] }) }));
  await page.route('**/api/flows/import', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ flow: imported, issues: [{ field: 'recording[1]', stepId: 'recorded-2', code: 'missing-acceptance', explanation: 'Add functional acceptance criteria' }], validation: { valid: true, executable: false, errors: [], warnings: [] } }) }));
  await page.route('**/api/flows/suggest', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ suggestions: [{ id: 'recorded-1-1', stepId: 'recorded-1', phase: 'expectedTransition', assertion: { kind: 'visible', target: '#search', criterion: { source: 'observed', verified: false } }, evidence: { before: 'hidden', after: 'visible', frameId: 'main' }, reasoning: 'Search panel became visible', warnings: ['Observed behavior needs an independent acceptance review'] }], findings: [{ stepId: 'recorded-2', message: 'Step has no saved functional check' }] }) }));
  await page.route('**/api/flows/discovery**', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-fire');
  await page.getByRole('button', { name: 'Import from Recording' }).click();
  await page.getByRole('combobox', { name: 'Existing recording' }).selectOption('vest-fire.public');
  await page.getByRole('button', { name: 'Import draft' }).click();
  const editor = page.getByRole('region', { name: 'Flow editor' });
  await expect(editor.getByText('recorded-2: Add functional acceptance criteria')).toBeVisible();
  await expect(editor.locator('details summary')).toHaveCount(2);
  await expect(editor.locator('details summary').first()).toContainText('Open search');
  await expect(editor.locator('details summary').last()).toContainText('Open result');
  await expect(editor.getByRole('button', { name: 'Run saved flow' })).toBeDisabled();
  await editor.locator('details').first().locator('summary').click();
  await expect(editor.getByText('Search panel became visible')).toBeVisible();
  await editor.getByRole('button', { name: 'Accept draft check' }).click();
  await expect(editor.getByText('Search panel became visible')).toHaveCount(0);
  await expect(editor.getByRole('combobox', { name: 'Check' }).first()).toHaveValue('visible');
});

test('AI generation shows progress and opens an unapproved draft in the same editor', async ({ page }) => {
  const draft = { schemaVersion: 1, id: 'vest-fire-ai-fixture', revision: 'draft-revision', productId: 'vest-fire', name: 'Search stock', description: 'Look up a symbol', mode: 'public', source: 'ai-generated', lifecycle: 'draft', parameters: [{ name: 'stockSymbol', type: 'string', purpose: 'configurable', default: 'TCS' }], generators: [], steps: [{ id: 'recorded-1', name: 'Search', risk: 'unknown', action: { kind: 'fill', target: '#stock', value: { kind: 'parameter', name: 'stockSymbol' } }, expectedTransition: [{ kind: 'text', target: '#result', pattern: { kind: 'parameter', name: 'stockSymbol' }, criterion: { source: 'observed', verified: false } }] }] };
  const validation = { valid: true, executable: false, errors: [], warnings: [{ field: 'steps[0].expectedTransition[0].criterion', code: 'review-needed', explanation: 'Review needed' }] };
  let polls = 0;
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [{ id: 'vest-fire', name: 'VestFire', modes: ['public'] }], flows: [] }) }));
  await page.route('**/api/flows/ai/start', route => route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'fixture-job' }) }));
  await page.route('**/api/flows/ai/status?*', route => { polls++; return route.fulfill({ contentType: 'application/json', body: JSON.stringify(polls < 2 ? { status: 'running', events: [{ phase: 'discovery', message: 'Found controls', interactions: [{ action: 'click', selector: '#open', framePath: [], outcome: 'observed' }] }] } : { status: 'complete', events: [], result: { flow: draft, validation, issues: ['Confirm result identity'], suggestions: { suggestions: [], findings: [], observations: [] }, interactions: [], provider: 'fixture-ai' } }) }); });
  await page.route('**/api/flows/discovery?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ selectors: [] }) }));
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-fire');
  await page.getByRole('button', { name: 'Generate with AI' }).click();
  const panel = page.getByRole('region', { name: 'AI flow generation' });
  await panel.getByRole('textbox', { name: 'Operation to test' }).fill('Search for TCS');
  await panel.getByRole('textbox', { name: 'Expected behavior, optional' }).fill('Result identifies TCS');
  await panel.getByRole('button', { name: 'Generate draft' }).click();
  await expect(panel.getByText('Found controls')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Flow editor' }).getByRole('textbox', { name: 'Flow name' })).toHaveValue('Search stock');
  await expect(page.getByText('Confirm result identity')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verify draft locally' })).toBeDisabled();
});

test('AI generation can be cancelled from the Flows tab', async ({ page }) => {
  let cancelled = false;
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [{ id: 'vest-fire', name: 'VestFire', modes: ['public'] }], flows: [] }) }));
  await page.route('**/api/flows/ai/start', route => route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'cancel-job' }) }));
  await page.route('**/api/flows/ai/status?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: cancelled ? 'cancelled' : 'running', events: [], ...(cancelled ? { error: 'Generation cancelled' } : {}) }) }));
  await page.route('**/api/flows/ai/cancel', route => { cancelled = true; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'cancelling' }) }); });
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-fire');
  await page.getByRole('button', { name: 'Generate with AI' }).click();
  const panel = page.getByRole('region', { name: 'AI flow generation' });
  await panel.getByRole('textbox', { name: 'Operation to test' }).fill('Open search');
  await panel.getByRole('button', { name: 'Generate draft' }).click();
  await panel.getByRole('button', { name: 'Cancel generation' }).click();
  await expect(panel.getByRole('alert')).toContainText('Generation cancelled');
  expect(cancelled).toBe(true);
});

test('reviewed AI draft can be verified before saving', async ({ page }) => {
  const draft = { schemaVersion: 1, id: 'vest-fire-ai-preview', revision: 'draft-revision', productId: 'vest-fire', name: 'Check result', description: 'Local fixture', mode: 'public', source: 'ai-generated', lifecycle: 'draft', parameters: [], generators: [], steps: [{ id: 'result', name: 'Result', risk: 'read-only', assertions: [{ kind: 'visible', target: '#result', criterion: { source: 'user-defined', verified: true } }] }] };
  let verified = false;
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [{ id: 'vest-fire', name: 'VestFire', modes: ['public'] }], flows: [] }) }));
  await page.route('**/api/flows/ai/start', route => route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'preview-job' }) }));
  await page.route('**/api/flows/ai/status?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'complete', events: [], result: { flow: draft, validation: { valid: true, executable: true, errors: [], warnings: [] }, issues: [], suggestions: { suggestions: [], findings: [], observations: [] }, interactions: [], provider: 'fixture-ai' } }) }));
  await page.route('**/api/flows/ai/verify', route => { verified = true; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ run: { id: 'preview', startedAt: '2026-11-26T10:00:00Z', status: 'passed', steps: [{ id: 'result', name: 'Result', status: 'passed', assertions: [{ phase: 'assertion', kind: 'visible', status: 'passed' }] }], screenshot: 'vest-fire-ai-preview/preview.png' } }) }); });
  await page.route('**/api/flows/discovery?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ selectors: [] }) }));
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-fire');
  await page.getByRole('button', { name: 'Generate with AI' }).click();
  await page.getByRole('region', { name: 'AI flow generation' }).getByRole('textbox', { name: 'Operation to test' }).fill('Check result');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  const editor = page.getByRole('region', { name: 'Flow editor' });
  await editor.getByRole('button', { name: 'Verify draft locally' }).click();
  await expect(editor.getByText('Draft verification: passed')).toBeVisible();
  await expect(editor.getByRole('link', { name: 'Screenshot' })).toBeVisible();
  expect(verified).toBe(true);
});

test('failed run diagnosis opens accepted locator maintenance as a reviewable draft', async ({ page }) => {
  const flow = { schemaVersion: 1, id: 'vest-fire-broken', revision: 'old-revision', productId: 'vest-fire', name: 'Open result', description: 'Check the result', mode: 'public', source: 'manual', lifecycle: 'reviewed', parameters: [], generators: [], steps: [{ id: 'open', name: 'Open', risk: 'read-only', action: { kind: 'click', target: '#old', approvalId: 'approval-id', operation: 'open' }, expectedTransition: [{ kind: 'visible', target: '#result', criterion: { source: 'user-defined', verified: true } }] }] };
  const run = { id: 'run-1', status: 'failed', startedAt: '2026-11-26T10:00:00Z', definitionRevision: 'old-revision', reason: 'Locator not found', steps: [{ id: 'open', name: 'Open', status: 'failed', action: { kind: 'click', status: 'failed', durationMs: 100, detail: 'Locator not found' }, assertions: [] }] };
  const diagnosis = { runId: run.id, flowId: flow.id, definitionRevision: flow.revision, category: 'broken-locator', confidence: 'medium', confirmed: false, summary: 'The saved locator is missing', uncertainty: ['Discovery may be stale'], affectedSteps: ['open'], evidence: [{ id: 'e1', source: 'step:open', detail: 'click failed' }], suggestions: [{ id: 'suggestion-1', kind: 'replace-locator', stepId: 'open', summary: 'Use the new button locator', reason: 'Discovery found the button', evidenceIds: ['e1'], oldTarget: '#old', newTarget: '#new', framePath: [], requiresReview: true }], discoveryCandidates: [{ selector: '#new', framePath: [] }], availableChecks: [], baseDefinition: flow, validation: { valid: true, executable: true, errors: [], warnings: [] } };
  await page.route('**supabase.co/**', route => route.abort('blockedbyclient'));
  await page.route('**/api/auth/status', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }) }));
  await page.route('**/api/flows', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [{ id: 'vest-fire', name: 'VestFire', modes: ['public'] }], flows: [{ ...flow, currentRevision: flow.revision, editorFlow: flow, validation: { valid: true, executable: true, errors: [], warnings: [] }, history: [run], running: false }] }) }));
  await page.route('**/api/flows/ai/diagnose', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ diagnosis }) }));
  await page.route('**/api/flows/discovery?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ selectors: [] }) }));
  await page.goto('http://127.0.0.1:3100/flows?localOnly=1&page=vest-fire');
  await page.getByRole('button', { name: 'Analyse Failure' }).click();
  const panel = page.getByRole('region', { name: 'Failure diagnosis' });
  await panel.getByRole('button', { name: 'Analyse failure' }).click();
  await expect(panel.getByText('The saved locator is missing')).toBeVisible();
  await panel.getByRole('button', { name: 'Accept', exact: true }).click();
  await panel.getByRole('button', { name: 'Open accepted changes as draft' }).click();
  const editor = page.getByRole('region', { name: 'Flow editor' });
  await expect(editor.getByRole('region', { name: 'Maintenance diff' })).toBeVisible();
  await editor.getByRole('region', { name: 'Maintenance diff' }).locator('summary').click();
  await expect(editor.getByText('"target": "#new"')).toBeVisible();
  expect(await editor.getByText('approval-id').count()).toBe(1); // old revision only
});

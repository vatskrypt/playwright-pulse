import { test, expect } from '@playwright/test';
import { installTemporalMonitor, harvestTemporalData } from '../../src/discover/discovery.ts';
import { suggestFlowChecks } from '../../src/flowSuggestions.ts';
import { flowRevision, validateFlowDefinition } from '../../src/flowValidation.ts';
import { checkUnifiedAssertion } from '../../src/unifiedFlowExecution.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';

test('recorded delayed state changes produce unverified functional suggestions', async ({ page }) => {
  await page.route('http://fixture.local/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
  await page.goto('http://fixture.local/');
  await page.setContent('<button id="open">Open</button><div id="panel" role="dialog" hidden>Stock search</div><input id="stock"><output id="result"></output><output id="total"></output><script>document.querySelector("#open").onclick=()=>setTimeout(()=>{document.querySelector("#panel").hidden=false;history.pushState({},"","/search")},300);document.querySelector("#stock").oninput=e=>{document.querySelector("#result").textContent=e.target.value;document.querySelector("#total").textContent="150"}</script>');
  await installTemporalMonitor(page, 'main');
  await page.locator('#open').click();
  await expect.poll(async () => (await harvestTemporalData(page)).recordedInteractions[0]?.functionalContext?.after?.url).toContain('/search');
  await page.locator('#stock').fill('TCS');
  await page.locator('#stock').blur();
  await expect.poll(async () => (await harvestTemporalData(page)).recordedInteractions.length).toBe(2);
  await expect.poll(async () => (await harvestTemporalData(page)).recordedInteractions[1]?.functionalContext?.after?.elements.find(el => el.selector === '#result')?.text).toBe('TCS');
  const recordings = (await harvestTemporalData(page)).recordedInteractions;
  const flow: FlowDefinitionV1 = { schemaVersion: 1, id: 'local-stock-search', revision: '', productId: 'vest-fire', name: 'Search stock', description: 'Local fixture', mode: 'public', source: 'recorded', lifecycle: 'draft', provenance: { recordingId: 'vest-fire.public' }, parameters: [{ name: 'stockSymbol', type: 'string', purpose: 'configurable', default: 'TCS' }], generators: [], steps: [
    { id: 'open', name: 'Open', risk: 'unknown', recording: { index: 0 }, action: { kind: 'click', target: '#open' } },
    { id: 'search', name: 'Search', risk: 'unknown', recording: { index: 1 }, action: { kind: 'fill', target: '#stock', value: { kind: 'parameter', name: 'stockSymbol' } } },
  ] };
  flow.revision = flowRevision(flow);
  const report = suggestFlowChecks(flow, recordings);
  expect(report.suggestions.some(item => item.stepId === 'open' && item.assertion.kind === 'visible' && item.assertion.target === '#panel')).toBe(true);
  expect(report.suggestions.some(item => item.stepId === 'open' && item.assertion.kind === 'url' && item.assertion.pattern === '^/search$')).toBe(true);
  expect(report.suggestions.some(item => item.stepId === 'search' && item.assertion.kind === 'text' && item.assertion.target === '#result' && typeof item.assertion.pattern === 'object' && item.assertion.pattern.kind === 'parameter')).toBe(true);
  expect(report.suggestions.every(item => item.assertion.criterion.source === 'observed' && !item.assertion.criterion.verified)).toBe(true);
  const bindings = { parameters: { stockSymbol: 'TCS' }, generated: {}, captured: {} };
  await checkUnifiedAssertion(page, report.suggestions.find(item => item.assertion.kind === 'url')!.assertion, bindings);
  await checkUnifiedAssertion(page, { kind: 'text', target: '#stock', attribute: 'value', pattern: { kind: 'parameter', name: 'stockSymbol' }, criterion: { source: 'user-defined', verified: true } }, bindings);
  flow.steps[0].expectedTransition = report.suggestions.filter(item => item.stepId === 'open').map(item => item.assertion);
  expect(validateFlowDefinition(flow, [{ id: 'vest-fire', modes: ['public'] }]).executable).toBe(false);
});

test('iframe recording keeps frame evidence and suggests numeric validity', async ({ page }) => {
  await page.setContent('<iframe id="child"></iframe>');
  const child = page.frames().find(item => item !== page.mainFrame());
  expect(child).toBeTruthy();
  await child!.setContent('<button id="go">Show</button><output id="value"></output><script>document.querySelector("#go").onclick=()=>{document.querySelector("#value").textContent="125.5"}</script>');
  const frame = page.frameLocator('#child');
  await expect(frame.locator('#go')).toBeVisible();
  await installTemporalMonitor(child!, 'child');
  await frame.locator('#go').click();
  await expect.poll(async () => (await harvestTemporalData(child!)).recordedInteractions[0]?.functionalContext?.after?.elements.find(el => el.selector === '#value')?.text).toBe('125.5');
  const recordings = (await harvestTemporalData(child!)).recordedInteractions;
  const flow: FlowDefinitionV1 = { schemaVersion: 1, id: 'local-frame', revision: '', productId: 'vest-fire', name: 'Frame', description: 'Local', mode: 'public', source: 'recorded', lifecycle: 'draft', parameters: [], generators: [], steps: [{ id: 'click', name: 'Click', risk: 'unknown', recording: { index: 0 }, action: { kind: 'click', target: '#go', framePath: ['iframe#child'] } }] };
  const report = suggestFlowChecks(flow, recordings);
  expect(report.suggestions.some(item => item.assertion.kind === 'number' && item.assertion.target === '#value' && item.assertion.framePath?.[0] === 'iframe#child')).toBe(true);
  expect(report.suggestions[0].evidence.frameId).toBe('child');
});

test('removed content, validation messages, and numeric relationships remain unverified', () => {
  const flow: FlowDefinitionV1 = { schemaVersion: 1, id: 'local-form', revision: '', productId: 'vest-fire', name: 'Form', description: 'Fixture', mode: 'public', source: 'recorded', lifecycle: 'draft', parameters: [], generators: [], steps: [{ id: 'submit', name: 'Submit', risk: 'unknown', recording: { index: 0 }, action: { kind: 'click', target: '#submit' } }] };
  const item = (selector: string, role: string, text?: string) => ({ selector, frameId: 'main', role, visible: true, fragile: false, ...(text ? { text } : {}) });
  const report = suggestFlowChecks(flow, [{ functionalContext: { before: { url: 'http://fixture.local/', observedAtMs: 0, elements: [item('#hint', 'status', 'Enter a value'), item('#total', 'output', '10'), item('#subtotal', 'output', '10')] }, after: { url: 'http://fixture.local/', observedAtMs: 200, elements: [item('#alert', 'alert', 'Invalid value'), item('#total', 'output', '20'), item('#subtotal', 'output', '20')] }, locatorCandidates: [{ selector: '#submit', fragile: false, reason: 'stable id' }], observation: 'settled' } }]);
  expect(report.suggestions.some(s => s.assertion.kind === 'hidden' && s.assertion.target === '#hint')).toBe(true);
  expect(report.suggestions.some(s => s.assertion.kind === 'text' && s.assertion.target === '#alert')).toBe(true);
  expect(report.suggestions.some(s => s.assertion.kind === 'consistent' && s.assertion.tolerance === 0)).toBe(true);
  expect(report.observations[0].differences.some(difference => difference.kind === 'hidden' && difference.selector === '#hint')).toBe(true);
  expect(report.findings.some(f => f.message.includes('no saved functional check'))).toBe(true);
  expect(report.suggestions.every(s => s.assertion.criterion.verified === false)).toBe(true);
});

test('numeric input and output relationship uses the live input value', async ({ page }) => {
  await page.setContent('<input id="amount" value="200"><output id="total">200</output>');
  const flow: FlowDefinitionV1 = { schemaVersion: 1, id: 'local-calculation', revision: '', productId: 'vest-fire', name: 'Calculation', description: 'Fixture', mode: 'public', source: 'recorded', lifecycle: 'draft', parameters: [], generators: [], steps: [{ id: 'input', name: 'Input', risk: 'unknown', recording: { index: 0 }, action: { kind: 'fill', target: '#amount', value: { kind: 'fixed', value: '200' } } }] };
  const el = (selector: string, role: string, text?: string, value?: string) => ({ selector, frameId: 'main', role, visible: true, fragile: false, ...(text ? { text } : {}), ...(value ? { value } : {}) });
  const report = suggestFlowChecks(flow, [{ functionalContext: { before: { url: 'http://fixture.local/', observedAtMs: 0, elements: [el('#amount', 'input', undefined, '100'), el('#total', 'output', '100')] }, after: { url: 'http://fixture.local/', observedAtMs: 100, elements: [el('#amount', 'input', undefined, '200'), el('#total', 'output', '200')] }, locatorCandidates: [], observation: 'settled' } }]);
  const relation = report.suggestions.find(item => item.assertion.kind === 'consistent' && item.assertion.other?.target === '#amount');
  expect(relation).toBeTruthy();
  expect(report.findings.some(item => item.message.includes('configurable parameter'))).toBe(true);
  await checkUnifiedAssertion(page, relation!.assertion, { parameters: {}, generated: {}, captured: {} });
});

test('distinguishes change types accurately: input values, enabled/disabled, checked, and presence', () => {
  const flow: FlowDefinitionV1 = {
    schemaVersion: 1,
    id: 'change-types-flow',
    revision: '',
    productId: 'vest-fire',
    name: 'Change Types',
    description: 'Fixture',
    mode: 'public',
    source: 'recorded',
    lifecycle: 'draft',
    parameters: [],
    generators: [],
    steps: [{ id: 'interact', name: 'Interact', risk: 'unknown', recording: { index: 0 }, action: { kind: 'click', target: '#toggle-btn' } }]
  };

  const beforeElements = [
    { selector: '#query-input', frameId: 'main', role: 'textbox', visible: true, fragile: false, value: 'Old Value', enabled: true, checked: false, inDom: true },
    { selector: '#submit-btn', frameId: 'main', role: 'button', visible: true, fragile: false, enabled: false, inDom: true },
    { selector: '#agree-checkbox', frameId: 'main', role: 'checkbox', visible: true, fragile: false, checked: false, inDom: true },
    { selector: '#loading-spinner', frameId: 'main', role: 'status', visible: true, fragile: false, inDom: true },
    { selector: '#modal-dialog', frameId: 'main', role: 'dialog', visible: false, fragile: false, inDom: false }
  ];

  const afterElements = [
    { selector: '#query-input', frameId: 'main', role: 'textbox', visible: true, fragile: false, value: 'Infosys', enabled: true, checked: false, inDom: true },
    { selector: '#submit-btn', frameId: 'main', role: 'button', visible: true, fragile: false, enabled: true, inDom: true },
    { selector: '#agree-checkbox', frameId: 'main', role: 'checkbox', visible: true, fragile: false, checked: true, inDom: true },
    { selector: '#loading-spinner', frameId: 'main', role: 'status', visible: false, fragile: false, inDom: true },
    { selector: '#modal-dialog', frameId: 'main', role: 'dialog', visible: true, fragile: false, inDom: true }
  ];

  const report = suggestFlowChecks(flow, [{
    functionalContext: {
      before: { url: 'http://fixture.local/', observedAtMs: 100, elements: beforeElements },
      after: { url: 'http://fixture.local/', observedAtMs: 350, elements: afterElements },
      locatorCandidates: [{ selector: '#toggle-btn', fragile: false, reason: 'stable id' }],
      observation: 'settled'
    }
  }]);

  // Input value change check
  const valueSugg = report.suggestions.find(s => s.assertion.target === '#query-input');
  expect(valueSugg).toBeTruthy();
  expect(valueSugg?.changeType).toBe('value');
  expect(valueSugg?.mockCodeSnippet).toContain('.toHaveValue(');
  expect(valueSugg?.mockCodeSnippet).not.toContain('.toContainText(');

  // Enabled state change check
  const enabledSugg = report.suggestions.find(s => s.assertion.target === '#submit-btn');
  expect(enabledSugg).toBeTruthy();
  expect(enabledSugg?.changeType).toBe('enabled');
  expect(enabledSugg?.mockCodeSnippet).toContain('.toBeEnabled()');

  // Checked state change check
  const checkedSugg = report.suggestions.find(s => s.assertion.target === '#agree-checkbox');
  expect(checkedSugg).toBeTruthy();
  expect(checkedSugg?.changeType).toBe('checked');
  expect(checkedSugg?.mockCodeSnippet).toContain('.toBeChecked()');

  // Hidden state change check
  const hiddenSugg = report.suggestions.find(s => s.assertion.target === '#loading-spinner');
  expect(hiddenSugg).toBeTruthy();
  expect(hiddenSugg?.changeType).toBe('hidden');
  expect(hiddenSugg?.mockCodeSnippet).toContain('.toBeHidden()');

  // Presence/visible state change check
  const visibleSugg = report.suggestions.find(s => s.assertion.target === '#modal-dialog');
  expect(visibleSugg).toBeTruthy();
  expect(visibleSugg?.changeType).toBe('visible');
  expect(visibleSugg?.mockCodeSnippet).toContain('.toBeVisible()');

  // Verify transition timing is preserved
  expect(valueSugg?.evidence?.transitionTimeMs).toBe(250);
});

test('interaction producing at least 18 suggestions preserves change types and stability', () => {
  const flow: FlowDefinitionV1 = {
    schemaVersion: 1,
    id: 'large-changes-flow',
    revision: '',
    productId: 'vest-fire',
    name: 'Large Change Flow',
    description: 'Fixture',
    mode: 'public',
    source: 'recorded',
    lifecycle: 'draft',
    parameters: [],
    generators: [],
    steps: [{ id: 'bulk-step', name: 'Bulk Action', risk: 'unknown', recording: { index: 0 }, action: { kind: 'click', target: '#run-all' } }]
  };

  const beforeElements = [];
  const afterElements = [];

  // Generate 20 distinct element state changes (all non-fragile with unique IDs/classes)
  for (let i = 1; i <= 20; i++) {
    const isHigh = i % 2 === 1;
    const selector = isHigh ? `#item-${i}` : `.card >> text=Item ${i}`;
    beforeElements.push({
      selector,
      frameId: 'main',
      role: 'generic',
      visible: false,
      fragile: false,
      inDom: true,
      text: `Before text ${i}`
    });
    afterElements.push({
      selector,
      frameId: 'main',
      role: 'generic',
      visible: true,
      fragile: false,
      inDom: true,
      text: `After text ${i}`
    });
  }

  const report = suggestFlowChecks(flow, [{
    functionalContext: {
      before: { url: 'http://fixture.local/', observedAtMs: 50, elements: beforeElements },
      after: { url: 'http://fixture.local/', observedAtMs: 400, elements: afterElements },
      locatorCandidates: [{ selector: '#run-all', fragile: false, reason: 'stable id' }],
      observation: 'settled'
    }
  }]);

  expect(report.suggestions.length).toBeGreaterThanOrEqual(18);

  // Verify locator reliability ratings and distinct change types
  const highReliability = report.suggestions.filter(s => s.locatorReliability?.level === 'high');
  const mediumReliability = report.suggestions.filter(s => s.locatorReliability?.level === 'medium');
  expect(highReliability.length).toBeGreaterThan(0);
  expect(mediumReliability.length).toBeGreaterThan(0);

  // Verify all have observed source and unverified status
  expect(report.suggestions.every(s => s.assertion.criterion.source === 'observed' && !s.assertion.criterion.verified)).toBe(true);
});

test('intelligent grouping, advisory recommendations and redundancy detection', () => {
  const flow: FlowDefinitionV1 = {
    schemaVersion: 1,
    id: 'infosys-click-flow',
    revision: '',
    productId: 'vest-fire',
    name: 'Click Infosys Flow',
    description: 'Fixture testing grouped outcomes',
    mode: 'public',
    source: 'recorded',
    lifecycle: 'draft',
    parameters: [{ name: 'query', type: 'string', purpose: 'configurable', default: 'Infosys' }],
    generators: [],
    steps: [{ id: 'step-1', name: 'Click Infosys', risk: 'unknown', recording: { index: 0 }, action: { kind: 'click', target: '#si-query' } }]
  };

  const beforeElements = [
    { selector: '#si-query', frameId: 'main', role: 'textbox', visible: true, fragile: false, value: '', inDom: true },
    { selector: '#si-preview', frameId: 'main', role: 'dialog', visible: true, fragile: false, text: 'Quick Preview Card', inDom: true },
    { selector: '#si-loading', frameId: 'main', role: 'status', visible: true, fragile: false, inDom: true },
    { selector: '#si-analysis', frameId: 'main', role: 'section', visible: false, fragile: false, inDom: true },
    { selector: '#si-analysis >> .header', frameId: 'main', role: 'h2', visible: false, fragile: false, text: 'Infosys Details', inDom: true },
    { selector: '#si-analysis >> .growth-score', frameId: 'main', role: 'output', visible: false, fragile: false, text: '85', inDom: true }
  ];

  const afterElements = [
    { selector: '#si-query', frameId: 'main', role: 'textbox', visible: true, fragile: false, value: 'Infosys', inDom: true },
    { selector: '#si-preview', frameId: 'main', role: 'dialog', visible: false, fragile: false, inDom: true },
    { selector: '#si-loading', frameId: 'main', role: 'status', visible: false, fragile: false, inDom: true },
    { selector: '#si-analysis', frameId: 'main', role: 'section', visible: true, fragile: false, inDom: true },
    { selector: '#si-analysis >> .header', frameId: 'main', role: 'h2', visible: true, fragile: false, text: 'Infosys Details', inDom: true },
    { selector: '#si-analysis >> .growth-score', frameId: 'main', role: 'output', visible: true, fragile: false, text: '85', inDom: true }
  ];

  const report = suggestFlowChecks(flow, [{
    functionalContext: {
      before: { url: 'http://fixture.local/', observedAtMs: 100, elements: beforeElements },
      after: { url: 'http://fixture.local/', observedAtMs: 440, elements: afterElements },
      locatorCandidates: [{ selector: '#si-query', fragile: false, reason: 'stable id' }],
      observation: 'settled'
    }
  }]);

  // Check group structure
  expect(report.groups).toBeDefined();
  expect(report.groups?.length).toBeGreaterThanOrEqual(3);

  // Grouped inputs
  const inputSugg = report.suggestions.find(s => s.assertion.target === '#si-query');
  expect(inputSugg?.groupKey).toBe('form-inputs');
  expect(inputSugg?.recommendation?.isRecommended).toBe(true);

  // Recommended loading dismissal check
  const loadingSugg = report.suggestions.find(s => s.assertion.target === '#si-loading');
  expect(loadingSugg?.groupKey).toBe('loading-states');
  expect(loadingSugg?.recommendation?.isRecommended).toBe(true);
  expect(loadingSugg?.recommendation?.rationale).toContain('clears the loading indicator');

  // Redundancy check between container #si-analysis and child #si-analysis >> .header
  const childHeaderSugg = report.suggestions.find(s => s.assertion.target === '#si-analysis >> .header');
  expect(childHeaderSugg).toBeDefined();
  expect(childHeaderSugg?.recommendation?.isPotentiallyRedundant).toBe(true);
  expect(childHeaderSugg?.recommendation?.redundantWith).toBe('#si-analysis');
});

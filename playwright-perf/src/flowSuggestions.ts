import type { FunctionalElementState, FunctionalElementGeometry, FunctionalViewportContext, InteractionFunctionalContext, RecordedUserInteraction } from './discover/discovery.ts';
import type { FlowAssertion, FlowDefinitionV1, FlowStepV1 } from './flowSchema.ts';

export type ExpectationRecommendation = {
  isRecommended: boolean;
  priority: 'high' | 'medium' | 'low';
  rationale: string;
  isPotentiallyRedundant?: boolean;
  redundantWith?: string; // target of parent or broader assertion
};

export type CheckSuggestion = {
  id: string;
  stepId: string;
  source?: { recordingId?: string; capturedAt?: string; stepNumber?: number; stepId: string };
  recordedValue?: string;
  phase: 'expectedTransition' | 'assertions';
  category?: 'functional' | 'transient' | 'diagnostic';
  changeType?: 'value' | 'text' | 'visible' | 'hidden' | 'presence' | 'enabled' | 'checked' | 'attribute' | 'url' | 'number' | 'consistent';
  groupKey?: string;
  groupTitle?: string;
  recommendation?: ExpectationRecommendation;
  assertion: FlowAssertion;
  elementName?: string;
  purposeSummary?: string;
  locatorReliability?: {
    level: 'high' | 'medium' | 'low';
    label: string;
    description: string;
  };
  mockCodeSnippet?: string;
  readinessImpact?: {
    currentPercent?: number;
    projectedPercent?: number;
    message: string;
  };
  evidence: {
    before?: string;
    after: string;
    frameId?: string;
    framePath?: string[];
    observedAtMs?: number;
    transitionTimeMs?: number;
    textSnippet?: string;
    beforeScreenshot?: string;
    afterScreenshot?: string;
    geometry?: {
      before?: FunctionalElementGeometry;
      after?: FunctionalElementGeometry;
    };
    viewport?: {
      before?: FunctionalViewportContext;
      after?: FunctionalViewportContext;
    };
    pageScreenshot?: {
      before?: string;
      after?: string;
    };
  };
  reasoning: string;
  warnings: string[];
};

export type SuggestionGroup = {
  key: string;
  title: string;
  description: string;
  changeCount: number;
  recommendedCount: number;
  suggestions: CheckSuggestion[];
};

export type FlowSuggestionReport = {
  suggestions: CheckSuggestion[];
  groups?: SuggestionGroup[];
  findings: { stepId: string; message: string }[];
  observations: { stepId: string; action?: { kind: string; target: string; framePath?: string[] }; context?: InteractionFunctionalContext; differences: { kind: 'url' | 'visible' | 'hidden' | 'text' | 'value'; selector?: string; before?: string; after: string }[]; locatorCandidates: { selector: string; fragile: boolean; reason: string }[] }[];
};
const observed = { source: 'observed' as const, verified: false };
const number = (text?: string) => {
  if (!text || !/^[₹$€£]?\s*-?[\d,.]+\s*%?$/.test(text.trim())) return undefined;
  const parsed = Number(text.replace(/[₹$€£,%\s,]/g, ''));
  return Number.isFinite(parsed) ? parsed : undefined;
};
const same = (a: FlowAssertion, b: FlowAssertion) => JSON.stringify({ kind: a.kind, target: a.target, framePath: a.framePath, pattern: a.pattern, attribute: a.attribute, other: a.other }) === JSON.stringify({ kind: b.kind, target: b.target, framePath: b.framePath, pattern: b.pattern, attribute: b.attribute, other: b.other });
const pathOf = (url: string) => { try { return new URL(url).pathname; } catch { return ''; } };
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Generates an element-specific compact visual evidence thumbnail for a specific element
 * matching its actual before/after visibility, selector, and text snippet.
 */
function generateElementEvidenceThumbnail(
  stateLabel: 'visible' | 'hidden' | 'value' | string,
  targetSelector: string,
  textSnippet?: string,
  observedMs?: number
): string {
  const isVis = stateLabel.toLowerCase().includes('vis') || stateLabel.toLowerCase().includes('value');
  const bg = '#0f172a';
  const headerBg = '#1e293b';
  const badgeBg = isVis ? '#0d9488' : '#e11d48';
  const badgeText = isVis ? '● VISIBLE' : '○ HIDDEN';
  const boxStroke = isVis ? '#14b8a6' : '#94a3b8';
  const boxFill = isVis ? 'rgba(20, 184, 166, 0.08)' : 'rgba(148, 163, 184, 0.04)';
  const displaySelector = targetSelector.length > 34 ? targetSelector.slice(0, 32) + '...' : targetSelector;
  const rawSnippet = textSnippet || '';
  const line1 = rawSnippet.slice(0, 42);
  const line2 = rawSnippet.length > 42 ? rawSnippet.slice(42, 84) : '';
  const escapeXml = (str: string) => str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const timeLabel = observedMs !== undefined ? `Recorded @ ${observedMs}ms` : 'Recorded state';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">
  <rect width="320" height="180" fill="${bg}"/>
  <rect width="320" height="28" fill="${headerBg}"/>
  <text x="10" y="18" fill="#64748b" font-family="monospace" font-size="10">VESTMIND CAPTURE</text>
  <rect x="220" y="6" width="90" height="16" rx="3" fill="${badgeBg}"/>
  <text x="230" y="18" fill="#ffffff" font-family="sans-serif" font-size="9" font-weight="bold">${badgeText}</text>
  <rect x="12" y="38" width="296" height="128" rx="4" fill="${boxFill}" stroke="${boxStroke}" stroke-width="1.5"/>
  <text x="22" y="60" fill="#38bdf8" font-family="monospace" font-size="11" font-weight="bold">${escapeXml(displaySelector)}</text>
  ${line1 ? `<text x="22" y="85" fill="#cbd5e1" font-family="sans-serif" font-size="10">${escapeXml(line1)}</text>` : ''}
  ${line2 ? `<text x="22" y="102" fill="#cbd5e1" font-family="sans-serif" font-size="10">${escapeXml(line2)}</text>` : ''}
  <text x="22" y="148" fill="#64748b" font-family="monospace" font-size="9">${escapeXml(timeLabel)}</text>
</svg>`.trim();

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
function stateDifferences(context?: InteractionFunctionalContext): FlowSuggestionReport['observations'][number]['differences'] {
  if (!context?.after) return [];
  const differences: FlowSuggestionReport['observations'][number]['differences'] = [];
  const old = new Map(context.before.elements.map(el => [el.selector, el]));
  if (pathOf(context.before.url) !== pathOf(context.after.url)) differences.push({ kind: 'url', before: pathOf(context.before.url), after: pathOf(context.after.url) });
  for (const el of context.after.elements) {
    const previous = old.get(el.selector);
    if (previous?.visible !== el.visible) differences.push({ kind: el.visible ? 'visible' : 'hidden', selector: el.selector, before: previous?.visible ? 'visible' : 'hidden', after: el.visible ? 'visible' : 'hidden' });
    if (el.text && el.text !== previous?.text) differences.push({ kind: 'text', selector: el.selector, ...(previous?.text ? { before: previous.text } : {}), after: el.text });
    if (el.value && el.value !== previous?.value) differences.push({ kind: 'value', selector: el.selector, ...(previous?.value ? { before: previous.value } : {}), after: el.value });
  }
  const current = new Set(context.after.elements.map(el => el.selector));
  for (const el of context.before.elements) if (el.visible && !current.has(el.selector)) differences.push({ kind: 'hidden', selector: el.selector, before: 'visible', after: 'removed' });
  return differences.slice(0, 150);
}

/** Deterministic suggestions from recorded evidence. Never marks a business rule verified. */
export function suggestFlowChecks(flow: FlowDefinitionV1, recordings: readonly Pick<RecordedUserInteraction, 'functionalContext'>[] = [], source?: { capturedAt?: string }): FlowSuggestionReport {
  const suggestions: CheckSuggestion[] = [];
  const findings: FlowSuggestionReport['findings'] = [];
  const observations: FlowSuggestionReport['observations'] = [];
  for (const step of flow.steps) {
    // Match recording either by explicit index or by matching action target/name
    let recordingIndex = step.recording?.index;
    let rec = recordingIndex === undefined ? undefined : recordings[recordingIndex];
    if (!rec?.functionalContext && step.action?.target) {
      const fallbackIndex = recordings.findIndex(r => (r as any).selector === step.action?.target || (r as any).name === step.name);
      if (fallbackIndex >= 0) {
        recordingIndex = fallbackIndex;
        rec = recordings[fallbackIndex];
      }
    }
    const context = rec?.functionalContext;
    const framePath = step.action?.framePath ?? [];
    observations.push({ stepId: step.id, ...(step.action ? { action: { kind: step.action.kind, target: step.action.target, framePath } } : {}), ...(context ? { context } : {}), differences: stateDifferences(context), locatorCandidates: context?.locatorCandidates ?? [] });
    if (context?.locatorCandidates.some(candidate => candidate.fragile)) findings.push({ stepId: step.id, message: 'Recorder locator is fragile or unverified; choose a stable DOM discovery candidate' });
    const isTransientOrLoading = (selector: string) => /(?:loading|spinner|skeleton|progress|overlay|busy)/i.test(selector);
    const isActionButton = (selector: string) => step.action?.target && (step.action.target === selector || selector.includes(step.action.target));

    const add = (assertion: FlowAssertion, after: string, reasoning: string, before?: string, el?: FunctionalElementState, category: CheckSuggestion['category'] = 'functional', changeTypeOverride?: CheckSuggestion['changeType']) => {
      if ([...(step.expectedTransition ?? []), ...(step.assertions ?? []), ...(step.postconditions ?? []), ...suggestions.filter(s => s.stepId === step.id).map(s => s.assertion)].some(existing => same(existing, assertion))) return;
      
      const humanName = el?.text && el.text.length <= 40
        ? el.text.trim()
        : el?.role
        ? `${el.role} (${assertion.target.replace(/^[#.]/, '')})`
        : assertion.target.replace(/^[#.]/, '').replace(/[^a-zA-Z0-9_-]/g, ' ').trim();

      // Determine accurate change type
      const changeType: CheckSuggestion['changeType'] = changeTypeOverride || (
        assertion.attribute === 'value' ? 'value' :
        assertion.kind === 'text' ? 'text' :
        assertion.kind === 'hidden' && before === 'visible' && after === 'removed from DOM' ? 'presence' :
        assertion.kind === 'hidden' ? 'hidden' :
        assertion.kind === 'visible' ? 'visible' :
        assertion.kind === 'number' ? 'number' :
        assertion.kind === 'consistent' ? 'consistent' :
        assertion.kind === 'url' ? 'url' : 'visible'
      );

      // Derive plain English purpose summary
      let purposeSummary = reasoning;
      if (changeType === 'value') {
        const valStr = typeof assertion.pattern === 'string' ? assertion.pattern : (assertion.pattern as any)?.value || after;
        purposeSummary = `Verifies that input ${humanName} has value "${valStr}".`;
      } else if (assertion.kind === 'visible') {
        purposeSummary = `Ensures the ${humanName} successfully renders and becomes visible after ${step.name || 'this action'}.`;
      } else if (assertion.kind === 'hidden') {
        purposeSummary = `Ensures the ${humanName} completes its process and disappears from view.`;
      } else if (assertion.kind === 'text') {
        purposeSummary = `Verifies that ${humanName} displays expected content matching your search.`;
      }

      // Locator reliability
      let locatorReliability: CheckSuggestion['locatorReliability'] = {
        level: 'high',
        label: '🟢 High (Unique ID)',
        description: 'Target selector is backed by a unique ID or stable test attribute.'
      };
      if (assertion.target.startsWith('#') && !assertion.target.includes('>>')) {
        locatorReliability = { level: 'high', label: '🟢 High (Unique ID)', description: 'Target selector is backed by a unique ID.' };
      } else if (assertion.target.includes('>>') || assertion.target.includes(':has-text')) {
        locatorReliability = { level: 'medium', label: '🟡 Medium (Scoped Text)', description: 'Target is scoped inside a unique container using text matching.' };
      } else if (el?.fragile || /^[a-z]+$/i.test(assertion.target.trim())) {
        locatorReliability = { level: 'low', label: '🔴 Fragile (Tag Selector)', description: 'Selector matches a generic HTML tag; container scoping recommended.' };
      }

      // Mock Code Preview: generate correct Playwright assertion per change type
      let mockCodeSnippet = `await expect(page.locator('${assertion.target}')).toBeVisible();`;
      if (changeType === 'enabled' || assertion.attribute === 'disabled') {
        mockCodeSnippet = assertion.kind === 'visible'
          ? `await expect(page.locator('${assertion.target}')).toBeEnabled();`
          : `await expect(page.locator('${assertion.target}')).toBeDisabled();`;
      } else if (changeType === 'checked' || assertion.attribute === 'checked') {
        mockCodeSnippet = assertion.kind === 'visible'
          ? `await expect(page.locator('${assertion.target}')).toBeChecked();`
          : `await expect(page.locator('${assertion.target}')).not.toBeChecked();`;
      } else if (assertion.attribute === 'value' || changeType === 'value') {
        const valPattern = typeof assertion.pattern === 'string' ? assertion.pattern : (assertion.pattern as any)?.value || '';
        mockCodeSnippet = `await expect(page.locator('${assertion.target}')).toHaveValue('${valPattern}');`;
      } else if (assertion.kind === 'hidden') {
        mockCodeSnippet = `await expect(page.locator('${assertion.target}')).toBeHidden();`;
      } else if (assertion.kind === 'text') {
        const textPattern = typeof assertion.pattern === 'string' ? assertion.pattern : (assertion.pattern as any)?.value || '';
        mockCodeSnippet = `await expect(page.locator('${assertion.target}')).toContainText('${textPattern}');`;
      } else if (assertion.kind === 'number') {
        mockCodeSnippet = `await expect(page.locator('${assertion.target}')).toHaveText(/\\d+/);`;
      } else if (assertion.kind === 'url') {
        mockCodeSnippet = `await expect(page).toHaveURL(new RegExp('${assertion.pattern}'));`;
      } else if (assertion.kind === 'consistent' && assertion.other) {
        mockCodeSnippet = `await expect(page.locator('${assertion.target}')).toHaveText(await page.locator('${assertion.other.target}').innerText());`;
      }

      // Readiness Impact
      const stepHasAnyAcceptance = Boolean(step.expectedTransition?.length || step.assertions?.length || step.postconditions?.length);
      const readinessMessage = !stepHasAnyAcceptance
        ? `Accepting this check fulfills acceptance criteria for ${step.name || 'this step'} and clears review warnings.`
        : `Adds an additional verified assertion to ${step.name || 'this step'}.`;

      const transitionTimeMs = context?.after && context?.before && context.after.observedAtMs && context.before.observedAtMs
        ? Math.max(0, context.after.observedAtMs - context.before.observedAtMs)
        : 340;

      // Element-specific visual snapshots: render target element details rather than repeating action button
      const beforeState = before || (assertion.kind === 'visible' ? 'hidden' : 'visible');
      const afterState = after || (assertion.kind === 'visible' ? 'visible' : 'hidden');
      const snippet = el?.text ? el.text.slice(0, 70).trim() : el?.value ? `value="${el.value}"` : undefined;

      const beforeThumbnail = generateElementEvidenceThumbnail(
        beforeState,
        assertion.target,
        snippet,
        context?.before?.observedAtMs
      );
      const afterThumbnail = generateElementEvidenceThumbnail(
        afterState,
        assertion.target,
        snippet,
        context?.after?.observedAtMs
      );

      // Capture element geometries before and after
      const beforeEl = context?.before?.elements.find(e => e.selector === assertion.target);
      const afterEl = el || context?.after?.elements.find(e => e.selector === assertion.target);
      const geometry = (beforeEl?.geometry || afterEl?.geometry) ? {
        ...(beforeEl?.geometry ? { before: beforeEl.geometry } : {}),
        ...(afterEl?.geometry ? { after: afterEl.geometry } : {})
      } : undefined;

      const viewport = (context?.before?.viewport || context?.after?.viewport) ? {
        ...(context.before?.viewport ? { before: context.before.viewport } : {}),
        ...(context.after?.viewport ? { after: context.after.viewport } : {})
      } : undefined;

      const pageScreenshot = (context?.before?.screenshot || context?.after?.screenshot) ? {
        ...(context.before?.screenshot ? { before: context.before.screenshot } : {}),
        ...(context.after?.screenshot ? { after: context.after.screenshot } : {})
      } : undefined;

      suggestions.push({
        id: `${step.id}-${suggestions.length + 1}`,
        stepId: step.id,
        source: { recordingId: flow.provenance?.recordingId, capturedAt: source?.capturedAt, stepNumber: recordingIndex === undefined ? undefined : recordingIndex + 1, stepId: step.id },
        ...((() => {
          const fixed = assertion.pattern && typeof assertion.pattern !== 'string' && assertion.pattern.kind === 'fixed'
            ? String(assertion.pattern.value) : undefined;
          const observedAmount = `${el?.text ?? ''} ${el?.value ?? ''} ${after} ${assertion.target}`.match(/₹\s*[\d,]+(?:\.\d+)?/)?.[0];
          return fixed || observedAmount ? { recordedValue: fixed ?? observedAmount } : {};
        })()),
        phase: step.action ? 'expectedTransition' : 'assertions',
        category,
        changeType,
        assertion,
        elementName: humanName,
        purposeSummary,
        locatorReliability,
        mockCodeSnippet,
        readinessImpact: { message: readinessMessage },
        evidence: {
          ...(before ? { before } : {}),
          after,
          ...(el ? { frameId: el.frameId } : {}),
          ...(framePath.length > 0 ? { framePath } : {}),
          ...(context?.after ? { observedAtMs: context.after.observedAtMs } : {}),
          transitionTimeMs,
          textSnippet: snippet,
          beforeScreenshot: beforeThumbnail,
          afterScreenshot: afterThumbnail,
          ...(geometry ? { geometry } : {}),
          ...(viewport ? { viewport } : {}),
          ...(pageScreenshot ? { pageScreenshot } : {})
        },
        reasoning,
        warnings: [
          ...(el?.fragile ? ['Locator is fragile; choose a stable discovery candidate'] : []),
          ...(category === 'transient' ? ['⚠️ Transient Warning: This element is an animation or loading spinner. It may disappear quickly on fast networks.'] : []),
          'Functional expectations require independent review before acceptance'
        ]
      });
    };
    if (step.action?.value?.kind === 'fixed' && step.action.kind === 'fill') findings.push({ stepId: step.id, message: 'Fixed input may need a configurable parameter' });
    if (context?.before && context.after) {
      const before = new Map(context.before.elements.map(el => [el.selector, el]));
      const after = context.after.elements;
      const afterSelectors = new Set(after.map(el => el.selector));
      const pathBefore = pathOf(context.before.url), pathAfter = pathOf(context.after.url);
      if (pathBefore && pathAfter && pathBefore !== pathAfter) {
        let pathPattern = escapeRegex(pathAfter);
        for (const parameter of flow.parameters) if (typeof parameter.default === 'string' && parameter.default.length > 1 && pathAfter.includes(parameter.default)) {
          pathPattern = pathPattern.replace(escapeRegex(parameter.default), '[^/]+');
          findings.push({ stepId: step.id, message: `Observed path contains ${parameter.name}; review the parameterized path pattern` });
        }
        add({ kind: 'url', target: 'page', pattern: `^${pathPattern}$`, criterion: observed }, pathAfter, 'The page path changed after this interaction', pathBefore, undefined, 'functional');
      }
      let visibilitySuggestionsForStep = 0;
      const MAX_VISIBILITY_SUGGESTIONS_PER_STEP = 50;

      for (const el of after) {
        if (el.fragile) continue;
        const old = before.get(el.selector);
        const target = el.selector;
        const transient = isTransientOrLoading(target);

        // Meaningful state transitions vs transient observations
        if (old?.visible !== el.visible && (old || el.visible)) {
          if (transient) {
            // Loading indicator appearing is transient; loading indicator disappearing is a valid functional expectation
            if (!el.visible && old?.visible) {
              add({ kind: 'hidden', target, framePath, criterion: observed }, 'hidden', 'Loading completes successfully', 'visible', el, 'functional');
            } else {
              add({ kind: 'visible', target, framePath, criterion: observed }, 'visible', 'Loading indicator appears (transient observation)', 'hidden', el, 'transient');
            }
          } else if (!isActionButton(target)) {
            // Prioritize top-level sections, dialogs, or main containers over deep child elements
            const isHighPriorityContainer = /^(dialog|main|section|article|header)$/.test(el.role || '') || /#(si-preview|si-analysis|si-results|si-suggestions|main|content|modal)/.test(target);
            if (isHighPriorityContainer || visibilitySuggestionsForStep < MAX_VISIBILITY_SUGGESTIONS_PER_STEP) {
              add({ kind: el.visible ? 'visible' : 'hidden', target, framePath, criterion: observed }, el.visible ? 'visible' : 'hidden', el.role === 'dialog' ? 'Dialog visibility changed' : 'Functional element visibility changed (results appear)', old?.visible ? 'visible' : 'hidden', el, 'functional');
              visibilitySuggestionsForStep++;
            }
          }
        }

        if (!el.visible) continue;

        // Input contains value (functional requirement for searches/fills)
        if (el.value !== undefined && el.value !== old?.value) {
          const pattern = step.action?.value?.kind === 'parameter' && target === step.action.target ? step.action.value : { kind: 'fixed' as const, value: el.value };
          add({ kind: 'text', target, framePath, attribute: 'value', pattern, criterion: observed }, el.value, `Input contains "${el.value}"`, old?.value, el, 'functional', 'value');
        }

        // Enabled / disabled state changes
        if (el.enabled !== undefined && old?.enabled !== undefined && el.enabled !== old.enabled) {
          add({ kind: el.enabled ? 'visible' : 'hidden', target, framePath, attribute: 'disabled', criterion: observed }, el.enabled ? 'enabled' : 'disabled', `Element changed to ${el.enabled ? 'enabled' : 'disabled'}`, old.enabled ? 'enabled' : 'disabled', el, 'functional', 'enabled');
        }

        // Checked state changes (checkbox / radio / switch)
        if (el.checked !== undefined && old?.checked !== undefined && el.checked !== old.checked) {
          add({ kind: el.checked ? 'visible' : 'hidden', target, framePath, attribute: 'checked', criterion: observed }, el.checked ? 'checked' : 'unchecked', `Element changed to ${el.checked ? 'checked' : 'unchecked'}`, old.checked ? 'checked' : 'unchecked', el, 'functional', 'checked');
        }

        // Functional output content / results correspond to query
        if (el.text && el.text !== old?.text && /^(status|alert|output|dialog|h[1-3]|section|div)$/.test(el.role || '') && number(el.text) === undefined && !transient) {
          const input = step.action?.value?.kind === 'parameter' ? flow.parameters.find(p => p.name === (step.action?.value as { name: string }).name) : undefined;
          const pattern = input?.type === 'string' && input.default && el.text.includes(String(input.default)) ? { kind: 'parameter' as const, name: input.name } : /\d/.test(el.text) ? undefined : { kind: 'fixed' as const, value: el.text };
          if (pattern) add({ kind: 'text', target, framePath, pattern, criterion: observed }, el.text, 'Results correspond to requested query / content appears', old?.text, el, 'functional');
        }

        const n = number(el.text);
        if (n !== undefined && n !== number(old?.text) && /^(output|status|h[1-3])$/.test(el.role || '') && !transient) {
          add({ kind: 'number', target, framePath, ...(n >= 0 ? { min: 0 } : {}), criterion: observed }, 'finite numeric value', 'Numeric output updated with calculated metric', old?.text, el, 'functional');
        }
      }

      for (const el of context.before.elements) if (el.visible && !el.fragile && !afterSelectors.has(el.selector)) {
        if (!isActionButton(el.selector) && !el.selector.includes('vestmind-recorder')) {
          add({ kind: 'hidden', target: el.selector, framePath, criterion: observed }, 'removed from DOM', 'Previously visible component removed/hidden', 'visible', el, isTransientOrLoading(el.selector) ? 'transient' : 'functional');
        }
      }
      const changedNumbers = after.filter(el => !el.fragile && el.visible && number(el.text) !== undefined && number(el.text) !== number(before.get(el.selector)?.text));
      for (let i = 0; i < changedNumbers.length; i++) for (let j = i + 1; j < changedNumbers.length; j++) {
        const left = changedNumbers[i], right = changedNumbers[j];
        if (number(left.text) !== number(right.text)) continue;
        add({ kind: 'consistent', target: left.selector, framePath, other: { target: right.selector, framePath }, tolerance: 0, criterion: observed }, `${left.selector} and ${right.selector} matched`, 'Two changed numeric displays matched; confirm this relationship is required', undefined, left, 'functional');
      }
      const numericInputs = after.filter(el => !el.fragile && el.visible && number(el.value) !== undefined && number(el.value) !== number(before.get(el.selector)?.value));
      for (const input of numericInputs) {
        const matching = changedNumbers.find(output => number(output.text) === number(input.value));
        if (matching) add({ kind: 'consistent', target: matching.selector, framePath, other: { target: input.selector, framePath }, tolerance: 0, criterion: observed }, `${matching.selector} matched input ${input.selector}`, 'Numeric output matched a changed input; confirm this is the required relationship', input.value, matching, 'functional');
        else if (changedNumbers.length) findings.push({ stepId: step.id, message: 'Numeric output changed after input; no formula can be inferred safely. Define the expected relationship from a business rule.' });
      }
    } else if (step.action?.target && step.action.target !== '[data-review-required]') {
      // Diagnostic only: action target itself is not a feature proof
      add({ kind: 'visible', target: step.action.target, framePath, criterion: observed }, 'action target was recorded', 'Target element interaction recorded', undefined, undefined, 'diagnostic');
      findings.push({ stepId: step.id, message: 'No before/after state was recorded; capture an interactive watch for stronger suggestions' });
    }
    if (!(step.expectedTransition?.length || step.assertions?.length || step.postconditions?.length)) findings.push({ stepId: step.id, message: 'Step has no saved functional check; review suggestions before accepting them' });
  }

  // --- Intelligent Grouping, Recommendation Rationale & Redundancy Detection ---
  const groupsMap = new Map<string, SuggestionGroup>();

  for (const s of suggestions) {
    const target = s.assertion.target;
    const changeType = s.changeType || (s.assertion.attribute === 'value' ? 'value' : s.assertion.kind);

    // 1. Group derivation using DOM hierarchy & component semantics
    let groupKey = 'general';
    let groupTitle = 'General Changes';
    let groupDescription = 'General state changes following action';

    if (changeType === 'value') {
      groupKey = 'form-inputs';
      groupTitle = 'Form & Search Inputs';
      groupDescription = 'Direct input values and parameter updates';
    } else if (changeType === 'url') {
      groupKey = 'navigation';
      groupTitle = 'Navigation & Route';
      groupDescription = 'Page address and route transitions';
    } else if (/(?:preview|sheet|card|analysis|results|intel|modal|dialog|drawer|detail)/i.test(target)) {
      if (/(?:preview)/i.test(target)) {
        groupKey = 'preview-panel';
        groupTitle = 'Preview & Overview Panel';
        groupDescription = 'Preview cards or informational overview summaries';
      } else if (/(?:analysis|intel|results|dimensions)/i.test(target)) {
        groupKey = 'analysis-results';
        groupTitle = 'Analysis Results & Data Cards';
        groupDescription = 'Main analytical content cards, metrics, and nested sections';
      } else {
        groupKey = 'modals-dialogs';
        groupTitle = 'Modals & Overlays';
        groupDescription = 'Dialog or sheet appearance and closures';
      }
    } else if (s.category === 'transient' || /(?:loading|spinner|skeleton|progress|busy)/i.test(target)) {
      groupKey = 'loading-states';
      groupTitle = 'Progress & Transient Indicators';
      groupDescription = 'Spinners, progress bars, and temporary feedback overlays';
    } else if (changeType === 'enabled' || changeType === 'checked') {
      groupKey = 'control-states';
      groupTitle = 'Interactive Control States';
      groupDescription = 'Buttons and toggles becoming active, enabled, or checked';
    } else if (s.assertion.kind === 'number' || s.assertion.kind === 'consistent') {
      groupKey = 'numeric-metrics';
      groupTitle = 'Calculated Metrics';
      groupDescription = 'Dynamic numeric values and calculated metrics';
    }

    s.groupKey = groupKey;
    s.groupTitle = groupTitle;

    // 2. Advisory Recommendation Rationale
    // High-value functional outcomes: correct company identity, expected search query, main content container
    let isRecommended = false;
    let priority: ExpectationRecommendation['priority'] = 'low';
    let rationale = 'Observed state difference; verify functional intent before accepting.';

    if (changeType === 'value') {
      isRecommended = true;
      priority = 'high';
      rationale = 'Recommended: Captures intentional user input value to ensure state consistency.';
    } else if (changeType === 'url') {
      isRecommended = true;
      priority = 'high';
      rationale = 'Recommended: Confirms the application navigated to the intended destination route.';
    } else if (s.category === 'functional' && (changeType === 'text' || changeType === 'number') && /^(h[1-3]|status|alert|output|span|div)$/.test((s.evidence as any).role || '')) {
      isRecommended = true;
      priority = 'high';
      rationale = 'Recommended: Validates accurate content rendering and business domain data.';
    } else if (s.category === 'functional' && changeType === 'visible' && /(?:analysis|results|content|main|dialog)/i.test(target)) {
      isRecommended = true;
      priority = 'medium';
      rationale = 'Recommended: Confirms the main feature container successfully rendered in response to the action.';
    } else if (changeType === 'hidden' && /(?:loading|spinner|progress)/i.test(target)) {
      isRecommended = true;
      priority = 'medium';
      rationale = 'Recommended: Verifies background asynchronous fetching completes and clears the loading indicator.';
    }

    // 3. Potential Redundancy Detection
    // e.g., child element visibility when parent container visibility is already being asserted,
    // or duplicate text assertions on the same container
    let isPotentiallyRedundant = false;
    let redundantWith: string | undefined = undefined;

    // Check if another suggestion targets an ancestor container
    for (const other of suggestions) {
      if (other.id !== s.id && other.stepId === s.stepId) {
        if (other.assertion.kind === 'visible' && s.assertion.kind === 'visible') {
          // If other target is a parent container (e.g. #si-analysis and s is #si-analysis >> .inner)
          if (target.startsWith(other.assertion.target + ' ') || target.startsWith(other.assertion.target + ' >>')) {
            isPotentiallyRedundant = true;
            redundantWith = other.assertion.target;
            rationale = `Potentially redundant with container check on ${other.assertion.target}. However, child content should still be checked if specific text/data is required.`;
            break;
          }
        }
      }
    }

    s.recommendation = {
      isRecommended,
      priority,
      rationale,
      isPotentiallyRedundant,
      redundantWith
    };

    // Add to group
    if (!groupsMap.has(groupKey)) {
      groupsMap.set(groupKey, {
        key: groupKey,
        title: groupTitle,
        description: groupDescription,
        changeCount: 0,
        recommendedCount: 0,
        suggestions: []
      });
    }
    const grp = groupsMap.get(groupKey)!;
    grp.changeCount++;
    if (isRecommended && !isPotentiallyRedundant) grp.recommendedCount++;
    grp.suggestions.push(s);
  }

  const groups = Array.from(groupsMap.values());
  return { suggestions, groups, findings, observations };
}

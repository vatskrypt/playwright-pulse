import type { RecordedUserInteraction } from './discover/discovery.ts';
import { FLOW_SCHEMA_VERSION, type FlowDefinitionV1, type FlowStepV1, type FlowAssertion, type FlowValue, type FlowDataset, type FlowDatasetScenario } from './flowSchema.ts';
import { flowRevision, validateFlowDefinition, type FlowIssue, type FlowValidation } from './flowValidation.ts';
import { classifyInteraction } from './interactionClassification.ts';

export type ConversionReport = {
  flow: FlowDefinitionV1;
  validation: FlowValidation;
  issues: FlowIssue[];
  convertedCount: number;
  recordingCount: number;
};

export type DiscoveredElementCandidate = {
  id?: string;
  accessibleName?: string;
  name?: string;
  tag?: string;
  role?: string;
  identityText?: string;
  containerSelector?: string;
  frameSelector?: string;
  candidateSelectors?: {
    strategy?: string;
    selector?: string;
    isUnique?: boolean;
    isUniqueVisible?: boolean;
    verified?: boolean;
    playwrightExpression?: string;
  }[];
};

export type RecordingInput = Omit<RecordedUserInteraction, 'action'> & { action: string; closeAction?: unknown };

const id = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'recorded';
const sensitive = (s: string) => /(?:password|passwd|otp|token|secret|api[_ -]?key|authorization|bearer|account(?:number)?|\bpan(?:number)?\b|phone|mobile|email|address|dob|birth|income|salary|\b\d{10,16}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(s);
const financialField = (s: string) => /(?:balance|holding|portfolio value|investment amount|income|salary|bank|account)/i.test(s);
const financialValue = (s: string) => /^[₹$€£]\s*[\d,.]+$/.test(s);
const symbolField = (s: string) => /(?:stock|symbol|ticker|scrip|search)/i.test(s);

/**
 * Automatically match recorded action against discovered elements using accessible names,
 * attributes, text, frame context, and DOM fingerprints.
 */
export function matchDiscoveryCandidate(
  interaction: { selector?: string; name?: string; action?: string; frame?: string },
  elements: readonly DiscoveredElementCandidate[]
): {
  selector: string;
  framePath: string[];
  resolvedCandidate?: string;
  confidence: 'high' | 'medium' | 'ambiguous' | 'none';
  reason?: string;
} {
  const rawSelector = interaction.selector || '';
  const interactionName = (interaction.name || '').trim();
  const frameSelector = interaction.frame && interaction.frame !== 'main' ? `iframe#${interaction.frame}` : undefined;

  if (!elements || elements.length === 0) {
    return {
      selector: rawSelector,
      framePath: frameSelector ? [frameSelector] : [],
      confidence: 'none',
      reason: 'No discovery elements available'
    };
  }

  // 1. Exact selector match in candidateSelectors or element identity
  for (const elem of elements) {
    const framePath = elem.frameSelector ? [elem.frameSelector] : frameSelector ? [frameSelector] : [];
    const directMatch = (elem.candidateSelectors ?? []).find(c => c.selector === rawSelector);
    if (directMatch && (directMatch.isUnique || directMatch.isUniqueVisible)) {
      return {
        selector: directMatch.selector!,
        framePath,
        resolvedCandidate: directMatch.selector!,
        confidence: 'high',
        reason: 'Direct match with unique discovered candidate selector'
      };
    }
  }

  // 2. Semantic text & accessible name matching (e.g. "Can AI predict stock prices?", "Reliance")
  // Extract key search terms from name or selector attribute e.g. [data-example="Reliance"]
  const attrMatch = rawSelector.match(/\[(?:data-[a-z-]+|name|aria-label|value|title)=["']?([^"']+)["']?\]/i);
  const keyword = attrMatch ? attrMatch[1] : interactionName.replace(/^(?:Click|Type|Press|Hover)\s+/i, '').trim();

  if (keyword && keyword.length > 2) {
    const matchingElements: { elem: DiscoveredElementCandidate; bestCandidate?: string; score: number }[] = [];

    for (const elem of elements) {
      let score = 0;
      const accName = (elem.accessibleName || elem.name || '').trim();
      const identity = (elem.identityText || '').trim();

      if (accName.toLowerCase() === keyword.toLowerCase()) score += 10;
      else if (accName.toLowerCase().includes(keyword.toLowerCase())) score += 6;

      if (identity.toLowerCase() === keyword.toLowerCase()) score += 8;
      else if (identity.toLowerCase().includes(keyword.toLowerCase())) score += 5;

      // Bonus if tag/role matches selector hint
      if (rawSelector.includes('summary') && elem.tag === 'summary') score += 4;
      if (rawSelector.includes('button') && (elem.tag === 'button' || elem.role === 'button')) score += 4;

      if (score >= 5) {
        // Pick best candidate selector
        const best = (elem.candidateSelectors ?? []).find(c => c.isUnique && (c.strategy === 'region-scoped' || c.strategy === 'role-name' || c.strategy === 'text'))
          || (elem.candidateSelectors ?? []).find(c => c.isUnique || c.isUniqueVisible)
          || (elem.candidateSelectors ?? [])[0];

        if (best?.selector) {
          matchingElements.push({ elem, bestCandidate: best.selector, score });
        }
      }
    }

    matchingElements.sort((a, b) => b.score - a.score);

    if (matchingElements.length === 1 || (matchingElements.length > 1 && matchingElements[0].score > matchingElements[1].score + 3)) {
      const top = matchingElements[0];
      const framePath = top.elem.frameSelector ? [top.elem.frameSelector] : frameSelector ? [frameSelector] : [];
      return {
        selector: top.bestCandidate!,
        framePath,
        resolvedCandidate: top.bestCandidate!,
        confidence: 'high',
        reason: `Matched discovered element "${top.elem.accessibleName || top.elem.identityText}" with score ${top.score}`
      };
    } else if (matchingElements.length > 1) {
      return {
        selector: matchingElements[0].bestCandidate || rawSelector,
        framePath: frameSelector ? [frameSelector] : [],
        confidence: 'ambiguous',
        reason: `Multiple candidates matched "${keyword}". Verification recommended.`
      };
    }
  }

  // 3. Fallback: check if raw selector is a bare tag (like 'summary' or 'button') that is fragile
  const isBareTag = /^[a-z][a-z0-9]*$/i.test(rawSelector);
  return {
    selector: rawSelector,
    framePath: frameSelector ? [frameSelector] : [],
    confidence: isBareTag ? 'ambiguous' : 'medium',
    reason: isBareTag ? 'Bare tag selector is potentially ambiguous' : undefined
  };
}

/** Converts only recorded actions. Inferred states are unverified observations, never approved criteria. */
export function convertRecordingToFlow(input: {
  flowId: string; productId: string; mode: 'public' | 'auth'; name: string; description: string;
  recordingId: string; interactions: readonly RecordingInput[];
  discoveryElements?: readonly DiscoveredElementCandidate[];
}, products: readonly { id: string; modes: readonly string[] }[]): ConversionReport {
  const issues: FlowIssue[] = [];
  const report = (field: string, code: string, explanation: string, stepId?: string) => issues.push({ field, code, explanation, stepId });
  const steps: FlowStepV1[] = [];
  const parameters: FlowDefinitionV1['parameters'] = [];
  const datasets: FlowDataset[] = [];
  const sampledGroups = new Map<string, { paramName: string; options: string[]; questionPrompt?: string }>();
  const safeTitle = sensitive(input.name) ? 'Recorded functional flow' : input.name;
  const safeDescription = sensitive(input.description) ? 'Converted from an interaction recording; review required.' : input.description;
  const safeRecordingId = sensitive(input.recordingId) ? 'redacted-recording' : input.recordingId;
  if (safeTitle !== input.name) report('name', 'redacted-name', 'Potentially user-specific flow name was redacted');
  if (safeDescription !== input.description) report('description', 'redacted-description', 'Potentially user-specific description was redacted');
  if (safeRecordingId !== input.recordingId) report('recordingId', 'redacted-provenance', 'Potentially user-specific recording ID was redacted');
  const seen = new Set<string>();

  // Helper to normalize prompt text into a clean camelCase parameter name
  const toParamName = (text: string, fallback: string) => {
    const clean = text
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 4)
      .map((w, idx) => idx === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join('');
    return clean.length >= 3 ? clean : fallback;
  };

  for (const [i, rec] of input.interactions.entries()) {
    const stepId = `recorded-${i + 1}`;
    const field = `recording[${i}]`;
    const raw = rec as unknown as Record<string, unknown>;

    // Attempt automatic DOM discovery locator resolution
    const match = matchDiscoveryCandidate(rec, input.discoveryElements ?? []);

    const defaultFallbackName = () => {
      const targetHint = typeof rec.selector === 'string' && rec.selector.trim() && !sensitive(rec.selector)
        ? rec.selector.replace(/^[#.]/, '').replace(/[^a-zA-Z0-9_-]/g, ' ')
        : '';
      return targetHint.trim() ? `Interact with ${targetHint.trim()}` : `Recorded interaction ${i + 1}`;
    };

    const safeName = typeof rec.name === 'string' && rec.name.trim() && !sensitive(rec.name) ? rec.name : defaultFallbackName();
    if (safeName !== rec.name) report(`${field}.name`, 'redacted-name', 'Potentially user-specific name was redacted', stepId);

    // Use automatically resolved selector if high confidence, otherwise preserve raw/fallback
    const chosenSelector = match.confidence === 'high' && match.resolvedCandidate ? match.resolvedCandidate : rec.selector;
    const selector = typeof chosenSelector === 'string' && chosenSelector.trim() && !sensitive(chosenSelector) ? chosenSelector : '[data-review-required]';
    if (selector !== rec.selector && match.confidence !== 'high') {
      report(`${field}.selector`, 'missing-or-sensitive-locator', 'Locator is absent or potentially user-specific; replace before review', stepId);
    }

    if (match.confidence === 'ambiguous') {
      report(`${field}.selector`, 'ambiguous-locator', match.reason || 'Recorded locator is ambiguous; candidate verification recommended', stepId);
    }

    const framePath = match.framePath.length > 0 ? match.framePath : (typeof rec.frame === 'string' && rec.frame !== 'main' ? [`iframe#${rec.frame}`] : []);

    const key = `${rec.action}:${rec.frame ?? 'main'}:${selector}`;
    if (seen.has(key)) report(field, 'repeated-action', 'Repeated action preserved; source recorder may deduplicate other repeats', stepId);
    seen.add(key);

    // Determine safety risk based on semantic interaction classification rather than blanket read-only
    let stepRisk: FlowStepV1['risk'] = 'unknown';
    if (rec.action === 'initial-check') {
      stepRisk = 'read-only';
    } else {
      const classification = classifyInteraction({
        accessibleName: rec.name || '',
        role: rec.action === 'click' ? 'button' : 'input',
        elementType: rec.action === 'type' ? 'text-input' : 'button',
        isSubmit: /submit|order|buy|sell|pay|confirm|delete|destroy/i.test(`${rec.name} ${rec.selector}`),
      });

      if (classification.safety === 'safe') {
        stepRisk = 'read-only';
      } else if (classification.safety === 'prohibited') {
        stepRisk = /delete|destroy|purge|cancel/i.test(`${rec.name} ${rec.selector}`) ? 'destructive' : 'financial';
      } else {
        stepRisk = 'unknown';
      }
    }

    // Check for Multi-Option Sampling interaction
    const isSampled = Boolean(raw.isOptionSample);
    const questionGroup = (typeof raw.questionGroup === 'string' && raw.questionGroup.trim()) ? raw.questionGroup.trim() : undefined;
    const optionText = (typeof raw.optionValue === 'string' && raw.optionValue.trim()) 
      ? raw.optionValue.trim() 
      : safeName.replace(/^Click\s+/i, '').trim();

    // Discard input prompts/placeholders from options
    const isInputPlaceholder = (s: string) => /^(or type your answer|in rupees|or type it|or type the amount|what would you like to spend)/i.test(s.trim());

    const rawSampleOptions: string[] = Array.isArray(raw.sampleOptions) 
      ? (raw.sampleOptions as unknown[]).filter((s): s is string => typeof s === 'string' && s.trim().length > 0 && !isInputPlaceholder(s))
      : [];

    if (isSampled && optionText && !isInputPlaceholder(optionText)) {
      const groupKey = questionGroup || (selector.includes('>>') ? selector.split('>>')[0].trim() : 'mcqGroup');
      let existingGroup = sampledGroups.get(groupKey);

      if (!existingGroup) {
        const paramBase = questionGroup ? toParamName(questionGroup, `optionChoice${i + 1}`) : `choice${i + 1}`;
        let paramName = paramBase;
        let suffix = 2;
        while (parameters.some(p => p.name === paramName)) {
          paramName = `${paramBase}${suffix++}`;
        }

        // Initialize with clicked option plus any automatically detected sibling options
        const initialOptions: string[] = [optionText];
        for (const sib of rawSampleOptions) {
          if (!initialOptions.some(o => o.toLowerCase() === sib.toLowerCase())) {
            initialOptions.push(sib);
          }
        }

        existingGroup = {
          paramName,
          options: initialOptions,
          questionPrompt: questionGroup
        };
        sampledGroups.set(groupKey, existingGroup);

        parameters.push({
          name: paramName,
          type: 'string',
          purpose: 'configurable',
          default: optionText
        });

        // Determine dynamic locator for this option choice
        // Support buttons with data-label, data-value, or inner text
        let dynamicSelector = `button:is(:has-text("{{parameter.${paramName}}}"), [data-label="{{parameter.${paramName}}}"], [data-value="{{parameter.${paramName}}}"])`;
        if (selector.includes('>>')) {
          const parts = selector.split('>>');
          const container = parts.slice(0, -1).join('>>').trim();
          dynamicSelector = `${container} >> button:is(:has-text("{{parameter.${paramName}}}"), [data-label="{{parameter.${paramName}}}"], [data-value="{{parameter.${paramName}}}"])`;
        }

        const step: FlowStepV1 = {
          id: stepId,
          name: questionGroup ? `Select: ${questionGroup.slice(0, 45)}` : `Select ${safeName}`,
          recording: { index: i, ...(typeof rec.timestampMs === 'number' ? { timestampMs: rec.timestampMs } : {}) },
          risk: 'read-only',
          action: {
            kind: 'click',
            target: dynamicSelector,
            framePath
          },
          expectedTransition: [
            {
              target: dynamicSelector,
              framePath,
              kind: 'visible',
              criterion: {
                source: 'user-defined',
                verified: true
              }
            }
          ]
        };

        steps.push(step);
        report(`${field}.sample`, 'option-sampled', `Sampled option "${optionText}" (${initialOptions.length} detected choices) initialized as parameterized step with variable {{parameter.${paramName}}}`, stepId);
        continue;
      } else {
        // Option belongs to already established question group
        if (!existingGroup.options.some(o => o.toLowerCase() === optionText.toLowerCase())) {
          existingGroup.options.push(optionText);
        }
        for (const sib of rawSampleOptions) {
          if (!existingGroup.options.some(o => o.toLowerCase() === sib.toLowerCase())) {
            existingGroup.options.push(sib);
          }
        }
        report(`${field}.sample`, 'option-appended', `Sampled option "${optionText}" appended to parameter dataset choices for ${existingGroup.paramName}`, stepId);
        // Do not add a redundant step; it's folded into the parameterized step
        continue;
      }
    }

    const step: FlowStepV1 = { id: stepId, name: safeName, recording: { index: i, ...(typeof rec.timestampMs === 'number' ? { timestampMs: rec.timestampMs } : {}) }, risk: stepRisk };
    if (rec.action === 'click') step.action = { kind: 'click', target: selector, framePath };
    else if (rec.action === 'initial-check') {
      // Pure acceptance / expectation check step, no action required
    }
    else if (rec.action === 'type') {
      let actionValue: FlowValue | undefined;
      if (typeof rec.value === 'string' && rec.value) {
        if (sensitive(rec.value) || financialValue(rec.value) || sensitive(`${rec.name} ${rec.selector}`) || financialField(`${rec.name} ${rec.selector}`)) {
          const name = `recordedInput${i + 1}`;
          parameters.push({ name, type: 'string', purpose: 'synthetic', required: true });
          actionValue = { kind: 'parameter', name };
          report(`${field}.value`, 'sensitive-redacted', 'Sensitive or user-specific input was removed; supply synthetic data after review', stepId);
        } else if (symbolField(`${rec.name} ${rec.selector}`) && /^[A-Z][A-Z0-9.-]{1,15}$/.test(rec.value)) {
          const name = parameters.some(p => p.name === 'stockSymbol') ? `stockSymbol${i + 1}` : 'stockSymbol';
          parameters.push({ name, type: 'string', purpose: 'configurable', default: rec.value });
          actionValue = { kind: 'parameter', name };
          report(`${field}.value`, 'parameter-suggested', 'Stock symbol was made configurable; review intended input', stepId);
        } else {
          actionValue = { kind: 'fixed', value: rec.value };
          report(`${field}.value`, 'literal-review', 'Fixed input retained; review whether it should be configurable', stepId);
        }
      } else {
        const name = `recordedInput${i + 1}`;
        parameters.push({ name, type: 'string', purpose: 'synthetic', required: true });
        actionValue = { kind: 'parameter', name };
        report(`${field}.value`, 'missing-input', 'Recorder did not provide the typed value', stepId);
      }
      step.action = { kind: 'fill', target: selector, framePath, value: actionValue };
    } else report(`${field}.action`, 'unsupported-recorded-action', 'Recorded action has no safe conversion', stepId);

    if (rec.expectedState && typeof rec.expectedState.selector === 'string') {
      const observed = rec.expectedState;
      // Also match observed state selector automatically against discovery
      const stateMatch = matchDiscoveryCandidate(
        { selector: observed.selector, name: (observed as any).text },
        input.discoveryElements ?? []
      );
      const chosenObservedSelector = stateMatch.confidence === 'high' && stateMatch.resolvedCandidate ? stateMatch.resolvedCandidate : observed.selector;
      const observedSelector = !sensitive(chosenObservedSelector) ? chosenObservedSelector : '[data-review-required]';
      let assertion: FlowAssertion | undefined;
      const base = { target: observedSelector, framePath: stateMatch.framePath.length ? stateMatch.framePath : framePath, criterion: { source: 'observed' as const, verified: false } };
      if (observed.state === 'visible' || observed.state === 'hidden') assertion = { ...base, kind: observed.state };
      else if (observed.state === 'expanded' || observed.state === 'selected') assertion = { ...base, kind: 'text', attribute: observed.state === 'expanded' ? 'aria-expanded' : 'aria-selected', pattern: '^true$' };
      if (assertion) step.expectedTransition = [assertion];
      else report(`${field}.expectedState`, 'unsupported-observation', 'Observed state needs a manually defined assertion', stepId);
      report(`${field}.expectedState`, 'unverified-observation', 'Inferred state is an unverified observation, not a functional requirement', stepId);
      if (observed.text !== undefined || observed.value !== undefined) report(`${field}.expectedState`, 'observed-literal-omitted', 'Observed text or value was omitted; review before defining a functional expectation', stepId);
    }
    if (raw.closeAction !== undefined) report(`${field}.closeAction`, 'nested-close-action', 'Recorder attached a suggested close action; review and author an explicit step if needed', stepId);
    
    // Process live manual assertions captured in-browser via the Recorder HUD
    if (Array.isArray(raw.manualAssertions) && raw.manualAssertions.length > 0) {
      const parsedAssertions = raw.manualAssertions.map((ma: any) => {
        let assertionTarget = ma.target || selector;
        let assertionFramePath = framePath;

        // If assertion target is bare or ambiguous (e.g. "p", "div", "span"), resolve against discovery elements using semantic name
        if (typeof assertionTarget === 'string' && /^[a-z][a-z0-9]*$/i.test(assertionTarget.trim()) && input.discoveryElements) {
          const match = matchDiscoveryCandidate(
            { selector: assertionTarget, name: ma.name || safeName },
            input.discoveryElements
          );
          if (match.resolvedCandidate) {
            assertionTarget = match.resolvedCandidate;
            if (match.framePath.length) assertionFramePath = match.framePath;
          } else if (ma.name && ma.name.trim().length <= 50) {
            assertionTarget = `${assertionTarget}:has-text("${ma.name.trim().replace(/"/g, '\\"')}")`;
          }
        }

        return {
          kind: ma.kind || 'visible',
          target: assertionTarget,
          framePath: assertionFramePath,
          attribute: ma.attribute,
          pattern: ma.pattern,
          criterion: { source: 'user-defined' as const, verified: true }
        };
      });

      // Deduplicate assertions that share identical target, kind, attribute, pattern, and framePath
      const seenAssertionKeys = new Set<string>();
      const deduplicated: FlowAssertion[] = [];
      for (const a of parsedAssertions) {
        const frameKey = (a.framePath ?? []).join('>');
        const key = `${a.kind}:${a.target}:${frameKey}:${a.attribute ?? ''}:${typeof a.pattern === 'string' ? a.pattern : JSON.stringify(a.pattern ?? '')}`;
        if (!seenAssertionKeys.has(key)) {
          seenAssertionKeys.add(key);
          deduplicated.push(a);
        }
      }

      step.assertions = deduplicated;
    } else {
      report(field, 'missing-acceptance', 'Add functional acceptance criteria from a reviewed source', stepId);
    }
    steps.push(step);
  }

  // Build scenario datasets if any options were sampled
  if (sampledGroups.size > 0) {
    const scenarios: FlowDatasetScenario[] = [];
    let scenarioCounter = 1;

    // Generate individual option scenarios
    for (const group of sampledGroups.values()) {
      for (const opt of group.options) {
        scenarios.push({
          id: `scenario-${scenarioCounter++}`,
          name: `${group.paramName}: ${opt.slice(0, 30)}`,
          description: `Sampled choice "${opt}" for ${group.questionPrompt || group.paramName}`,
          inputs: {
            [group.paramName]: opt
          },
          tags: ['sampled-choice']
        });
      }
    }

    datasets.push({
      id: 'sampled-options-dataset',
      name: 'Sampled Options & Answers',
      scenarios
    });
  }

  const flowTags: string[] = [input.mode === 'auth' ? 'auth' : 'public'];

  const flow: FlowDefinitionV1 = {
    schemaVersion: FLOW_SCHEMA_VERSION, id: id(input.flowId), revision: '', productId: input.productId,
    name: safeTitle, description: safeDescription, mode: input.mode, source: 'recorded', lifecycle: 'draft',
    provenance: { recordingId: safeRecordingId, note: 'Recorded sequence with automatic DOM discovery resolution' },
    parameters, generators: [], datasets: datasets.length > 0 ? datasets : undefined, steps,
    tags: flowTags,
  };
  flow.revision = flowRevision(flow);
  return { flow, validation: validateFlowDefinition(flow, products), issues, convertedCount: steps.filter(s => !!s.action).length, recordingCount: input.interactions.length };
}

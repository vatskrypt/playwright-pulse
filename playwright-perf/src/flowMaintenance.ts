import type { FlowDiagnosis } from './aiFlowDiagnosis.ts';
import type { FlowAssertion, FlowDefinitionV1 } from './flowSchema.ts';

/** Creates an unsaved draft. Applying a locator replacement also removes its old approval. */
export function applyDiagnosisSuggestions(diagnosis: FlowDiagnosis, selectedIds: string[], current: FlowDefinitionV1): FlowDefinitionV1 {
  if (current.id !== diagnosis.flowId || current.revision !== diagnosis.definitionRevision) throw new Error('The flow changed since this diagnosis; review the executed revision first');
  const draft = structuredClone(current);
  const selected = diagnosis.suggestions.filter(item => selectedIds.includes(item.id));
  if (selected.length !== selectedIds.length) throw new Error('Unknown maintenance suggestion');
  for (const suggestion of selected) {
    const step = draft.steps.find(item => item.id === suggestion.stepId)!;
    if (suggestion.kind === 'replace-locator') {
      if (!diagnosis.discoveryCandidates.some(item => item.selector === suggestion.newTarget && JSON.stringify(item.framePath) === JSON.stringify(suggestion.framePath ?? []))) throw new Error('Replacement locator is not in the saved discovery report');
      const replace = (locator: { target: string; framePath?: string[] } | undefined) => { if (locator && locator.target === suggestion.oldTarget) { locator.target = suggestion.newTarget!; locator.framePath = suggestion.framePath; } };
      replace(step.action);
      for (const check of [...(step.preconditions ?? []), ...(step.expectedTransition ?? []), ...(step.assertions ?? []), ...(step.postconditions ?? [])]) { replace(check); replace(check.other); }
      for (const capture of step.captures ?? []) replace(capture.locator);
      if (step.action) { delete step.action.approvalId; delete step.action.operation; }
      step.risk = 'unknown';
    } else if (suggestion.kind === 'add-wait') {
      if (!step.action?.target) throw new Error('A wait suggestion needs an existing action target');
      const wait: FlowAssertion = { kind: 'visible', target: step.action.target, framePath: step.action.framePath, criterion: { source: 'observed', verified: false } };
      step.preconditions = [...(step.preconditions ?? []), wait];
    } else if (suggestion.kind === 'add-check') {
      const check = diagnosis.availableChecks.find(item => item.id === suggestion.checkId);
      if (!check) throw new Error('Suggested check is unavailable');
      step.assertions = [...(step.assertions ?? []), { ...structuredClone(check.assertion), criterion: { source: 'observed', verified: false } }];
    }
  }
  draft.lifecycle = 'draft'; draft.revision = '';
  return draft;
}

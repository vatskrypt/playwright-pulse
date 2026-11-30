import type { FlowStepV1 } from '../../../../playwright-perf/src/flowSchema.ts';

/** Suggests a journey-oriented label without changing the saved recording. */
export function recordedStepName(step: FlowStepV1, nextStep?: FlowStepV1): string | null {
  const name = step.name?.trim() ?? '';
  if (!step.recording || !name) return null;
  const amountField = /(?:or type the )?amount in rupees|amount field/i.test(name);
  if (amountField && step.action?.kind === 'fill') return 'Enter amount';
  if (amountField && step.action?.kind === 'click') return 'Focus amount field';
  if (/^click\s+next\b/i.test(name)) {
    return /review/i.test(nextStep?.name ?? '') ? 'Continue to review' : 'Continue';
  }
  if (/^click\s+review\b/i.test(name)) return 'Review changes';
  const cleaned = name.replace(/\s*\(copy\)\s*$/i, '').replace(/^click\s+or type\s+/i, 'Focus ');
  return cleaned !== name ? cleaned : null;
}

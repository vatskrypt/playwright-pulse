import type { FlowStepV1 } from '../../../../playwright-perf/src/flowSchema.ts';

import { recordedStepName } from './recordedStepName';

/** Short labels for navigation only; the saved name remains in the editor. */
export function flowStepLabel(step: FlowStepV1, index: number, nextStep?: FlowStepV1): string {
  const full = recordedStepName(step, nextStep) || step.name?.trim() || `Step ${index + 1}`;
  if (full.length <= 44) return full;
  const placeholder = step.action?.target.match(/placeholder="([^"]+)"/)?.[1];
  if (placeholder && (step.action?.kind === 'click' || step.action?.kind === 'fill')) {
    const subject = placeholder.replace(/^Or type the /i, '').replace(/,?\s*e\.g\..*$/i, '').trim();
    if (subject) return `${step.action.kind === 'fill' ? 'Enter' : 'Focus'} ${subject}`;
  }
  const prefix = full.slice(0, 43).replace(/\s+\S*$/, '').trimEnd();
  return `${prefix || full.slice(0, 43)}...`;
}

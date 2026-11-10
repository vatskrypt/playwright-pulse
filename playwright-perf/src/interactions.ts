/**
 * @file src/interactions.ts
 * Executes scripted user interactions defined in config/pages.json.
 *
 * Designed specifically for INP (Interaction to Next Paint) measurement:
 * Generates synthetic user inputs (clicks, sequential keystrokes, scroll, hover)
 * that dispatch real Event Timing entries.
 */

import type { Page } from '@playwright/test';
import type { InteractionConfig } from './types.ts';

export interface InteractionRunResult {
  executedCount: number;
  steps: string[];
}

/**
 * Runs a list of scripted user interactions on the page.
 */
export async function runInteractions(
  page: Page,
  interactions?: InteractionConfig[]
): Promise<InteractionRunResult> {
  if (!interactions || !Array.isArray(interactions) || interactions.length === 0) {
    return { executedCount: 0, steps: [] };
  }

  const executedSteps: string[] = [];

  for (let i = 0; i < interactions.length; i++) {
    const step = interactions[i];
    const locator = page.locator(step.selector).first();

    try {
      // Auto-wait for the target element to become interactive
      await locator.waitFor({ state: 'visible', timeout: 5000 });

      switch (step.action) {
        case 'click':
          await locator.click();
          break;

        case 'type':
          await locator.click().catch(() => {});
          await locator.fill('');
          // pressSequentially dispatches keydown, keypress, keyup events needed for INP
          await locator.pressSequentially(step.value || '', { delay: 30 });
          break;

        case 'hover':
          await locator.hover();
          break;

        case 'scroll':
          await locator.scrollIntoViewIfNeeded();
          break;

        default:
          console.warn(`[Interactions] Unknown action "${(step as any).action}" for step "${step.name}"`);
          break;
      }

      executedSteps.push(step.name);

      // Settle delay between interactions for Event Timing observation
      const delay = step.waitMs ?? 200;
      await page.waitForTimeout(delay);
    } catch (err: any) {
      console.warn(
        `[Interactions] Step "${step.name}" (${step.action} on ${step.selector}) encountered an issue: ${err?.message || err}`
      );
    }
  }

  return {
    executedCount: executedSteps.length,
    steps: executedSteps,
  };
}

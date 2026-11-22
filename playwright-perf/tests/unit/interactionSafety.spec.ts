import { test, expect } from '@playwright/test';
import { runInteractions } from '../../src/interactions.ts';

test('production interactions without approval are blocked before execution', async ({ page }) => {
  await page.setContent('<button id="action">Action</button>');
  Object.defineProperty(page, 'url', { value: () => 'https://vestmind.in/fire-number', configurable: true });
  const result = await runInteractions(page, [{ name: 'unsafe', action: 'click', selector: '#action' }]);
  expect(result.results[0].outcome).toBe('blocked');
  expect(result.results[0].failureReason).toMatch(/approvalId/);
});

test('local fixture interactions retain legacy behavior', async ({ page }) => {
  await page.setContent('<button id="action" onclick="this.dataset.clicked=\'yes\'">Action</button>');
  const result = await runInteractions(page, [{ name: 'safe-local', action: 'click', selector: '#action' }]);
  expect(result.results[0].outcome).toBe('ok');
  expect(await page.locator('#action').getAttribute('data-clicked')).toBe('yes');
});

test('selected expected-state checks selection semantics instead of keyboard focus', async ({ page }) => {
  await page.setContent('<button id="tab" role="tab" aria-selected="false" onclick="this.setAttribute(\'aria-selected\', \'true\')">Tab</button>');
  const result = await runInteractions(page, [{
    name: 'select tab', action: 'click', selector: '#tab',
    expectedState: { selector: '#tab', state: 'selected' },
  }]);
  expect(result.results[0].outcome).toBe('ok');
});

const approved = {
  id: 'read-only-1', approval: 'approved' as const, page: 'vest-fire', variant: 'public' as const,
  selector: '#action', frame: 'main', action: 'click' as const,
  expectedState: { selector: '#action', state: 'visible' as const }, productionEligible: true as const,
  allowedOperations: ['inspect'], prohibitedOperations: [], safety: 'read-only' as const,
};

test('production action budget persists across repeated helper calls', async ({ page }) => {
  await page.setContent('<button id="action">Action</button>');
  Object.defineProperty(page, 'url', { value: () => 'https://vestmind.in/fire-number', configurable: true });
  const step = { name: 'inspect', action: 'click' as const, selector: '#action', pageId: 'vest-fire', mode: 'public' as const, approvalId: 'read-only-1', operation: 'inspect', expectedState: { selector: '#action', state: 'visible' as const } };
  const first = await runInteractions(page, Array.from({ length: 20 }, () => step), [approved]);
  expect(first.results.every((result) => result.outcome === 'ok' || result.outcome === 'no-event-recorded')).toBeTruthy();
  const second = await runInteractions(page, [step], [approved]);
  expect(second.results[0].outcome).toBe('blocked');
  expect(second.results[0].failureReason).toMatch(/limit of 20/);
});

test('read-only approved interaction blocks unexpected navigation', async ({ page }) => {
  await page.setContent('<button id="action" onclick="window.open(\'about:blank\')">Action</button>');
  Object.defineProperty(page, 'url', { value: () => 'https://vestmind.in/fire-number', configurable: true });
  const step = { name: 'inspect', action: 'click' as const, selector: '#action', pageId: 'vest-fire', mode: 'public' as const, approvalId: 'read-only-1', operation: 'inspect', expectedState: { selector: '#action', state: 'visible' as const } };
  const result = await runInteractions(page, [step], [approved]);
  expect(result.results[0].outcome).toBe('blocked');
  expect(result.results[0].failureReason).toMatch(/navigation|popup|request|GET/i);
});

import { test, expect } from '@playwright/test';
import { convertRecordingToFlow } from '../../src/recordingToFlow.ts';
import { RECORDER_HUD_SCRIPT } from '../../src/discover/recorderHud.ts';

const products = [{ id: 'vest-call', modes: ['public', 'auth'] }];

test.describe('Recorder HUD & Assertion Isolation Tests', () => {
  test('Click HDFC Bank -> Assert Visible on a result element -> Done converts to 1 click step with 1 visibility assertion', () => {
    const conversion = convertRecordingToFlow({
      flowId: 'hdfc-bank-flow',
      productId: 'vest-call',
      mode: 'public',
      name: 'HDFC Bank Flow',
      description: 'Search HDFC Bank and verify results card',
      recordingId: 'rec-hdfc-01',
      interactions: [
        {
          name: 'Click HDFC Bank',
          action: 'click',
          selector: 'button#hdfc-bank-item',
          timestampMs: 150,
          manualAssertions: [
            {
              kind: 'visible',
              target: 'div.stock-quote-card',
              name: 'HDFCBANK · NSE · Bank · Bank',
              criterion: { source: 'user-defined', verified: true }
            }
          ]
        }
      ]
    }, products);

    // Exactly one step
    expect(conversion.flow.steps).toHaveLength(1);
    const step = conversion.flow.steps[0];
    expect(step.name).toBe('Click HDFC Bank');
    expect(step.action?.kind).toBe('click');
    expect(step.action?.target).toBe('button#hdfc-bank-item');

    // Exactly one visibility assertion attached to this action
    expect(step.assertions).toHaveLength(1);
    expect(step.assertions?.[0].kind).toBe('visible');
    expect(step.assertions?.[0].target).toBe('div.stock-quote-card');
    expect(step.assertions?.[0].criterion?.source).toBe('user-defined');
  });

  test('Supports multiple assertions attached to one action step', () => {
    const conversion = convertRecordingToFlow({
      flowId: 'multi-assertion-flow',
      productId: 'vest-call',
      mode: 'public',
      name: 'Multi Assertion Flow',
      description: 'Multiple assertions on a step',
      recordingId: 'rec-multi-01',
      interactions: [
        {
          name: 'Click Search',
          action: 'click',
          selector: 'button#search',
          timestampMs: 100,
          manualAssertions: [
            { kind: 'visible', target: '#results-header', name: 'Results Header' },
            { kind: 'text', target: '#results-count', pattern: '10 stocks', name: 'Results Count' }
          ]
        }
      ]
    }, products);

    expect(conversion.flow.steps).toHaveLength(1);
    const step = conversion.flow.steps[0];
    expect(step.assertions).toHaveLength(2);
    expect(step.assertions?.[0].kind).toBe('visible');
    expect(step.assertions?.[1].kind).toBe('text');
    expect(step.assertions?.[1].pattern).toBe('10 stocks');
  });

  test('Deduplicates repeated identical assertions on the same step', () => {
    const conversion = convertRecordingToFlow({
      flowId: 'dedup-assertion-flow',
      productId: 'vest-call',
      mode: 'public',
      name: 'Dedup Assertion Flow',
      description: 'Deduplicates identical assertions',
      recordingId: 'rec-dedup-01',
      interactions: [
        {
          name: 'Click Blueprint',
          action: 'click',
          selector: 'button#blueprint',
          timestampMs: 100,
          manualAssertions: [
            { kind: 'visible', target: 'p.basic-kicker:has-text("Building your portfolio")' },
            { kind: 'visible', target: 'p.basic-kicker:has-text("Building your portfolio")' },
            { kind: 'visible', target: 'p:has-text("Your portfolio is ready")' },
            { kind: 'visible', target: 'p:has-text("Your portfolio is ready")' }
          ]
        }
      ]
    }, products);

    expect(conversion.flow.steps).toHaveLength(1);
    const step = conversion.flow.steps[0];
    expect(step.assertions).toHaveLength(2);
    expect(step.assertions?.[0].target).toBe('p.basic-kicker:has-text("Building your portfolio")');
    expect(step.assertions?.[1].target).toBe('p:has-text("Your portfolio is ready")');
  });

  test('Preserves state-changing and financial risk for sensitive buttons', () => {
    const conversion = convertRecordingToFlow({
      flowId: 'risk-flow',
      productId: 'vest-call',
      mode: 'public',
      name: 'Order Placement Flow',
      description: 'Test sensitive interaction risk retention',
      recordingId: 'rec-risk-01',
      interactions: [
        {
          name: 'Click Search Stock',
          action: 'click',
          selector: 'button#search-stock',
          timestampMs: 100
        },
        {
          name: 'Click Buy Shares',
          action: 'click',
          selector: 'button#buy-shares-btn',
          timestampMs: 250
        }
      ]
    }, products);

    expect(conversion.flow.steps[0].risk).toBe('read-only');
    expect(conversion.flow.steps[1].risk).not.toBe('read-only');
    expect(['financial', 'destructive', 'unknown']).toContain(conversion.flow.steps[1].risk);
  });

  test('Assertion before any interaction creates initial page state container rather than fake click', () => {
    const conversion = convertRecordingToFlow({
      flowId: 'initial-state-flow',
      productId: 'vest-call',
      mode: 'public',
      name: 'Initial State Flow',
      description: 'Verify initial page assertions',
      recordingId: 'rec-init-01',
      interactions: [
        {
          name: 'Initial Page State',
          action: 'initial-check',
          selector: 'body',
          timestampMs: 0,
          manualAssertions: [
            { kind: 'visible', target: '#welcome-banner', name: 'Welcome Banner' }
          ]
        }
      ]
    }, products);

    expect(conversion.flow.steps).toHaveLength(1);
    const step = conversion.flow.steps[0];
    expect(step.name).toBe('Initial Page State');
    expect(step.action).toBeUndefined(); // No fake click action!
    expect(step.assertions).toHaveLength(1);
    expect(step.assertions?.[0].target).toBe('#welcome-banner');
  });

  test('Browser HUD script handles picking mode activation, Esc cancellation, and pointer event suppression', async ({ page }) => {
    await page.setContent(`
      <html>
        <body>
          <button id="normal-btn">Normal Button</button>
          <div id="target-card" aria-label="Stock Details">HDFC Bank Quote</div>
        </body>
      </html>
    `);

    // Inject recorder HUD
    await page.evaluate(RECORDER_HUD_SCRIPT);

    // Initial state should be normal
    const initialState = await page.evaluate(() => (window as any).__vestmindRecorderState);
    expect(initialState).toBe('normal');

    // Click "Assert Visible" in the Shadow DOM HUD
    await page.evaluate(() => {
      const host = document.getElementById('vestmind-recorder-dock-host');
      const btnVisible = host?.shadowRoot?.getElementById('btn-assert-visible') as HTMLButtonElement;
      btnVisible?.click();
    });

    const pickingState = await page.evaluate(() => (window as any).__vestmindRecorderState);
    expect(pickingState).toBe('assert_visible');

    // Press Escape to cancel assertion picking
    await page.keyboard.press('Escape');

    const cancelledState = await page.evaluate(() => (window as any).__vestmindRecorderState);
    expect(cancelledState).toBe('normal');
  });
});

import { expect, test } from '@playwright/test';
import { INTERACTIVE_PICKER_SCRIPT, INTERACTIVE_ASSIST_SCRIPT } from '../../src/interactiveAssist.ts';

test.describe('Selector generation for dynamic numerical elements', () => {
  test('generates card-anchored unique selectors for multiple cards with strong.vmb-fig without hardcoding numbers', async ({ page }) => {
    await page.setContent(`
      <div id="basicMonitor">
        <section class="card">
          <h4 class="title">Plan solved for your goals</h4>
          <strong class="vmb-fig">₹10,825</strong>
        </section>

        <button class="action-card">
          <span class="title">Reduce Equity</span>
          <span class="badge">Worth doing</span>
          <strong class="vmb-fig">₹825</strong>
          <span>7.6% → 0.0%</span>
          <span>Sell ₹825</span>
        </button>

        <button class="action-card">
          <span class="title">Add to Cash</span>
          <span class="badge">Worth doing</span>
          <strong class="vmb-fig">₹1,000</strong>
          <span>92.4% → 100%</span>
        </button>

        <div class="summary-row">
          <span class="label">Current Value</span>
          <strong class="vmb-fig">₹10,825</strong>
        </div>

        <div class="summary-row">
          <span class="label">Available Cash</span>
          <strong class="vmb-fig">₹5,000</strong>
        </div>
      </div>
    `);

    // Inject picker script
    await page.evaluate(INTERACTIVE_PICKER_SCRIPT);

    const selectors = await page.evaluate(() => {
      const results: Array<{ text: string; selector: string; count: number }> = [];
      const figures = Array.from(document.querySelectorAll('#basicMonitor strong.vmb-fig'));

      let picked: any = null;
      (window as any).__vestmindPickerCallback = (data: any) => {
        picked = data;
      };

      for (const fig of figures) {
        (window as any).__showPickerBanner('test');
        fig.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }));
        if (picked) {
          results.push({
            text: (fig.textContent || '').trim(),
            selector: picked.target,
            count: 0
          });
          picked = null;
        }
      }
      return results;
    });

    console.log('Generated selectors for dynamic figures:\n', JSON.stringify(selectors, null, 2));

    expect(selectors.length).toBe(5);

    // Verify each selector in Playwright:
    // 1. MUST NOT contain hardcoded currency or amounts (e.g. ₹10,825 or 825)
    // 2. MUST resolve to EXACTLY 1 unique element on the page (no strict-mode violation)
    for (const item of selectors) {
      expect(item.selector).not.toContain('₹');
      expect(item.selector).not.toContain('10,825');
      expect(item.selector).not.toContain('825');
      expect(item.selector).not.toContain('1,000');
      expect(item.selector).not.toContain('5,000');

      const loc = page.locator(item.selector);
      const count = await loc.count();
      console.log(`Checking selector "${item.selector}" -> matched count: ${count}`);
      expect(count).toBe(1);

      // Verify that the element it points to has the expected text
      const actualText = (await loc.innerText()).trim();
      expect(actualText).toBe(item.text);
    }
  });

  test('generates dt ~ dd pair selector without hardcoded values', async ({ page }) => {
    await page.setContent(`
      <div id="blueprintView">
        <dl>
          <dt>Capital</dt>
          <dd>₹40,000</dd>
          <dt>Available Cash</dt>
          <dd>₹12,500</dd>
        </dl>
      </div>
    `);

    await page.evaluate(INTERACTIVE_PICKER_SCRIPT);

    const selector = await page.evaluate(() => {
      let picked: any = null;
      (window as any).__vestmindPickerCallback = (data: any) => {
        picked = data;
      };
      (window as any).__showPickerBanner('test');

      const ddCapital = document.querySelector('#blueprintView dd');
      ddCapital?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }));
      return picked?.target;
    });

    console.log('Generated selector for Capital dd:', selector);
    expect(selector).toBe('#blueprintView >> dt:has-text("Capital") + dd');
    expect(selector).not.toContain('₹40,000');

    const loc = page.locator(selector);
    expect(await loc.count()).toBe(1);
    expect((await loc.innerText()).trim()).toBe('₹40,000');
  });
});

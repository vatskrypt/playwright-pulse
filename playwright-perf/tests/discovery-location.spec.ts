/**
 * @file tests/discovery-location.spec.ts
 * Unit & integration tests for DOM Discovery Page Location & Component Type classification.
 *
 * Tests:
 * 1. Landmark regions: top-bar (header), primary-nav (nav), hero (first section in main),
 *    main-content (main), sidebar (aside), footer (footer).
 * 2. Overlays & transient elements: modal (dialog[open]), popup/popover ([popover]),
 *    dropdown/menu ([role=menu]), cookie-banner (consent banner), toast ([role=status]),
 *    sticky-floating (fixed bottom bar).
 * 3. Spaced text extraction + separate title & description on multi-node cards/links.
 * 4. Region-scoped candidate selectors & Duplicate across regions detection
 *    (e.g. "Security" link in both primary-nav and footer).
 * 5. Frame context: main-page elements must have frameContext="main", and only elements
 *    inside a child iframe are marked with the iframe's name/URL.
 * 6. Temporal mutation detection: dynamically opened modal is tagged with appearsAfter
 *    and transient: true.
 */

import { test, expect } from '@playwright/test';
import { discoverPageElements } from '../src/discover/discovery.ts';
import { resolveElementLocator } from '../src/elementCheck.ts';

test.describe('DOM Discovery Page Location & Component Classifier', () => {
  test('classifies landmarks, overlays, component types, spaced text, duplicates, and iframes accurately', async ({
    page,
  }) => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            body { margin: 0; font-family: sans-serif; min-height: 1600px; }
            header { position: sticky; top: 0; height: 64px; background: #fff; display: flex; align-items: center; padding: 0 20px; }
            nav#primary-navigation { display: flex; gap: 16px; }
            main { padding: 24px; }
            section#hero-banner { height: 240px; background: #f0fdfa; padding: 20px; }
            section#features { margin-top: 40px; padding: 20px; }
            aside#right-sidebar { width: 240px; float: right; padding: 16px; background: #f8fafc; }
            footer#site-footer { margin-top: 600px; padding: 32px; background: #0f172a; color: #fff; }
            .cookie-consent-banner { position: fixed; bottom: 16px; left: 16px; z-index: 50; background: #1e293b; color: #fff; padding: 16px; }
            .floating-support { position: fixed; bottom: 20px; right: 20px; z-index: 40; width: 200px; height: 60px; background: #0284c7; }
            dialog[open] { position: fixed; top: 20%; left: 30%; width: 480px; height: 260px; z-index: 100; background: #fff; border: 1px solid #ccc; }
          </style>
        </head>
        <body>
          <header id="top-header">
            <button id="theme-toggle" aria-label="Toggle theme"><svg width="16" height="16"></svg></button>
            <nav id="primary-navigation" aria-label="Primary navigation">
              <a href="/about">About Us</a>
              <a href="/pricing">Pricing</a>
              <a href="/security">Security</a>
              <a href="/portfolio" class="card-nav-item"><strong>VestFolio</strong><span>Understand your portfolio</span><span>→</span></a>
            </nav>
          </header>

          <main>
            <section id="hero-banner">
              <h1>Institutional Stock Intelligence</h1>
              <button id="hero-cta">Start Free Trial</button>
            </section>

            <section id="features">
              <input id="ticker-search" type="search" placeholder="Search ticker..." />
              <select id="market-select" aria-label="Select Market">
                <option value="nse">NSE</option>
              </select>
              <div role="tablist">
                <button role="tab" id="tab-overview">Overview</button>
              </div>
              <input type="checkbox" id=" alerts-check" aria-label="Enable price alerts" />
            </section>
          </main>

          <aside id="right-sidebar">
            <a href="/watchlist">Watchlist Shortcut</a>
          </aside>

          <div role="menu" id="user-dropdown" style="padding: 8px; border: 1px solid #ddd;">
            <button role="menuitem">Account Settings</button>
          </div>

          <div role="status" class="toast-notification" style="padding: 8px;">
            <button>Dismiss Toast</button>
          </div>

          <div id="cookie-banner" class="cookie-consent-banner">
            <button id="accept-cookies">Accept Cookies</button>
          </div>

          <div class="floating-support">
            <button id="chat-launcher">Ask AI Copilot</button>
          </div>

          <dialog id="login-modal" open aria-modal="true">
            <h2>Sign in to VestMind</h2>
            <button id="modal-login-btn">Login here</button>
          </dialog>

          <footer id="site-footer">
            <a href="/security">Security</a>
            <a href="/privacy">Privacy Policy</a>
          </footer>

          <iframe id="embedded-widget" name="tradingview-frame" srcdoc="<button id='iframe-btn'>Chart Action</button>"></iframe>
        </body>
      </html>
    `;

    await page.setContent(html);

    const report = await discoverPageElements(page, {
      pageId: 'test-fixture',
      settleMs: 100,
      monitoringTimeoutMs: 300,
      enableMutationObserver: true,
    });

    const byId = (id: string) => report.elements.find((e) => e.elementId === id);
    const byTextAndRegion = (txt: string, region: string) =>
      report.elements.find((e) => e.accessibleName === txt && e.region === region);

    // 1. Top bar icon-button inside <header>
    const themeBtn = byId('theme-toggle');
    expect(themeBtn).toBeDefined();
    expect(themeBtn?.region).toBe('top-bar');
    expect(themeBtn?.regionConfidence).toBe('landmark');
    expect(themeBtn?.isFixedOrSticky).toBe(true);
    expect(themeBtn?.frameContext).toBe('main');

    // 2. Primary nav links ("About Us", "Pricing") must be in primary-nav and main frame (NOT iframe)
    const aboutLink = byTextAndRegion('About Us', 'primary-nav');
    expect(aboutLink).toBeDefined();
    expect(aboutLink?.componentType).toBe('nav-link');
    expect(aboutLink?.frameContext).toBe('main');
    expect(aboutLink?.containerPath).toContain('nav#primary-navigation');

    // 3. Spaced text + separate title & description on multi-node card link
    const vestFolioCard = report.elements.find((e) => e.href === '/portfolio');
    expect(vestFolioCard).toBeDefined();
    expect(vestFolioCard?.accessibleName).toBe('VestFolio Understand your portfolio →');
    expect(vestFolioCard?.title).toBe('VestFolio');
    expect(vestFolioCard?.description).toBe('Understand your portfolio');
    expect(vestFolioCard?.componentType).toBe('card-link');

    // 4. Hero section CTA
    const heroCta = byId('hero-cta');
    expect(heroCta?.region).toBe('hero');
    expect(heroCta?.componentType).toBe('button');

    // 5. Main content controls (input, combobox, tab, checkbox)
    expect(byId('ticker-search')?.region).toBe('main-content');
    expect(byId('ticker-search')?.componentType).toBe('input');
    expect(byId('market-select')?.componentType).toBe('combobox');
    expect(byId('tab-overview')?.componentType).toBe('tab');

    // 6. Sidebar
    const sidebarLink = report.elements.find((e) => e.accessibleName === 'Watchlist Shortcut');
    expect(sidebarLink?.region).toBe('sidebar');

    // 7. Dropdown / Menu
    const menuItem = report.elements.find((e) => e.accessibleName === 'Account Settings');
    expect(menuItem?.region).toBe('dropdown/menu');
    expect(menuItem?.componentType).toBe('menu-item');

    // 8. Toast
    const toastBtn = report.elements.find((e) => e.accessibleName === 'Dismiss Toast');
    expect(toastBtn?.region).toBe('toast');
    expect(toastBtn?.isOverlay).toBe(true);

    // 9. Cookie banner
    const cookieBtn = byId('accept-cookies');
    expect(cookieBtn?.region).toBe('cookie-banner');
    expect(cookieBtn?.isOverlay).toBe(true);

    // 10. Sticky floating bar
    const chatBtn = byId('chat-launcher');
    expect(chatBtn?.region).toBe('sticky-floating');
    expect(chatBtn?.isFixedOrSticky).toBe(true);

    // 11. Modal dialog
    const modalBtn = byId('modal-login-btn');
    expect(modalBtn?.region).toBe('modal');
    expect(modalBtn?.isOverlay).toBe(true);
    expect(modalBtn?.componentType).toBe('button');

    // 12. Duplicate across regions ("Security" in primary-nav and footer)
    const navSecurity = byTextAndRegion('Security', 'primary-nav');
    const footerSecurity = byTextAndRegion('Security', 'footer');
    expect(navSecurity).toBeDefined();
    expect(footerSecurity).toBeDefined();
    expect(navSecurity?.isDuplicateAcrossRegions).toBe(true);
    expect(footerSecurity?.isDuplicateAcrossRegions).toBe(true);

    // Both have unique region-scoped candidate selectors that resolve to exactly 1 element
    const navScoped = navSecurity?.candidateSelectors.find((c) => c.strategy === 'region-scoped');
    const footerScoped = footerSecurity?.candidateSelectors.find((c) => c.strategy === 'region-scoped');
    expect(navScoped?.isUnique).toBe(true);
    expect(footerScoped?.isUnique).toBe(true);
    expect(navScoped?.playwrightExpression).toContain("getByRole('link', { name: 'Security' })");

    // Verify resolveElementLocator works with both chained >> and page.locator(...) expressions
    const navLoc = resolveElementLocator(page, {
      name: 'Security (Nav)',
      selector: navScoped!.playwrightExpression!,
    });
    expect(await navLoc.count()).toBe(1);

    // 13. Child iframe element has iframe name in frameContext
    const iframeBtn = report.elements.find((e) => e.elementId === 'iframe-btn');
    expect(iframeBtn).toBeDefined();
    expect(iframeBtn?.frameContext).toBe('tradingview-frame');
  });

  test('tags dynamically added overlay elements with appearsAfter mutation timestamp', async ({
    page,
  }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <main><button id="open-btn">Open</button></main>
          <script>
            setTimeout(() => {
              const dlg = document.createElement('div');
              dlg.setAttribute('role', 'dialog');
              dlg.setAttribute('aria-modal', 'true');
              dlg.innerHTML = '<h2>Delayed Promo</h2><button id="delayed-cta">Claim Offer</button>';
              document.body.appendChild(dlg);
            }, 300);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'mutation-test',
      settleMs: 50,
      monitoringTimeoutMs: 900,
      enableMutationObserver: true,
    });

    const delayedBtn = report.elements.find((e) => e.elementId === 'delayed-cta');
    expect(delayedBtn).toBeDefined();
    expect(delayedBtn?.region).toBe('modal');
    expect(delayedBtn?.transient).toBe(true);
    expect(delayedBtn?.appearsAfter).toMatch(/^after mutation @ \d+\.\ds$/);
  });

  test('interactiveWatch captures closed mid-session overlays on 0.5s ticks and stops on command', async ({
    page,
  }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <main><button id="base-btn">Base Action</button></main>
          <script>
            // Open an ephemeral modal at 300ms and remove it at 1100ms
            setTimeout(() => {
              const dlg = document.createElement('div');
              dlg.id = 'ephemeral-dialog';
              dlg.setAttribute('role', 'dialog');
              dlg.setAttribute('aria-modal', 'true');
              dlg.innerHTML = '<button id="ephemeral-cta">Ephemeral Offer</button>';
              document.body.appendChild(dlg);
            }, 300);
            setTimeout(() => {
              const el = document.getElementById('ephemeral-dialog');
              if (el) el.remove();
            }, 1100);
          </script>
        </body>
      </html>
    `);

    let stopNow = false;
    const progressEvents: number[] = [];

    // Schedule graceful early stop at 1500ms while max timeout is 120000ms
    const timer = setTimeout(() => {
      stopNow = true;
    }, 1500);

    try {
      const report = await discoverPageElements(page, {
        pageId: 'interactive-watch-test',
        settleMs: 50,
        monitoringTimeoutMs: 120000,
        enableMutationObserver: true,
        interactiveWatch: true,
        pollIntervalMs: 250,
        shouldStop: () => stopNow,
        onWatchProgress: (ev) => progressEvents.push(ev.newElementsCount),
      });

      const ephemeralBtn = report.elements.find((e) => e.elementId === 'ephemeral-cta');
      expect(ephemeralBtn).toBeDefined();
      expect(ephemeralBtn?.region).toBe('modal');
      expect(progressEvents.length).toBeGreaterThanOrEqual(1);
      // Verify it stopped well before 120s max timeout
      expect(report.summary.monitoringDurationMs).toBeLessThan(10000);
      expect(
        report.discoveryTimeline.some((t) => /Stopped by user/i.test(t.description))
      ).toBe(true);
    } finally {
      clearTimeout(timer);
    }
  });

  test('does not duplicate label-wrapped or multi-match inputs across 0.5s ticks and disambiguates multi-match selectors', async ({
    page,
  }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <main id="workspace">
            <section class="entry-group">
              <h3>Mutual Funds</h3>
              <label class="entry-upload-button">↥ Choose file
                <input type="file" style="display:none" />
              </label>
            </section>
            <section class="entry-group">
              <h3>Stocks Upload</h3>
              <label class="entry-upload-button">↥ Choose file
                <input type="file" style="display:none" />
              </label>
            </section>
            <div class="plain-dup">
              <button>Apply</button>
              <button>Apply</button>
            </div>
            <div class="entry-declared-list">
              <label class="entry-declared-head">
                <input type="checkbox" /> Fixed deposits
              </label>
              <label class="entry-declared-head">
                <input type="checkbox" /> PPF or EPF
              </label>
            </div>
          </main>
        </body>
      </html>
    `);

    const progressEvents: number[] = [];
    const report = await discoverPageElements(page, {
      pageId: 'multi-match-test',
      settleMs: 50,
      monitoringTimeoutMs: 750,
      enableMutationObserver: true,
      interactiveWatch: true,
      pollIntervalMs: 150,
      onWatchProgress: (ev) => progressEvents.push(ev.newElementsCount),
    });

    // Zero duplicate re-additions during watch ticks
    expect(progressEvents).toEqual([]);
    expect(report.summary.totalFileInputs).toBe(2);

    // Label-wrapped checkboxes are uniquely identified without aria-label
    const fd = report.elements.find((e) => e.label?.includes('Fixed deposits'));
    expect(fd).toBeDefined();
    expect(fd?.candidateSelectors.some((c) => c.isUnique)).toBe(true);
    const fdUnique = fd!.candidateSelectors.find((c) => c.isUnique)!;
    await expect(resolveElementLocator(page, { name: 'FD', selector: fdUnique.selector })).toHaveCount(1);

    // Identical "Apply" buttons get nth-disambiguated unique selectors
    const applyButtons = report.elements.filter((e) => e.accessibleName === 'Apply');
    expect(applyButtons).toHaveLength(2);
    for (const btn of applyButtons) {
      const uniq = btn.candidateSelectors.find((c) => c.isUnique);
      expect(uniq).toBeDefined();
      await expect(resolveElementLocator(page, { name: 'Apply', selector: uniq!.selector })).toHaveCount(1);
    }

    // Repeating file inputs inside headed cards get distinct unique selectors
    const fileInputs = report.elements.filter((e) => e.type === 'file');
    expect(fileInputs).toHaveLength(2);
    for (const fi of fileInputs) {
      const uniq = fi.candidateSelectors.find((c) => c.isUnique);
      expect(uniq).toBeDefined();
      await expect(resolveElementLocator(page, { name: 'Upload', selector: uniq!.selector })).toHaveCount(1);
    }
  });
});

/**
 * @file tests/discovery.spec.ts
 * Unit tests for the DOM, Iframe & Temporal discovery engine using local HTML fixtures only (zero network calls).
 * Covers:
 * 1. Buttons and links (candidate generation, accessible names, visibleMatchCount vs matchCount)
 * 2. Duplicate names / ambiguous selectors (never marked as unique)
 * 3. Hidden elements (filtered out, while hidden file inputs are captured)
 * 4. Password / sensitive fields (strictly no captured values)
 * 5. Dynamic elements (detected after settle delay)
 * 6. Recursive iframe discovery (same-origin iframe with forms, buttons, inputs)
 * 7. Container-scoped selector uniqueness
 * 8. Production guard enforcement
 * 9. Markdown report generation
 * 10. Modal appearing after delay (Requirement 10.1)
 * 11. Modal already present but initially hidden becoming visible (Requirement 10.2)
 * 12. Modal becoming visible through class changes (Requirement 10.3)
 * 13. Modal inserted dynamically via DOM appendChild (Requirement 10.4)
 * 14. Toast appearing and disappearing with durationVisibleMs (Requirement 10.5)
 * 15. Dropdown opening dynamically (Requirement 10.6)
 * 16. Dynamic iframe content loading during monitoring (Requirement 10.7)
 * 17. Duplicate mutation events debounced cleanly (Requirement 10.8)
 * 18. Multiple overlapping dialogs (Requirement 10.9)
 */

import { test, expect } from '@playwright/test';
import {
  discoverPageElements,
  assertProductionGuard,
  generateDiscoveryMarkdownReport,
} from '../src/discover/discovery.ts';

test.describe('DOM Discovery Utility', () => {
  test('discovers visible buttons and links and generates candidate selectors', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <main>
            <button data-testid="action-submit" id="main-submit-btn" aria-label="Confirm Action">
              Confirm Action
            </button>
            <a href="/pricing" id="pricing-link">View Pricing</a>
          </main>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-buttons-links',
      settleMs: 50,
      monitoringTimeoutMs: 100,
    });

    expect(report.totalElements).toBe(2);

    const btn = report.elements.find((e) => e.tag === 'button');
    expect(btn).toBeDefined();
    expect(btn?.accessibleName).toBe('Confirm Action');
    expect(btn?.dataTestId).toBe('action-submit');
    expect(btn?.elementId).toBe('main-submit-btn');

    const testIdCandidate = btn?.candidateSelectors.find((s) => s.strategy === 'data-testid');
    expect(testIdCandidate).toBeDefined();
    expect(testIdCandidate?.selector).toBe('[data-testid="action-submit"]');
    expect(testIdCandidate?.isUnique).toBe(true);
    expect(testIdCandidate?.matchCount).toBe(1);
    expect(testIdCandidate?.visibleMatchCount).toBe(1);
    expect(testIdCandidate?.hiddenMatchCount).toBe(0);
    expect(testIdCandidate?.verified).toBe(false);
    expect(testIdCandidate?.approved).toBe(false);

    const link = report.elements.find((e) => e.tag === 'a');
    expect(link).toBeDefined();
    expect(link?.href).toBe('/pricing');
    expect(link?.candidateSelectors.some((s) => s.strategy === 'stable-id' && s.isUnique)).toBe(true);
  });

  test('correctly flags duplicate / ambiguous selectors as NOT unique', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <section id="col-1">
            <button class="save-btn">Save</button>
          </section>
          <section id="col-2">
            <button class="save-btn">Save</button>
          </section>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-duplicates',
      settleMs: 50,
      monitoringTimeoutMs: 100,
    });

    expect(report.totalElements).toBe(2);

    for (const el of report.elements) {
      const textCandidate = el.candidateSelectors.find((s) => s.strategy === 'text');
      expect(textCandidate).toBeDefined();
      expect(textCandidate?.matchCount).toBe(2);
      expect(textCandidate?.isUnique).toBe(false);
      expect(textCandidate?.isUniqueVisible).toBe(false);
    }
  });

  test('distinguishes total matchCount from visibleMatchCount and preserves uniqueness honesty', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <header>
            <a href="/dashboard" class="dash-link">Dashboard</a>
          </header>
          <nav style="display: none;">
            <a href="/dashboard" class="dash-link">Dashboard</a>
          </nav>
          <div hidden>
            <a href="/dashboard" class="dash-link">Dashboard</a>
          </div>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-visible-count',
      settleMs: 50,
      monitoringTimeoutMs: 100,
    });

    expect(report.totalElements).toBe(1);
    const link = report.elements[0];

    const cssCandidate = link.candidateSelectors.find((s) => s.selector === 'a.dash-link');
    expect(cssCandidate).toBeDefined();
    expect(cssCandidate?.matchCount).toBe(3);
    expect(cssCandidate?.visibleMatchCount).toBe(1);
    expect(cssCandidate?.hiddenMatchCount).toBe(2);
    expect(cssCandidate?.isUnique).toBe(false);
    expect(cssCandidate?.isUniqueVisible).toBe(true);
  });

  test('strictly excludes hidden buttons/links while capturing visually hidden file inputs', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <button id="visible-btn">Visible Button</button>
          <button id="hidden-btn-1" style="display: none;">Hidden Button 1</button>
          <button id="hidden-btn-2" style="visibility: hidden;">Hidden Button 2</button>
          <a href="/secret" id="hidden-link" hidden>Hidden Link</a>

          <div class="upload-dropzone">
            <h3>Upload CAS Statement</h3>
            <label for="cas-file-input">↥ Choose file</label>
            <input type="file" id="cas-file-input" accept=".xlsx,.csv" style="display: none;" />
          </div>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-hidden-and-files',
      settleMs: 50,
      monitoringTimeoutMs: 100,
    });

    // Discovery includes visible semantic content as well as interactive controls.
    expect(report.totalElements).toBe(3);
    expect(report.elements.some(e => e.tag === 'h3' && e.accessibleName === 'Upload CAS Statement')).toBe(true);

    const ids = report.elements.map((e) => e.elementId);
    expect(ids).toContain('visible-btn');
    expect(ids).toContain('cas-file-input');
    expect(ids).not.toContain('hidden-btn-1');
    expect(ids).not.toContain('hidden-btn-2');
    expect(ids).not.toContain('hidden-link');

    const fileInput = report.elements.find((e) => e.elementId === 'cas-file-input');
    expect(fileInput).toBeDefined();
    expect(fileInput?.fileDetails).toBeDefined();
    expect(fileInput?.fileDetails?.accept).toBe('.xlsx,.csv');
    expect(fileInput?.fileDetails?.associatedLabel).toBe('↥ Choose file');
  });

  test('redacts and never captures values of password and token fields', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <form id="login-form">
            <input type="text" id="username" placeholder="Enter username" value="myuser" />
            <input type="password" id="user-password" placeholder="Enter password" value="superSecretPassword123" />
            <input type="text" name="otp_code" id="otp-input" value="987654" />
            <input type="text" name="vestmind_token" id="token-input" value="jwt.payload.signature" />
          </form>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-redaction',
      settleMs: 50,
      monitoringTimeoutMs: 100,
    });

    const reportStr = JSON.stringify(report);
    expect(reportStr).not.toContain('superSecretPassword123');
    expect(reportStr).not.toContain('987654');
    expect(reportStr).not.toContain('jwt.payload.signature');

    for (const el of report.elements) {
      if (el.elementId === 'user-password' || el.elementId === 'otp-input' || el.elementId === 'token-input') {
        const textCand = el.candidateSelectors.find((s) => s.strategy === 'text');
        expect(textCand).toBeUndefined();
      }
    }
  });

  test('detects dynamic elements rendered after settle delay', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <div id="container">
            <p>Initial content</p>
          </div>
          <script>
            setTimeout(() => {
              const btn = document.createElement('button');
              btn.id = 'lazy-button';
              btn.setAttribute('data-testid', 'lazy-btn');
              btn.innerText = 'Dynamic Action';
              document.getElementById('container').appendChild(btn);
            }, 100);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-settle-dynamic',
      settleMs: 300,
      monitoringTimeoutMs: 500,
    });

    expect(report.totalElements).toBe(1);
    expect(report.elements[0].elementId).toBe('lazy-button');
    expect(report.elements[0].dataTestId).toBe('lazy-btn');
  });

  test('recursively scans embedded iframes and captures iframe elements', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <header>
            <nav id="primary-nav">
              <a href="/home" id="home-link">Home</a>
            </nav>
          </header>

          <main id="workspace">
            <iframe id="frame-master" name="master-frame" srcdoc="
              <!DOCTYPE html>
              <html>
                <body>
                  <h2>Welcome to VestStudio</h2>
                  <div class='broker-list'>
                    <button class='broker-btn'>Zerodha</button>
                    <button class='broker-btn'>Groww</button>
                    <button class='broker-btn'>Angel One</button>
                  </div>
                  <form id='statement-upload-form'>
                    <label for='statement-file'>Upload CAS</label>
                    <input type='file' id='statement-file' accept='.xlsx,.csv' />
                  </form>
                </body>
              </html>
            "></iframe>
          </main>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-iframe-discovery',
      settleMs: 100,
      monitoringTimeoutMs: 200,
      maxIframeDepth: 2,
    });

    expect(report.frames.length).toBe(1);
    expect(report.frames[0].selector).toBe('iframe#frame-master');
    expect(report.frames[0].status).toBe('scanned');
    expect(report.frames[0].accessible).toBe(true);

    expect(report.mainDocumentElements).toBe(1);
    expect(report.iframeElements).toBe(5);
    expect(report.totalElements).toBe(6);
    expect(report.elements.some(e => e.tag === 'h2' && e.accessibleName === 'Welcome to VestStudio')).toBe(true);

    const zerodhaBtn = report.elements.find((e) => e.accessibleName === 'Zerodha');
    expect(zerodhaBtn).toBeDefined();
    expect(zerodhaBtn?.frameId).toContain('frame-master');

    const fileInput = report.elements.find((e) => e.type === 'file');
    expect(fileInput).toBeDefined();
    expect(fileInput?.fileDetails?.accept).toBe('.xlsx,.csv');
  });

  test('discovers container-scoped unique selectors', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <nav id="primary-navigation">
            <a href="/studio" class="nav-item">VestStudio</a>
          </nav>
          <aside id="vm-sidebar">
            <a href="/studio" class="nav-item">VestStudio</a>
          </aside>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-container-scoped',
      settleMs: 50,
      monitoringTimeoutMs: 100,
    });

    expect(report.totalElements).toBe(2);

    for (const el of report.elements) {
      const roleCand = el.candidateSelectors.find((s) => s.strategy === 'role-name');
      expect(roleCand).toBeDefined();
      expect(roleCand?.isUnique).toBe(false);
      expect(roleCand?.isUniqueInContainer).toBe(true);

      const containerCand = el.candidateSelectors.find((s) => s.strategy === 'container-scoped');
      expect(containerCand).toBeDefined();
      expect(containerCand?.isUnique).toBe(true);
      expect(containerCand?.isUniqueInContainer).toBe(true);
    }
  });

  test('enforces production guard on production URLs', () => {
    expect(() => {
      assertProductionGuard('https://vestmind.in/stock-intel', false);
    }).toThrow(/Production Guard/);

    expect(() => {
      assertProductionGuard('https://vestmind.in/stock-intel', true);
    }).not.toThrow();

    expect(() => {
      assertProductionGuard('http://localhost:3000/app', false);
    }).not.toThrow();
  });

  test('generates a clean markdown report from discovery results', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <button id="ok-btn">OK</button>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-markdown',
      settleMs: 50,
      monitoringTimeoutMs: 100,
    });
    const md = generateDiscoveryMarkdownReport(report);

    expect(md).toContain('# DOM & Iframe Discovery Report: test-markdown');
    expect(md).toContain('## 1. Frame Hierarchy & Status');
    expect(md).toContain('## 4. Top Interactive Elements Sample');
    expect(md).toContain('OK');
  });

  // =========================================================================
  // TEMPORAL DOM DISCOVERY & DYNAMIC UI DETECTION TESTS (Requirements 10.1 - 10.9)
  // =========================================================================

  test('detects a modal appearing after delay and preserves background DOM (Requirement 10.1)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <main id="app">
            <h1>Portfolio Dashboard</h1>
            <button id="bg-btn">Analyze Portfolio</button>
          </main>
          <script>
            setTimeout(() => {
              const modal = document.createElement('div');
              modal.id = 'welcome-modal';
              modal.setAttribute('role', 'dialog');
              modal.setAttribute('aria-modal', 'true');
              modal.style.position = 'fixed';
              modal.style.top = '10%';
              modal.style.left = '20%';
              modal.style.width = '600px';
              modal.style.height = '400px';
              modal.style.zIndex = '100';
              modal.innerHTML = \`
                <h2>Welcome Back to VestStudio</h2>
                <p>Pick up where you left off with your portfolio review.</p>
                <button id="resume-onboarding-btn">Resume Onboarding</button>
                <button id="skip-btn">Skip for now</button>
              \`;
              document.body.appendChild(modal);
            }, 600);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-delayed-modal',
      settleMs: 200,
      monitoringTimeoutMs: 1200,
    });

    // 1. Background DOM preserved!
    const bgBtn = report.elements.find((e) => e.elementId === 'bg-btn');
    expect(bgBtn).toBeDefined();
    expect(bgBtn?.isForegroundOverlay).toBe(false);

    // 2. Modal discovered and classified
    expect(report.modalElements.length).toBe(1);
    const modal = report.modalElements[0];
    expect(modal.modalId).toBe('welcome-modal');
    expect(modal.heading).toBe('Welcome Back to VestStudio');
    expect(modal.description).toContain('Pick up where you left off');
    expect(modal.classification).toBe('modal');
    expect(modal.buttons.length).toBe(2);

    // 3. Contained buttons tagged as foreground overlay
    const resumeBtn = report.elements.find((e) => e.elementId === 'resume-onboarding-btn');
    expect(resumeBtn).toBeDefined();
    expect(resumeBtn?.isForegroundOverlay).toBe(true);
    expect(resumeBtn?.isDynamic).toBe(true);

    // 4. Mutation event recorded
    expect(report.mutationEvents.some((m) => m.type === 'node_added')).toBe(true);
  });

  test('detects modal initially present but hidden becoming visible (Requirement 10.2)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <button id="main-act">Action</button>
          <div id="delayed-dialog" role="dialog" aria-modal="true" style="display: none; position: fixed; width: 400px; height: 300px; z-index: 50;">
            <h2>Session Alert</h2>
            <button id="extend-btn">Extend Session</button>
          </div>
          <script>
            setTimeout(() => {
              document.getElementById('delayed-dialog').style.display = 'block';
            }, 400);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-hidden-to-visible',
      settleMs: 100,
      monitoringTimeoutMs: 900,
    });

    expect(report.modalElements.length).toBe(1);
    expect(report.modalElements[0].heading).toBe('Session Alert');
    expect(report.modalElements[0].isVisible).toBe(true);

    // Visibility transition was logged
    expect(report.visibilityTransitions.some((v) => v.toVisible === true)).toBe(true);
  });

  test('detects modal becoming visible through class changes (Requirement 10.3)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            .modal-wrap.is-hidden { display: none; }
            .modal-wrap.is-active { display: block; position: fixed; width: 500px; height: 350px; z-index: 99; }
          </style>
        </head>
        <body>
          <div id="class-modal" class="modal-wrap is-hidden" role="dialog" aria-modal="true">
            <h2>Onboarding Checklist</h2>
            <input type="checkbox" id="chk-1" />
            <button id="finish-btn">Finish</button>
          </div>
          <script>
            setTimeout(() => {
              document.getElementById('class-modal').className = 'modal-wrap is-active';
            }, 300);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-class-change-modal',
      settleMs: 100,
      monitoringTimeoutMs: 700,
    });

    expect(report.modalElements.length).toBe(1);
    expect(report.modalElements[0].checklistItems.length).toBe(1);
    expect(report.modalElements[0].buttons.length).toBe(1);
    expect(report.mutationEvents.some((m) => m.type === 'class_changed' || m.type === 'became_visible')).toBe(true);
  });

  test('detects modal inserted dynamically via DOM appendChild (Requirement 10.4)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <button id="base-btn">Explore</button>
          <script>
            setTimeout(() => {
              const dlg = document.createElement('dialog');
              dlg.id = 'dynamic-dialog';
              dlg.setAttribute('open', '');
              dlg.innerHTML = '<h2>Consent Required</h2><button id="agree-btn">I Agree</button>';
              document.body.appendChild(dlg);
            }, 300);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-append-dialog',
      settleMs: 100,
      monitoringTimeoutMs: 700,
    });

    expect(report.modalElements.length).toBe(1);
    expect(report.modalElements[0].classification).toBe('dialog');
    expect(report.modalElements[0].heading).toBe('Consent Required');
    expect(report.elements.some((e) => e.elementId === 'agree-btn')).toBe(true);
  });

  test('tracks toast appearing and disappearing with durationVisibleMs (Requirement 10.5)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <main><p>Content</p></main>
          <script>
            setTimeout(() => {
              const toast = document.createElement('div');
              toast.id = 'flash-toast';
              toast.setAttribute('role', 'status');
              toast.innerText = 'Preferences saved successfully';
              document.body.appendChild(toast);

              setTimeout(() => {
                toast.remove();
              }, 400);
            }, 200);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-toast-lifecycle',
      settleMs: 50,
      monitoringTimeoutMs: 900,
    });

    const removedEvent = report.mutationEvents.find((m) => m.type === 'node_removed');
    expect(removedEvent).toBeDefined();

    const transition = report.visibilityTransitions.find((t) => t.fromVisible === true && t.toVisible === false);
    expect(transition).toBeDefined();
    expect(typeof transition?.durationVisibleMs).toBe('number');
  });

  test('detects dropdown opening dynamically (Requirement 10.6)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <button id="dropdown-trigger" aria-haspopup="listbox">Select Broker</button>
          <script>
            setTimeout(() => {
              const list = document.createElement('ul');
              list.id = 'broker-listbox';
              list.setAttribute('role', 'listbox');
              list.innerHTML = \`
                <li role="option" tabindex="0">Zerodha</li>
                <li role="option" tabindex="0">Groww</li>
              \`;
              document.body.appendChild(list);
            }, 300);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-dropdown',
      settleMs: 100,
      monitoringTimeoutMs: 700,
    });

    expect(report.mutationEvents.some((m) => m.classification === 'dropdown')).toBe(true);
    expect(report.elements.some((e) => e.accessibleName === 'Zerodha')).toBe(true);
  });

  test('detects dynamic iframe content loaded after initial scan (Requirement 10.7)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <div id="iframe-holder"></div>
          <script>
            setTimeout(() => {
              const ifr = document.createElement('iframe');
              ifr.id = 'async-frame';
              ifr.srcdoc = '<!DOCTYPE html><html><body><button id="frame-dynamic-btn">In Frame</button></body></html>';
              document.getElementById('iframe-holder').appendChild(ifr);
            }, 300);
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-dynamic-iframe',
      settleMs: 100,
      monitoringTimeoutMs: 900,
    });

    expect(report.iframeElements).toBe(1);
    expect(report.elements.some((e) => e.elementId === 'frame-dynamic-btn')).toBe(true);
  });

  test('debounces duplicate mutation events cleanly (Requirement 10.8)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <div id="anim-target" class="tick-0">Animating</div>
          <script>
            // Simulate 20 rapid class updates
            for (let i = 1; i <= 20; i++) {
              setTimeout(() => {
                document.getElementById('anim-target').className = 'tick-' + i;
              }, i * 10);
            }
          </script>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-debounce-mutations',
      settleMs: 50,
      monitoringTimeoutMs: 600,
    });

    // Debounced class updates should be a fraction of the 20 raw changes
    const classEvents = report.mutationEvents.filter((m) => m.type === 'class_changed');
    expect(classEvents.length).toBeLessThan(10);
  });

  test('detects multiple overlapping dialogs (Requirement 10.9)', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <body>
          <div id="main-modal" role="dialog" aria-modal="true" style="position: fixed; width: 600px; height: 500px; z-index: 50;">
            <h2>Primary Modal</h2>
            <button id="open-sub">Open Confirmation</button>
          </div>
          <div id="sub-dialog" role="alertdialog" aria-modal="true" style="position: fixed; width: 300px; height: 200px; z-index: 100;">
            <h3>Are you sure?</h3>
            <button id="confirm-yes">Yes, Proceed</button>
            <button id="confirm-no">Cancel</button>
          </div>
        </body>
      </html>
    `);

    const report = await discoverPageElements(page, {
      pageId: 'test-overlapping-dialogs',
      settleMs: 50,
      monitoringTimeoutMs: 200,
    });

    expect(report.modalElements.length).toBe(2);
    const headings = report.modalElements.map((m) => m.heading);
    expect(headings).toContain('Primary Modal');
    expect(headings).toContain('Are you sure?');

    const yesBtn = report.elements.find((e) => e.elementId === 'confirm-yes');
    expect(yesBtn?.overlayContext?.modalId).toBe('sub-dialog');
  });
});

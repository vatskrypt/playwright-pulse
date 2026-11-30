import type { Page } from '@playwright/test';

export interface UserAssistanceResult {
  target: string;
  framePath: string[];
  semanticName: string;
}

export interface InteractivePickResult {
  target: string;
  framePath: string[];
  semanticName: string;
  preconditions?: Array<{ action: string; target: string; value?: string; framePath?: string[] }>;
}

export const INTERACTIVE_PICKER_SCRIPT = `
(function() {
  function cleanWhitespace(s) {
    return (s || '').split(/[ \\t\\r\\n]+/).filter(Boolean).join(' ');
  }

  function getElementSelector(el, allowAnyElement) {
    if (!el || !el.tagName) return '*';
    if (!allowAnyElement) {
      const interactive = el.closest('button, a, [role="button"], [role="tab"], [role="menuitem"], input, summary, [data-insights], nav button, aside button');
      if (interactive) el = interactive;
    }

    const tag = el.tagName.toLowerCase();
    if (el.id) return '#' + CSS.escape(el.id);
    if (el.getAttribute('data-testid')) return '[data-testid="' + CSS.escape(el.getAttribute('data-testid')) + '"]';
    if (el.getAttribute('data-insights')) return '[data-insights="' + CSS.escape(el.getAttribute('data-insights')) + '"]';
    if (el.getAttribute('aria-label')) return '[aria-label="' + CSS.escape(el.getAttribute('aria-label')) + '"]';
    if (el.getAttribute('title')) return '[title="' + CSS.escape(el.getAttribute('title')) + '"]';
    if (el.getAttribute('name')) return tag + '[name="' + CSS.escape(el.getAttribute('name')) + '"]';
    if (el.getAttribute('placeholder')) return tag + '[placeholder="' + CSS.escape(el.getAttribute('placeholder')) + '"]';
    if (el.getAttribute('role')) return '[role="' + CSS.escape(el.getAttribute('role')) + '"]';

    // Find hierarchical scope container (e.g. Card, Section, Modal, Main, Region) to avoid ambiguous matches across cards/modals
    function findScopedContainerPrefix(el) {
      // 1. Check for specific dialog/modal or overlay first
      const dialog = el.closest('[role="dialog"], .modal, .dialog, dialog, #vmbSheet');
      if (dialog) {
        if (dialog.getAttribute('data-testid')) return '[data-testid="' + CSS.escape(dialog.getAttribute('data-testid')) + '"] >> ';
        if (dialog.id) return '#' + CSS.escape(dialog.id) + ' >> ';
        return '[role="dialog"] >> ';
      }

      // 2. Check for container with testid or ID
      const withIdOrTestId = el.closest('[data-testid], [id]:not(body):not(html)');
      if (withIdOrTestId && withIdOrTestId !== el) {
        if (withIdOrTestId.getAttribute('data-testid')) {
          return '[data-testid="' + CSS.escape(withIdOrTestId.getAttribute('data-testid')) + '"] >> ';
        }
        if (withIdOrTestId.id && !/^__/.test(withIdOrTestId.id)) {
          return '#' + CSS.escape(withIdOrTestId.id) + ' >> ';
        }
      }

      // 3. Check for Card or Section with a heading, making sure the heading is an actual ancestor or direct sibling
      const container = el.closest('section, article, main, [role="region"], [role="tabpanel"], .card, .panel, [class*="card"], [class*="summary"], [class*="portfolio"], [class*="widget"]');
      if (container && container !== el) {
        // Ensure that any title we anchor on actually contains or precedes el
        const cTitle = container.querySelector('h1, h2, h3, h4, h5, [role="heading"], [class*="title"], [class*="header"]');
        if (cTitle && cTitle !== el && (cTitle.contains(el) || Boolean(cTitle.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))) {
          const titleText = cleanWhitespace(cTitle.innerText || cTitle.textContent).slice(0, 30).replace(/"/g, '\\\\"');
          if (titleText.length > 2) {
            const cTag = container.tagName.toLowerCase();
            return cTag + ':has-text("' + titleText + '") >> ';
          }
        }
        const cClass = Array.from(container.classList || []).find(c => /card|panel|summary|portfolio|stat|widget/i.test(c));
        if (cClass) {
          return '.' + CSS.escape(cClass) + ' >> ';
        }
      }

      return '';
    }

    // Special handling for Description List pairs (dt ~ dd) or Label ~ Value pairs
    if (tag === 'dd') {
      let prevDt = el.previousElementSibling;
      while (prevDt && prevDt.tagName.toLowerCase() !== 'dt') {
        prevDt = prevDt.previousElementSibling;
      }
      if (prevDt && (prevDt.innerText || prevDt.textContent)) {
        const dtText = cleanWhitespace(prevDt.innerText || prevDt.textContent).replace(/"/g, '\\"');
        const scope = findScopedContainerPrefix(el);
        if (!scope) {
          const parentDl = el.closest('dl, div');
          if (parentDl && parentDl.parentElement) {
            const heading = parentDl.parentElement.querySelector('h1, h2, h3, h4, h5, [role="heading"], strong, b');
            if (heading && (heading.innerText || heading.textContent)) {
              const hText = cleanWhitespace(heading.innerText || heading.textContent).slice(0, 25).replace(/"/g, '\\"');
              return '*:has-text("' + hText + '") >> dt:has-text("' + dtText + '") ~ dd';
            }
          }
        }
        return scope + 'dt:has-text("' + dtText + '") + dd';
      }
    }

    // Meaningful class specific to this element (e.g. .vmb-fig, .current-value)
    const specificClasses = Array.from(el.classList || []).filter(function(c) {
      return typeof c === 'string' && !c.startsWith('hover:') && !c.startsWith('focus:') && !c.includes('[') && !c.startsWith('is-') && !c.startsWith('active') && !/^(text-|bg-|p-|m-|flex|inline|grid|border)/.test(c);
    });
    const specificClass = specificClasses.length > 0 ? ('.' + CSS.escape(specificClasses[0])) : '';

    // Function to extract anchor label for dynamic/numeric elements
    function findDynamicAnchor(leafEl) {
      // 1. Direct preceding sibling label
      let prev = leafEl.previousElementSibling;
      while (prev) {
        const t = cleanWhitespace(prev.innerText || prev.textContent || '');
        if (t && t.length <= 40 && !/[₹$€£\d,]/.test(t)) {
          return { type: 'prevSibling', text: t.replace(/"/g, '\\"'), tag: prev.tagName.toLowerCase() };
        }
        prev = prev.previousElementSibling;
      }

      // 2. Immediate parent or row heading/label
      const immediateParent = leafEl.parentElement;
      if (immediateParent) {
        const lbl = immediateParent.querySelector('dt, label, .label, .vmb-lbl, .title, [class*="label"], [class*="title"], [class*="name"]');
        if (lbl && lbl !== leafEl && !lbl.contains(leafEl)) {
          const t = cleanWhitespace(lbl.innerText || lbl.textContent || '');
          if (t && t.length <= 40 && !/[₹$€£\d,]/.test(t)) {
            return { type: 'parentLabel', text: t.replace(/"/g, '\\"') };
          }
        }
      }

      // 3. Enclosing Card, Action Button, or Section Header
      // e.g. <button> "Reduce Equity Worth doing ₹825 7.6% -> 0.0%"
      const card = leafEl.closest('button, [role="button"], article, section, [class*="card"], [class*="item"], [class*="action"], [class*="panel"], [class*="box"], li');
      if (card && card !== leafEl) {
        // Look for title/heading inside card that specifically precedes or encompasses leafEl
        const cardHeader = card.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"], .title, [class*="title"], [class*="header"], strong:not(.vmb-fig):not([class*="fig"])');
        if (cardHeader && cardHeader !== leafEl && !cardHeader.contains(leafEl)) {
          // Verify that cardHeader is an ancestor or precedes leafEl
          if (cardHeader.compareDocumentPosition(leafEl) & Node.DOCUMENT_POSITION_FOLLOWING) {
            const ht = cleanWhitespace(cardHeader.innerText || cardHeader.textContent || '');
            if (ht && ht.length <= 40 && !/^[₹$€£\d\s,.%+-]+$/.test(ht)) {
              return { type: 'cardHeader', text: ht.replace(/"/g, '\\"'), cardTag: card.tagName.toLowerCase() };
            }
          }
        }
        // If card has an aria-label or accessible text starting phrase
        const cardAria = card.getAttribute('aria-label');
        if (cardAria && cardAria.trim().length <= 40) {
          return { type: 'cardHeader', text: cardAria.trim().replace(/"/g, '\\"'), cardTag: card.tagName.toLowerCase() };
        }
        // Check leading text of the card
        const fullCardText = cleanWhitespace(card.innerText || card.textContent || '');
        const leadingPhraseMatch = fullCardText.match(/^([a-zA-Z\s]{3,30})/);
        if (leadingPhraseMatch) {
          const phrase = leadingPhraseMatch[1].trim();
          if (phrase.length >= 3) {
            return { type: 'cardHeader', text: phrase.replace(/"/g, '\\"'), cardTag: card.tagName.toLowerCase() };
          }
        }
      }

      return null;
    }

    const rawText = cleanWhitespace(el.innerText || el.textContent || '');
    const isDynamicOrNumeric = /[₹$€£\d%]/.test(rawText) || tag === 'dd';

    // If it's a dynamic or numeric value, DO NOT hardcode the text in the selector!
    // Instead anchor on neighboring label or enclosing card title.
    if (isDynamicOrNumeric) {
      const anchor = findDynamicAnchor(el);
      const scope = findScopedContainerPrefix(el);

      if (anchor) {
        if (anchor.type === 'prevSibling') {
          return scope + '*:has-text("' + anchor.text + '") ~ ' + tag + specificClass;
        }
        if (anchor.type === 'cardHeader') {
          const containerSelector = (anchor.cardTag || '') + ':has-text("' + anchor.text + '")';
          return scope + containerSelector + ' >> ' + tag + specificClass;
        }
        if (anchor.type === 'parentLabel') {
          return scope + '*:has-text("' + anchor.text + '") >> ' + tag + specificClass;
        }
      }

      if (specificClass) {
        return scope + tag + specificClass;
      }
      return scope + tag;
    }

    // Static text elements (buttons, nav items, titles) can use has-text safely
    if (rawText && rawText.length <= 40 && !rawText.includes('\\\\')) {
      const clean = rawText.replace(/"/g, '\\\\"');
      const parentContainer = el.closest('[id], nav, aside, header, main, [role="region"], [role="dialog"], article, section');
      if (parentContainer && parentContainer !== el && parentContainer.id) {
        return '#' + CSS.escape(parentContainer.id) + ' >> text="' + clean + '"';
      }
      const scope = findScopedContainerPrefix(el);
      return scope + tag + ':has-text("' + clean + '")';
    }

    const scope = findScopedContainerPrefix(el);
    if (specificClass) {
      return scope + tag + specificClass;
    }

    const parentContainer = el.closest('[id], nav, aside, header, main');
    if (parentContainer && parentContainer !== el && parentContainer.id) {
      return '#' + CSS.escape(parentContainer.id) + ' >> ' + tag;
    }

    return tag;
  }

  window.__showPickerBanner = function(promptText) {
    if (window.self === window.top) {
      const existing = document.getElementById('vestmind-picker-banner');
      if (existing) existing.remove();

      const banner = document.createElement('div');
      banner.id = 'vestmind-picker-banner';
      banner.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#0f172a;color:#f8fafc;padding:12px 20px;border-radius:12px;box-shadow:0 12px 36px rgba(0,0,0,0.85);border:2px solid #0d9488;font-family:system-ui,-apple-system,sans-serif;font-size:13px;display:flex;align-items:center;gap:14px;max-width:92vw;animation:vmBannerFadeIn 0.25s ease-out;';

      banner.innerHTML = '' +
        '<div style="font-size:24px;line-height:1;">🎯</div>' +
        '<div style="flex:1;">' +
          '<div style="font-weight:700;color:#2dd4bf;font-size:13px;display:flex;align-items:center;gap:8px;">' +
            '<span>Visual Element Picker</span>' +
            '<span style="font-weight:400;color:#94a3b8;font-size:11px;">(Interactive Navigation Mode)</span>' +
          '</div>' +
          '<div style="font-size:12px;color:#cbd5e1;margin-top:2px;">' +
            'Navigate, click tabs, or open menus as needed. Hold <kbd style="background:#1e293b;border:1px solid #475569;padding:1px 5px;border-radius:4px;color:#38bdf8;font-weight:600;font-family:monospace;">Alt</kbd> (or <kbd style="background:#1e293b;border:1px solid #475569;padding:1px 5px;border-radius:4px;color:#38bdf8;font-weight:600;font-family:monospace;">Shift</kbd>) and <strong>Click</strong> on your final target element to pick it!' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;gap:6px;align-items:center;">' +
          '<button id="vm-pick-current-mode-btn" style="background:#0d9488;hover:bg:#0f766e;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;">' +
            'Pick Next Click' +
          '</button>' +
          '<button id="vm-cancel-picker-btn" style="background:#334155;color:#e2e8f0;border:none;border-radius:6px;padding:6px 10px;font-size:11px;cursor:pointer;">' +
            'Cancel' +
          '</button>' +
        '</div>';
      (document.body || document.documentElement).appendChild(banner);

      let armNextClick = false;
      const armBtn = banner.querySelector('#vm-pick-current-mode-btn');
      const cancelBtn = banner.querySelector('#vm-cancel-picker-btn');

      if (armBtn) {
        armBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          e.preventDefault();
          armNextClick = !armNextClick;
          armBtn.textContent = armNextClick ? 'Click Target Element Now' : 'Pick Next Click';
          armBtn.style.background = armNextClick ? '#f59e0b' : '#0d9488';
          window.__armNextClick = armNextClick;
        });
      }
      if (cancelBtn) {
        cancelBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          e.preventDefault();
          if (window.__vestmindPickerReport) {
            window.__vestmindPickerReport(null, '');
          }
        });
      }
    }

    let prevHover = null;
    let prevOutline = '';
    let prevBoxShadow = '';
    let prevCursor = '';

    function handleMouseOver(e) {
      if (prevHover) {
        prevHover.style.outline = prevOutline;
        prevHover.style.boxShadow = prevBoxShadow;
        prevHover.style.cursor = prevCursor;
      }
      const el = e.target;
      if (el && !el.closest('#vestmind-picker-banner')) {
        const isArm = Boolean(window.__armNextClick || (window.top && window.top.__armNextClick));
        if (e.altKey || e.shiftKey || isArm) {
          prevHover = el;
          prevOutline = el.style.outline;
          prevBoxShadow = el.style.boxShadow;
          prevCursor = el.style.cursor;
          el.style.outline = '2px dashed #0d9488';
          el.style.boxShadow = '0 0 14px rgba(13, 148, 136, 0.6)';
          el.style.cursor = 'crosshair';
        }
      }
    }

    function handleMouseOut(e) {
      if (e.target && e.target === prevHover) {
        e.target.style.outline = prevOutline;
        e.target.style.boxShadow = prevBoxShadow;
        e.target.style.cursor = prevCursor;
        prevHover = null;
      }
    }

    window.addEventListener('mouseover', handleMouseOver, true);
    window.addEventListener('mouseout', handleMouseOut, true);

    function handleClick(e) {
      const target = e.target;
      if (!target || target.closest('#vestmind-picker-banner')) return;

      const isArm = Boolean(window.__armNextClick || (window.top && window.top.__armNextClick));
      const isPickTarget = e.altKey || e.shiftKey || isArm;

      if (!isPickTarget) {
        // Normal navigation click: record the step as a precondition path
        const sel = getElementSelector(target, false);
        if (window.__vestmindRecordNavigation) {
          window.__vestmindRecordNavigation({
            action: 'click',
            target: sel,
            semanticName: (target.getAttribute('aria-label') || target.innerText || target.textContent || target.tagName).trim().slice(0, 40)
          }, location.href);
        }
        return;
      }

      // Final target selected!
      e.preventDefault();
      e.stopPropagation();

      if (prevHover) {
        prevHover.style.outline = prevOutline;
        prevHover.style.boxShadow = prevBoxShadow;
        prevHover.style.cursor = prevCursor;
      }

      window.removeEventListener('mouseover', handleMouseOver, true);
      window.removeEventListener('mouseout', handleMouseOut, true);
      window.removeEventListener('click', handleClick, true);

      const selector = getElementSelector(target, true);
      const semanticName = (target.getAttribute('aria-label') || target.innerText || target.textContent || target.tagName).trim().slice(0, 40);

      const b = document.getElementById('vestmind-picker-banner');
      if (b) b.remove();

      if (window.__vestmindPickerCallback) {
        window.__vestmindPickerCallback({
          target: selector,
          semanticName
        });
      }
    }

    window.addEventListener('click', handleClick, true);
  };
})();
`;

export async function requestInteractivePick(
  page: Page,
  promptText = 'Select target element',
  timeoutMs = 120000
): Promise<InteractivePickResult | null> {
  try {
    const navigationHistory: Array<{ action: string; target: string; framePath: string[] }> = [];

    // Inject picker script into all frames
    for (const frame of page.frames()) {
      await frame.evaluate(INTERACTIVE_PICKER_SCRIPT).catch(() => {});
    }

    const result = await Promise.race([
      new Promise<InteractivePickResult | null>(resolve => {
        page.once('close', () => resolve(null));

        page.exposeFunction('__vestmindRecordNavigation', (item: { action: string; target: string; semanticName: string }, frameUrl: string) => {
          let framePath: string[] = [];
          const matchingFrame = page.frames().find(f => f.url() === frameUrl);
          if (matchingFrame && matchingFrame !== page.mainFrame()) {
            const frameName = matchingFrame.name();
            framePath = frameName ? [`iframe#${frameName}`] : ['iframe#frame-master'];
          }
          navigationHistory.push({ action: item.action, target: item.target, framePath });
        }).catch(() => {});

        page.exposeFunction('__vestmindPickerReport', async (data: { target: string; semanticName: string } | null, frameUrl: string) => {
          if (!data) {
            resolve(null);
            return;
          }
          let framePath: string[] = [];
          const matchingFrame = page.frames().find(f => f.url() === frameUrl) || page.mainFrame();
          if (matchingFrame && matchingFrame !== page.mainFrame()) {
            const frameName = matchingFrame.name();
            framePath = frameName ? [`iframe#${frameName}`] : ['iframe#frame-master'];
          }

          let verifiedTarget = data.target;
          try {
            // Verify how many elements on the live DOM match this selector
            const locator = matchingFrame.locator(verifiedTarget);
            const totalCount = await locator.count().catch(() => 1);

            if (totalCount > 1) {
              console.log(`[Interactive Picker] Ambiguous selector: "${verifiedTarget}" matched ${totalCount} elements. Disambiguating...`);
              // Try visible-only filter first
              const visibleCount = await locator.locator('visible=true').count().catch(() => 0);
              if (visibleCount === 1) {
                verifiedTarget = `${verifiedTarget} >> visible=true`;
                console.log(`[Interactive Picker] Resolved to single visible element: "${verifiedTarget}"`);
              } else if (data.semanticName && !/[₹$€£\d,]/.test(data.semanticName)) {
                // Disambiguate by anchoring on non-numeric label text
                const cleanName = data.semanticName.trim().replace(/"/g, '\\"');
                const candidateWithText = `${verifiedTarget}:has-text("${cleanName}")`;
                const textCount = await matchingFrame.locator(candidateWithText).count().catch(() => 0);
                if (textCount === 1) {
                  verifiedTarget = candidateWithText;
                  console.log(`[Interactive Picker] Disambiguated uniquely by label text: "${verifiedTarget}"`);
                } else {
                  // Fall back to .first() if strict mode would fail
                  verifiedTarget = `${verifiedTarget} >> nth=0`;
                  console.log(`[Interactive Picker] Pinned ambiguous selector to first occurrence: "${verifiedTarget}"`);
                }
              } else {
                // If semanticName contains dynamic number or currency, never hardcode it! Use nth=0 to guarantee uniqueness without strict-mode violation.
                verifiedTarget = `${verifiedTarget} >> nth=0`;
                console.log(`[Interactive Picker] Dynamic numeric element disambiguated safely without hardcoded value: "${verifiedTarget}"`);
              }
            } else if (totalCount === 1) {
              console.log(`[Interactive Picker] Verified unique match (1 of 1) on live DOM: "${verifiedTarget}"`);
            }
          } catch (e) {
            console.warn('[Interactive Picker] Match verification skipped:', e);
          }

          resolve({
            target: verifiedTarget,
            framePath,
            semanticName: data.semanticName,
            preconditions: navigationHistory.length > 0 ? navigationHistory : undefined
          });
        }).catch(() => {});

        // Setup bridge and show banner across all frames
        const injectBannerAcrossFrames = () => {
          for (const frame of page.frames()) {
            frame.evaluate(({ prompt }) => {
              const w = window as any;
              w.__vestmindPickerCallback = (data: any) => {
                if (w.__vestmindPickerReport) {
                  w.__vestmindPickerReport(data, location.href);
                }
              };
              if (w.__showPickerBanner) {
                w.__showPickerBanner(prompt);
              }
            }, { prompt: promptText }).catch(() => {});
          }
        };

        injectBannerAcrossFrames();
        // Also re-inject on any iframe or page navigations
        page.on('framenavigated', () => {
          setTimeout(injectBannerAcrossFrames, 400);
        });
      }),
      new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs))
    ]);

    // Clean up banner
    for (const frame of page.frames()) {
      if (!page.isClosed()) {
        await frame.evaluate(() => {
          const b = document.getElementById('vestmind-picker-banner');
          if (b) b.remove();
        }).catch(() => {});
      }
    }

    return result;
  } catch (err) {
    console.warn('[Interactive Picker] Error during interactive pick:', err);
    return null;
  }
}

export const INTERACTIVE_ASSIST_SCRIPT = `
(function() {
  function getElementSelector(el) {
    if (!el || !el.tagName) return '*';
    // If user clicked inside an SVG or icon or span, bubble up to the interactive button, anchor, or custom role
    const interactive = el.closest('button, a, [role="button"], [role="tab"], [role="menuitem"], input, summary, [data-insights], nav button, aside button');
    if (interactive) el = interactive;

    const tag = el.tagName.toLowerCase();
    if (el.id) return '#' + CSS.escape(el.id);
    if (el.getAttribute('data-testid')) return '[data-testid="' + CSS.escape(el.getAttribute('data-testid')) + '"]';
    if (el.getAttribute('data-insights')) return '[data-insights="' + CSS.escape(el.getAttribute('data-insights')) + '"]';
    if (el.getAttribute('aria-label')) return '[aria-label="' + CSS.escape(el.getAttribute('aria-label')) + '"]';
    if (el.getAttribute('title')) return '[title="' + CSS.escape(el.getAttribute('title')) + '"]';
    if (el.getAttribute('name')) return tag + '[name="' + CSS.escape(el.getAttribute('name')) + '"]';
    if (el.getAttribute('placeholder')) return tag + '[placeholder="' + CSS.escape(el.getAttribute('placeholder')) + '"]';
    if (el.getAttribute('role')) return '[role="' + CSS.escape(el.getAttribute('role')) + '"]';

    // Find hierarchical scope container (e.g. Card, Section, Modal, Main, Region) to avoid ambiguous matches across cards/modals
    function findScopedContainerPrefix(el) {
      // 1. Check for specific dialog/modal or overlay first
      const dialog = el.closest('[role="dialog"], .modal, .dialog, dialog');
      if (dialog) {
        if (dialog.getAttribute('data-testid')) return '[data-testid="' + CSS.escape(dialog.getAttribute('data-testid')) + '"] >> ';
        if (dialog.id) return '#' + CSS.escape(dialog.id) + ' >> ';
        const dTitle = dialog.querySelector('h1, h2, h3, h4, [role="heading"], .title');
        if (dTitle && (dTitle.innerText || dTitle.textContent)) {
          return '[role="dialog"]:has-text("' + (dTitle.innerText || dTitle.textContent).trim().slice(0, 25).replace(/"/g, '\\\\"') + '") >> ';
        }
        return '[role="dialog"] >> ';
      }

      // 2. Check for container with testid or ID
      const withIdOrTestId = el.closest('[data-testid], [id]:not(body):not(html)');
      if (withIdOrTestId && withIdOrTestId !== el) {
        if (withIdOrTestId.getAttribute('data-testid')) {
          return '[data-testid="' + CSS.escape(withIdOrTestId.getAttribute('data-testid')) + '"] >> ';
        }
        if (withIdOrTestId.id && !/^__/.test(withIdOrTestId.id)) {
          return '#' + CSS.escape(withIdOrTestId.id) + ' >> ';
        }
      }

      // 3. Check for Card or Section with a heading
      const container = el.closest('section, article, main, [role="region"], [role="tabpanel"], .card, .panel, [class*="card"], [class*="summary"], [class*="portfolio"], [class*="widget"]');
      if (container && container !== el) {
        const cTitle = container.querySelector('h1, h2, h3, h4, h5, [role="heading"], [class*="title"], [class*="header"]');
        if (cTitle && (cTitle.innerText || cTitle.textContent)) {
          const titleText = (cTitle.innerText || cTitle.textContent).trim().slice(0, 30).replace(/"/g, '\\\\"');
          if (titleText.length > 2) {
            const cTag = container.tagName.toLowerCase();
            return cTag + ':has-text("' + titleText + '") >> ';
          }
        }
        const cClass = Array.from(container.classList || []).find(c => /card|panel|summary|portfolio|stat|widget/i.test(c));
        if (cClass) {
          return '.' + CSS.escape(cClass) + ' >> ';
        }
      }

      return '';
    }

    // Special handling for Description List pairs (dt ~ dd) or Label ~ Value pairs
    if (tag === 'dd') {
      let prevDt = el.previousElementSibling;
      while (prevDt && prevDt.tagName.toLowerCase() !== 'dt') {
        prevDt = prevDt.previousElementSibling;
      }
      if (prevDt && (prevDt.innerText || prevDt.textContent)) {
        const dtText = (prevDt.innerText || prevDt.textContent).trim().replace(/[ \t\r\n]+/g, ' ').replace(/"/g, '\\"');
        const scope = findScopedContainerPrefix(el);
        if (!scope) {
          const parentDl = el.closest('dl, div');
          if (parentDl && parentDl.parentElement) {
            const heading = parentDl.parentElement.querySelector('h1, h2, h3, h4, h5, [role="heading"], strong, b');
            if (heading && (heading.innerText || heading.textContent)) {
              const hText = (heading.innerText || heading.textContent).trim().slice(0, 25).replace(/"/g, '\\"');
              return '*:has-text("' + hText + '") >> dt:has-text("' + dtText + '") ~ dd';
            }
          }
        }
        return scope + 'dt:has-text("' + dtText + '") + dd';
      }
    }

    // Meaningful class specific to this element (e.g. .vmb-fig, .current-value)
    const specificClasses = Array.from(el.classList || []).filter(function(c) {
      return typeof c === 'string' && !c.startsWith('hover:') && !c.startsWith('focus:') && !c.includes('[') && !c.startsWith('is-') && !c.startsWith('active') && !/^(text-|bg-|p-|m-|flex|inline|grid|border)/.test(c);
    });
    const specificClass = specificClasses.length > 0 ? ('.' + CSS.escape(specificClasses[0])) : '';

    // Function to extract anchor label for dynamic/numeric elements
    function findDynamicAnchor(leafEl) {
      // 1. Direct preceding sibling label
      let prev = leafEl.previousElementSibling;
      while (prev) {
        const t = (prev.innerText || prev.textContent || '').trim().replace(/[ \t\r\n]+/g, ' ');
        if (t && t.length <= 40 && !/[₹$€£\d,]/.test(t)) {
          return { type: 'prevSibling', text: t.replace(/"/g, '\\"'), tag: prev.tagName.toLowerCase() };
        }
        prev = prev.previousElementSibling;
      }

      // 2. Immediate parent or row heading/label
      const immediateParent = leafEl.parentElement;
      if (immediateParent) {
        const lbl = immediateParent.querySelector('dt, label, .label, .vmb-lbl, .title, [class*="label"], [class*="title"], [class*="name"]');
        if (lbl && lbl !== leafEl && !lbl.contains(leafEl)) {
          const t = (lbl.innerText || lbl.textContent || '').trim().replace(/[ \t\r\n]+/g, ' ');
          if (t && t.length <= 40 && !/[₹$€£\d,]/.test(t)) {
            return { type: 'parentLabel', text: t.replace(/"/g, '\\"') };
          }
        }
      }

      // 3. Enclosing Card, Action Button, or Section Header
      // e.g. <button> "Reduce Equity Worth doing ₹825 7.6% -> 0.0%"
      const card = leafEl.closest('button, [role="button"], article, section, [class*="card"], [class*="item"], [class*="action"], [class*="panel"], [class*="box"], li');
      if (card && card !== leafEl) {
        // Look for title/heading inside card
        const cardHeader = card.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"], .title, [class*="title"], [class*="header"], strong:not(.vmb-fig):not([class*="fig"])');
        if (cardHeader && cardHeader !== leafEl && !cardHeader.contains(leafEl)) {
          const ht = (cardHeader.innerText || cardHeader.textContent || '').trim().replace(/[ \t\r\n]+/g, ' ');
          if (ht && ht.length <= 40 && !/^[₹$€£\d\s,.%+-]+$/.test(ht)) {
            return { type: 'cardHeader', text: ht.replace(/"/g, '\\"'), cardTag: card.tagName.toLowerCase() };
          }
        }
        // If card has an aria-label or accessible text starting phrase
        const cardAria = card.getAttribute('aria-label');
        if (cardAria && cardAria.trim().length <= 40) {
          return { type: 'cardHeader', text: cardAria.trim().replace(/"/g, '\\"'), cardTag: card.tagName.toLowerCase() };
        }
        // Check leading text of the card
        const fullCardText = (card.innerText || card.textContent || '').trim().replace(/[ \t\r\n]+/g, ' ');
        // Extract first non-numeric phrase (e.g. "Reduce Equity", "Cash Add")
        const leadingPhraseMatch = fullCardText.match(/^([a-zA-Z\s]{3,30})/);
        if (leadingPhraseMatch) {
          const phrase = leadingPhraseMatch[1].trim();
          if (phrase.length >= 3) {
            return { type: 'cardHeader', text: phrase.replace(/"/g, '\\"'), cardTag: card.tagName.toLowerCase() };
          }
        }
      }

      return null;
    }

    const rawText = (el.innerText || el.textContent || '').trim().replace(/[ \t\r\n]+/g, ' ');
    const isDynamicOrNumeric = /[₹$€£\d%]/.test(rawText) || tag === 'dd';

    // If it's a dynamic or numeric value, DO NOT hardcode the text in the selector!
    // Instead anchor on neighboring label or enclosing card title.
    if (isDynamicOrNumeric) {
      const anchor = findDynamicAnchor(el);
      const scope = findScopedContainerPrefix(el);

      if (anchor) {
        if (anchor.type === 'prevSibling') {
          // e.g. *:has-text("Total Portfolio Value") ~ strong.vmb-fig
          return scope + '*:has-text("' + anchor.text + '") ~ ' + tag + specificClass;
        }
        if (anchor.type === 'cardHeader') {
          // e.g. button:has-text("Reduce Equity") >> strong.vmb-fig
          const containerSelector = (anchor.cardTag || '') + ':has-text("' + anchor.text + '")';
          return scope + containerSelector + ' >> ' + tag + specificClass;
        }
        if (anchor.type === 'parentLabel') {
          // e.g. *:has-text("What needs my attention") >> strong
          return scope + '*:has-text("' + anchor.text + '") >> ' + tag + specificClass;
        }
      }

      if (specificClass) {
        return scope + tag + specificClass;
      }
      return scope + tag;
    }

    // Static text elements (buttons, nav items, titles) can use has-text safely
    if (rawText && rawText.length <= 40 && !rawText.includes('\\\\')) {
      const clean = rawText.replace(/"/g, '\\\\"');
      const parentContainer = el.closest('[id], nav, aside, header, main, [role="region"], [role="dialog"], article, section');
      if (parentContainer && parentContainer !== el && parentContainer.id) {
        return '#' + CSS.escape(parentContainer.id) + ' >> text="' + clean + '"';
      }
      const scope = findScopedContainerPrefix(el);
      return scope + tag + ':has-text("' + clean + '")';
    }

    const scope = findScopedContainerPrefix(el);
    if (specificClass) {
      return scope + tag + specificClass;
    }

    const parentContainer = el.closest('[id], nav, aside, header, main');
    if (parentContainer && parentContainer !== el && parentContainer.id) {
      return '#' + CSS.escape(parentContainer.id) + ' >> ' + tag;
    }

    return tag;
  }

  window.__showAssistBanner = function(stepName, originalTarget) {
    const existing = document.getElementById('vestmind-assist-banner');
    if (existing) existing.remove();

    const banner = document.createElement('div');
    banner.id = 'vestmind-assist-banner';
    banner.style.cssText = 'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#090d16;color:#f8fafc;padding:14px 24px;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,0.85);border:2px solid #f59e0b;font-family:system-ui,-apple-system,sans-serif;font-size:13px;display:flex;align-items:center;gap:14px;max-width:94vw;pointer-events:none;';
    
    banner.innerHTML = [
      '<div style="font-size:24px;filter:drop-shadow(0 0 6px #f59e0b);">🎯</div>',
      '<div>',
      '  <div style="font-weight:700;color:#fbbf24;font-size:14px;letter-spacing:0.01em;">Assisted Step: "' + String(stepName).replace(/"/g, '&quot;') + '"</div>',
      '  <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">Click the intended button or element on your screen to help the test resume!</div>',
      '</div>'
    ].join('');
    (document.body || document.documentElement).appendChild(banner);

    // Visual pulse outline on hovered elements during assist mode
    let prevHover = null;
    let prevOutline = '';
    let prevBoxShadow = '';
    let prevCursor = '';

    function handleMouseOver(e) {
      if (prevHover) {
        prevHover.style.outline = prevOutline;
        prevHover.style.boxShadow = prevBoxShadow;
        prevHover.style.cursor = prevCursor;
      }
      const el = e.target;
      if (el && !el.closest('#vestmind-assist-banner')) {
        prevHover = el;
        prevOutline = el.style.outline;
        prevBoxShadow = el.style.boxShadow;
        prevCursor = el.style.cursor;
        el.style.outline = '2px dashed #f59e0b';
        el.style.boxShadow = '0 0 12px rgba(245, 158, 11, 0.45)';
        el.style.cursor = 'crosshair';
      }
    }
    function handleMouseOut(e) {
      if (e.target && e.target === prevHover) {
        e.target.style.outline = prevOutline;
        e.target.style.boxShadow = prevBoxShadow;
        e.target.style.cursor = prevCursor;
        prevHover = null;
      }
    }
    window.addEventListener('mouseover', handleMouseOver, true);
    window.addEventListener('mouseout', handleMouseOut, true);

    // Global click listener in capture phase
    function handleClick(e) {
      const target = e.target;
      if (!target || target.closest('#vestmind-assist-banner')) return;
      
      e.preventDefault();
      e.stopPropagation();

      if (prevHover) {
        prevHover.style.outline = prevOutline;
        prevHover.style.boxShadow = prevBoxShadow;
        prevHover.style.cursor = prevCursor;
      }
      window.removeEventListener('mouseover', handleMouseOver, true);
      window.removeEventListener('mouseout', handleMouseOut, true);
      window.removeEventListener('click', handleClick, true);

      const selector = getElementSelector(target);
      const semanticName = (target.getAttribute('aria-label') || target.innerText || target.textContent || target.tagName).trim().slice(0, 40);

      const b = document.getElementById('vestmind-assist-banner');
      if (b) b.remove();

      // Dispatch to top window callback or local callback
      const reportFn = window.__vestmindAssistCallback || (window.top && (window.top as any).__vestmindAssistCallback);
      if (typeof reportFn === 'function') {
        reportFn({
          target: selector,
          semanticName
        });
      }
    }

    window.addEventListener('click', handleClick, true);
  };
})();
`;

export async function requestUserAssistance(
  page: Page,
  stepName: string,
  originalTarget: string,
  timeoutMs = 60000,
  isAborted?: () => boolean
): Promise<UserAssistanceResult | null> {
  try {
    if (page.isClosed() || isAborted?.()) return null;

    const result = await new Promise<UserAssistanceResult | null>(resolve => {
      let settled = false;
      const finish = (value: UserAssistanceResult | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        clearInterval(abortWatcher);
        page.off('close', handleClose);
        resolve(value);
      };
      const handleClose = () => finish(null);
      const timeout = setTimeout(() => finish(null), timeoutMs);
      const abortWatcher = setInterval(() => {
        if (page.isClosed() || isAborted?.()) finish(null);
      }, 100);

      page.once('close', handleClose);

      // Expose binding on page if not already exposed
      page.exposeFunction('__vestmindAssistReport', async (data: { target: string; semanticName: string }, frameUrl: string) => {
          let framePath: string[] = [];
          // Match which frame the click occurred in
          const matchingFrame = page.frames().find(f => f.url() === frameUrl) || page.mainFrame();
          if (matchingFrame && matchingFrame !== page.mainFrame()) {
            const frameName = matchingFrame.name();
            if (frameName) {
              framePath = [`iframe#${frameName}`];
            } else {
              framePath = ['iframe#frame-master'];
            }
          }

          let verifiedTarget = data.target;
          try {
            // Verify how many elements on the live DOM match this selector during healing
            const locator = matchingFrame.locator(verifiedTarget);
            const totalCount = await locator.count().catch(() => 1);

            if (totalCount > 1) {
              console.log(`[Interactive Assist] Ambiguous selector: "${verifiedTarget}" matched ${totalCount} elements. Disambiguating...`);
              const visibleCount = await locator.locator('visible=true').count().catch(() => 0);
              if (visibleCount === 1) {
                verifiedTarget = `${verifiedTarget} >> visible=true`;
                console.log(`[Interactive Assist] Healed selector to unique visible element: "${verifiedTarget}"`);
              }
            } else if (totalCount === 1) {
              console.log(`[Interactive Assist] Verified unique match (1 of 1) on live DOM: "${verifiedTarget}"`);
            }
          } catch (e) {
            console.warn('[Interactive Assist] Verification skipped:', e);
          }

          finish({
            target: verifiedTarget,
            framePath,
            semanticName: data.semanticName
          });
      }).catch(() => {});

      // Inject assist script and setup bridge across all frames
      const setupFrames = () => {
        for (const frame of page.frames()) {
          frame.evaluate(INTERACTIVE_ASSIST_SCRIPT)
            .then(() => {
              return frame.evaluate(({ name, orig }) => {
                const w = window as any;
                w.__vestmindAssistCallback = (data: any) => {
                  if (w.__vestmindAssistReport) {
                    w.__vestmindAssistReport(data, location.href);
                  } else if (w.top && w.top.__vestmindAssistReport) {
                    w.top.__vestmindAssistReport(data, location.href);
                  }
                };
                if (w.__showAssistBanner) {
                  w.__showAssistBanner(name, orig);
                }
              }, { name: stepName, orig: originalTarget });
            })
            .catch(() => {});
        }
      };

      setupFrames();
      // Keep re-applying if a child frame navigates
      page.on('framenavigated', () => {
        setTimeout(setupFrames, 300);
      });
    });

    // Clean up banner from all frames after assistance completes
    for (const frame of page.frames()) {
      await frame.evaluate(() => {
        const b = document.getElementById('vestmind-assist-banner');
        if (b) b.remove();
      }).catch(() => {});
    }

    return result;
  } catch (err) {
    console.warn('[Assisted Execution] Could not prompt user assistance:', err);
    return null;
  }
}

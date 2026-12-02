/**
 * In-browser Floating Recorder Dock & HUD for Interactive Flow Authoring.
 * Injected into the target page inside an isolated ShadowRoot so host styles never conflict.
 */

export const RECORDER_HUD_SCRIPT = `
(function() {
  if (window !== window.top) return;
  function initHud() {
    if (window.__vestmindRecorderHudInstalled || document.getElementById('vestmind-recorder-dock-host')) return;
    if (!document.body && !document.documentElement) {
      setTimeout(initHud, 50);
      return;
    }
    window.__vestmindRecorderHudInstalled = true;

    // Create isolated container host
    const host = document.createElement('div');
    host.id = 'vestmind-recorder-dock-host';
    host.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483647;pointer-events:none;font-family:system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;touch-action:none;';
    
    const shadow = host.attachShadow({ mode: 'open' });
    (document.body || document.documentElement).appendChild(host);

  // Styles isolated inside Shadow DOM
  const style = document.createElement('style');
  style.textContent = \`
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .dock {
      pointer-events: auto;
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 12px;
      box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5), 0 8px 10px -6px rgba(0,0,0,0.5);
      width: 320px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      font-size: 12px;
      user-select: none;
      transition: height 0.2s ease, width 0.2s ease;
    }
    .header {
      background: #1e293b;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid #334155;
      cursor: grab;
      user-select: none;
      touch-action: none;
    }
    .header:active {
      cursor: grabbing;
    }
    .status-badge {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      color: #38bdf8;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .rec-dot {
      width: 8px;
      height: 8px;
      background: #ef4444;
      border-radius: 50%;
      animation: pulse 1.5s infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.85); }
    }
    .step-counter {
      background: #0f172a;
      color: #cbd5e1;
      padding: 2px 7px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 700;
      border: 1px solid #334155;
    }
    .feed {
      max-height: 180px;
      overflow-y: auto;
      padding: 8px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      background: #090d16;
    }
    .feed-step {
      display: flex;
      flex-direction: column;
      gap: 3px;
      background: #1e293b;
      border-radius: 6px;
      padding: 6px 8px;
      border-left: 3px solid #14b8a6;
    }
    .feed-step-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
    }
    .feed-step-kind {
      color: #14b8a6;
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .feed-step-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1;
      color: #f1f5f9;
    }
    .feed-assertions {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding-left: 8px;
      border-left: 1px dashed #334155;
      margin-top: 2px;
    }
    .feed-assertion-item {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 10px;
      color: #38bdf8;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .empty-feed {
      color: #64748b;
      text-align: center;
      padding: 12px 4px;
      font-style: italic;
      font-size: 11px;
    }
    .tools-grid {
      padding: 8px 12px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      border-top: 1px solid #1e293b;
      background: #0f172a;
    }
    .btn {
      background: #1e293b;
      color: #f1f5f9;
      border: 1px solid #334155;
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      transition: all 0.15s ease;
    }
    .btn:hover {
      background: #334155;
      border-color: #475569;
    }
    .btn.active {
      background: #0d9488;
      border-color: #14b8a6;
      color: #ffffff;
      box-shadow: 0 0 10px rgba(20,184,166,0.5);
    }
    .btn.active-sample {
      background: #7c3aed;
      border-color: #a855f7;
      color: #ffffff;
      box-shadow: 0 0 10px rgba(168,85,247,0.5);
    }
    .btn-sample {
      color: #d8b4fe;
      border-color: #7e22ce;
    }
    .btn-finish {
      grid-column: span 2;
      background: #14b8a6;
      color: #042f2e;
      border-color: #2dd4bf;
      font-weight: 700;
      padding: 8px;
      margin-top: 2px;
    }
    .btn-finish:hover {
      background: #2dd4bf;
    }
    .btn-undo {
      color: #cbd5e1;
    }
    .banner {
      background: #0284c7;
      color: white;
      padding: 6px 12px;
      font-size: 10px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
  \`;
  shadow.appendChild(style);

  const dock = document.createElement('div');
  dock.className = 'dock';
  dock.innerHTML = \`
    <div class="header" id="dock-header" title="Drag to move panel anywhere">
      <div class="status-badge">
        <span class="rec-dot"></span>
        <span>Recording Flow</span>
      </div>
      <span class="step-counter" id="step-badge">0 steps</span>
    </div>
    <div id="inspector-banner" class="banner" style="display:none;">
      <span id="banner-text">🎯 Click element on page to assert...</span>
      <span id="banner-cancel" style="cursor:pointer;text-decoration:underline;">Cancel</span>
    </div>
    <div class="feed" id="feed-container">
      <div class="empty-feed">Perform actions on the page or assert expectations below...</div>
    </div>
    <div class="tools-grid">
      <button type="button" class="btn" id="btn-assert-visible" title="Assert element becomes visible">
        👁️ Assert Visible
      </button>
      <button type="button" class="btn" id="btn-assert-text" title="Assert element contains text">
        📝 Assert Text
      </button>
      <button type="button" class="btn btn-sample" id="btn-sample-options" title="Sample multiple MCQ options/answers to create parameterized flow and dataset scenarios">
        🎲 Sample Options
      </button>
      <button type="button" class="btn" id="btn-auto-detect-form" style="color:#38bdf8;border-color:#0284c7;" title="Scan page/modal and automatically detect all questions, choices, and input fields at once">
        ⚡ Auto-Detect Form
      </button>
      <button type="button" class="btn" id="btn-assert-hidden" title="Assert loading or modal disappears">
        ⏳ Wait Hidden
      </button>
      <button type="button" class="btn btn-undo" id="btn-undo" title="Remove last recorded step">
        ↩️ Undo Step
      </button>
      <button type="button" class="btn btn-finish" id="btn-finish" title="Complete recording and open Flow Editor">
        🏁 Done & Open Flow Editor
      </button>
    </div>
  \`;
  shadow.appendChild(dock);

  // Inspector State
  let pickingMode = null; // 'visible' | 'text' | 'hidden'
  const feedContainer = shadow.getElementById('feed-container');
  const stepBadge = shadow.getElementById('step-badge');
  const banner = shadow.getElementById('inspector-banner');
  const bannerText = shadow.getElementById('banner-text');
  const bannerCancel = shadow.getElementById('banner-cancel');
  const dockHeader = shadow.getElementById('dock-header');

  // Make dock draggable so it never permanently obscures content
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let initialLeft = 0;
  let initialTop = 0;

  dockHeader.addEventListener('pointerdown', (e) => {
    // Only drag with primary pointer button
    if (e.button !== 0) return;
    
    isDragging = true;
    dockHeader.setPointerCapture(e.pointerId);

    const rect = host.getBoundingClientRect();
    // Convert fixed positioning from bottom/right to explicit top/left upon first drag
    host.style.bottom = 'auto';
    host.style.right = 'auto';
    host.style.left = rect.left + 'px';
    host.style.top = rect.top + 'px';

    initialLeft = rect.left;
    initialTop = rect.top;
    dragStartX = e.clientX;
    dragStartY = e.clientY;

    e.preventDefault();
    e.stopPropagation();
  });

  dockHeader.addEventListener('pointermove', (e) => {
    if (!isDragging) return;

    const deltaX = e.clientX - dragStartX;
    const deltaY = e.clientY - dragStartY;

    const newLeft = Math.max(10, Math.min(window.innerWidth - host.offsetWidth - 10, initialLeft + deltaX));
    const newTop = Math.max(10, Math.min(window.innerHeight - host.offsetHeight - 10, initialTop + deltaY));

    host.style.left = newLeft + 'px';
    host.style.top = newTop + 'px';

    e.preventDefault();
    e.stopPropagation();
  });

  const stopDragging = (e) => {
    if (!isDragging) return;
    isDragging = false;
    try {
      dockHeader.releasePointerCapture(e.pointerId);
    } catch {}
  };

  dockHeader.addEventListener('pointerup', stopDragging);
  dockHeader.addEventListener('pointercancel', stopDragging);

  const btnVisible = shadow.getElementById('btn-assert-visible');
  const btnText = shadow.getElementById('btn-assert-text');
  const btnSampleOptions = shadow.getElementById('btn-sample-options');
  const btnAutoDetectForm = shadow.getElementById('btn-auto-detect-form');
  const btnHidden = shadow.getElementById('btn-assert-hidden');
  const btnUndo = shadow.getElementById('btn-undo');
  const btnFinish = shadow.getElementById('btn-finish');

  // Trigger one-click questionnaire auto-detection across top window and frames
  btnAutoDetectForm.addEventListener('click', () => {
    let detectedCount = 0;
    try {
      if (typeof window.__vestmindDetectAllQuestions === 'function') {
        detectedCount += window.__vestmindDetectAllQuestions();
      }
      for (let i = 0; i < window.frames.length; i++) {
        try {
          if (typeof window.frames[i].__vestmindDetectAllQuestions === 'function') {
            detectedCount += window.frames[i].__vestmindDetectAllQuestions();
          } else {
            window.frames[i].postMessage({ type: 'vestmind-recorder-detect-form' }, '*');
          }
        } catch {}
      }
    } catch (err) {
      console.warn('Auto-detect error:', err);
    }

    banner.style.display = 'flex';
    banner.style.background = '#0284c7';
    bannerText.textContent = 'Auto-detected: ' + detectedCount + ' question(s) & option sets recorded!';
    setTimeout(() => {
      if (!sampleMode && !pickingMode) banner.style.display = 'none';
    }, 3500);
  });

  // Option sampling mode toggle
  let sampleMode = false;
  window.__vestmindSampleMode = false;
  function setSampleMode(active) {
    sampleMode = active;
    window.__vestmindSampleMode = active;
    btnSampleOptions.classList.toggle('active-sample', active);

    try {
      const frames = window.frames;
      for (let i = 0; i < frames.length; i++) {
        try {
          frames[i].postMessage({
            type: 'vestmind-recorder-set-sample-mode',
            sampleMode: active
          }, '*');
        } catch {}
      }
    } catch {}

    if (active) {
      banner.style.display = 'flex';
      banner.style.background = '#6b21a8';
      bannerText.textContent = '🎲 Click options one-by-one to sample choices (Click button again when done)';
    } else {
      banner.style.display = 'none';
      banner.style.background = '#0284c7';
    }
  }

  // Global recorder state machine: 'normal' | 'assert_visible' | 'assert_text' | 'assert_hidden' | 'stopped'
  window.__vestmindRecorderState = 'normal';

  function isDockOrInspectorElement(target, composed) {
    if (!target) return false;
    if (target === host || target === highlightBox || target === tooltip) return true;
    if (host.contains(target)) return true;
    if (composed && Array.isArray(composed)) {
      for (let i = 0; i < composed.length; i++) {
        const node = composed[i];
        if (node === host || (node && node.id === 'vestmind-recorder-dock-host')) return true;
        if (node === highlightBox || node === tooltip) return true;
      }
    }
    return false;
  }

  // Element hover highlight box & floating tooltip
  const highlightBox = document.createElement('div');
  highlightBox.id = 'vestmind-recorder-highlight';
  highlightBox.style.cssText = 'position:fixed;display:none;border:2px solid #0d9488;background:rgba(13,148,136,0.18);pointer-events:none;z-index:2147483646;border-radius:4px;box-shadow:0 0 12px rgba(13,148,136,0.4);transition:all 0.04s ease;';
  
  const tooltip = document.createElement('div');
  tooltip.id = 'vestmind-recorder-tooltip';
  tooltip.style.cssText = 'position:fixed;display:none;background:#0f172a;color:#f8fafc;padding:4px 8px;border-radius:6px;font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;border:1px solid #334155;pointer-events:none;z-index:2147483647;box-shadow:0 4px 6px -1px rgba(0,0,0,0.5);white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis;';
  
  (document.body || document.documentElement).appendChild(highlightBox);
  (document.body || document.documentElement).appendChild(tooltip);

  // Derive meaningful human-readable semantic element name
  function getElementSemanticName(el) {
    if (!el || typeof el.getAttribute !== 'function') return 'Element';
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();
    const title = el.getAttribute('title');
    if (title && title.trim()) return title.trim();
    const alt = el.getAttribute('alt');
    if (alt && alt.trim()) return alt.trim();
    const placeholder = el.getAttribute('placeholder');
    if (placeholder && placeholder.trim()) return placeholder.trim();
    const nameAttr = el.getAttribute('name');
    if (nameAttr && nameAttr.trim()) return nameAttr.trim();

    // Check headings, labels, buttons, or direct readable text
    const text = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
    if (text && text.length <= 60 && !text.includes('{')) {
      return text;
    }

    // Associated label for input/form controls
    if (el.id) {
      try {
        const label = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (label && label.textContent && label.textContent.trim()) {
          return label.textContent.trim().replace(/\\s+/g, ' ').slice(0, 50);
        }
      } catch {}
    }

    // Role or semantic tag fallback
    const role = el.getAttribute('role');
    const tag = el.tagName ? el.tagName.toLowerCase() : 'element';
    if (text) return text.slice(0, 40);
    return role ? (role + ' (' + tag + ')') : (el.id ? ('#' + el.id) : tag);
  }

  // Helper to compute stable, unique selector candidate
  function getElementSelector(el) {
    if (!el || !el.tagName) return '*';
    const tag = el.tagName.toLowerCase();
    if (el.id) return '#' + CSS.escape(el.id);
    if (el.getAttribute('data-testid')) return '[data-testid="' + CSS.escape(el.getAttribute('data-testid')) + '"]';
    if (el.getAttribute('data-example')) return '[data-example="' + CSS.escape(el.getAttribute('data-example')) + '"]';
    if (el.getAttribute('name')) return tag + '[name="' + CSS.escape(el.getAttribute('name')) + '"]';
    if (el.getAttribute('placeholder')) return tag + '[placeholder="' + CSS.escape(el.getAttribute('placeholder')) + '"]';
    if (el.getAttribute('aria-label')) return '[aria-label="' + CSS.escape(el.getAttribute('aria-label')) + '"]';
    if (el.getAttribute('role')) return '[role="' + CSS.escape(el.getAttribute('role')) + '"]';

    // Disambiguate form inputs using parent prompt/label
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const parentLabel = el.closest('label');
      if (parentLabel) {
        const text = (parentLabel.innerText || parentLabel.textContent || '').trim().replace(/\\s+/g, ' ');
        if (text && text.length <= 50) {
          return 'label:has-text("' + text.slice(0, 30).replace(/"/g, '\\\\"') + '") >> ' + tag;
        }
      }
      const promptEl = el.closest('fieldset, .form-group, .field, div:has(> input), div:has(> textarea)') || el.parentElement;
      if (promptEl) {
        const heading = promptEl.querySelector('legend, label, h1, h2, h3, h4, h5, h6, strong, p.question, p.title');
        if (heading && heading !== el) {
          const hText = (heading.innerText || heading.textContent || '').trim().replace(/\\s+/g, ' ');
          if (hText && hText.length <= 60) {
            return promptEl.id
              ? ('#' + CSS.escape(promptEl.id) + ' >> ' + tag)
              : (tag + ':near(:text("' + hText.slice(0, 30).replace(/"/g, '\\\\"') + '"))');
          }
        }
      }
    }
    
    // Check class names (filter out dynamic/utility classes)
    const meaningfulClasses = Array.from(el.classList || []).filter(function(c) {
      return typeof c === 'string' && !c.startsWith('hover:') && !c.startsWith('focus:') && !c.includes('[') && !c.startsWith('is-') && !c.startsWith('active');
    });
    if (meaningfulClasses.length > 0) {
      return tag + '.' + CSS.escape(meaningfulClasses[0]);
    }

    // If tag is generic (p, span, div, h1-h6, b, strong, td, li), scope with text content
    const rawText = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
    const textSnippet = rawText.length > 35 ? rawText.slice(0, 32).trim() : rawText;
    
    // Find closest parent with an ID or landmark
    const parentContainer = el.closest('[id], section, header, nav, footer, article, main, [role="region"], [role="dialog"]');

    if (rawText && textSnippet.length > 0 && !rawText.includes('\\\\')) {
      const cleanSnippet = textSnippet.replace(/"/g, '\\\\"');
      if (parentContainer && parentContainer !== el && parentContainer.id) {
        return '#' + CSS.escape(parentContainer.id) + ' >> text="' + cleanSnippet + '"';
      }
      return tag + ':has-text("' + cleanSnippet + '")';
    }

    if (parentContainer && parentContainer !== el && parentContainer.id) {
      return '#' + CSS.escape(parentContainer.id) + ' >> ' + tag;
    }

    return tag;
  }

  function setPickingMode(mode) {
    // Mode can be: null | 'assert_visible' | 'assert_text' | 'assert_hidden'
    pickingMode = mode;
    window.__vestmindRecorderState = mode || 'normal';
    window.__vestmindPickingMode = Boolean(mode);

    // Broadcast picking mode change to all child frames so iframes can coordinate highlights and clicks
    try {
      const frames = window.frames;
      for (let i = 0; i < frames.length; i++) {
        try {
          frames[i].postMessage({
            type: 'vestmind-recorder-set-mode',
            mode: mode
          }, '*');
        } catch {}
      }
    } catch {}

    btnVisible.classList.toggle('active', mode === 'assert_visible');
    btnText.classList.toggle('active', mode === 'assert_text');
    btnHidden.classList.toggle('active', mode === 'assert_hidden');

    if (mode) {
      banner.style.display = 'flex';
      bannerText.textContent = mode === 'assert_visible'
        ? '🎯 Click element to assert VISIBILITY (Esc to cancel)'
        : mode === 'assert_text'
        ? '🎯 Click element to assert TEXT CONTENT (Esc to cancel)'
        : '🎯 Click element to assert it becomes HIDDEN (Esc to cancel)';
      document.body.style.cursor = 'crosshair';
    } else {
      banner.style.display = 'none';
      highlightBox.style.display = 'none';
      tooltip.style.display = 'none';
      document.body.style.cursor = 'default';
    }
  }

  // Listen for assertions or mode messages from child frames
  window.addEventListener('message', (ev) => {
    try {
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'vestmind-recorder-assertion-captured') {
        const assertion = data.assertion;
        if (!assertion) return;

        // Reset picking mode
        setPickingMode(null);

        // Dispatch assertion to bridge
        if (typeof window.__vestmindAddAssertion === 'function') {
          window.__vestmindAddAssertion(assertion);
        }

        attachAssertionToActiveStep({
          kind: assertion.kind || 'visible',
          title: assertion.kind === 'hidden'
            ? ('Hidden: ' + (assertion.name || assertion.target))
            : assertion.kind === 'text'
            ? ('Text contains "' + (assertion.pattern || '') + '"')
            : ('Visible: ' + (assertion.name || assertion.target))
        });
      } else if (data.type === 'vestmind-recorder-request-cancel-picking') {
        setPickingMode(null);
      } else if (data.type === 'vestmind-recorder-set-sample-mode') {
        setSampleMode(Boolean(data.sampleMode));
      }
    } catch {}
  }, false);

  // Escape key cancels assertion picking mode
  window.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && pickingMode) {
      e.preventDefault();
      e.stopPropagation();
      setPickingMode(null);
    }
  }, true);
  btnVisible.addEventListener('click', () => { if (sampleMode) setSampleMode(false); setPickingMode(pickingMode === 'assert_visible' ? null : 'assert_visible'); });
  btnText.addEventListener('click', () => { if (sampleMode) setSampleMode(false); setPickingMode(pickingMode === 'assert_text' ? null : 'assert_text'); });
  btnHidden.addEventListener('click', () => { if (sampleMode) setSampleMode(false); setPickingMode(pickingMode === 'assert_hidden' ? null : 'assert_hidden'); });
  btnSampleOptions.addEventListener('click', () => { if (pickingMode) setPickingMode(null); setSampleMode(!sampleMode); });
  bannerCancel.addEventListener('click', () => { if (pickingMode) setPickingMode(null); if (sampleMode) setSampleMode(false); });

  // Global Mouse Move Highlight & Tooltip in Inspector Mode
  window.addEventListener('mousemove', (e) => {
    if (!pickingMode) return;
    const target = e.target;
    if (isDockOrInspectorElement(target, e.composedPath ? e.composedPath() : null)) return;
    
    const rect = target.getBoundingClientRect();
    highlightBox.style.display = 'block';
    highlightBox.style.top = Math.max(0, rect.top) + 'px';
    highlightBox.style.left = Math.max(0, rect.left) + 'px';
    highlightBox.style.width = rect.width + 'px';
    highlightBox.style.height = rect.height + 'px';

    const selector = getElementSelector(target);
    const semanticName = getElementSemanticName(target);
    tooltip.style.display = 'block';
    tooltip.textContent = semanticName ? (selector + ' ("' + semanticName.slice(0, 30) + '")') : selector;
    
    // Position tooltip just above element or below if near top
    const tooltipTop = rect.top > 30 ? rect.top - 26 : rect.bottom + 6;
    tooltip.style.top = Math.max(5, tooltipTop) + 'px';
    tooltip.style.left = Math.max(5, Math.min(window.innerWidth - 320, rect.left)) + 'px';
  }, true);

  // Global Pointer/Mouse/Click Suppression & Handling in Inspector Mode
  function suppressInspectorPointerEvents(e) {
    if (!pickingMode) return;
    const target = e.target;
    if (isDockOrInspectorElement(target, e.composedPath ? e.composedPath() : null)) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
  }

  window.addEventListener('pointerdown', suppressInspectorPointerEvents, true);
  window.addEventListener('mousedown', suppressInspectorPointerEvents, true);
  window.addEventListener('mouseup', suppressInspectorPointerEvents, true);

  // Global Click in Inspector Mode to Capture Assertion
  window.addEventListener('click', (e) => {
    if (!pickingMode) return;
    const target = e.target;
    const composed = e.composedPath ? e.composedPath() : null;
    if (isDockOrInspectorElement(target, composed)) return;

    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }

    const mode = pickingMode;
    setPickingMode(null);

    const selector = getElementSelector(target);
    const semanticName = getElementSemanticName(target);
    const textContent = (target.innerText || target.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80);

    // Detect if inside an iframe
    let frameId = undefined;
    try {
      if (window.frameElement && window.frameElement.id) {
        frameId = window.frameElement.id;
      }
    } catch {}

    // Dispatch assertion to bridge
    if (typeof window.__vestmindAddAssertion === 'function') {
      window.__vestmindAddAssertion({
        kind: mode === 'assert_hidden' ? 'hidden' : mode === 'assert_text' ? 'text' : 'visible',
        target: selector,
        pattern: mode === 'assert_text' ? textContent : undefined,
        name: semanticName,
        frame: frameId
      });
    }

    attachAssertionToActiveStep({
      kind: mode === 'assert_hidden' ? 'hidden' : mode === 'assert_text' ? 'text' : 'visible',
      title: mode === 'assert_hidden' ? ('Hidden: ' + semanticName) : mode === 'assert_text' ? ('Text contains "' + textContent + '"') : ('Visible: ' + semanticName)
    });
  }, true);

  // Undo button
  btnUndo.addEventListener('click', () => {
    if (typeof window.__vestmindUndoStep === 'function') {
      window.__vestmindUndoStep();
    }
  });

  // Finish button
  btnFinish.addEventListener('click', () => {
    if (typeof window.__vestmindFinishRecording === 'function') {
      window.__vestmindFinishRecording();
    }
  });

  let currentStepEl = null;

  function attachAssertionToActiveStep(assertion) {
    const empty = feedContainer.querySelector('.empty-feed');
    if (empty) empty.remove();

    if (!currentStepEl) {
      // Create a checks-only virtual step container if assertion was picked before any click
      window.__vestmindHud.addStep('Pre-interaction check', 'check');
    }

    let assertionsContainer = currentStepEl.querySelector('.feed-assertions');
    if (!assertionsContainer) {
      assertionsContainer = document.createElement('div');
      assertionsContainer.className = 'feed-assertions';
      currentStepEl.appendChild(assertionsContainer);
    }

    const item = document.createElement('div');
    item.className = 'feed-assertion-item';
    item.innerHTML = '<span>✔</span> <span>' + assertion.title + '</span>';
    assertionsContainer.appendChild(item);
    feedContainer.scrollTop = feedContainer.scrollHeight;
  }

  // Public bridge hook for discovery script to push interactions
  window.__vestmindHud = {
    addStep: function(name, kind) {
      const empty = feedContainer.querySelector('.empty-feed');
      if (empty) empty.remove();

      const stepEl = document.createElement('div');
      stepEl.className = 'feed-step';
      stepEl.innerHTML = 
        '<div class="feed-step-header">' +
          '<span class="feed-step-name">' + name + '</span>' +
          '<span class="feed-step-kind">' + (kind ? kind.toUpperCase() : 'ACTION') + '</span>' +
        '</div>';
      feedContainer.appendChild(stepEl);
      currentStepEl = stepEl;
      feedContainer.scrollTop = feedContainer.scrollHeight;

      const current = feedContainer.querySelectorAll('.feed-step').length;
      stepBadge.textContent = current + ' ' + (current === 1 ? 'step' : 'steps');
    },
    removeLastStep: function() {
      const steps = feedContainer.querySelectorAll('.feed-step');
      if (steps.length > 0) {
        steps[steps.length - 1].remove();
      }
      const remainingSteps = feedContainer.querySelectorAll('.feed-step');
      currentStepEl = remainingSteps.length > 0 ? remainingSteps[remainingSteps.length - 1] : null;
      const count = remainingSteps.length;
      stepBadge.textContent = count + ' ' + (count === 1 ? 'step' : 'steps');
      if (count === 0) {
        feedContainer.innerHTML = '<div class="empty-feed">Perform actions on the page or assert expectations below...</div>';
      }
    },
    removeLastAssertion: function() {
      if (currentStepEl) {
        const assertions = currentStepEl.querySelectorAll('.feed-assertion-item');
        if (assertions.length > 0) {
          assertions[assertions.length - 1].remove();
        }
      }
    }
  };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHud);
  } else {
    initHud();
  }
})();
`;

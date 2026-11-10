/**
 * @file src/discover/discovery.ts
 * Recursive DOM, Iframe & Temporal Discovery Engine.
 *
 * Capabilities:
 * 1. Initial, settled, and continuous dynamic monitoring (MutationObserver).
 * 2. Dynamic UI classification (modals, dialogs, popups, dropdowns, tooltips, toasts, etc.).
 * 3. Modal discovery with headings, buttons, form controls, checklist items, bounding box, timing.
 * 4. Background DOM preservation: separates foreground overlay elements from background elements.
 * 5. Multi-depth recursive iframe discovery.
 * 6. Multi-metric candidate selectors with strict uniqueness and container scoping.
 * 7. Dual report outputs: JSON and executive Markdown with mutation timeline and visibility transitions.
 *
 * Strictly read-only: no clicks, form submits, uploads, dismissals, or state modifications.
 */

import type { Page, Frame } from '@playwright/test';

export type DynamicUIClassification =
  | 'modal'
  | 'dialog'
  | 'popup'
  | 'dropdown'
  | 'tooltip'
  | 'toast'
  | 'banner'
  | 'accordion'
  | 'dynamic-form'
  | 'loading-overlay'
  | 'floating-panel'
  | 'standard';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CandidateSelector {
  strategy:
    | 'data-testid'
    | 'role-name'
    | 'label'
    | 'stable-id'
    | 'text'
    | 'container-scoped'
    | 'css-fallback';
  selector: string;
  scopedSelector?: string;
  matchCount: number;
  visibleMatchCount: number;
  hiddenMatchCount: number;
  matchesTarget: boolean;
  isTargetVisible: boolean;
  isUnique: boolean;
  isUniqueVisible: boolean;
  isUniqueInContainer: boolean;
  containerSelector?: string;
  verified: false;
  approved: false;
}

export interface FileInputDetails {
  accept: string | null;
  multiple: boolean;
  associatedLabel: string | null;
  associatedUploadSection: string | null;
  isVisible: boolean;
}

export interface SemanticContainerInfo {
  tag: string;
  role: string | null;
  id: string | null;
  selector: string;
  label: string | null;
}

export interface DiscoveredElement {
  id: string;
  frameId: string;
  tag: string;
  role: string | null;
  accessibleName: string | null;
  label: string | null;
  placeholder: string | null;
  elementId: string | null;
  name: string | null;
  type: string | null;
  dataTestId: string | null;
  disabled: boolean;
  required: boolean;
  href: string | null;
  insideForm: boolean;
  isVisible: boolean;
  container?: SemanticContainerInfo;
  fileDetails?: FileInputDetails;
  candidateSelectors: CandidateSelector[];

  // Dynamic & Temporal Extensions
  isDynamic?: boolean;
  isForegroundOverlay?: boolean;
  overlayContext?: {
    modalId: string;
    classification: DynamicUIClassification;
  };
  firstAppearedMs?: number;
  durationVisibleMs?: number | null;
}

export interface DiscoveredModal {
  modalId: string;
  frameId: string;
  classification: DynamicUIClassification;
  accessibleName: string | null;
  heading: string | null;
  description: string | null;
  isVisible: boolean;
  boundingBox: BoundingBox;
  candidateSelectors: CandidateSelector[];
  buttons: DiscoveredElement[];
  links: DiscoveredElement[];
  formControls: DiscoveredElement[];
  checklistItems: DiscoveredElement[];
  firstAppearedMs: number;
  durationVisibleMs: number | null;
}

export interface MutationEventRecord {
  timestampMs: number;
  frameId: string;
  type:
    | 'node_added'
    | 'node_removed'
    | 'became_visible'
    | 'became_hidden'
    | 'class_changed'
    | 'style_changed'
    | 'aria_changed'
    | 'dialog_state_changed';
  tag: string;
  targetId: string | null;
  targetSelector: string;
  classification: DynamicUIClassification;
  summary: string;
}

export interface VisibilityTransitionRecord {
  elementId: string;
  frameId: string;
  targetSelector: string;
  fromVisible: boolean;
  toVisible: boolean;
  transitionAtMs: number;
  durationVisibleMs?: number;
}

export interface DiscoveryTimelineEntry {
  timestampMs: number;
  phase:
    | 'initial_scan'
    | 'settled_scan'
    | 'mutation_observed'
    | 'modal_detected'
    | 'monitoring_complete';
  description: string;
  elementCount: number;
  modalCount: number;
}

export interface DiscoveredFrame {
  frameId: string;
  selector: string;
  name: string;
  url: string;
  accessible: boolean;
  status: 'scanned' | 'inaccessible' | 'timed_out' | 'empty';
  elementCount: number;
  headingsCount: number;
  formsCount: number;
  fileInputsCount: number;
  elements: DiscoveredElement[];
  modals?: DiscoveredModal[];
  nestedFrames?: DiscoveredFrame[];
  error?: string;
}

export interface DiscoveryReport {
  pageId: string;
  url: string;
  discoveredAt: string;
  totalElements: number;
  mainDocumentElements: number;
  iframeElements: number;
  elements: DiscoveredElement[];
  frames: DiscoveredFrame[];

  // Dynamic & Temporal Discoveries
  dynamicElements: DiscoveredElement[];
  modalElements: DiscoveredModal[];
  mutationEvents: MutationEventRecord[];
  visibilityTransitions: VisibilityTransitionRecord[];
  discoveryTimeline: DiscoveryTimelineEntry[];

  summary: {
    totalInteractive: number;
    totalVisible: number;
    totalHidden: number;
    totalFileInputs: number;
    totalForms: number;
    uniqueSelectorsCount: number;
    ambiguousSelectorsCount: number;
    totalModals: number;
    totalDynamicElements: number;
    monitoringDurationMs: number;
  };
}

export interface DiscoveryOptions {
  pageId?: string;
  settleMs?: number;
  readinessSelector?: string;
  allowProd?: boolean;
  maxIframeDepth?: number;
  secondPass?: boolean;

  // Temporal & Mutation Monitoring
  monitoringTimeoutMs?: number; // default: 15000 (15s)
  enableMutationObserver?: boolean; // default: true
}

/**
 * Checks whether target URL is production and ensures ALLOW_PRODUCTION_TESTS is set.
 */
export function assertProductionGuard(url: string, allowProdFlag?: boolean): void {
  const isProd = /vestmind\.in/i.test(url);
  const allowProd =
    allowProdFlag ||
    process.env.ALLOW_PRODUCTION_TESTS === 'true' ||
    process.env.ALLOW_PRODUCTION_TESTS === '1';

  if (isProd && !allowProd) {
    throw new Error(
      `[Production Guard] Target URL "${url}" is a production domain.\n` +
        `Execution blocked to protect production. Pass --allow-prod or set ALLOW_PRODUCTION_TESTS=true to proceed.`
    );
  }
}

/**
 * Validates whether an ID string is stable (not autogenerated).
 */
export function isStableId(id: string | null): boolean {
  if (!id || id.trim().length === 0) return false;
  if (/^[0-9]+$/.test(id)) return false;
  if (/:[a-z0-9_-]+:/i.test(id)) return false;
  if (/^[a-f0-9]{8,}/i.test(id)) return false;
  if (/^(ember|svelte|ng|react)-/i.test(id)) return false;
  return true;
}

/**
 * In-browser evaluation function that extracts elements, modals, containers, and candidate selectors.
 */
async function scanDocumentContext(
  contextTarget: Page | Frame,
  frameId: string
): Promise<{
  elements: Omit<DiscoveredElement, 'frameId'>[];
  modals: DiscoveredModal[];
  headingsCount: number;
  formsCount: number;
  fileInputsCount: number;
  childIframes: Array<{
    id: string;
    name: string;
    src: string | null;
    selector: string;
  }>;
}> {
  return await contextTarget.evaluate((fId) => {
    // Provide __name fallback for tsx/esbuild transpilation
    // @ts-ignore
    (window as any).__name = (window as any).__name || ((fn: any) => fn);

    function isElementVisible(el: HTMLElement): boolean {
      if (el.tagName.toLowerCase() === 'body') return true;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }

    function cssEscapeString(val: string): string {
      return val.replace(/["\\]/g, '\\$&');
    }

    function isStableIdInternal(id: string | null): boolean {
      if (!id || id.trim().length === 0) return false;
      if (/^[0-9]+$/.test(id)) return false;
      if (/:[a-z0-9_-]+:/i.test(id)) return false;
      if (/^[a-f0-9]{8,}/i.test(id)) return false;
      if (/^(ember|svelte|ng|react)-/i.test(id)) return false;
      return true;
    }

    function getAccessibleName(el: HTMLElement): string | null {
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

      const ariaLabelledBy = el.getAttribute('aria-labelledby');
      if (ariaLabelledBy) {
        const refEl = document.getElementById(ariaLabelledBy.trim());
        if (refEl && refEl.innerText) return refEl.innerText.trim();
      }

      const titleAttr = el.getAttribute('title');
      if (titleAttr && titleAttr.trim()) return titleAttr.trim();

      if (el.tagName.toLowerCase() === 'input') {
        const input = el as HTMLInputElement;
        const type = (input.type || 'text').toLowerCase();
        if (type === 'submit' || type === 'button') {
          return input.value ? input.value.trim() : null;
        }
      }

      const text = (el.innerText || el.textContent || '').split('\n')[0].trim();
      return text.length > 0 && text.length <= 70 ? text : null;
    }

    function getAssociatedLabel(el: HTMLElement): string | null {
      if (el.id) {
        const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (label && (label as HTMLElement).innerText) {
          return (label as HTMLElement).innerText.trim();
        }
      }
      const parentLabel = el.closest('label');
      if (parentLabel && parentLabel.innerText) {
        return parentLabel.innerText.trim();
      }
      return null;
    }

    function classifyDynamicElement(el: HTMLElement): DynamicUIClassification {
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role');
      const ariaModal = el.getAttribute('aria-modal') === 'true';
      const hasPopover = el.hasAttribute('popover');

      if (tag === 'dialog') return 'dialog';
      if (role === 'dialog' || role === 'alertdialog') {
        return ariaModal ? 'modal' : 'dialog';
      }
      if (ariaModal) return 'modal';
      if (role === 'tooltip') return 'tooltip';
      if (role === 'status' || role === 'alert') return 'toast';
      if (role === 'banner') return 'banner';
      if (hasPopover || role === 'menu') return 'popup';
      if (role === 'listbox' || role === 'combobox') return 'dropdown';

      const style = window.getComputedStyle(el);
      const isFixedOrAbsolute = style.position === 'fixed' || style.position === 'absolute';
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
      const vh = window.innerHeight || document.documentElement.clientHeight || 720;

      // Loading overlay: full or large overlay with spinner/progress or aria-busy
      if (
        isFixedOrAbsolute &&
        rect.width >= vw * 0.7 &&
        rect.height >= vh * 0.7 &&
        (el.getAttribute('aria-busy') === 'true' || el.querySelector('[role="progressbar"], .spinner, svg'))
      ) {
        return 'loading-overlay';
      }

      // Custom modal container:
      // Fixed or absolute, high z-index, covers >=25% of viewport, has heading and buttons/inputs
      const zIndex = parseInt(style.zIndex, 10);
      const hasHeading = el.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"], strong') !== null;
      const hasActions = el.querySelector('button, [role="button"], a[href], input') !== null;
      const isCardOrOverlay =
        (rect.width >= vw * 0.25 && rect.height >= vh * 0.2) ||
        (rect.width >= vw * 0.7 && rect.height >= vh * 0.7);

      if (
        isFixedOrAbsolute &&
        (zIndex >= 10 || isNaN(zIndex) || style.zIndex === 'auto') &&
        isCardOrOverlay &&
        hasHeading &&
        hasActions
      ) {
        return 'modal';
      }

      // Floating panel / drawer
      if ((style.position === 'fixed' || style.position === 'sticky') && (rect.width >= 180 || rect.height >= 180)) {
        return 'floating-panel';
      }

      // Accordion
      if (el.querySelector('button[aria-expanded], [role="button"][aria-expanded]')) {
        return 'accordion';
      }

      // Dynamic form
      if (tag === 'form' || el.querySelector('form')) {
        return 'dynamic-form';
      }

      return 'standard';
    }

    function getClosestContainer(el: HTMLElement): SemanticContainerInfo | undefined {
      const containerEl = el.closest<HTMLElement>(
        'nav#primary-navigation, aside#vm-sidebar, header, nav, form, section, article, [role="region"], [role="navigation"], [role="tabpanel"], div#workspace-container, footer'
      );
      if (!containerEl || containerEl === el || containerEl === document.body) {
        return undefined;
      }

      const tag = containerEl.tagName.toLowerCase();
      const id = containerEl.id ? containerEl.id : null;
      const role = containerEl.getAttribute('role');
      const ariaLabel = containerEl.getAttribute('aria-label');

      let selector = tag;
      if (id && isStableIdInternal(id)) {
        selector = `${tag}#${CSS.escape(id)}`;
      } else if (ariaLabel) {
        selector = `${tag}[aria-label="${cssEscapeString(ariaLabel)}"]`;
      } else if (containerEl.classList.length > 0) {
        const cls = Array.from(containerEl.classList).find((c) => !/^(svelte|css|ng|react)-/i.test(c));
        if (cls) selector = `${tag}.${CSS.escape(cls)}`;
      }

      return {
        tag,
        role,
        id,
        selector,
        label: ariaLabel || containerEl.getAttribute('title') || null,
      };
    }

    function querySelectorAllSafe(root: ParentNode, sel: string): HTMLElement[] {
      try {
        if (sel.includes(' >> ')) {
          const parts = sel.split(' >> ');
          let currentNodes: HTMLElement[] = [root as HTMLElement];
          for (const part of parts) {
            const nextNodes: HTMLElement[] = [];
            for (const node of currentNodes) {
              nextNodes.push(...querySelectorAllSafe(node, part));
            }
            currentNodes = nextNodes;
          }
          return currentNodes;
        }

        const textMatch = sel.match(/^(.*?):has-text\("((?:[^"\\]|\\.)*)"\)$/);
        if (textMatch) {
          const prefix = textMatch[1].trim() || '*';
          const textTarget = textMatch[2].replace(/\\"/g, '"');
          const nodes = Array.from(root.querySelectorAll<HTMLElement>(prefix));
          return nodes.filter((n) => {
            const txt = (n.innerText || n.textContent || '').trim();
            return txt === textTarget;
          });
        }

        return Array.from(root.querySelectorAll<HTMLElement>(sel));
      } catch {
        return [];
      }
    }

    function testSelector(
      targetEl: HTMLElement,
      strategy: CandidateSelector['strategy'],
      sel: string,
      containerSelector?: string,
      textMatch?: string | null
    ): CandidateSelector | null {
      try {
        let matches: HTMLElement[] = [];

        if (strategy === 'text' && textMatch) {
          const tag = targetEl.tagName.toLowerCase();
          const allWithTag = Array.from(document.querySelectorAll<HTMLElement>(tag));
          matches = allWithTag.filter((c) => {
            const txt = (c.innerText || c.textContent || '').trim();
            return txt === textMatch;
          });
        } else if (strategy === 'role-name' && textMatch) {
          const targetTag = targetEl.tagName.toLowerCase();
          const targetRole =
            targetEl.getAttribute('role') ||
            (targetTag === 'button' ? 'button' : targetTag === 'a' ? 'link' : null);
          const candidates = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((c) => {
            const cTag = c.tagName.toLowerCase();
            const cRole =
              c.getAttribute('role') || (cTag === 'button' ? 'button' : cTag === 'a' ? 'link' : null);
            return cRole === targetRole && getAccessibleName(c) === textMatch;
          });
          matches = candidates;
        } else {
          matches = querySelectorAllSafe(document, sel);
        }

        const matchCount = matches.length;
        const visibleMatches = matches.filter((m) => isElementVisible(m));
        const visibleMatchCount = visibleMatches.length;
        const hiddenMatchCount = matchCount - visibleMatchCount;

        const matchesTarget = matches.includes(targetEl);
        const isTargetVisible = isElementVisible(targetEl);

        const isUnique = matchCount === 1 && matchesTarget;
        const isUniqueVisible = visibleMatchCount === 1 && matchesTarget && isTargetVisible;

        let isUniqueInContainer = false;
        if (strategy === 'container-scoped') {
          isUniqueInContainer = isUnique;
        } else if (containerSelector) {
          try {
            const container = targetEl.closest<HTMLElement>(containerSelector);
            if (container) {
              let inContainer: HTMLElement[] = [];
              if (strategy === 'role-name' && textMatch) {
                const targetTag = targetEl.tagName.toLowerCase();
                const targetRole =
                  targetEl.getAttribute('role') ||
                  (targetTag === 'button' ? 'button' : targetTag === 'a' ? 'link' : null);
                inContainer = Array.from(container.querySelectorAll<HTMLElement>('*')).filter((c) => {
                  const cTag = c.tagName.toLowerCase();
                  const cRole =
                    c.getAttribute('role') || (cTag === 'button' ? 'button' : cTag === 'a' ? 'link' : null);
                  return cRole === targetRole && getAccessibleName(c) === textMatch;
                });
              } else {
                inContainer = querySelectorAllSafe(container, sel);
              }
              isUniqueInContainer = inContainer.length === 1 && inContainer.includes(targetEl);
            }
          } catch {
            isUniqueInContainer = false;
          }
        }

        return {
          strategy,
          selector: sel,
          matchCount,
          visibleMatchCount,
          hiddenMatchCount,
          matchesTarget,
          isTargetVisible,
          isUnique,
          isUniqueVisible,
          isUniqueInContainer,
          containerSelector,
          verified: false as const,
          approved: false as const,
        };
      } catch {
        return null;
      }
    }

    // 1. Collect Child Iframes
    const iframeElements = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'));
    const childIframes = iframeElements.map((iframe) => {
      const id = iframe.id || '';
      const name = iframe.name || '';
      const src = iframe.getAttribute('src');
      let selector = 'iframe';
      if (id && isStableIdInternal(id)) {
        selector = `iframe#${CSS.escape(id)}`;
      } else if (name) {
        selector = `iframe[name="${cssEscapeString(name)}"]`;
      } else if (src) {
        selector = `iframe[src*="${cssEscapeString(src.split('?')[0])}"]`;
      }
      return { id, name, src, selector };
    });

    // 2. Discover Modal & Overlay Containers
    const modalQuery = [
      'dialog',
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[aria-modal="true"]',
      '[popover]',
      'div[class*="modal"]',
      'div[class*="dialog"]',
      'div[class*="overlay"]',
      'div[class*="popup"]',
      'div[class*="panel"]',
    ].join(', ');

    const candidateModalNodes = Array.from(document.querySelectorAll<HTMLElement>(modalQuery));
    const modalContainers: Array<{
      element: HTMLElement;
      modalId: string;
      classification: DynamicUIClassification;
    }> = [];
    const seenModalEls = new Set<HTMLElement>();

    for (const mEl of candidateModalNodes) {
      const cls = classifyDynamicElement(mEl);
      if (
        (cls === 'modal' || cls === 'dialog' || cls === 'popup' || cls === 'floating-panel' || cls === 'toast') &&
        !seenModalEls.has(mEl)
      ) {
        seenModalEls.add(mEl);
        const modalId = mEl.id && isStableIdInternal(mEl.id)
          ? mEl.id
          : `${fId}-${cls}-${modalContainers.length + 1}`;
        modalContainers.push({ element: mEl, modalId, classification: cls });
      }
    }

    // 3. Query target interactive and upload elements
    const interactiveQuery = [
      'button',
      'a[href]',
      'input',
      'select',
      'textarea',
      '[role="button"]',
      '[role="link"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="switch"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="combobox"]',
      '[role="searchbox"]',
      '[role="textbox"]',
      '[role="option"]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');

    const candidateNodes = Array.from(document.querySelectorAll<HTMLElement>(interactiveQuery));

    const elementsToProcess = candidateNodes.filter((el) => {
      const isFileInput = el.tagName.toLowerCase() === 'input' && (el as HTMLInputElement).type === 'file';
      if (isFileInput) return true;
      return isElementVisible(el);
    });

    const elements = elementsToProcess.map((el, idx) => {
      const tag = el.tagName.toLowerCase();
      const role =
        el.getAttribute('role') ||
        (tag === 'button' ? 'button' : tag === 'a' && el.hasAttribute('href') ? 'link' : null);
      const accName = getAccessibleName(el);
      const labelText = getAssociatedLabel(el);
      const placeholder = (el as HTMLInputElement).placeholder?.trim() || null;
      const elementId = el.id ? el.id.trim() : null;
      const nameAttr = el.getAttribute('name');
      const rawType = el.getAttribute('type');
      const type = tag === 'input' ? (rawType || 'text').toLowerCase() : rawType;
      const dataTestId =
        el.getAttribute('data-testid') ||
        el.getAttribute('data-test-id') ||
        el.getAttribute('data-cy');
      const disabled =
        (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';
      const required = (el as HTMLInputElement).required === true;
      const href = el.getAttribute('href');
      const insideForm = el.closest('form') !== null;
      const isVisible = isElementVisible(el);
      const container = getClosestContainer(el);

      // Foreground Overlay detection
      let isForegroundOverlay = false;
      let overlayContext: { modalId: string; classification: DynamicUIClassification } | undefined = undefined;

      for (const mc of modalContainers) {
        if (mc.element.contains(el)) {
          isForegroundOverlay = true;
          overlayContext = {
            modalId: mc.modalId,
            classification: mc.classification,
          };
          break;
        }
      }

      // File input specific metadata
      let fileDetails: FileInputDetails | undefined = undefined;
      if (tag === 'input' && type === 'file') {
        const fileInput = el as HTMLInputElement;
        const uploadSection = el.closest('section, div[class*="upload"], div[class*="statement"], form');
        const uploadHeading = uploadSection?.querySelector('h1, h2, h3, h4, strong');
        fileDetails = {
          accept: fileInput.getAttribute('accept'),
          multiple: fileInput.multiple === true,
          associatedLabel: labelText,
          associatedUploadSection: uploadHeading ? (uploadHeading as HTMLElement).innerText.trim() : null,
          isVisible,
        };
      }

      // Password / secret redaction check
      const isSensitiveField =
        type === 'password' ||
        /password|secret|token|otp|cvv|pin/i.test(nameAttr || '') ||
        /password|secret|token|otp|cvv|pin/i.test(elementId || '') ||
        /password|secret|token|otp|cvv|pin/i.test(placeholder || '');

      const candidates: CandidateSelector[] = [];
      const seen = new Set<string>();

      function addCandidate(
        strategy: CandidateSelector['strategy'],
        sel: string,
        textMatch?: string | null
      ) {
        if (!sel || seen.has(sel)) return;
        seen.add(sel);
        const res = testSelector(el, strategy, sel, container?.selector, textMatch);
        if (res) {
          candidates.push(res);
        }
      }

      // 1. data-testid
      if (dataTestId) {
        addCandidate('data-testid', `[data-testid="${cssEscapeString(dataTestId)}"]`);
      }

      // 2. role + accessibleName
      if (role && accName) {
        addCandidate('role-name', `role=${role}[name="${cssEscapeString(accName)}"]`, accName);
      }

      // 3. label
      if (labelText && elementId) {
        addCandidate('label', `#${CSS.escape(elementId)}`);
      } else if (accName && el.getAttribute('aria-label')) {
        addCandidate('label', `[aria-label="${cssEscapeString(accName)}"]`);
      }

      // 4. stable id
      if (isStableIdInternal(elementId)) {
        addCandidate('stable-id', `#${CSS.escape(elementId!)}`);
      }

      // 5. text
      if (accName && !isSensitiveField && (tag === 'button' || tag === 'a' || role === 'button')) {
        addCandidate('text', `${tag}:has-text("${cssEscapeString(accName)}")`, accName);
      }

      // 6. Container-scoped selector
      if (container && (elementId || accName || nameAttr || href || el.classList.length > 0)) {
        let innerTarget = '';
        if (elementId && isStableIdInternal(elementId)) {
          innerTarget = `#${CSS.escape(elementId)}`;
        } else if (accName) {
          innerTarget = `${tag}:has-text("${cssEscapeString(accName)}")`;
        } else if (nameAttr) {
          innerTarget = `${tag}[name="${cssEscapeString(nameAttr)}"]`;
        } else if (href) {
          innerTarget = `${tag}[href="${cssEscapeString(href)}"]`;
        } else if (el.classList.length > 0) {
          const cls = Array.from(el.classList).find((c) => !/^(svelte|css|ng|react)-/i.test(c));
          if (cls) innerTarget = `${tag}.${CSS.escape(cls)}`;
        }
        if (innerTarget) {
          addCandidate('container-scoped', `${container.selector} >> ${innerTarget}`, accName);
        }
      }

      // 7. CSS Fallback
      if (type === 'file') {
        addCandidate('css-fallback', 'input[type="file"]');
      }
      if (nameAttr) {
        addCandidate('css-fallback', `${tag}[name="${cssEscapeString(nameAttr)}"]`);
      }
      if (href) {
        addCandidate('css-fallback', `a[href="${cssEscapeString(href)}"]`);
      }
      if (el.classList.length > 0) {
        const cls = Array.from(el.classList).find((c) => !/^(svelte|css|ng|react)-/i.test(c));
        if (cls) addCandidate('css-fallback', `${tag}.${CSS.escape(cls)}`);
      }

      return {
        id: `elem-${idx + 1}`,
        tag,
        role,
        accessibleName: accName,
        label: labelText,
        placeholder,
        elementId,
        name: nameAttr,
        type,
        dataTestId,
        disabled,
        required,
        href,
        insideForm,
        isVisible,
        container,
        fileDetails,
        isForegroundOverlay,
        overlayContext,
        candidateSelectors: candidates,
      };
    });

    // 4. Construct DiscoveredModal objects
    const modals: DiscoveredModal[] = modalContainers.map((mc) => {
      const modalEl = mc.element;
      const headingEl = modalEl.querySelector<HTMLElement>('h1, h2, h3, h4, h5, h6, [role="heading"], strong');
      const heading = headingEl ? (headingEl.innerText || headingEl.textContent || '').trim() : null;

      const descEl = modalEl.querySelector<HTMLElement>('p, [class*="description"], [class*="body"], [class*="content"]');
      const description = descEl ? (descEl.innerText || descEl.textContent || '').trim() : null;

      const ariaLabel = modalEl.getAttribute('aria-label');
      const ariaLabelledBy = modalEl.getAttribute('aria-labelledby');
      let accessibleName = ariaLabel ? ariaLabel.trim() : null;
      if (!accessibleName && ariaLabelledBy) {
        const ref = document.getElementById(ariaLabelledBy.trim());
        if (ref) accessibleName = (ref.innerText || ref.textContent || '').trim();
      }
      if (!accessibleName) accessibleName = heading;

      const rect = modalEl.getBoundingClientRect();
      const boundingBox: BoundingBox = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };

      const isVisible = isElementVisible(modalEl);

      // Generate modal container selectors
      const modalCandidates: CandidateSelector[] = [];
      const mId = modalEl.id;
      if (isStableIdInternal(mId)) {
        const res = testSelector(modalEl, 'stable-id', `#${CSS.escape(mId)}`);
        if (res) modalCandidates.push(res);
      }
      const role = modalEl.getAttribute('role') || (modalEl.tagName.toLowerCase() === 'dialog' ? 'dialog' : null);
      if (role && accessibleName) {
        const res = testSelector(modalEl, 'role-name', `role=${role}[name="${cssEscapeString(accessibleName)}"]`, undefined, accessibleName);
        if (res) modalCandidates.push(res);
      }
      if (modalEl.hasAttribute('aria-modal')) {
        const res = testSelector(modalEl, 'css-fallback', `${modalEl.tagName.toLowerCase()}[aria-modal="true"]`);
        if (res) modalCandidates.push(res);
      }
      if (modalCandidates.length === 0) {
        const res = testSelector(modalEl, 'css-fallback', modalEl.tagName.toLowerCase());
        if (res) modalCandidates.push(res);
      }

      // Group elements inside this modal
      const modalElements = elements.filter((e) => e.overlayContext?.modalId === mc.modalId).map((e) => ({ ...e, frameId: fId }));

      const buttons = modalElements.filter((e) => e.tag === 'button' || e.role === 'button');
      const links = modalElements.filter((e) => e.tag === 'a' || e.role === 'link');
      const formControls = modalElements.filter(
        (e) =>
          (e.tag === 'input' && e.type !== 'checkbox' && e.type !== 'radio') ||
          e.tag === 'select' ||
          e.tag === 'textarea'
      );
      const checklistItems = modalElements.filter(
        (e) => e.type === 'checkbox' || e.type === 'radio' || e.role === 'checkbox' || e.role === 'radio'
      );

      return {
        modalId: mc.modalId,
        frameId: fId,
        classification: mc.classification,
        accessibleName,
        heading,
        description,
        isVisible,
        boundingBox,
        candidateSelectors: modalCandidates,
        buttons,
        links,
        formControls,
        checklistItems,
        firstAppearedMs: 0,
        durationVisibleMs: null,
      };
    });

    const headingsCount = document.querySelectorAll('h1, h2, h3, h4, h5, h6').length;
    const formsCount = document.querySelectorAll('form').length;
    const fileInputsCount = document.querySelectorAll('input[type="file"]').length;

    return {
      elements,
      modals,
      headingsCount,
      formsCount,
      fileInputsCount,
      childIframes,
    };
  }, frameId);
}

/**
 * Recursively scans a Playwright Page or Frame and its nested iframes.
 */
async function scanFrameRecursive(
  frame: Page | Frame,
  frameId: string,
  selector: string,
  depth: number,
  maxDepth: number
): Promise<DiscoveredFrame> {
  const isPage = 'mainFrame' in frame;
  const frameUrl = frame.url();
  const frameName = isPage ? 'main' : (frame as Frame).name() || frameId;

  try {
    if (!isPage) {
      try {
        await (frame as Frame).waitForLoadState('domcontentloaded', { timeout: 8000 });
      } catch {
        // Continue even if load state event fired earlier
      }
    }

    const scanned = await scanDocumentContext(frame, frameId);

    const frameResult: DiscoveredFrame = {
      frameId,
      selector,
      name: frameName,
      url: frameUrl,
      accessible: true,
      status: 'scanned',
      elementCount: scanned.elements.length,
      headingsCount: scanned.headingsCount,
      formsCount: scanned.formsCount,
      fileInputsCount: scanned.fileInputsCount,
      elements: scanned.elements.map((e) => ({ ...e, frameId })),
      modals: scanned.modals,
      nestedFrames: [],
    };

    if (depth < maxDepth && scanned.childIframes.length > 0) {
      const childFrames = isPage ? (frame as Page).frames() : (frame as Frame).childFrames();

      for (let i = 0; i < scanned.childIframes.length; i++) {
        const childInfo = scanned.childIframes[i];
        const childFrameId =
          childInfo.id && isStableId(childInfo.id)
            ? childInfo.id
            : childInfo.name || `${frameId}-child-${i + 1}`;

        let matchingFrame = childFrames.find((cf) => {
          if (childInfo.name && cf.name() === childInfo.name) return true;
          if (childInfo.src && cf.url().includes(childInfo.src.split('?')[0])) return true;
          return false;
        });

        if (!matchingFrame) {
          try {
            const elHandle = await (isPage ? (frame as Page) : (frame as Frame)).$(childInfo.selector);
            if (elHandle) {
              const cf = await elHandle.contentFrame();
              if (cf) matchingFrame = cf;
            }
          } catch {
            matchingFrame = undefined;
          }
        }

        if (matchingFrame) {
          try {
            const nested = await scanFrameRecursive(
              matchingFrame,
              childFrameId,
              childInfo.selector,
              depth + 1,
              maxDepth
            );
            frameResult.nestedFrames?.push(nested);
          } catch (err: any) {
            frameResult.nestedFrames?.push({
              frameId: childFrameId,
              selector: childInfo.selector,
              name: childInfo.name,
              url: matchingFrame.url(),
              accessible: false,
              status: 'inaccessible',
              elementCount: 0,
              headingsCount: 0,
              formsCount: 0,
              fileInputsCount: 0,
              elements: [],
              error: err?.message || 'Inaccessible frame',
            });
          }
        } else {
          frameResult.nestedFrames?.push({
            frameId: childFrameId,
            selector: childInfo.selector,
            name: childInfo.name,
            url: childInfo.src || 'about:blank',
            accessible: false,
            status: childInfo.src ? 'inaccessible' : 'empty',
            elementCount: 0,
            headingsCount: 0,
            formsCount: 0,
            fileInputsCount: 0,
            elements: [],
            error: childInfo.src ? 'Frame detached or blocked' : 'Empty frame',
          });
        }
      }
    }

    return frameResult;
  } catch (err: any) {
    return {
      frameId,
      selector,
      name: frameName,
      url: frameUrl,
      accessible: false,
      status: 'inaccessible',
      elementCount: 0,
      headingsCount: 0,
      formsCount: 0,
      fileInputsCount: 0,
      elements: [],
      error: err?.message || 'Failed to scan frame',
    };
  }
}

/**
 * Installs MutationObserver-based temporal monitor inside a Page or Frame.
 */
export async function installTemporalMonitor(
  target: Page | Frame,
  frameId: string
): Promise<void> {
  await target.evaluate((fId) => {
    (window as any).__name = (window as any).__name || ((fn: any) => fn);
    if ((window as any).__vestmindTemporalMonitor) return;

    const startTime = performance.now();
    const mutations: any[] = [];
    const transitions: any[] = [];
    const visibilityMap = new WeakMap<Element, { visible: boolean; since: number }>();
    const lastAttrUpdateMap = new Map<string, number>();

    function isElementVisible(el: HTMLElement): boolean {
      if (el.tagName.toLowerCase() === 'body') return true;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }

    function buildSimpleSelector(el: HTMLElement): string {
      const tag = el.tagName.toLowerCase();
      if (el.id) return `${tag}#${CSS.escape(el.id)}`;
      const role = el.getAttribute('role');
      if (role) return `${tag}[role="${role}"]`;
      if (el.classList.length > 0) {
        return `${tag}.${Array.from(el.classList)[0]}`;
      }
      return tag;
    }

    function classify(el: HTMLElement): string {
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role');
      const ariaModal = el.getAttribute('aria-modal') === 'true';
      if (tag === 'dialog') return 'dialog';
      if (role === 'dialog' || role === 'alertdialog') return ariaModal ? 'modal' : 'dialog';
      if (ariaModal) return 'modal';
      if (role === 'tooltip') return 'tooltip';
      if (role === 'status' || role === 'alert') return 'toast';
      if (role === 'banner') return 'banner';
      if (el.hasAttribute('popover') || role === 'menu') return 'popup';
      if (role === 'listbox' || role === 'combobox') return 'dropdown';
      return 'standard';
    }

    // Populate initial visibility
    const allEls = document.querySelectorAll<HTMLElement>('*');
    for (let i = 0; i < allEls.length; i++) {
      const el = allEls[i];
      visibilityMap.set(el, { visible: isElementVisible(el), since: 0 });
    }

    const observer = new MutationObserver((records) => {
      const now = Math.round(performance.now() - startTime);

      for (const r of records) {
        if (r.type === 'childList') {
          for (let i = 0; i < r.addedNodes.length; i++) {
            const node = r.addedNodes[i];
            if (node.nodeType === 1) {
              const el = node as HTMLElement;
              const classification = classify(el);
              const visible = isElementVisible(el);
              visibilityMap.set(el, { visible, since: now });

              mutations.push({
                timestampMs: now,
                frameId: fId,
                type: 'node_added',
                tag: el.tagName.toLowerCase(),
                targetId: el.id || null,
                targetSelector: buildSimpleSelector(el),
                classification,
                summary: `Node <${el.tagName.toLowerCase()}> added to DOM`,
              });

              if (visible) {
                transitions.push({
                  elementId: el.id || '',
                  frameId: fId,
                  targetSelector: buildSimpleSelector(el),
                  fromVisible: false,
                  toVisible: true,
                  transitionAtMs: now,
                });
              }
            }
          }

          for (let i = 0; i < r.removedNodes.length; i++) {
            const node = r.removedNodes[i];
            if (node.nodeType === 1) {
              const el = node as HTMLElement;
              const prev = visibilityMap.get(el);
              if (prev && prev.visible) {
                transitions.push({
                  elementId: el.id || '',
                  frameId: fId,
                  targetSelector: buildSimpleSelector(el),
                  fromVisible: true,
                  toVisible: false,
                  transitionAtMs: now,
                  durationVisibleMs: now - prev.since,
                });
              }
              mutations.push({
                timestampMs: now,
                frameId: fId,
                type: 'node_removed',
                tag: el.tagName.toLowerCase(),
                targetId: el.id || null,
                targetSelector: buildSimpleSelector(el),
                classification: 'standard',
                summary: `Node <${el.tagName.toLowerCase()}> removed from DOM`,
              });
            }
          }
        } else if (r.type === 'attributes') {
          const el = r.target as HTMLElement;
          const attr = r.attributeName || '';
          const visible = isElementVisible(el);
          const prev = visibilityMap.get(el) || { visible: !visible, since: now };

          if (!prev.visible && visible) {
            visibilityMap.set(el, { visible: true, since: now });
            transitions.push({
              elementId: el.id || '',
              frameId: fId,
              targetSelector: buildSimpleSelector(el),
              fromVisible: false,
              toVisible: true,
              transitionAtMs: now,
            });
            mutations.push({
              timestampMs: now,
              frameId: fId,
              type: 'became_visible',
              tag: el.tagName.toLowerCase(),
              targetId: el.id || null,
              targetSelector: buildSimpleSelector(el),
              classification: classify(el),
              summary: `Element transitioned to visible via ${attr} change`,
            });
          } else if (prev.visible && !visible) {
            const duration = now - prev.since;
            visibilityMap.set(el, { visible: false, since: now });
            transitions.push({
              elementId: el.id || '',
              frameId: fId,
              targetSelector: buildSimpleSelector(el),
              fromVisible: true,
              toVisible: false,
              transitionAtMs: now,
              durationVisibleMs: duration,
            });
            mutations.push({
              timestampMs: now,
              frameId: fId,
              type: 'became_hidden',
              tag: el.tagName.toLowerCase(),
              targetId: el.id || null,
              targetSelector: buildSimpleSelector(el),
              classification: classify(el),
              summary: `Element transitioned to hidden via ${attr} change`,
            });
          } else if (attr === 'open' && el.tagName.toLowerCase() === 'dialog') {
            mutations.push({
              timestampMs: now,
              frameId: fId,
              type: 'dialog_state_changed',
              tag: 'dialog',
              targetId: el.id || null,
              targetSelector: buildSimpleSelector(el),
              classification: 'dialog',
              summary: `Dialog open attribute changed to ${el.hasAttribute('open')}`,
            });
          } else if (attr.startsWith('aria-')) {
            const key = `${el.id || el.tagName}_${attr}`;
            const last = lastAttrUpdateMap.get(key) || 0;
            if (now - last > 150) {
              lastAttrUpdateMap.set(key, now);
              mutations.push({
                timestampMs: now,
                frameId: fId,
                type: 'aria_changed',
                tag: el.tagName.toLowerCase(),
                targetId: el.id || null,
                targetSelector: buildSimpleSelector(el),
                classification: classify(el),
                summary: `Attribute ${attr} changed to "${el.getAttribute(attr)}"`,
              });
            }
          } else if (attr === 'class') {
            const key = `${el.id || el.tagName}_class`;
            const last = lastAttrUpdateMap.get(key) || 0;
            if (now - last > 200) {
              lastAttrUpdateMap.set(key, now);
              mutations.push({
                timestampMs: now,
                frameId: fId,
                type: 'class_changed',
                tag: el.tagName.toLowerCase(),
                targetId: el.id || null,
                targetSelector: buildSimpleSelector(el),
                classification: classify(el),
                summary: `Class attribute changed on <${el.tagName.toLowerCase()}>`,
              });
            }
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden', 'aria-expanded', 'aria-modal', 'role'],
    });

    (window as any).__vestmindTemporalMonitor = {
      observer,
      startTime,
      mutations,
      transitions,
    };
  }, frameId);
}

/**
 * Harvests recorded mutation events and visibility transitions from a Page or Frame.
 */
export async function harvestTemporalData(
  target: Page | Frame
): Promise<{
  mutations: MutationEventRecord[];
  transitions: VisibilityTransitionRecord[];
}> {
  return await target.evaluate(() => {
    (window as any).__name = (window as any).__name || ((fn: any) => fn);
    const monitor = (window as any).__vestmindTemporalMonitor;
    if (!monitor) return { mutations: [], transitions: [] };
    return {
      mutations: [...monitor.mutations],
      transitions: [...monitor.transitions],
    };
  });
}

function collectAllElements(frame: DiscoveredFrame): DiscoveredElement[] {
  const elements = [...frame.elements];
  if (frame.nestedFrames) {
    for (const nested of frame.nestedFrames) {
      elements.push(...collectAllElements(nested));
    }
  }
  return elements;
}

function collectAllModals(frame: DiscoveredFrame): DiscoveredModal[] {
  const modals = frame.modals ? [...frame.modals] : [];
  if (frame.nestedFrames) {
    for (const nested of frame.nestedFrames) {
      modals.push(...collectAllModals(nested));
    }
  }
  return modals;
}

/**
 * Main discovery entry point with Temporal DOM Discovery and Dynamic UI Detection.
 */
export async function discoverPageElements(
  page: Page,
  options: DiscoveryOptions = {}
): Promise<DiscoveryReport> {
  const currentUrl = page.url();
  assertProductionGuard(currentUrl, options.allowProd);

  const pageId = options.pageId || 'custom-page';
  const settleMs = options.settleMs ?? 1500;
  const maxDepth = options.maxIframeDepth ?? 3;
  const monitoringTimeoutMs = options.monitoringTimeoutMs ?? 15000;
  const enableMutationObserver = options.enableMutationObserver ?? true;
  const startTime = Date.now();

  const timeline: DiscoveryTimelineEntry[] = [];

  // 1. Install Temporal Monitor on main document
  if (enableMutationObserver) {
    try {
      await installTemporalMonitor(page, 'main');
    } catch {
      // Continue if monitor install fails
    }
  }

  // 2. Initial Scan (immediately after navigation)
  const initialMainFrame = await scanFrameRecursive(page, 'main', 'window.document', 1, maxDepth);
  const initialElements = collectAllElements(initialMainFrame);
  const initialModals = collectAllModals(initialMainFrame);

  timeline.push({
    timestampMs: Date.now() - startTime,
    phase: 'initial_scan',
    description: 'Initial DOM & iframe scan immediately after navigation',
    elementCount: initialElements.length,
    modalCount: initialModals.length,
  });

  // Install monitor in any initially present accessible child frames
  if (enableMutationObserver) {
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame()) {
        try {
          await installTemporalMonitor(frame, frame.name() || 'frame');
        } catch {
          // Cross-origin frame ignore
        }
      }
    }
  }

  // 3. Settle / readiness wait
  if (options.readinessSelector) {
    try {
      await page.waitForSelector(options.readinessSelector, { timeout: 10000, state: 'visible' });
    } catch {
      // Continue to settle delay
    }
  }

  if (settleMs > 0) {
    await page.waitForTimeout(settleMs);
  }

  // 4. Settled Scan
  const settledMainFrame = await scanFrameRecursive(page, 'main', 'window.document', 1, maxDepth);
  const settledElements = collectAllElements(settledMainFrame);
  const settledModals = collectAllModals(settledMainFrame);

  timeline.push({
    timestampMs: Date.now() - startTime,
    phase: 'settled_scan',
    description: `Settled DOM scan after ${settleMs}ms stabilization`,
    elementCount: settledElements.length,
    modalCount: settledModals.length,
  });

  // Optional second pass
  if (options.secondPass) {
    await page.waitForTimeout(1000);
  }

  // 5. Continuous Dynamic Monitoring Loop (until monitoringTimeoutMs)
  const elapsedSoFar = Date.now() - startTime;
  const remainingMonitoringMs = monitoringTimeoutMs - elapsedSoFar;

  if (enableMutationObserver && remainingMonitoringMs > 0) {
    const pollIntervalMs = 500;
    const deadline = Date.now() + remainingMonitoringMs;
    let previousModalCount = settledModals.length;

    while (Date.now() < deadline) {
      const waitChunk = Math.min(pollIntervalMs, deadline - Date.now());
      if (waitChunk <= 0) break;
      await page.waitForTimeout(waitChunk);

      // Check for dynamically added child iframes
      for (const frame of page.frames()) {
        if (frame !== page.mainFrame()) {
          try {
            await installTemporalMonitor(frame, frame.name() || 'frame');
          } catch {
            // Cross-origin frame ignore
          }
        }
      }

      // Check if new modal appeared during monitoring
      const currentActiveModals = await page
        .evaluate(() => {
          (window as any).__name = (window as any).__name || ((fn: any) => fn);
          return document.querySelectorAll('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]').length;
        })
        .catch(() => 0);

      if (currentActiveModals > previousModalCount) {
        timeline.push({
          timestampMs: Date.now() - startTime,
          phase: 'modal_detected',
          description: `Detected ${currentActiveModals} active modal(s)/dialog(s) in DOM`,
          elementCount: settledElements.length,
          modalCount: currentActiveModals,
        });
        previousModalCount = currentActiveModals;
      }
    }
  }

  // 6. Final Scan & Harvest
  const finalMainFrame = await scanFrameRecursive(page, 'main', 'window.document', 1, maxDepth);
  const finalElements = collectAllElements(finalMainFrame);
  const finalModals = collectAllModals(finalMainFrame);

  const allFrames: DiscoveredFrame[] = [];
  function collectFrames(frame: DiscoveredFrame) {
    if (frame.nestedFrames && frame.nestedFrames.length > 0) {
      for (const nested of frame.nestedFrames) {
        allFrames.push(nested);
        collectFrames(nested);
      }
    }
  }
  collectFrames(finalMainFrame);

  // Harvest mutation events and visibility transitions from main and all frames
  const allMutations: MutationEventRecord[] = [];
  const allTransitions: VisibilityTransitionRecord[] = [];

  if (enableMutationObserver) {
    const mainHarvest = await harvestTemporalData(page).catch(() => ({ mutations: [], transitions: [] }));
    allMutations.push(...mainHarvest.mutations);
    allTransitions.push(...mainHarvest.transitions);

    for (const frame of page.frames()) {
      if (frame !== page.mainFrame()) {
        const frameHarvest = await harvestTemporalData(frame).catch(() => ({ mutations: [], transitions: [] }));
        allMutations.push(...frameHarvest.mutations);
        allTransitions.push(...frameHarvest.transitions);
      }
    }
  }

  // Deduplicate and merge elements across initial, settled, and final scans
  // 1. All initial elements are preserved (Background DOM preservation!)
  const allElements: DiscoveredElement[] = initialElements.map((e) => ({
    ...e,
    isDynamic: false,
  }));

  const matchedInitialIndices = new Set<number>();

  // 2. Match or append elements from final/settled scan
  for (const finalEl of finalElements) {
    let matchedIdx = -1;

    for (let i = 0; i < allElements.length; i++) {
      if (matchedInitialIndices.has(i)) continue;
      const initialEl = allElements[i];

      const sameFrame = initialEl.frameId === finalEl.frameId;
      const sameTag = initialEl.tag === finalEl.tag;
      const sameId = initialEl.elementId && finalEl.elementId && initialEl.elementId === finalEl.elementId;
      const sameContainer =
        initialEl.container?.selector &&
        finalEl.container?.selector &&
        initialEl.container.selector === finalEl.container.selector;
      const sameName =
        initialEl.accessibleName &&
        finalEl.accessibleName &&
        initialEl.accessibleName === finalEl.accessibleName;

      if (sameFrame && sameTag && (sameId || (sameContainer && sameName) || (sameName && !initialEl.container && !finalEl.container))) {
        matchedIdx = i;
        break;
      }
    }

    if (matchedIdx !== -1) {
      matchedInitialIndices.add(matchedIdx);
      allElements[matchedIdx].isVisible = finalEl.isVisible;
      if (finalEl.isForegroundOverlay) {
        allElements[matchedIdx].isForegroundOverlay = true;
        allElements[matchedIdx].overlayContext = finalEl.overlayContext;
      }
    } else {
      // Newly appeared dynamically!
      finalEl.isDynamic = true;
      const matchingTrans = allTransitions.find(
        (t) => t.elementId === finalEl.elementId || t.targetSelector.includes(finalEl.tag)
      );
      finalEl.firstAppearedMs = matchingTrans
        ? matchingTrans.transitionAtMs
        : Math.min(settleMs, Date.now() - startTime);
      allElements.push(finalEl);
    }
  }

  allElements.forEach((el, idx) => {
    el.id = `elem-${idx + 1}`;
  });

  const dynamicElements = allElements.filter((e) => e.isDynamic);

  // Merge modals in order: initial, settled, final (so final scan provides the latest active state!)
  const modalMap = new Map<string, DiscoveredModal>();
  for (const m of [...initialModals, ...settledModals, ...finalModals]) {
    modalMap.set(m.modalId, m);
  }
  const modalElements = Array.from(modalMap.values());

  timeline.push({
    timestampMs: Date.now() - startTime,
    phase: 'monitoring_complete',
    description: `Monitoring completed after ${Math.round((Date.now() - startTime) / 100) / 10}s`,
    elementCount: allElements.length,
    modalCount: modalElements.length,
  });

  const mainCount = allElements.filter((e) => e.frameId === 'main').length;
  const iframeCount = allElements.length - mainCount;

  let totalVisible = 0;
  let totalHidden = 0;
  let totalFileInputs = 0;
  let totalForms = finalMainFrame.formsCount;
  let uniqueSelectorsCount = 0;
  let ambiguousSelectorsCount = 0;

  for (const f of allFrames) {
    totalForms += f.formsCount;
  }

  for (const el of allElements) {
    if (el.isVisible) totalVisible++;
    else totalHidden++;

    if (el.type === 'file' || el.fileDetails) totalFileInputs++;

    const hasUnique = el.candidateSelectors.some((s) => s.isUnique);
    if (hasUnique) uniqueSelectorsCount++;
    else ambiguousSelectorsCount++;
  }

  return {
    pageId,
    url: currentUrl,
    discoveredAt: new Date().toISOString(),
    totalElements: allElements.length,
    mainDocumentElements: mainCount,
    iframeElements: iframeCount,
    elements: allElements,
    frames: allFrames,
    dynamicElements,
    modalElements,
    mutationEvents: allMutations,
    visibilityTransitions: allTransitions,
    discoveryTimeline: timeline,
    summary: {
      totalInteractive: allElements.length,
      totalVisible,
      totalHidden,
      totalFileInputs,
      totalForms,
      uniqueSelectorsCount,
      ambiguousSelectorsCount,
      totalModals: modalElements.length,
      totalDynamicElements: dynamicElements.length,
      monitoringDurationMs: Date.now() - startTime,
    },
  };
}

/**
 * Generates an executive Markdown audit report from a DiscoveryReport.
 */
export function generateDiscoveryMarkdownReport(report: DiscoveryReport): string {
  const lines: string[] = [];
  lines.push(`# DOM & Iframe Discovery Report: ${report.pageId}`);
  lines.push(`- **URL**: ${report.url}`);
  lines.push(`- **Discovered At**: ${report.discoveredAt}`);
  lines.push(`- **Total Interactive Elements**: ${report.totalElements}`);
  lines.push(`  - Main Document: ${report.mainDocumentElements}`);
  lines.push(`  - Iframes: ${report.iframeElements}`);
  lines.push(`- **Dynamic Elements**: ${report.summary.totalDynamicElements}`);
  lines.push(`- **Modals / Dialogs**: ${report.summary.totalModals}`);
  lines.push(`- **Scanned Frames Count**: ${report.frames.length}`);
  lines.push(`- **File Upload Inputs**: ${report.summary.totalFileInputs}`);
  lines.push(`- **Forms**: ${report.summary.totalForms}`);
  lines.push(`- **Monitoring Duration**: ${(report.summary.monitoringDurationMs / 1000).toFixed(1)}s`);
  lines.push(
    `- **Selector Health**: ${report.summary.uniqueSelectorsCount} unique candidates, ${report.summary.ambiguousSelectorsCount} ambiguous`
  );
  lines.push('');

  // 1. Frames Breakdown
  lines.push('## 1. Frame Hierarchy & Status');
  lines.push('| Frame ID | Selector | Status | Accessible | Elements | URL |');
  lines.push('|---|---|---|---|---|---|');
  lines.push(
    `| \`main\` | \`window.document\` | scanned | true | ${report.mainDocumentElements} | ${report.url} |`
  );
  for (const f of report.frames) {
    lines.push(
      `| \`${f.frameId}\` | \`${f.selector}\` | ${f.status} | ${f.accessible} | ${f.elementCount} | \`${f.url.slice(0, 50)}\` |`
    );
  }
  lines.push('');

  // 2. Modals & Dynamic UI Overlays
  if (report.modalElements && report.modalElements.length > 0) {
    lines.push('## 2. Modals & Dynamic UI Overlays');
    lines.push('| Modal ID | Classification | Heading / Name | Frame | Visible | Buttons | Inputs | Best Selector |');
    lines.push('|---|---|---|---|---|---|---|---|');
    for (const m of report.modalElements) {
      const bestSel = m.candidateSelectors[0]?.selector ? `\`${m.candidateSelectors[0].selector}\`` : 'N/A';
      const name = m.heading || m.accessibleName || '—';
      lines.push(
        `| \`${m.modalId}\` | ${m.classification} | ${name.replace(/\|/g, '/')} | \`${m.frameId}\` | ${m.isVisible} | ${m.buttons.length} | ${m.formControls.length} | ${bestSel} |`
      );
    }
    lines.push('');
  }

  // 3. Forms & File Inputs
  const fileInputs = report.elements.filter((e) => e.fileDetails);
  if (fileInputs.length > 0) {
    lines.push('## 3. File Upload Controls');
    lines.push('| Element ID | Frame | Section | Accept Types | Multiple | Visible |');
    lines.push('|---|---|---|---|---|---|');
    for (const fi of fileInputs) {
      lines.push(
        `| \`${fi.id}\` | \`${fi.frameId}\` | ${fi.fileDetails?.associatedUploadSection || 'N/A'} | \`${fi.fileDetails?.accept || 'all'}\` | ${fi.fileDetails?.multiple} | ${fi.isVisible} |`
      );
    }
    lines.push('');
  }

  // 4. Candidate Selectors Samples (Interactive Elements)
  lines.push('## 4. Top Interactive Elements Sample');
  lines.push('| ID | Frame | Tag / Role | Name / Label | Scope | Dynamic | Best Unique Selector | Strategy | Matches (Total / Vis) |');
  lines.push('|---|---|---|---|---|---|---|---|---|');

  for (const el of report.elements.slice(0, 40)) {
    const bestUnique =
      el.candidateSelectors.find((s) => s.isUnique) ||
      el.candidateSelectors.find((s) => s.isUniqueVisible) ||
      el.candidateSelectors[0];

    const selStr = bestUnique ? `\`${bestUnique.selector}\`` : 'None';
    const strat = bestUnique ? bestUnique.strategy : 'N/A';
    const matchesStr = bestUnique
      ? `${bestUnique.matchCount} / ${bestUnique.visibleMatchCount}`
      : 'N/A';
    const nameStr = el.accessibleName || el.label || el.placeholder || el.elementId || '—';
    const scopeStr = el.isForegroundOverlay ? 'Overlay' : 'Background';
    const dynamicStr = el.isDynamic ? 'Yes' : 'No';

    lines.push(
      `| \`${el.id}\` | \`${el.frameId}\` | ${el.tag}${el.role ? ` (${el.role})` : ''} | ${nameStr.replace(/\|/g, '/')} | ${scopeStr} | ${dynamicStr} | ${selStr} | ${strat} | ${matchesStr} |`
    );
  }

  if (report.elements.length > 40) {
    lines.push(`\n*(...and ${report.elements.length - 40} more elements documented in JSON report)*`);
  }
  lines.push('');

  // 5. Discovery Timeline & Visibility Transitions
  if (report.discoveryTimeline && report.discoveryTimeline.length > 0) {
    lines.push('## 5. Discovery Timeline');
    lines.push('| Time (ms) | Phase | Description | Elements | Modals |');
    lines.push('|---|---|---|---|---|');
    for (const entry of report.discoveryTimeline) {
      lines.push(
        `| +${entry.timestampMs}ms | \`${entry.phase}\` | ${entry.description} | ${entry.elementCount} | ${entry.modalCount} |`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

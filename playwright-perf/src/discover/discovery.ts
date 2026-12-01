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
 * Passive scans observe only. Opt-in exploration uses bounded, isolated interaction paths.
 */

import type { Page, Frame } from '@playwright/test';
import type { ElementInteractionMetadata } from '../interactionSchema.ts';
import { guardDiscoveryPage } from '../interactionReplay.ts';
import { exploreInteractions, type ExplorationOptions, type ExplorationAttempt } from './exploration.ts';
import { assertProductionExecutionAllowed } from '../productionGuard.ts';
import { RECORDER_HUD_SCRIPT } from './recorderHud.ts';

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

export type PageRegion =
  | 'top-bar'
  | 'primary-nav'
  | 'sidebar-nav'
  | 'hero'
  | 'main-content'
  | 'sidebar'
  | 'footer'
  | 'modal'
  | 'popup/popover'
  | 'dropdown/menu'
  | 'cookie-banner'
  | 'toast'
  | 'sticky-floating'
  | 'unknown';

export type RegionConfidence = 'landmark' | 'heuristic';

export type ComponentType =
  | 'button'
  | 'link'
  | 'nav-link'
  | 'input'
  | 'combobox'
  | 'tab'
  | 'checkbox'
  | 'menu-item'
  | 'icon-button'
  | 'card-link'
  | 'heading'
  | 'text-block'
  | 'other';

export type OverlayType =
  | 'modal'
  | 'popup/popover'
  | 'dropdown/menu'
  | 'cookie-banner'
  | 'toast'
  | 'sticky-floating';

export interface ElementPosition {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportZone: 'top' | 'middle' | 'bottom';
  pageZone: 'top' | 'middle' | 'bottom';
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CandidateSelector {
  strategy:
    | 'data-testid'
    | 'region-scoped'
    | 'role-name'
    | 'label'
    | 'stable-id'
    | 'text'
    | 'container-scoped'
    | 'css-fallback';
  selector: string;
  playwrightExpression?: string;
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
  verified: boolean;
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

export interface DiscoveredElement extends Partial<ElementInteractionMetadata> {
  /** Snapshot-only DOM address used to validate candidate identity through Playwright. */
  observationSelector?: string;
  /** Non-sensitive DOM text retained across CSS visibility changes for semantic identity. */
  identityText?: string;
  /** Preferred selector actually validated against the observed node by Playwright. */
  selector?: string;
  id: string;
  frameId: string;
  tag: string;
  role: string | null;
  accessibleName: string | null;
  title?: string | null;
  description?: string | null;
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

  // Page Location & Component Metadata
  region?: PageRegion;
  regionConfidence?: RegionConfidence;
  unknownReason?: string;
  componentType?: ComponentType;
  containerPath?: string;
  containerSelector?: string;
  position?: ElementPosition;
  isFixedOrSticky?: boolean;
  isOverlay?: boolean;
  overlayType?: OverlayType;
  frameContext?: string;
  frameSelector?: string;
  appearsAfter?: string;
  transient?: boolean;
  triggeredBy?: string;
  candidatePreconditions?: {
    selector: string;
    action: 'click' | 'hover';
    triggerType: 'details-summary' | 'aria-expanded' | 'aria-controls' | 'dropdown-controller';
    menuContainerSelector?: string;
    sharedPreconditionGroup?: string;
  }[];
  isDuplicateAcrossRegions?: boolean;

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

export interface RecordedUserInteraction {
  name: string;
  action: 'click' | 'type';
  selector: string;
  value?: string;
  frame?: string;
  timestampMs?: number;
  isOptionSample?: boolean;
  questionGroup?: string;
  sampleOptions?: string[];
  expectedState?: {
    selector: string;
    state: 'visible' | 'hidden' | 'checked' | 'selected' | 'expanded';
    text?: string;
    value?: string;
  };
  functionalContext?: InteractionFunctionalContext;
  manualAssertions?: unknown[];
}

export interface FunctionalElementGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FunctionalViewportContext {
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  devicePixelRatio?: number;
}

/** Bounded, local observations. These are evidence, not acceptance criteria. */
export interface FunctionalElementState {
  selector: string;
  frameId?: string;
  role?: string;
  tag?: string;
  visible: boolean;
  text?: string;
  value?: string;
  enabled?: boolean;
  checked?: boolean;
  inDom?: boolean;
  fragile: boolean;
  geometry?: FunctionalElementGeometry;
}
export interface FunctionalStateSnapshot {
  url: string;
  observedAtMs?: number;
  capturedAtMs?: number;
  elements: FunctionalElementState[];
  viewport?: FunctionalViewportContext;
  screenshot?: string;
}
export interface InteractionFunctionalContext {
  before: FunctionalStateSnapshot;
  after?: FunctionalStateSnapshot;
  locatorCandidates: { selector: string; fragile: boolean; reason: string }[];
  observation?: 'settled' | 'pending';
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
  interactionDiscovery?: { attempts: ExplorationAttempt[]; truncated: boolean };
  pageId: string;
  url: string;
  mode?: 'public' | 'auth';
  authVerified?: boolean;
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
  recordedInteractions?: RecordedUserInteraction[];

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

export interface WatchProgressEvent {
  elapsedMs: number;
  newElementsCount: number;
  totalUniqueElements: number;
}

export interface DiscoveryOptions {
  exploration?: ExplorationOptions;
  includeHidden?: boolean;
  mode?: 'public' | 'auth';
  pageId?: string;
  settleMs?: number;
  readinessSelector?: string;
  allowProd?: boolean;
  maxIframeDepth?: number;
  secondPass?: boolean;

  // Temporal & Mutation Monitoring
  monitoringTimeoutMs?: number; // default: 15000 (15s)
  enableMutationObserver?: boolean; // default: true
  interactiveWatch?: boolean; // poll every pollIntervalMs & accumulate transient elements
  pollIntervalMs?: number; // default: 500
  shouldStop?: () => boolean; // returns true when user requests early graceful stop & save
  onWatchProgress?: (event: WatchProgressEvent) => void;
}

/**
 * Checks whether target URL is production and ensures ALLOW_PRODUCTION_TESTS is set.
 */
export function assertProductionGuard(url: string, allowProdFlag?: boolean): void {
  if (!/^https?:\/\//i.test(url)) return;
  try { assertProductionExecutionAllowed(url, allowProdFlag); } catch {
    throw new Error(`[Production Guard] Target URL "${url}" is a production domain. Execution blocked to protect production. Pass --allow-prod or set ALLOW_PRODUCTION_TESTS=true to proceed.`);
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
  frameId: string,
  includeHidden = false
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
  return await contextTarget.evaluate(({ fId, includeHidden }) => {
    // Provide __name fallback for tsx/esbuild transpilation
    // @ts-ignore
    (window as any).__name = (window as any).__name || ((fn: any) => fn);

    function isElementVisible(el: HTMLElement): boolean {
      if (el.tagName.toLowerCase() === 'body') return true;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      // Closed details can retain descendant geometry while rendering only their summary.
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS' && !(parent as HTMLDetailsElement).open) {
          const summary = parent.querySelector(':scope > summary');
          if (!summary?.contains(el)) return false;
        }
      }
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

    function extractSpacedTextAndParts(el: HTMLElement): {
      fullText: string | null;
      title: string | null;
      description: string | null;
    } {
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel && ariaLabel.trim()) {
        const clean = ariaLabel.replace(/\s+/g, ' ').trim();
        return { fullText: clean, title: clean, description: null };
      }

      const ariaLabelledBy = el.getAttribute('aria-labelledby');
      if (ariaLabelledBy) {
        const refEl = document.getElementById(ariaLabelledBy.trim());
        if (refEl && (refEl.innerText || refEl.textContent)) {
          const clean = (refEl.innerText || refEl.textContent || '').replace(/\s+/g, ' ').trim();
          if (clean) return { fullText: clean, title: clean, description: null };
        }
      }

      if (el.tagName.toLowerCase() === 'input') {
        const input = el as HTMLInputElement;
        const type = (input.type || 'text').toLowerCase();
        if (type === 'submit' || type === 'button') {
          const val = input.value ? input.value.replace(/\s+/g, ' ').trim() : null;
          return { fullText: val, title: val, description: null };
        }
      }

      // Walk child text nodes and join non-empty chunks with spaces so adjacent elements aren't glued together
      const textChunks: string[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const pTag = parent.tagName.toLowerCase();
          if (pTag === 'script' || pTag === 'style' || pTag === 'noscript') {
            return NodeFilter.FILTER_REJECT;
          }
          if (parent.hidden || parent.getAttribute('aria-hidden') === 'true') {
            return NodeFilter.FILTER_REJECT;
          }
          const txt = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
          return txt.length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        },
      });

      let currentNode = walker.nextNode();
      while (currentNode) {
        const chunk = (currentNode.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (chunk) textChunks.push(chunk);
        currentNode = walker.nextNode();
      }

      let fullText = textChunks.join(' ').replace(/\s+/g, ' ').trim();
      if (!fullText) {
        const titleAttr = el.getAttribute('title');
        if (titleAttr && titleAttr.trim()) {
          const clean = titleAttr.replace(/\s+/g, ' ').trim();
          return { fullText: clean, title: clean, description: null };
        }
        return { fullText: null, title: null, description: null };
      }

      // Extract separate title (first heading/strong/b or first distinct child text) and description
      let title: string | null = null;
      let description: string | null = null;

      const headingOrStrong = el.querySelector<HTMLElement>(
        'h1, h2, h3, h4, h5, h6, [role="heading"], strong, b, [class*="title"], [class*="heading"], [class*="label"]'
      );
      if (headingOrStrong && headingOrStrong !== el) {
        const hText = (headingOrStrong.innerText || headingOrStrong.textContent || '')
          .replace(/\s+/g, ' ')
          .trim();
        if (hText && hText.length < fullText.length) {
          title = hText;
          const remainder = fullText
            .replace(hText, '')
            .replace(/^[\s→·•\-:]+|[\s→·•\-:]+$/g, '')
            .trim();
          if (remainder) description = remainder;
        }
      }

      if (!title && textChunks.length > 1) {
        const nonArrowChunks = textChunks.filter((c) => !/^[→←↑↓›«»•·]+$/.test(c));
        if (nonArrowChunks.length >= 2) {
          title = nonArrowChunks[0];
          description = nonArrowChunks.slice(1).join(' ');
        } else if (nonArrowChunks.length === 1) {
          title = nonArrowChunks[0];
        }
      }

      if (!title) {
        title = fullText.length <= 90 ? fullText : fullText.slice(0, 87) + '...';
      }

      const cappedFullText = fullText.length <= 140 ? fullText : fullText.slice(0, 140).trim();
      return { fullText: cappedFullText, title, description };
    }

    function getAccessibleName(el: HTMLElement): string | null {
      return extractSpacedTextAndParts(el).fullText;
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

    function buildNodeStepSelector(node: HTMLElement): string {
      const t = node.tagName.toLowerCase();
      if (node.id && isStableIdInternal(node.id)) {
        return `${t}#${CSS.escape(node.id)}`;
      }
      const r = node.getAttribute('role');
      if (r && (t === 'div' || t === 'span' || t === 'section')) {
        return `${t}[role="${r}"]`;
      }
      if (node.classList.length > 0) {
        const stableClass = Array.from(node.classList).find(
          (c) =>
            c.length >= 3 &&
            c.length <= 28 &&
            !/^(svelte|css|ng|react|tw|flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|w-|h-|p-|px-|py-|m-|mx-|my-|text-|bg-|border|rounded|shadow|items-|justify-|gap-)/i.test(
              c
            )
        );
        if (stableClass) {
          return `${t}.${CSS.escape(stableClass)}`;
        }
      }
      return t;
    }

    function buildContainerPath(el: HTMLElement): string {
      const steps: string[] = [];
      let curr: HTMLElement | null = el.parentElement;
      while (curr && curr !== document.body && curr !== document.documentElement) {
        const t = curr.tagName.toLowerCase();
        const r = curr.getAttribute('role');
        const hasStableId = Boolean(curr.id && isStableIdInternal(curr.id));
        const isSemantic =
          t === 'header' ||
          t === 'nav' ||
          t === 'main' ||
          t === 'aside' ||
          t === 'footer' ||
          t === 'section' ||
          t === 'article' ||
          t === 'form' ||
          t === 'dialog' ||
          t === 'ul' ||
          t === 'ol' ||
          t === 'li' ||
          t === 'table' ||
          Boolean(r);

        if (isSemantic || hasStableId || steps.length < 4) {
          const step = buildNodeStepSelector(curr);
          if (steps[0] !== step) {
            steps.unshift(step);
          }
        }
        curr = curr.parentElement;
      }
      if (steps.length > 5) {
        return [...steps.slice(0, 2), '...', ...steps.slice(-3)].join(' > ');
      }
      return steps.length > 0 ? steps.join(' > ') : 'body';
    }

    function computeElementPosition(el: HTMLElement): ElementPosition {
      const rect = el.getBoundingClientRect();
      const scrollX = window.scrollX || window.pageXOffset || 0;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const vw = Math.max(window.innerWidth || document.documentElement.clientWidth || 1280, 1);
      const vh = Math.max(window.innerHeight || document.documentElement.clientHeight || 720, 1);
      const docHeight = Math.max(
        document.documentElement.scrollHeight || 0,
        document.body ? document.body.scrollHeight : 0,
        vh
      );

      const centerYViewport = rect.top + rect.height / 2;
      const viewportRatio = centerYViewport / vh;
      const viewportZone: 'top' | 'middle' | 'bottom' =
        viewportRatio <= 0.22 ? 'top' : viewportRatio >= 0.78 ? 'bottom' : 'middle';

      const absY = rect.top + scrollY;
      const centerYPage = absY + rect.height / 2;
      const pageRatio = centerYPage / docHeight;
      const pageZone: 'top' | 'middle' | 'bottom' =
        pageRatio <= 0.22 ? 'top' : pageRatio >= 0.82 ? 'bottom' : 'middle';

      return {
        x: Math.round(rect.left + scrollX),
        y: Math.round(absY),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        viewportZone,
        pageZone,
      };
    }

    function detectLocationAndComponent(
      el: HTMLElement,
      closestContainer: SemanticContainerInfo | undefined
    ): {
      region: PageRegion;
      regionConfidence: RegionConfidence;
      unknownReason?: string;
      componentType: ComponentType;
      containerPath: string;
      containerSelector: string;
      position: ElementPosition;
      isFixedOrSticky: boolean;
      isOverlay: boolean;
      overlayType?: OverlayType;
      triggeredBy?: string;
    } {
      const position = computeElementPosition(el);
      const containerPath = buildContainerPath(el);
      const vw = Math.max(window.innerWidth || document.documentElement.clientWidth || 1280, 1);
      const vh = Math.max(window.innerHeight || document.documentElement.clientHeight || 720, 1);
      const docHeight = Math.max(
        document.documentElement.scrollHeight || 0,
        document.body ? document.body.scrollHeight : 0,
        vh
      );

      let isFixedOrSticky = false;
      let fixedAncestor: HTMLElement | null = null;
      let overlayRoot: HTMLElement | null = null;
      let detectedOverlayType: OverlayType | undefined = undefined;
      let dropdownRoot: HTMLElement | null = null;
      let triggeredBy: string | undefined = undefined;

      // Walk ancestors from element up to body
      let curr: HTMLElement | null = el;
      while (curr && curr !== document.body && curr !== document.documentElement) {
        const style = window.getComputedStyle(curr);
        const pos = style.position;
        if (pos === 'fixed' || pos === 'sticky') {
          isFixedOrSticky = true;
          if (!fixedAncestor) fixedAncestor = curr;
        }

        const cTag = curr.tagName.toLowerCase();
        const cRole = (curr.getAttribute('role') || '').toLowerCase();
        const cIdClass = `${curr.id || ''} ${typeof curr.className === 'string' ? curr.className : ''} ${curr.getAttribute('aria-label') || ''}`.toLowerCase();

        // Priority 1: Overlays first
        if (!detectedOverlayType) {
          if (/\b(cookie|consent|gdpr|onetrust|cc-banner)\b/i.test(cIdClass)) {
            detectedOverlayType = 'cookie-banner';
            overlayRoot = curr;
          } else if (
            cRole === 'status' ||
            cRole === 'alert' ||
            /\b(toast|snackbar|sonner|notification-banner)\b/i.test(cIdClass)
          ) {
            detectedOverlayType = 'toast';
            overlayRoot = curr;
          } else if (cRole === 'tooltip' || /\b(tooltip|tippy)\b/i.test(cIdClass)) {
            detectedOverlayType = 'popup/popover';
            overlayRoot = curr;
          } else if (
            (cTag === 'dialog' && curr.hasAttribute('open')) ||
            cTag === 'dialog' ||
            cRole === 'dialog' ||
            cRole === 'alertdialog' ||
            curr.getAttribute('aria-modal') === 'true'
          ) {
            detectedOverlayType = 'modal';
            overlayRoot = curr;
          } else if (curr.hasAttribute('popover')) {
            detectedOverlayType = 'popup/popover';
            overlayRoot = curr;
          } else if (pos === 'fixed' || pos === 'absolute') {
            const zIdx = parseInt(style.zIndex, 10);
            const cRect = curr.getBoundingClientRect();
            const coversLargeArea = cRect.width >= vw * 0.28 && cRect.height >= vh * 0.22;
            const isLandmark =
              cTag === 'header' || cTag === 'nav' || cTag === 'footer' || cTag === 'aside';
            if (!isLandmark && !isNaN(zIdx) && zIdx >= 20 && coversLargeArea) {
              if (/\b(popover|popup|drawer|sheet)\b/i.test(cIdClass)) {
                detectedOverlayType = 'popup/popover';
              } else {
                detectedOverlayType = 'modal';
              }
              overlayRoot = curr;
            } else if (!isLandmark && /\b(popover|popup)\b/i.test(cIdClass)) {
              detectedOverlayType = 'popup/popover';
              overlayRoot = curr;
            }
          }
        }

        // Priority 2: Dropdowns / Menus / Interactive Ancestors
        if (!dropdownRoot) {
          if (cTag === 'details') {
            dropdownRoot = curr;
            const summary = curr.querySelector<HTMLElement>('summary');
            if (summary) {
              triggeredBy = buildNodeStepSelector(summary);
            }
          } else if (
            cRole === 'menu' ||
            cRole === 'listbox' ||
            /\b(dropdown-menu|menu-list|select-menu|autocomplete-list|products-menu__dropdown)\b/i.test(cIdClass)
          ) {
            dropdownRoot = curr;
            // Check for previous sibling or ancestor trigger button
            const siblingBtn = curr.previousElementSibling?.matches('button, [role="button"], summary')
              ? (curr.previousElementSibling as HTMLElement)
              : null;
            if (siblingBtn) {
              triggeredBy = buildNodeStepSelector(siblingBtn);
            }
          } else if (curr.id) {
            const controller = document.querySelector<HTMLElement>(
              `[aria-controls="${CSS.escape(curr.id)}"][aria-expanded="true"], [aria-owns="${CSS.escape(curr.id)}"][aria-expanded="true"], [aria-controls="${CSS.escape(curr.id)}"], [aria-owns="${CSS.escape(curr.id)}"]`
            );
            if (controller) {
              dropdownRoot = curr;
              triggeredBy = buildNodeStepSelector(controller);
            }
          }
        }

        curr = curr.parentElement;
      }

      if (overlayRoot && overlayRoot.id && !triggeredBy) {
        const opener = document.querySelector<HTMLElement>(
          `[aria-controls="${CSS.escape(overlayRoot.id)}"], [popovertarget="${CSS.escape(overlayRoot.id)}"]`
        );
        if (opener) {
          triggeredBy = buildNodeStepSelector(opener);
        }
      }

      let region: PageRegion = 'unknown';
      let regionConfidence: RegionConfidence = 'landmark';
      let unknownReason: string | undefined = undefined;
      let regionContainerEl: HTMLElement | null = null;

      if (detectedOverlayType) {
        region = detectedOverlayType;
        regionConfidence = 'landmark';
        regionContainerEl = overlayRoot;
      } else if (dropdownRoot) {
        region = 'dropdown/menu';
        regionConfidence = 'landmark';
        regionContainerEl = dropdownRoot;
      } else {
        // Priority 3: Landmarks
        const navEl = el.closest<HTMLElement>('nav, [role="navigation"]');
        const headerEl = el.closest<HTMLElement>('header, [role="banner"]');
        const asideEl = el.closest<HTMLElement>('aside, [role="complementary"]');
        const footerEl = el.closest<HTMLElement>('footer, [role="contentinfo"]');
        const mainEl = el.closest<HTMLElement>('main, [role="main"]');

        if (navEl) {
          regionContainerEl = navEl;
          const navIdClass = `${navEl.id || ''} ${typeof navEl.className === 'string' ? navEl.className : ''} ${navEl.getAttribute('aria-label') || ''}`.toLowerCase();
          if (asideEl || /\b(sidebar|side-nav|sidenav|drawer)\b/i.test(navIdClass)) {
            region = 'sidebar-nav';
          } else if (footerEl) {
            region = 'footer';
            regionContainerEl = footerEl;
          } else {
            region = 'primary-nav';
          }
          regionConfidence = 'landmark';
        } else if (headerEl) {
          region = 'top-bar';
          regionConfidence = 'landmark';
          regionContainerEl = headerEl;
        } else if (asideEl) {
          region = 'sidebar';
          regionConfidence = 'landmark';
          regionContainerEl = asideEl;
        } else if (footerEl) {
          region = 'footer';
          regionConfidence = 'landmark';
          regionContainerEl = footerEl;
        } else if (mainEl) {
          regionContainerEl = mainEl;
          const sectionEl = el.closest<HTMLElement>('section, [role="region"]');
          const firstSectionInMain = mainEl.querySelector<HTMLElement>('section, [role="region"]');
          const secIdClass = sectionEl
            ? `${sectionEl.id || ''} ${typeof sectionEl.className === 'string' ? sectionEl.className : ''}`.toLowerCase()
            : '';
          if (
            sectionEl &&
            (/\bhero\b/i.test(secIdClass) ||
              (sectionEl === firstSectionInMain && position.y < vh * 0.85))
          ) {
            region = 'hero';
            regionContainerEl = sectionEl;
          } else {
            region = 'main-content';
          }
          regionConfidence = 'landmark';
        } else {
          // Priority 4: Geometry fallback when no landmark exists
          regionConfidence = 'heuristic';
          const rect = el.getBoundingClientRect();

          // Also check if inside an explicit hero section even without <main>
          const heroSection = el.closest<HTMLElement>('section[id*="hero" i], section[class*="hero" i], div[id*="hero" i], div[class*="hero" i]');
          if (heroSection && position.y < vh * 0.9) {
            region = 'hero';
            regionContainerEl = heroSection;
          } else if (isFixedOrSticky && rect.top <= vh * 0.18) {
            region = 'top-bar';
            regionContainerEl = fixedAncestor;
          } else if (isFixedOrSticky && rect.bottom >= vh * 0.82) {
            region = 'sticky-floating';
            regionContainerEl = fixedAncestor;
            detectedOverlayType = 'sticky-floating';
          } else {
            // Check tall narrow sidebar container in left or right 25% of viewport
            let sideContainer: HTMLElement | null = null;
            let p: HTMLElement | null = el.parentElement;
            while (p && p !== document.body && p !== document.documentElement) {
              const pRect = p.getBoundingClientRect();
              if (
                pRect.height >= vh * 0.45 &&
                pRect.width > 80 &&
                pRect.width <= vw * 0.3 &&
                (pRect.left <= vw * 0.08 || pRect.right >= vw * 0.92)
              ) {
                sideContainer = p;
                break;
              }
              p = p.parentElement;
            }

            if (sideContainer) {
              region = 'sidebar';
              regionContainerEl = sideContainer;
            } else if (
              docHeight > vh * 1.15 &&
              position.y >= docHeight * 0.85
            ) {
              region = 'footer';
            } else if (rect.width > 0 && rect.height > 0) {
              region = 'main-content';
            } else {
              region = 'unknown';
              unknownReason = 'Element has zero bounding box and no semantic landmark ancestor';
            }
          }
        }
      }

      const isOverlay = Boolean(
        detectedOverlayType ||
          region === 'modal' ||
          region === 'popup/popover' ||
          region === 'dropdown/menu' ||
          region === 'cookie-banner' ||
          region === 'toast' ||
          region === 'sticky-floating'
      );

      // Determine containerSelector for scoping
      let containerSelector = closestContainer?.selector || '';
      if (regionContainerEl && regionContainerEl !== el && regionContainerEl !== document.body) {
        containerSelector = buildNodeStepSelector(regionContainerEl);
      } else if (!containerSelector) {
        if (region === 'top-bar') containerSelector = 'header';
        else if (region === 'primary-nav' || region === 'sidebar-nav') containerSelector = 'nav';
        else if (region === 'footer') containerSelector = 'footer';
        else if (region === 'sidebar') containerSelector = 'aside';
        else if (region === 'modal') containerSelector = 'dialog, [role="dialog"]';
        else containerSelector = 'main';
      }

      // Classify ComponentType
      const tag = el.tagName.toLowerCase();
      const role = (el.getAttribute('role') || '').toLowerCase();
      const inputType = tag === 'input' ? ((el as HTMLInputElement).type || 'text').toLowerCase() : '';
      let componentType: ComponentType = 'other';

      if (role === 'tab') {
        componentType = 'tab';
      } else if (role === 'menuitem' || role === 'menuitemcheckbox' || role === 'menuitemradio') {
        componentType = 'menu-item';
      } else if (
        role === 'combobox' ||
        tag === 'select' ||
        el.hasAttribute('aria-autocomplete') ||
        el.getAttribute('aria-haspopup') === 'listbox'
      ) {
        componentType = 'combobox';
      } else if (
        role === 'checkbox' ||
        role === 'switch' ||
        role === 'radio' ||
        (tag === 'input' && (inputType === 'checkbox' || inputType === 'radio'))
      ) {
        componentType = 'checkbox';
      } else if (
        (tag === 'input' && inputType !== 'submit' && inputType !== 'button' && inputType !== 'reset') ||
        tag === 'textarea' ||
        role === 'textbox' ||
        role === 'searchbox'
      ) {
        componentType = 'input';
      } else if (tag === 'a' || role === 'link') {
        const hasCardStructure =
          el.querySelector('h1, h2, h3, h4, h5, h6, strong, p, article, img') !== null &&
          (el.innerText || '').trim().length > 24;
        if (region === 'primary-nav' || region === 'sidebar-nav' || region === 'top-bar') {
          componentType = hasCardStructure ? 'card-link' : 'nav-link';
        } else if (hasCardStructure) {
          componentType = 'card-link';
        } else {
          componentType = 'link';
        }
      } else if (
        tag === 'button' ||
        role === 'button' ||
        (tag === 'input' && (inputType === 'submit' || inputType === 'button' || inputType === 'reset'))
      ) {
        const visibleText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const hasIconChild = el.querySelector('svg, img, i, [class*="icon"]') !== null;
        if (visibleText.length <= 2 && hasIconChild) {
          componentType = 'icon-button';
        } else {
          componentType = 'button';
        }
      } else if (role === 'heading' || /^h[1-6]$/.test(tag)) {
        componentType = 'heading';
      } else if (
        tag === 'p' ||
        typeof el.className === 'string' && /(kicker|subtitle|lead)/i.test(el.className)
      ) {
        componentType = 'text-block';
      }

      return {
        region,
        regionConfidence,
        unknownReason,
        componentType,
        containerPath,
        containerSelector,
        position,
        isFixedOrSticky,
        isOverlay,
        overlayType: detectedOverlayType,
        triggeredBy,
      };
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

    function resolveImplicitRole(el: Element): string | null {
      const explicit = el.getAttribute('role');
      if (explicit) return explicit.toLowerCase();
      const t = el.tagName.toLowerCase();
      if (t === 'button') return 'button';
      if (t === 'a' && el.hasAttribute('href')) return 'link';
      if (/^h[1-6]$/.test(t)) return 'heading';
      return null;
    }

    function querySelectorAllSafe(root: ParentNode, sel: string): HTMLElement[] {
      try {
        if (sel.includes(' >> ')) {
          const parts = sel.split(' >> ');
          let currentNodes: HTMLElement[] = [root as HTMLElement];
          for (const part of parts) {
            const trimmedPart = part.trim();
            const nthMatch = trimmedPart.match(/^nth=(\d+)$/);
            if (nthMatch) {
              const idx = Number(nthMatch[1]);
              currentNodes = idx >= 0 && idx < currentNodes.length ? [currentNodes[idx]] : [];
              continue;
            }
            const nextNodes: HTMLElement[] = [];
            for (const node of currentNodes) {
              nextNodes.push(...querySelectorAllSafe(node, trimmedPart));
            }
            currentNodes = nextNodes;
          }
          return currentNodes;
        }

        const textMatch = sel.match(/^(.*?):has-text\("((?:[^"\\]|\\.)*)"\)$/);
        if (textMatch) {
          const prefix = textMatch[1].trim() || '*';
          const textTarget = textMatch[2].replace(/\\"/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
          const nodes = Array.from(root.querySelectorAll<HTMLElement>(prefix));
          return nodes.filter((n) => {
            const txt = (getAccessibleName(n) || n.innerText || n.textContent || '')
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase();
            return txt === textTarget || txt.includes(textTarget);
          });
        }

        const roleMatch = sel.match(/^role=([a-zA-Z0-9_-]+)(?:\[name="((?:[^"\\]|\\.)*)"\])?$/);
        if (roleMatch) {
          const targetRole = roleMatch[1].toLowerCase();
          const nameTarget = roleMatch[2]
            ? roleMatch[2].replace(/\\"/g, '"').replace(/\s+/g, ' ').trim()
            : null;
          const allNodes = Array.from(root.querySelectorAll<HTMLElement>('*'));
          return allNodes.filter((n) => {
            const nRole = resolveImplicitRole(n) || '';
            if (nRole !== targetRole) return false;
            if (!nameTarget) return true;
            const acc = (getAccessibleName(n) || '').replace(/\s+/g, ' ').trim();
            return acc === nameTarget;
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
          const targetRole = resolveImplicitRole(targetEl);
          const candidates = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((c) => {
            const cRole = resolveImplicitRole(c);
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
                const targetRole = resolveImplicitRole(targetEl);
                inContainer = Array.from(container.querySelectorAll<HTMLElement>('*')).filter((c) => {
                  const cRole = resolveImplicitRole(c);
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

    // 3. Query target interactive, upload, heading, and intro-copy elements
    const interactiveQuery = [
      'summary',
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

    const contentQuery = [
      'h1',
      'h2',
      'h3',
      '[role="heading"]',
      '[class*="kicker"]',
      '[class*="subtitle"]',
      '[class*="lead"]',
      'h1 + p',
      'h2 + p',
      'h3 + p',
    ].join(', ');

    const interactiveNodeSet = new Set(
      Array.from(document.querySelectorAll<HTMLElement>(interactiveQuery))
    );
    const contentNodes = Array.from(document.querySelectorAll<HTMLElement>(contentQuery)).filter(
      (el) =>
        !interactiveNodeSet.has(el) &&
        !el.querySelector('button, a[href], input, select, textarea') &&
        (el.innerText || el.textContent || '').trim().length > 0
    );

    const candidateNodes = [...Array.from(interactiveNodeSet), ...contentNodes];

    const elementsToProcess = candidateNodes.filter((el) => {
      const isFileInput = el.tagName.toLowerCase() === 'input' && (el as HTMLInputElement).type === 'file';
      if (isFileInput) return true;
      return includeHidden || isElementVisible(el);
    });

    const elements = elementsToProcess.map((el, idx) => {
      const tag = el.tagName.toLowerCase();
      const role = resolveImplicitRole(el);
      const textParts = extractSpacedTextAndParts(el);
      const accName = textParts.fullText;
      const titleText = textParts.title;
      const descriptionText = textParts.description;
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
      const locInfo = detectLocationAndComponent(el, container);

      // Foreground Overlay detection
      let isForegroundOverlay = locInfo.isOverlay;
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
      const effectiveContainerSelector = locInfo.containerSelector || container?.selector;

      function addCandidate(
        strategy: CandidateSelector['strategy'],
        sel: string,
        textMatch?: string | null,
        playwrightExpression?: string
      ) {
        if (!sel || seen.has(sel)) return;
        seen.add(sel);
        const res = testSelector(el, strategy, sel, effectiveContainerSelector, textMatch);
        if (res) {
          if (playwrightExpression) {
            res.playwrightExpression = playwrightExpression;
          }
          if (strategy === 'region-scoped') {
            res.isUniqueInContainer = res.isUnique;
          }
          candidates.push(res);
        }
      }

      // 1. data-testid
      if (dataTestId) {
        addCandidate('data-testid', `[data-testid="${cssEscapeString(dataTestId)}"]`);
      }

      // 2. region-scoped selector (priority for elements inside a known region/landmark)
      if (effectiveContainerSelector && (role || accName || labelText || placeholder || elementId)) {
        const singleQuoteEscape = (v: string) => v.replace(/['\\]/g, '\\$&');
        let regionPrefixExpr = `page.locator('${singleQuoteEscape(effectiveContainerSelector)}')`;
        if (locInfo.region === 'modal' && effectiveContainerSelector.includes('dialog')) {
          regionPrefixExpr = `page.getByRole('dialog')`;
        }

        if (role && accName && !isSensitiveField) {
          const chainedSel = `${effectiveContainerSelector} >> role=${role}[name="${cssEscapeString(accName)}"]`;
          const pwExpr = `${regionPrefixExpr}.getByRole('${singleQuoteEscape(role)}', { name: '${singleQuoteEscape(accName)}' })`;
          addCandidate('region-scoped', chainedSel, accName, pwExpr);
        } else if (labelText && !isSensitiveField) {
          const typeSuffix = tag === 'input' && type ? `[type="${cssEscapeString(type)}"]` : '';
          const inner =
            elementId && isStableIdInternal(elementId)
              ? `#${CSS.escape(elementId)}`
              : el.hasAttribute('aria-label')
              ? `${tag}[aria-label="${cssEscapeString(labelText)}"]`
              : el.closest('label')
              ? `label:has-text("${cssEscapeString(labelText)}") >> ${tag}${typeSuffix}`
              : `${tag}[aria-label="${cssEscapeString(labelText)}"]`;
          const chainedSel = `${effectiveContainerSelector} >> ${inner}`;
          const pwExpr = `${regionPrefixExpr}.getByLabel('${singleQuoteEscape(labelText)}')`;
          addCandidate('region-scoped', chainedSel, labelText, pwExpr);
        } else if (placeholder && !isSensitiveField) {
          const chainedSel = `${effectiveContainerSelector} >> ${tag}[placeholder="${cssEscapeString(placeholder)}"]`;
          const pwExpr = `${regionPrefixExpr}.getByPlaceholder('${singleQuoteEscape(placeholder)}')`;
          addCandidate('region-scoped', chainedSel, null, pwExpr);
        } else if (accName && !isSensitiveField) {
          const textSnippet = accName.length > 72 ? accName.slice(0, 72).trimEnd() : accName;
          const chainedSel = `${effectiveContainerSelector} >> ${tag}:has-text("${cssEscapeString(textSnippet)}")`;
          const pwExpr = `${regionPrefixExpr}.getByText('${singleQuoteEscape(textSnippet)}')`;
          addCandidate('region-scoped', chainedSel, textSnippet, pwExpr);
        }
      }

      // 3. role + accessibleName
      if (role && accName) {
        addCandidate('role-name', `role=${role}[name="${cssEscapeString(accName)}"]`, accName);
      }

      // 4. label
      if (labelText && elementId) {
        addCandidate('label', `#${CSS.escape(elementId)}`);
      } else if (accName && el.getAttribute('aria-label')) {
        addCandidate('label', `[aria-label="${cssEscapeString(accName)}"]`);
      } else if (labelText && !isSensitiveField && el.closest('label')) {
        const typeSuffix = tag === 'input' && type ? `[type="${cssEscapeString(type)}"]` : '';
        addCandidate(
          'label',
          `label:has-text("${cssEscapeString(labelText)}") >> ${tag}${typeSuffix}`
        );
      }

      // 5. stable id
      if (isStableIdInternal(elementId)) {
        addCandidate('stable-id', `#${CSS.escape(elementId!)}`);
      }

      // 6. text
      if (accName && !isSensitiveField && (tag === 'button' || tag === 'a' || role === 'button')) {
        addCandidate('text', `${tag}:has-text("${cssEscapeString(accName)}")`, accName);
      }

      // 7. Container-scoped selector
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

      // 8. CSS Fallback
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

      // 9. Multi-match disambiguation:
      // (a) Try nearest card/group/row ancestor heading/title before positional nth=
      if (!candidates.some((c) => c.isUnique) && !isSensitiveField) {
        const baseTarget =
          role && accName
            ? `role=${role}[name="${cssEscapeString(accName)}"]`
            : type === 'file'
            ? 'input[type="file"]'
            : labelText && el.closest('label')
            ? `label:has-text("${cssEscapeString(labelText)}") >> ${tag}${type ? `[type="${cssEscapeString(type)}"]` : ''}`
            : accName
            ? `${tag}:has-text("${cssEscapeString(accName)}")`
            : candidates.find((c) => c.matchesTarget)?.selector.split(' >> ').pop() || tag;

        let groupAnc = el.parentElement;
        for (let depth = 0; depth < 6 && groupAnc && groupAnc !== document.body; depth++) {
          const tagA = groupAnc.tagName.toLowerCase();
          const clsA = typeof groupAnc.className === 'string' ? groupAnc.className : '';
          if (
            tagA === 'section' ||
            tagA === 'article' ||
            tagA === 'form' ||
            tagA === 'tr' ||
            tagA === 'li' ||
            tagA === 'fieldset' ||
            /(card|group|upload|row|item|panel|tile)/i.test(clsA)
          ) {
            const headingNode = groupAnc.querySelector<HTMLElement>(
              'h1, h2, h3, h4, h5, h6, legend, strong, [class*="title"], [class*="heading"]'
            );
            const headingText = (headingNode?.innerText || headingNode?.textContent || '')
              .replace(/\s+/g, ' ')
              .trim();
            if (headingText.length >= 2 && headingText.length <= 48 && !headingText.includes('"')) {
              const ancStep = buildNodeStepSelector(groupAnc);
              const scopedCardSel = `${ancStep}:has-text("${cssEscapeString(headingText)}") >> ${baseTarget}`;
              const checkMatches = querySelectorAllSafe(document, scopedCardSel);
              if (checkMatches.length === 1 && checkMatches[0] === el) {
                addCandidate('container-scoped', scopedCardSel, accName || labelText);
                break;
              }
            }
          }
          groupAnc = groupAnc.parentElement;
        }
      }

      // (b) If multiple identical items still match, emit exact Playwright >> nth=<i>
      if (!candidates.some((c) => c.isUnique)) {
        const bestMulti = candidates.find((c) => c.matchesTarget && c.matchCount > 1);
        if (bestMulti) {
          const multiMatches = querySelectorAllSafe(document, bestMulti.selector);
          const matchIdx = multiMatches.indexOf(el);
          if (matchIdx >= 0) {
            const nthSel = `${bestMulti.selector} >> nth=${matchIdx}`;
            const nthPwExpr = bestMulti.playwrightExpression
              ? `${bestMulti.playwrightExpression}.nth(${matchIdx})`
              : undefined;
            addCandidate(bestMulti.strategy, nthSel, null, nthPwExpr);
          }
        }
      }

      return {
        id: `elem-${idx + 1}`,
        identityText: isSensitiveField ? '' : (el.textContent || '').replace(/\s+/g, ' ').trim(),
        observationSelector: (() => {
          const parts: string[] = [];
          let node: Element | null = el;
          while (node) {
            const siblings = node.parentElement ? Array.from(node.parentElement.children).filter(s => s.tagName === node!.tagName) : [node];
            parts.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(node) + 1})`);
            node = node.parentElement;
          }
          return parts.join(' > ');
        })(),
        tag,
        role,
        accessibleName: accName,
        title: titleText,
        description: descriptionText,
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
        region: locInfo.region,
        regionConfidence: locInfo.regionConfidence,
        unknownReason: locInfo.unknownReason,
        componentType: locInfo.componentType,
        containerPath: locInfo.containerPath,
        containerSelector: locInfo.containerSelector,
        position: locInfo.position,
        isFixedOrSticky: locInfo.isFixedOrSticky,
        isOverlay: locInfo.isOverlay,
        overlayType: locInfo.overlayType,
        triggeredBy: locInfo.triggeredBy,
        isForegroundOverlay,
        overlayContext,
        candidatePreconditions: locInfo.triggeredBy
          ? [
              {
                selector: locInfo.triggeredBy,
                action: 'click' as const,
                triggerType: 'dropdown-controller' as const,
                menuContainerSelector: locInfo.containerSelector,
                sharedPreconditionGroup: locInfo.containerSelector
                  ? `menu-${locInfo.containerSelector}`
                  : undefined,
              },
            ]
          : undefined,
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
  }, { fId: frameId, includeHidden });
}

/**
 * Recursively scans a Playwright Page or Frame and its nested iframes.
 */
async function scanFrameRecursive(
  frame: Page | Frame,
  frameId: string,
  selector: string,
  depth: number,
  maxDepth: number,
  includeHidden = false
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

    const scanned = await scanDocumentContext(frame, frameId, includeHidden);
    const frameContextValue = isPage
      ? 'main'
      : frameName && frameName !== frameId
        ? frameName
        : frameUrl || frameId;
    const frameSelectorValue = isPage ? undefined : selector;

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
      elements: scanned.elements.map((e) => ({
        ...e,
        frameId,
        frameContext: frameContextValue,
        frameSelector: frameSelectorValue,
      })),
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
              maxDepth,
              includeHidden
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
      // A later response can change the page after the first click handler completes.
      queueMicrotask(() => updateFunctionalContexts());
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden', 'aria-expanded', 'aria-modal', 'role'],
    });

    const recordedInteractions: any[] = [];
    const seenInteractions = new Set<string>();
    const pendingContexts: Array<{ record: any; began: number; timer?: number }> = [];
    const focusedBefore = new WeakMap<HTMLElement, FunctionalStateSnapshot>();

    function safeObservation(raw: string): string | undefined {
      const value = raw.replace(/\s+/g, ' ').trim().slice(0, 100);
      if (!value || /(?:password|otp|token|secret|account|phone|email|address|\b\d{10,16}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(value)) return undefined;
      return value;
    }
    function generateCompactVisualScreenshot(stateLabel: string, activeSelector: string, textSnippet?: string): string {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        // Background
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 320, 180);
        // Header bar
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, 320, 28);
        ctx.fillStyle = '#64748b';
        ctx.font = '10px monospace';
        ctx.fillText('VESTMIND CAPTURE', 10, 18);
        // State badge
        const isVis = stateLabel.toLowerCase().includes('vis');
        ctx.fillStyle = isVis ? '#0d9488' : '#e11d48';
        ctx.fillRect(230, 6, 80, 16);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9px sans-serif';
        ctx.fillText(isVis ? '● VISIBLE' : '○ HIDDEN', 240, 18);
        // Target outline box
        ctx.strokeStyle = isVis ? '#14b8a6' : '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(12, 38, 296, 128);
        ctx.fillStyle = isVis ? 'rgba(20, 184, 166, 0.08)' : 'rgba(148, 163, 184, 0.04)';
        ctx.fillRect(12, 38, 296, 128);
        // Selector text
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 11px monospace';
        const displaySelector = activeSelector.length > 36 ? activeSelector.slice(0, 34) + '...' : activeSelector;
        ctx.fillText(displaySelector, 22, 60);
        // Snippet text preview
        if (textSnippet) {
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '10px sans-serif';
          const line1 = textSnippet.slice(0, 42);
          const line2 = textSnippet.length > 42 ? textSnippet.slice(42, 84) : '';
          ctx.fillText(line1, 22, 85);
          if (line2) ctx.fillText(line2, 22, 102);
        }
        ctx.fillStyle = '#64748b';
        ctx.font = '9px monospace';
        ctx.fillText(`Recorded @ ${Math.round(performance.now() - startTime)}ms`, 22, 148);
        // Convert downscaled and compressed to high-efficiency format (webp if supported, or jpeg 20%)
        const webpUrl = canvas.toDataURL('image/webp', 0.2);
        return webpUrl.startsWith('data:image/webp') ? webpUrl : canvas.toDataURL('image/jpeg', 0.2);
      } catch {
        return '';
      }
    }

    function functionalSnapshot(targetSelector?: string): FunctionalStateSnapshot {
      const elements: FunctionalElementState[] = [];
      const nodes = document.querySelectorAll<HTMLElement>('[data-testid], [data-test], [id], [role="dialog"], [role="alert"], [role="status"], [aria-live], dialog, output, h1, h2, h3, input, textarea, select');
      let primarySnippet: string | undefined;
      let primaryVisible = false;
      for (const el of Array.from(nodes).slice(0, 250)) {
        if (elements.length >= 100) break;
        const tag = el.tagName.toLowerCase();
        const testId = el.getAttribute('data-testid') || el.getAttribute('data-test');
        const selector = testId ? `[${el.hasAttribute('data-testid') ? 'data-testid' : 'data-test'}="${CSS.escape(testId)}"]`
          : el.id && !/^(ember|react|ng|svelte)-|^\d+$/.test(el.id) ? `#${CSS.escape(el.id)}`
          : el.getAttribute('aria-label') ? `${tag}[aria-label="${CSS.escape(el.getAttribute('aria-label')!)}"]`
          : buildSimpleSelector(el);
        if (/(?:password|otp|token|secret|account|phone|mobile|email|address|\b\d{10,16}\b)/i.test(selector)) continue;
        let unique = false;
        try { unique = document.querySelectorAll(selector).length === 1; } catch {}
        const fragile = (!testId && !el.id && !el.getAttribute('aria-label')) || !unique;
        const text = safeObservation(el.innerText || el.textContent || '');
        const privateField = /(?:password|otp|token|secret|account|phone|mobile|email|address|full.?name|first.?name|last.?name|dob|birth|balance|portfolio|holding|income|salary)/i.test(`${selector} ${el.getAttribute('name') || ''} ${el.getAttribute('aria-label') || ''}`);
        const value = /^(input|textarea|select)$/.test(tag) && !privateField && !['password','email','tel'].includes((el as HTMLInputElement).type) ? safeObservation((el as HTMLInputElement).value || '') : undefined;
        const visible = isElementVisible(el);
        const disabled = (el as any).disabled === true || el.getAttribute('aria-disabled') === 'true';
        const enabled = !disabled;
        const checked = typeof (el as HTMLInputElement).checked === 'boolean' ? (el as HTMLInputElement).checked : undefined;
        let geometry: FunctionalElementGeometry | undefined = undefined;
        try {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 || rect.height > 0) {
            geometry = {
              x: Math.round(rect.x + (window.scrollX || window.pageXOffset || 0)),
              y: Math.round(rect.y + (window.scrollY || window.pageYOffset || 0)),
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            };
          }
        } catch {}
        elements.push({
          selector,
          frameId: fId,
          role: el.getAttribute('role') || tag,
          visible,
          inDom: true,
          enabled,
          ...(checked !== undefined ? { checked } : {}),
          ...(text ? { text } : {}),
          ...(value !== undefined ? { value } : {}),
          fragile,
          ...(geometry ? { geometry } : {})
        });
        if (targetSelector && (selector === targetSelector || (el.id && targetSelector === `#${el.id}`))) {
          primarySnippet = text;
          primaryVisible = visible;
        }
      }
      const screenshot = targetSelector ? generateCompactVisualScreenshot(primaryVisible ? 'visible' : 'hidden', targetSelector, primarySnippet) : undefined;
      const viewport: FunctionalViewportContext = {
        width: window.innerWidth || document.documentElement.clientWidth || 1280,
        height: window.innerHeight || document.documentElement.clientHeight || 720,
        scrollX: Math.round(window.scrollX || window.pageXOffset || 0),
        scrollY: Math.round(window.scrollY || window.pageYOffset || 0),
        devicePixelRatio: window.devicePixelRatio || 1
      };
      return {
        url: location.origin === 'null' ? location.href.split(/[?#]/)[0] : `${location.origin}${location.pathname}`,
        observedAtMs: Math.round(performance.now() - startTime),
        elements,
        viewport,
        ...(screenshot ? { screenshot } : {})
      };
    }
    function updateFunctionalContexts() {
      const now = performance.now();
      for (const item of pendingContexts) {
        if (now - item.began > 6000) continue;
        if (item.timer) clearTimeout(item.timer);
        item.timer = window.setTimeout(() => {
          try { item.record.functionalContext.after = functionalSnapshot(item.record?.selector); item.record.functionalContext.observation = 'settled'; } catch {}
        }, 180);
      }
    }
    function attachFunctionalContext(record: any, before: FunctionalStateSnapshot, selector: string) {
      for (const prior of pendingContexts.splice(0)) {
        if (prior.timer) clearTimeout(prior.timer);
        try { prior.record.functionalContext.after = before; prior.record.functionalContext.observation = 'settled'; } catch {}
      }
      const safeSelector = /(?:password|otp|token|secret|account|phone|mobile|email|address|\b\d{10,16}\b)/i.test(selector) ? '[data-review-required]' : selector;
      record.functionalContext = { before, locatorCandidates: [{ selector: safeSelector, fragile: !before.elements.some(el => el.selector === safeSelector && !el.fragile), reason: 'Recorder selector; compare with discovery candidates before use' }], observation: 'pending' };
      const item = { record, began: performance.now(), timer: undefined as number | undefined };
      pendingContexts.push(item);
      // Final bounded observation also catches input changes with no DOM mutation.
      item.timer = window.setTimeout(() => { try { record.functionalContext.after = functionalSnapshot(record?.selector); record.functionalContext.observation = 'settled'; } catch {} }, 700);
      window.setTimeout(() => { if (item.timer) clearTimeout(item.timer); const index = pendingContexts.indexOf(item); if (index >= 0) pendingContexts.splice(index, 1); }, 6200);
    }

    function buildInteractionSelector(el: HTMLElement): { selector: string; accessibleName: string } {
      const tag = el.tagName.toLowerCase();
      const rawAria = (el.getAttribute('aria-label') || '').trim();
      const testId = el.getAttribute('data-testid') || el.getAttribute('data-test');
      if (testId) {
        return { selector: `[data-testid="${CSS.escape(testId)}"]`, accessibleName: testId };
      }
      if (el.id && !/^[0-9]+$/.test(el.id) && !/^(ember|svelte|ng|react)-/.test(el.id)) {
        return { selector: `#${CSS.escape(el.id)}`, accessibleName: el.id };
      }

      // Check if element is a holding item in an ordered or un-ordered holdings list (e.g. li.is-openable, li[data-holding])
      if (tag === 'li' && (el.classList.contains('is-openable') || el.hasAttribute('data-holding'))) {
        const allHoldings = Array.from(document.querySelectorAll<HTMLElement>('li.is-openable, li[data-holding]'));
        const idx = allHoldings.indexOf(el);
        if (idx !== -1) {
          const itemNum = idx + 1;
          const posSelector = `li.is-openable >> nth=${idx}`;
          return {
            selector: posSelector,
            accessibleName: `Holding item ${itemNum}`,
          };
        }
      }

      // Disambiguate form inputs/textareas/selects using labels, placeholders, aria-describedby, or preceding heading/question prompt
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        const inputType = (el as HTMLInputElement).type || 'text';
        const nameAttr = el.getAttribute('name');
        if (nameAttr && !/^(data-v-|data-react|data-timestamp|data-idx)/i.test(nameAttr)) {
          return { selector: `${tag}[name="${CSS.escape(nameAttr)}"]`, accessibleName: nameAttr };
        }
        const placeholder = el.getAttribute('placeholder');
        if (placeholder && placeholder.trim() && placeholder.length < 50) {
          const cleanPh = placeholder.trim().replace(/\s+/g, ' ');
          return { selector: `${tag}[placeholder="${cleanPh.replace(/"/g, '\\"')}"]`, accessibleName: cleanPh };
        }

        // Associated label via for="id"
        if (el.id) {
          try {
            const label = document.querySelector<HTMLElement>(`label[for="${CSS.escape(el.id)}"]`);
            if (label) {
              const labelText = (label.innerText || label.textContent || '').trim().replace(/\s+/g, ' ');
              if (labelText) {
                return { selector: `#${CSS.escape(el.id)}`, accessibleName: labelText.slice(0, 50) };
              }
            }
          } catch {}
        }

        // Closest enclosing label or field container (e.g. <label>...<input/></label> or fieldset)
        const parentLabel = el.closest('label');
        if (parentLabel) {
          const labelText = (parentLabel.innerText || parentLabel.textContent || '').trim().replace(/\s+/g, ' ');
          if (labelText && labelText.length <= 60) {
            return { selector: `label:has-text("${labelText.slice(0, 40).replace(/"/g, '\\"')}") >> ${tag}`, accessibleName: labelText.slice(0, 50) };
          }
        }

        // Find preceding or surrounding question / heading / prompt (e.g. "What this money is for", "Lump sum to start with", "Household spending")
        const questionPromptEl = el.closest('fieldset, .form-group, .field, .vmb-field, section, div:has(> input), div:has(> textarea)') || el.parentElement;
        if (questionPromptEl) {
          const headingOrLabel = questionPromptEl.querySelector<HTMLElement>('legend, label, h1, h2, h3, h4, h5, h6, strong, p.question, p.title, [class*="label"], [class*="question"], [class*="title"]');
          if (headingOrLabel && headingOrLabel !== el) {
            const promptText = (headingOrLabel.innerText || headingOrLabel.textContent || '').trim().replace(/\s+/g, ' ');
            if (promptText && promptText.length <= 70) {
              const cleanPrompt = cleanVolatileData(promptText) || promptText;
              // Check if heading has an ID or container has an ID
              if (questionPromptEl.id) {
                return {
                  selector: `#${CSS.escape(questionPromptEl.id)} >> ${tag}`,
                  accessibleName: cleanPrompt.slice(0, 50)
                };
              }
              const shortPrompt = cleanPrompt.slice(0, 35).replace(/"/g, '\\"');
              return {
                selector: `div:has(> :text-matches("${shortPrompt}", "i")) >> ${tag}, label:has-text("${shortPrompt}") >> ${tag}, :text("${shortPrompt}") >> xpath=ancestor::div[1]//${tag}`,
                accessibleName: cleanPrompt.slice(0, 50)
              };
            }
          }
        }

        // Positional fallback within the dialog or form if multiple inputs exist
        const container = el.closest('dialog, [role="dialog"], form, main, #workspace') || document.body;
        const allInputsInContainer = Array.from(container.querySelectorAll<HTMLElement>(tag));
        if (allInputsInContainer.length > 1) {
          const idx = allInputsInContainer.indexOf(el);
          if (idx !== -1) {
            const containerPrefix = container.id ? `#${CSS.escape(container.id)} >> ` : (container.getAttribute('role') === 'dialog' ? 'div[role="dialog"] >> ' : '');
            return {
              selector: `${containerPrefix}${tag} >> nth=${idx}`,
              accessibleName: `${tag} field ${idx + 1}`
            };
          }
        }
      }

      for (const attr of Array.from(el.attributes)) {
        // Skip purely numeric data attributes (like data-holding="118812") because they don't give a readable instrument name
        if (attr.name.startsWith('data-') && !/^(data-v-|data-react|data-timestamp|data-idx)/i.test(attr.name) && attr.value && attr.value.length < 40 && !/^\d+$/.test(attr.value)) {
          return { selector: `${tag}[${attr.name}="${CSS.escape(attr.value)}"]`, accessibleName: attr.value };
        }
      }

      // Check if element has an application-level title/name child element (e.g. .vmb-tile-name, .title, h1-h6)
      const semanticTitleEl = el.querySelector<HTMLElement>('.vmb-tile-name, [class*="-name"], [class*="-title"], h1, h2, h3, h4, h5, h6, strong');
      const semanticTitle = semanticTitleEl ? (semanticTitleEl.innerText || semanticTitleEl.textContent || '').trim().replace(/\s+/g, ' ') : '';

      const rawText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();

      // Clean volatile user/market data: strip numbers, currencies (₹, $, €, £), percentages, and dates
      function cleanVolatileData(text: string): string {
        return text
          .replace(/[₹$€£]\s*[0-9,.]+/g, '')
          .replace(/[0-9]+([.,][0-9]+)?%/g, '')
          .replace(/\b[0-9]+([.,][0-9]+)?\b/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      }

      const stableText = semanticTitle || cleanVolatileData(rawAria) || cleanVolatileData(rawText) || rawText;
      const cleanName = (semanticTitle || rawAria || stableText || rawText).slice(0, 50);

      // Prefer semantic title or stable text if available
      if (semanticTitle && tag === 'button') {
        const firstClass = el.className && typeof el.className === 'string'
          ? el.className.split(/\s+/).find((c) => c && !c.includes(':') && !/^[0-9]/.test(c) && !c.startsWith('is-') && !c.startsWith('ng-'))
          : '';
        if (firstClass) {
          return { selector: `${tag}.${CSS.escape(firstClass)}:has-text("${semanticTitle.replace(/"/g, '\\"')}")`, accessibleName: semanticTitle };
        }
        return { selector: `button:has-text("${semanticTitle.replace(/"/g, '\\"')}")`, accessibleName: semanticTitle };
      }

      // Prefer semantic text or class-based selectors over over-escaped aria-label
      if (tag === 'button' && stableText && stableText.length <= 40) {
        return { selector: `button:has-text("${stableText.replace(/"/g, '\\"')}")`, accessibleName: stableText };
      }
      if (tag === 'a' && stableText && stableText.length <= 40) {
        return { selector: `a:has-text("${stableText.replace(/"/g, '\\"')}")`, accessibleName: stableText };
      }
      if (rawAria && rawAria.length <= 40 && !rawAria.includes('\\')) {
        const cleanAria = cleanVolatileData(rawAria) || rawAria;
        return { selector: `${tag}[aria-label="${cleanAria.replace(/"/g, '\\"')}"]`, accessibleName: cleanAria };
      }
      if (el.className && typeof el.className === 'string') {
        const firstClass = el.className.split(/\s+/).find((c) => c && !c.includes(':') && !/^[0-9]/.test(c) && !c.startsWith('is-') && !c.startsWith('ng-'));
        if (firstClass) {
          if (stableText && stableText.length <= 50) {
            return { selector: `${tag}.${CSS.escape(firstClass)}:has-text("${stableText.slice(0, 30).replace(/"/g, '\\"')}")`, accessibleName: cleanName || firstClass };
          }
          return { selector: `${tag}.${CSS.escape(firstClass)}`, accessibleName: cleanName || firstClass };
        }
      }
      return { selector: buildSimpleSelector(el), accessibleName: cleanName || tag };
    }

    const isIgnoredElement = (el: HTMLElement | null, ev?: Event) => {
      if (!el) return true;
      if (el.tagName && (el.tagName.toLowerCase() === 'body' || el.tagName.toLowerCase() === 'html')) return true;
      if (el.id === 'vestmind-recorder-dock-host' || el.id === 'vestmind-recorder-highlight' || el.id === 'vestmind-recorder-tooltip') return true;
      if (el.closest('#vestmind-recorder-dock-host, #vestmind-recorder-highlight, #vestmind-recorder-tooltip')) return true;
      if (ev && typeof (ev as any).composedPath === 'function') {
        const path = (ev as any).composedPath();
        if (Array.isArray(path)) {
          for (let i = 0; i < path.length; i++) {
            const n = path[i];
            if (n && (n.id === 'vestmind-recorder-dock-host' || n.id === 'vestmind-recorder-highlight' || n.id === 'vestmind-recorder-tooltip')) {
              return true;
            }
          }
        }
      }
      return false;
    };

    const isAssertionPickingActive = () => {
      try {
        const topState = (window.top as any)?.__vestmindRecorderState || (window as any).__vestmindRecorderState;
        const topPicking = (window.top as any)?.__vestmindPickingMode || (window as any).__vestmindPickingMode;
        if (topPicking) return true;
        if (topState && topState.startsWith('assert_')) return true;
        return false;
      } catch {
        const localPicking = (window as any).__vestmindPickingMode;
        const localState = (window as any).__vestmindRecorderState;
        return Boolean(localPicking || (localState && localState.startsWith('assert_')));
      }
    };

    const getActivePickingMode = (): string | null => {
      try {
        const topState = (window.top as any)?.__vestmindRecorderState || (window as any).__vestmindRecorderState;
        if (topState && topState.startsWith('assert_')) return topState;
        return (window as any).__vestmindRecorderState?.startsWith('assert_') ? (window as any).__vestmindRecorderState : null;
      } catch {
        return (window as any).__vestmindRecorderState?.startsWith('assert_') ? (window as any).__vestmindRecorderState : null;
      }
    };

    // If running inside an iframe, listen for messages from parent dock
    if (window !== window.top) {
      window.addEventListener('message', (ev) => {
        try {
          const data = ev.data;
          if (data && typeof data === 'object') {
            if (data.type === 'vestmind-recorder-set-mode') {
              (window as any).__vestmindRecorderState = data.mode || 'normal';
              (window as any).__vestmindPickingMode = Boolean(data.mode);
            } else if (data.type === 'vestmind-recorder-set-sample-mode') {
              (window as any).__vestmindSampleMode = Boolean(data.sampleMode);
            } else if (data.type === 'vestmind-recorder-detect-form') {
              if (typeof (window as any).__vestmindDetectAllQuestions === 'function') {
                (window as any).__vestmindDetectAllQuestions();
              }
            }
          }
        } catch {}
      }, false);
    }

    const notifyHudStep = (rawName: string, kind: string) => {
      try {
        if (typeof (window as any).__vestmindRecordAction === 'function') {
          (window as any).__vestmindRecordAction();
        }
        if ((window as any).__vestmindHud?.addStep) {
          (window as any).__vestmindHud.addStep(rawName, kind);
        } else if (window.top && (window.top as any).__vestmindHud?.addStep) {
          (window.top as any).__vestmindHud.addStep(rawName, kind);
        }
      } catch {}
    };

    // Global Assertion Picking inside Frames
    const inspectorClickListener = (e: MouseEvent) => {
      const mode = getActivePickingMode();
      if (!mode) return;

      const target = e.target as HTMLElement | null;
      if (!target || isIgnoredElement(target, e)) return;

      e.preventDefault();
      e.stopPropagation();
      if (typeof (e as any).stopImmediatePropagation === 'function') {
        (e as any).stopImmediatePropagation();
      }

      const info = buildInteractionSelector(target);
      const rawName = info.accessibleName || target.getAttribute('aria-label') || target.tagName.toLowerCase();
      const textContent = (target.innerText || target.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80);

      const assertionPayload = {
        kind: mode === 'assert_hidden' ? 'hidden' : mode === 'assert_text' ? 'text' : 'visible',
        target: info.selector,
        pattern: mode === 'assert_text' ? textContent : undefined,
        name: rawName,
        frame: fId === 'main' ? undefined : fId
      };

      // 1. Reset local picking mode
      (window as any).__vestmindRecorderState = 'normal';
      (window as any).__vestmindPickingMode = false;

      // 2. Dispatch to top window via direct call or postMessage
      try {
        if (typeof (window as any).__vestmindAddAssertion === 'function') {
          (window as any).__vestmindAddAssertion(assertionPayload);
        } else if (window.top && typeof (window.top as any).__vestmindAddAssertion === 'function') {
          (window.top as any).__vestmindAddAssertion(assertionPayload);
        }
      } catch {}

      try {
        if (window !== window.top) {
          window.top?.postMessage({
            type: 'vestmind-recorder-assertion-captured',
            assertion: assertionPayload
          }, '*');
        }
      } catch {}

      // 3. Attach directly to local recorder monitor as well if present
      if (recordedInteractions.length === 0) {
        recordedInteractions.push({
          name: 'Initial Page State',
          action: 'initial-check',
          selector: info.selector || 'body',
          frame: fId === 'main' ? undefined : fId,
          timestampMs: 0,
          manualAssertions: []
        });
      }
      const last = recordedInteractions[recordedInteractions.length - 1];
      if (!last.manualAssertions) last.manualAssertions = [];
      const isDuplicate = last.manualAssertions.some((existing: any) =>
        existing.kind === assertionPayload.kind &&
        existing.target === assertionPayload.target &&
        existing.frame === assertionPayload.frame &&
        existing.attribute === (assertionPayload as any).attribute &&
        existing.pattern === assertionPayload.pattern
      );
      if (!isDuplicate) {
        last.manualAssertions.push({
          kind: assertionPayload.kind,
          target: assertionPayload.target,
          pattern: assertionPayload.pattern,
          name: assertionPayload.name,
          frame: assertionPayload.frame,
          criterion: { source: 'user-defined', verified: true }
        });
      }
    };

    window.addEventListener('click', inspectorClickListener, true);

    const clickListener = (e: MouseEvent) => {
      try {
        // If the user is currently in inspector/assertion picking mode, do not record this as a click action
        if (isAssertionPickingActive()) {
          return;
        }

        const target = e.target as HTMLElement | null;
        if (!target || isIgnoredElement(target, e)) return;
        const interactiveEl = target.closest('button, a, input, select, textarea, [role="button"], [role="tab"], [role="link"], [role="checkbox"], [role="menuitem"], summary') as HTMLElement | null || target;
        if (isIgnoredElement(interactiveEl, e)) return;
        const info = buildInteractionSelector(interactiveEl);
        // If this click is on a close button inside a modal/sheet (e.g. × / Close)
        // and the previous recorded interaction opened this modal, nest it into that interaction rather than creating a separate disconnected action
        const insideDialog = interactiveEl.closest('dialog[open], [role="dialog"], .modal, .vmb-sheet, #vmbSheet, [aria-modal="true"]');
        const isDismissButton = insideDialog && (
          interactiveEl.matches('button.vmb-sheet-close, button.close, [data-dismiss], [data-close], [aria-label*="close" i]') ||
          (interactiveEl.innerText || interactiveEl.textContent || '').trim() === '×' ||
          /close/i.test(interactiveEl.getAttribute('aria-label') || '')
        );

        if (isDismissButton && recordedInteractions.length > 0) {
          const lastInteraction = recordedInteractions[recordedInteractions.length - 1];
          // Attach as teardown / closeAction of the opener
          lastInteraction.closeAction = {
            action: 'click',
            selector: info.selector,
            frame: fId === 'main' ? undefined : fId,
            waitMs: 300,
          };
          return;
        }

        const dedupeKey = `click:${fId}:${info.selector}`;
        const lastAction = recordedInteractions[recordedInteractions.length - 1];
        const isRepeatedImmediateClick = lastAction && lastAction.action === 'click' && lastAction.selector === info.selector && (lastAction.frame || 'main') === (fId === 'main' ? 'main' : fId);

        if (!isRepeatedImmediateClick) {
          seenInteractions.add(dedupeKey);
          const rawName = info.accessibleName || interactiveEl.tagName.toLowerCase();

          // Check if option sampling mode is active or user clicked an option button
          const isSampleMode = Boolean((window as any).__vestmindSampleMode || (window.top as any)?.__vestmindSampleMode);
          
          // Never treat top-level navigation, sidebar, or global toolbar buttons as questionnaire options
          const isGlobalNavOrUtility = interactiveEl.closest('nav, aside, header, footer, #studioInsightTabs, .vmb-sidebar, #vm-sidebar, [role="navigation"]');

          let questionContainer: HTMLElement | null = null;
          let questionPrompt: string | undefined = undefined;
          let detectedSiblingOptions: string[] = [];

          // Only treat as an option click if the clicked element is an actual button, radio, tab, or chip (not a text input or general link)
          const isClickableOption = !isGlobalNavOrUtility && interactiveEl.matches('button, [role="button"], [role="radio"], [role="tab"], input[type="radio"] + label, [class*="chip"], [class*="choice"], [class*="option"]') &&
            !interactiveEl.matches('input[type="text"], input[type="number"], textarea, input:not([type="radio"]):not([type="checkbox"]):not([type="button"]):not([type="submit"])');

          if (isClickableOption || isSampleMode) {
            // Find the closest question block
            // In VestStudio modal questions, choices live inside div[role="radiogroup"], div.basic-part, or fieldset.basic-q
            let curr: HTMLElement | null = interactiveEl.parentElement;
            while (curr && curr !== document.body && curr !== document.documentElement) {
              const tag = curr.tagName.toLowerCase();
              const cls = curr.className && typeof curr.className === 'string' ? curr.className.toLowerCase() : '';
              const role = curr.getAttribute('role') || '';

              if (tag === 'nav' || tag === 'aside' || tag === 'header' || cls.includes('sidebar') || cls.includes('navbar')) {
                break;
              }

              if (
                role === 'radiogroup' ||
                cls.includes('radiogroup') ||
                cls.includes('choice-row') ||
                cls.includes('basic-part') ||
                cls.includes('basic-q') ||
                tag === 'fieldset' ||
                cls.includes('question') ||
                cls.includes('survey-card') ||
                cls.includes('quiz-card') ||
                cls.includes('step-card') ||
                (cls.includes('card') && !cls.includes('layout') && !cls.includes('dashboard'))
              ) {
                questionContainer = curr;
                break;
              }

              curr = curr.parentElement;
            }

            // If found a radiogroup/part container, see if we can resolve its prompt from itself, its sibling label, or parent fieldset
            if (questionContainer) {
              let promptEl = questionContainer.querySelector('legend, h1, h2, h3, h4, [class*="prompt"], [class*="question-title"], [class*="part-label"], [class*="title"], strong');
              if (!promptEl && questionContainer.parentElement) {
                promptEl = questionContainer.parentElement.querySelector('legend, h1, h2, h3, h4, [class*="prompt"], [class*="part-label"], p.basic-part-label, strong');
              }
              if (!promptEl && questionContainer.closest('fieldset')) {
                promptEl = questionContainer.closest('fieldset')!.querySelector('legend, h1, h2, h3, h4, p, strong');
              }

              if (promptEl) {
                const text = (promptEl.textContent || '').trim().replace(/\s+/g, ' ');
                if (text.length >= 3 && text.length <= 140) {
                  questionPrompt = text;
                }
              }

              // Specifically query BUTTONS and radio labels inside the question card/radiogroup, NOT input placeholders or table cells
              const optionElements = Array.from(questionContainer.querySelectorAll<HTMLElement>(
                'button, [role="radio"], [role="button"], input[type="radio"] + label, label[for], [class*="chip"], [class*="choice-btn"]'
              ));

              const seenOptions = new Set<string>();
              for (const btn of optionElements) {
                // Ignore navigation/utility buttons and close buttons
                if (btn.matches('.close, [aria-label*="close" i], [aria-label*="dismiss" i], button.btn-finish, button.btn-undo, [class*="nav-"], [class*="tab-"]')) continue;

                // Extract the clean button label (prefer aria-label, data-label, or direct button text)
                const btnLabel = (btn.getAttribute('data-label') || btn.getAttribute('data-value') || btn.innerText || btn.textContent || '').trim().replace(/\s+/g, ' ');

                // Discard empty text, huge paragraphs, navigation triggers, or input placeholders
                if (
                  btnLabel &&
                  btnLabel.length >= 1 &&
                  btnLabel.length <= 60 &&
                  !/^(next|back|submit|cancel|done|close|continue|proceed|save|show table|hide table)$/i.test(btnLabel) &&
                  !/^(or type your answer|in rupees|or type it|what would you like to spend|or type the amount)/i.test(btnLabel) &&
                  !seenOptions.has(btnLabel.toLowerCase())
                ) {
                  seenOptions.add(btnLabel.toLowerCase());
                  detectedSiblingOptions.push(btnLabel);
                }
              }
            }
          }

          // Extract clicked button label
          const clickedLabel = (interactiveEl.getAttribute('data-label') || interactiveEl.getAttribute('data-value') || rawName).trim();
          if (
            isClickableOption &&
            clickedLabel &&
            !/^(or type your answer|in rupees|or type it)/i.test(clickedLabel) &&
            !detectedSiblingOptions.some(o => o.toLowerCase() === clickedLabel.toLowerCase())
          ) {
            detectedSiblingOptions.unshift(clickedLabel);
          }

          // Trigger auto-option sampling whenever multiple sibling options exist in the radiogroup/fieldset
          const shouldSample = !isGlobalNavOrUtility && (isSampleMode || detectedSiblingOptions.length >= 2);

          // Pre-capture element characteristics
          const initialAriaExpanded = interactiveEl.getAttribute('aria-expanded');
          const initialAriaSelected = interactiveEl.getAttribute('aria-selected');
          const initialOpenDialogs = Array.from(document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"], .modal, .vmb-sheet, [aria-modal="true"]'));

          const before = functionalSnapshot(info.selector);
          const record: any = {
            name: `Click ${rawName}`,
            action: 'click',
            selector: info.selector,
            frame: fId === 'main' ? undefined : fId,
            timestampMs: Math.round(performance.now() - startTime),
            ...(shouldSample ? {
              isOptionSample: true,
              questionGroup: questionPrompt,
              optionValue: rawName,
              sampleOptions: detectedSiblingOptions.length ? detectedSiblingOptions : [rawName]
            } : {})
          };
          recordedInteractions.push(record);
          attachFunctionalContext(record, before, info.selector);
          notifyHudStep(
            shouldSample && detectedSiblingOptions.length >= 2
              ? `[Auto-Option] ${rawName} (${detectedSiblingOptions.length} choices detected)`
              : (shouldSample ? `[Option] ${rawName}` : rawName),
            shouldSample ? 'sample' : 'click'
          );

          // Observe post-click state after brief microtask/event-handling delay (~350ms)
          setTimeout(() => {
            try {
              // 1. Did the clicked element disappear? (e.g. Skip tour / Close modal)
              const stillInDom = document.contains(interactiveEl);
              const isStillVisible = stillInDom && isElementVisible(interactiveEl);
              if (!isStillVisible) {
                record.expectedState = {
                  selector: info.selector,
                  state: 'hidden',
                  ...(rawName ? { text: rawName } : {}),
                };
                return;
              }

              // 2. Did an aria-expanded state toggle to true?
              const currentAriaExpanded = interactiveEl.getAttribute('aria-expanded');
              if (currentAriaExpanded === 'true' && initialAriaExpanded !== 'true') {
                record.expectedState = {
                  selector: info.selector,
                  state: 'expanded',
                };
                return;
              }

              // 3. Did an aria-selected state toggle to true (tab/pill)?
              const currentAriaSelected = interactiveEl.getAttribute('aria-selected');
              if (currentAriaSelected === 'true' && initialAriaSelected !== 'true') {
                record.expectedState = {
                  selector: info.selector,
                  state: 'selected',
                };
                return;
              }

              // 4. Did a new modal, drawer, or sheet appear in the DOM?
              const currentDialogs = Array.from(document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"], .modal, .vmb-sheet, #vmbSheet, [aria-modal="true"]'));
              const newDialog = currentDialogs.find(d => !initialOpenDialogs.includes(d) && isElementVisible(d));
              if (newDialog) {
                const heading = newDialog.querySelector<HTMLElement>('h1, h2, h3, h4, #vmbSheetTitle, strong');
                const headText = heading ? (heading.innerText || heading.textContent || '').trim().replace(/\s+/g, ' ') : '';
                const diagSelector = newDialog.id ? `#${CSS.escape(newDialog.id)}` : (heading && heading.id ? `#${CSS.escape(heading.id)}` : 'div[role="dialog"]');
                record.expectedState = {
                  selector: (heading && heading.id) ? `#${CSS.escape(heading.id)}` : diagSelector,
                  state: 'visible',
                  ...(headText ? { text: headText.slice(0, 80) } : {}),
                };

                // Find close/dismiss button inside the newly opened modal/sheet
                const closeBtn = newDialog.querySelector<HTMLElement>(
                  'button[aria-label="Close"], button[aria-label*="close" i], button.vmb-sheet-close, button.close, button:has-text("×"), [data-dismiss], [data-close]'
                ) || Array.from(newDialog.querySelectorAll<HTMLElement>('button')).find(b => (b.innerText || b.textContent || '').trim() === '×');

                if (closeBtn) {
                  const closeInfo = buildInteractionSelector(closeBtn);
                  record.closeAction = {
                    action: 'click',
                    selector: closeInfo.selector,
                    frame: fId === 'main' ? undefined : fId,
                    waitMs: 300,
                  };
                } else {
                  // Fallback: press Escape to close dialog
                  record.closeAction = {
                    action: 'press',
                    value: 'Escape',
                    frame: fId === 'main' ? undefined : fId,
                    waitMs: 300,
                  };
                }
                return;
              }

              // 5. Default fallback: the element itself was clicked and remains visible
              record.expectedState = {
                selector: info.selector,
                state: 'visible',
                ...(rawName ? { text: rawName } : {}),
              };
            } catch {}
          }, 350);
        }
      } catch {}
    };

    const changeListener = (e: Event) => {
      try {
        if (isAssertionPickingActive()) return;
        const target = e.target as HTMLInputElement | HTMLTextAreaElement | null;
        if (!target || isIgnoredElement(target, e)) return;
        const tag = target.tagName ? target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea') {
          const type = (target as HTMLInputElement).type || '';
          if (type === 'password') return;
          const info = buildInteractionSelector(target);
          const dedupeKey = `type:${fId}:${info.selector}`;
          const rawName = info.accessibleName || target.name || tag;
          const typedVal = target.value ? target.value.slice(0, 50) : undefined;

          // If an interaction for this input was already created, update its typed value
          const existing = recordedInteractions.find(
            (r: any) => r.action === 'type' && r.selector === info.selector && (r.frame || 'main') === (fId === 'main' ? 'main' : fId)
          );
          if (existing) {
            existing.value = typedVal;
            if (existing.expectedState) {
              if (typedVal) existing.expectedState.value = typedVal;
              else delete existing.expectedState.value;
            }
            return;
          }

          if (!seenInteractions.has(dedupeKey)) {
            seenInteractions.add(dedupeKey);
            const record: any = {
              name: `Type into ${rawName}`,
              action: 'type',
              selector: info.selector,
              value: typedVal,
              frame: fId === 'main' ? undefined : fId,
              timestampMs: Math.round(performance.now() - startTime),
              expectedState: {
                selector: info.selector,
                state: 'visible',
                ...(typedVal ? { value: typedVal } : {}),
              },
            };
            recordedInteractions.push(record);
            attachFunctionalContext(record, focusedBefore.get(target) || functionalSnapshot(info.selector), info.selector);
            notifyHudStep(rawName, 'type');
          }
        }
      } catch {}
    };

    // One-Click Questionnaire & Form Auto-Detector
    (window as any).__vestmindDetectAllQuestions = () => {
      let detectedCount = 0;
      try {
        // Query visible fieldsets, radiogroups, and question parts
        const questionBlocks = Array.from(document.querySelectorAll<HTMLElement>(
          'fieldset, [role="radiogroup"], .basic-part, .basic-q, [data-key], [class*="question-card"], [class*="quiz-card"]'
        )).filter(el => isElementVisible(el));

        const seenPrompts = new Set<string>();

        for (const block of questionBlocks) {
          // Find prompt / question title
          let promptEl = block.querySelector('legend, h1, h2, h3, h4, p.basic-part-label, [class*="prompt"], [class*="title"], strong');
          if (!promptEl && block.parentElement) {
            promptEl = block.parentElement.querySelector('legend, h1, h2, h3, h4, p.basic-part-label, [class*="prompt"], strong');
          }
          const promptText = (promptEl?.textContent || '').trim().replace(/\s+/g, ' ');
          if (promptText.length < 3 || seenPrompts.has(promptText.toLowerCase())) continue;

          // Find selectable options inside this question block
          const optionBtns = Array.from(block.querySelectorAll<HTMLElement>(
            'button, [role="radio"], [role="button"], input[type="radio"] + label'
          )).filter(b => isElementVisible(b));

          const choices: { label: string; element: HTMLElement }[] = [];
          for (const btn of optionBtns) {
            if (btn.matches('.close, [aria-label*="close" i], button.btn-finish, button.btn-undo, [class*="nav-"], [class*="tab-"]')) continue;
            const label = (btn.getAttribute('data-label') || btn.getAttribute('data-value') || btn.innerText || btn.textContent || '').trim().replace(/\s+/g, ' ');
            if (
              label &&
              label.length >= 1 &&
              label.length <= 60 &&
              !/^(next|back|submit|cancel|done|close|continue|proceed|save|show table|hide table)$/i.test(label) &&
              !/^(or type your answer|in rupees|or type it|what would you like to spend|or type the amount)/i.test(label) &&
              !choices.some(c => c.label.toLowerCase() === label.toLowerCase())
            ) {
              choices.push({ label, element: btn });
            }
          }

          if (choices.length >= 2) {
            seenPrompts.add(promptText.toLowerCase());
            const firstChoice = choices[0];
            const info = buildInteractionSelector(firstChoice.element);
            const rawName = info.accessibleName || firstChoice.label;

            const record: any = {
              name: `Click ${rawName}`,
              action: 'click',
              selector: info.selector,
              frame: fId === 'main' ? undefined : fId,
              timestampMs: Math.round(performance.now() - startTime),
              isOptionSample: true,
              questionGroup: promptText,
              optionValue: firstChoice.label,
              sampleOptions: choices.map(c => c.label)
            };

            recordedInteractions.push(record);
            attachFunctionalContext(record, functionalSnapshot(info.selector), info.selector);
            notifyHudStep(`[⚡ Auto-Q] ${promptText.slice(0, 30)} (${choices.length} options)`, 'sample');
            detectedCount++;
          }

          // Check if there's an associated "Or type your answer" text input in this block
          const textInputs = Array.from(block.querySelectorAll<HTMLInputElement>('input[type="text"], input[type="number"], input:not([type])')).filter(i => isElementVisible(i));
          for (const inputEl of textInputs) {
            const inputInfo = buildInteractionSelector(inputEl);
            const inputName = inputInfo.accessibleName || inputEl.placeholder || inputEl.name || 'Custom Answer';
            const dedupeKey = `type:${fId}:${inputInfo.selector}`;
            if (!seenInteractions.has(dedupeKey)) {
              seenInteractions.add(dedupeKey);
              const defaultVal = inputEl.placeholder ? inputEl.placeholder.replace(/^e\.g\.\s*/i, '').trim() : '10000';
              const inputRecord: any = {
                name: `Type into ${inputName}`,
                action: 'type',
                selector: inputInfo.selector,
                value: defaultVal,
                frame: fId === 'main' ? undefined : fId,
                timestampMs: Math.round(performance.now() - startTime),
                expectedState: {
                  selector: inputInfo.selector,
                  state: 'visible',
                  value: defaultVal
                }
              };
              recordedInteractions.push(inputRecord);
              attachFunctionalContext(inputRecord, functionalSnapshot(inputInfo.selector), inputInfo.selector);
              notifyHudStep(`[⚡ Input] ${inputName.slice(0, 30)}`, 'type');
              detectedCount++;
            }
          }
        }
      } catch (err) {
        console.warn('Auto question scan error:', err);
      }
      return detectedCount;
    };

    window.addEventListener('focusin', event => { const target = event.target; if (target instanceof HTMLElement && target.matches('input, textarea, select')) focusedBefore.set(target, functionalSnapshot(target.id ? `#${target.id}` : target.tagName.toLowerCase())); }, true);
    window.addEventListener('click', clickListener, true);
    window.addEventListener('change', changeListener, true);
    window.addEventListener('input', changeListener, true);

    (window as any).__vestmindTemporalMonitor = {
      observer,
      startTime,
      mutations,
      transitions,
      recordedInteractions,
      snapshot: functionalSnapshot,
    };
  }, frameId);
}

/** Read a bounded state snapshot from the same installed discovery monitor. */
export async function captureFunctionalSnapshot(target: Page | Frame): Promise<FunctionalStateSnapshot> {
  return target.evaluate(() => {
    const snapshot = (window as any).__vestmindTemporalMonitor?.snapshot;
    if (typeof snapshot !== 'function') throw new Error('Temporal monitor is not installed');
    return snapshot();
  });
}

/**
 * Harvests recorded mutation events and visibility transitions from a Page or Frame.
 */
export async function harvestTemporalData(
  target: Page | Frame
): Promise<{
  mutations: MutationEventRecord[];
  transitions: VisibilityTransitionRecord[];
  recordedInteractions: RecordedUserInteraction[];
}> {
  return await target.evaluate(() => {
    (window as any).__name = (window as any).__name || ((fn: any) => fn);
    const monitor = (window as any).__vestmindTemporalMonitor;
    if (!monitor) return { mutations: [], transitions: [], recordedInteractions: [] };
    // Flush any pending before/after context snapshots
    if (typeof monitor.snapshot === 'function' && Array.isArray(monitor.recordedInteractions)) {
      for (const rec of monitor.recordedInteractions) {
        if (rec.functionalContext && !rec.functionalContext.after) {
          rec.functionalContext.after = monitor.snapshot(rec?.selector);
          rec.functionalContext.observation = 'settled';
        }
      }
    }
    return {
      mutations: [...monitor.mutations],
      transitions: [...monitor.transitions],
      recordedInteractions: monitor.recordedInteractions ? [...monitor.recordedInteractions] : [],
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
  if (options.exploration && options.interactiveWatch) {
    throw new Error('Run automatic exploration separately from manual watch so recorded paths start from a known initial state.');
  }
  const discoveryStarted = Date.now();
  // In interactive manual watch, the user freely explores the UI in a headed browser.
  // We inject the non-intrusive floating HUD dock and bi-directional bridge functions.
  let finishRequested = false;
  if (options.interactiveWatch) {
    try {
      // Unified chronological undo stack tracking both actions and assertions
      // Entries: { type: 'action' } | { type: 'assertion', stepIndex: number, assertionIndex: number }
      const undoStack: Array<
        | { type: 'action' }
        | { type: 'assertion'; stepIndex: number; assertionIndex: number }
      > = [];

      await page.exposeFunction('__vestmindRecordAction', () => {
        undoStack.push({ type: 'action' });
      }).catch(() => {});

      await page.exposeFunction('__vestmindAddAssertion', async (assertion: any) => {
        console.log(`[Recorder HUD] Assertion captured from browser:`, assertion);
        const added = await page.evaluate((a) => {
          const monitor = (window as any).__vestmindTemporalMonitor;
          if (!monitor) return false;
          if (!Array.isArray(monitor.recordedInteractions)) {
            monitor.recordedInteractions = [];
          }

          // If no previous interaction exists, create an explicit initial page state container step
          // instead of dropping the assertion or fabricating a click step
          if (monitor.recordedInteractions.length === 0) {
            monitor.recordedInteractions.push({
              name: 'Initial Page State',
              action: 'initial-check',
              selector: a.target || 'body',
              frame: a.frame || undefined,
              timestampMs: 0,
              manualAssertions: []
            });
          }

          const last = monitor.recordedInteractions[monitor.recordedInteractions.length - 1];
          if (!last.manualAssertions) last.manualAssertions = [];
          const isDuplicate = last.manualAssertions.some((existing: any) =>
            existing.kind === (a.kind || 'visible') &&
            existing.target === (a.target || '') &&
            existing.frame === a.frame &&
            existing.attribute === (a as any).attribute &&
            existing.pattern === a.pattern
          );
          if (!isDuplicate) {
            last.manualAssertions.push({
              kind: a.kind || 'visible',
              target: a.target || '',
              pattern: a.pattern,
              name: a.name,
              frame: a.frame,
              criterion: { source: 'user-defined', verified: true }
            });
            return true;
          }
          return false;
        }, assertion).catch(() => false);

        // Track assertion on undo stack only if it was actually added
        if (added) {
          undoStack.push({
            type: 'assertion',
            stepIndex: -1, // resolved dynamically from last step
            assertionIndex: -1
          });
        }
      }).catch(() => {});

      await page.exposeFunction('__vestmindUndoStep', async () => {
        console.log(`[Recorder HUD] Undo requested from browser dock`);
        const topItem = undoStack.pop();

        if (topItem && topItem.type === 'assertion') {
          // Undo the topmost assertion
          await page.evaluate(() => {
            const monitor = (window as any).__vestmindTemporalMonitor;
            if (monitor && Array.isArray(monitor.recordedInteractions) && monitor.recordedInteractions.length > 0) {
              const last = monitor.recordedInteractions[monitor.recordedInteractions.length - 1];
              if (Array.isArray(last.manualAssertions) && last.manualAssertions.length > 0) {
                last.manualAssertions.pop();
                if ((window as any).__vestmindHud?.removeLastAssertion) {
                  (window as any).__vestmindHud.removeLastAssertion();
                }
                // If it was an initial-check step and has no more assertions left, remove the container step
                if (last.action === 'initial-check' && last.manualAssertions.length === 0) {
                  monitor.recordedInteractions.pop();
                  if ((window as any).__vestmindHud?.removeLastStep) {
                    (window as any).__vestmindHud.removeLastStep();
                  }
                }
              }
            }
          }).catch(() => {});
        } else {
          // Undo the topmost interaction step
          await page.evaluate(() => {
            const monitor = (window as any).__vestmindTemporalMonitor;
            if (monitor && Array.isArray(monitor.recordedInteractions) && monitor.recordedInteractions.length > 0) {
              monitor.recordedInteractions.pop();
              if ((window as any).__vestmindHud?.removeLastStep) {
                (window as any).__vestmindHud.removeLastStep();
              }
            }
          }).catch(() => {});
        }
      }).catch(() => {});

      await page.exposeFunction('__vestmindFinishRecording', async () => {
        console.log(`[Recorder HUD] Finish recording requested from browser dock`);
        finishRequested = true;
      }).catch(() => {});

      await page.addInitScript({ content: RECORDER_HUD_SCRIPT });
      await page.evaluate(RECORDER_HUD_SCRIPT).catch(() => {});

      // Proactively re-attach monitor and recorder HUD to any new or navigated frame
      page.on('framenavigated', (frame) => {
        try {
          installTemporalMonitor(frame, frame === page.mainFrame() ? 'main' : (frame.name() || 'frame')).catch(() => {});
        } catch {}
      });
      page.on('frameattached', (frame) => {
        try {
          installTemporalMonitor(frame, frame === page.mainFrame() ? 'main' : (frame.name() || 'frame')).catch(() => {});
        } catch {}
      });
    } catch (err) {
      console.warn(`[Recorder HUD] Warning exposing functions:`, err);
    }
  }
  const guard = options.interactiveWatch ? null : await guardDiscoveryPage(page, options.exploration?.urlPolicy);
  try {
    const report = await observePageElements(page, { ...options,
      includeHidden: options.includeHidden || Boolean(options.exploration),
      shouldStop: () => Boolean(finishRequested || options.shouldStop?.() || (guard && guard.violations.length)),
    });
    if (guard) {
      await guard.assert();
    }
    report.mode = options.mode ?? 'public';
    if (options.exploration) {
      const explored = await exploreInteractions(page, report, options.exploration,
        target => observePageElements(target, { ...options, exploration: undefined, includeHidden: true,
          settleMs: 0, monitoringTimeoutMs: 0, enableMutationObserver: false, interactiveWatch: false }), options.shouldStop);
      if (guard) {
        await guard.assert();
      }
      report.elements = explored.elements;
      report.totalElements = explored.elements.length;
      report.mainDocumentElements = explored.elements.filter(el => el.frameId === 'main').length;
      report.iframeElements = report.totalElements - report.mainDocumentElements;
      report.dynamicElements = explored.elements.filter(el => el.discoveryState === 'interaction-required' || el.isDynamic);
      report.interactionDiscovery = { attempts: explored.attempts, truncated: explored.truncated };
      report.summary.totalInteractive = report.totalElements;
      report.summary.totalVisible = explored.elements.filter(el => el.isVisible).length;
      report.summary.totalHidden = report.totalElements - report.summary.totalVisible;
      report.summary.totalDynamicElements = report.dynamicElements.length;
      report.summary.totalFileInputs = explored.elements.filter(el => el.type === 'file').length;
      report.summary.uniqueSelectorsCount = explored.elements.filter(el => el.candidateSelectors.some(c => c.verified && c.isUnique)).length;
      report.summary.ambiguousSelectorsCount = report.totalElements - report.summary.uniqueSelectorsCount;
      report.summary.monitoringDurationMs = Date.now() - discoveryStarted;
    }
    return report;
  } finally {
    if (guard) {
      await guard.dispose();
    }
  }
}

async function observePageElements(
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
  const initialMainFrame = await scanFrameRecursive(page, 'main', 'window.document', 1, maxDepth, options.includeHidden);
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
  const settledMainFrame = await scanFrameRecursive(page, 'main', 'window.document', 1, maxDepth, options.includeHidden);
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

  let latestUrl = currentUrl;
  let latestMainFrame: DiscoveredFrame = settledMainFrame;

  const allMutations: MutationEventRecord[] = [];
  const allTransitions: VisibilityTransitionRecord[] = [];
  const allRecordedInteractions: RecordedUserInteraction[] = [];
  const seenMutationKeys = new Set<string>();
  const seenTransitionKeys = new Set<string>();
  const seenRecordedInteractionKeys = new Set<string>();

  async function harvestAllFramesTemporal(): Promise<void> {
    if (!enableMutationObserver || page.isClosed()) return;
    const collectFromTarget = async (target: Page | Frame) => {
      const data = await harvestTemporalData(target).catch(() => ({
        mutations: [] as MutationEventRecord[],
        transitions: [] as VisibilityTransitionRecord[],
        recordedInteractions: [] as RecordedUserInteraction[],
      }));
      for (const m of data.mutations) {
        const key = `${m.timestampMs}|${m.frameId}|${m.type}|${m.targetSelector}`;
        if (!seenMutationKeys.has(key)) {
          seenMutationKeys.add(key);
          allMutations.push(m);
        }
      }
      for (const t of data.transitions) {
        const key = `${t.transitionAtMs}|${t.frameId}|${t.elementId || ''}|${t.targetSelector}|${t.fromVisible}->${t.toVisible}`;
        if (!seenTransitionKeys.has(key)) {
          seenTransitionKeys.add(key);
          allTransitions.push(t);
        }
      }
      for (const ri of data.recordedInteractions || []) {
        const key = `${ri.action}|${ri.frame || 'main'}|${ri.selector}`;
        const existingIdx = allRecordedInteractions.findIndex(item => `${item.action}|${item.frame || 'main'}|${item.selector}` === key);
        if (existingIdx >= 0) {
          // If manual assertions or updated context arrived after initial click, update the existing entry!
          if (Array.isArray((ri as any).manualAssertions) && (ri as any).manualAssertions.length > 0) {
            (allRecordedInteractions[existingIdx] as any).manualAssertions = [...(ri as any).manualAssertions];
          }
          if ((ri as any).expectedState) {
            (allRecordedInteractions[existingIdx] as any).expectedState = (ri as any).expectedState;
          }
          if ((ri as any).closeAction) {
            (allRecordedInteractions[existingIdx] as any).closeAction = (ri as any).closeAction;
          }
          if ((ri as any).functionalContext) {
            (allRecordedInteractions[existingIdx] as any).functionalContext = (ri as any).functionalContext;
          }
        } else {
          seenRecordedInteractionKeys.add(key);
          allRecordedInteractions.push(ri);
        }
      }
    };

    await collectFromTarget(page);
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame()) {
        await collectFromTarget(frame);
      }
    }
  }

  function getNormalizedIdentityLabel(el: DiscoveredElement): string {
    return (el.accessibleName || el.label || el.placeholder || el.name || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function areElementsEquivalent(a: DiscoveredElement, b: DiscoveredElement): boolean {
    if (a.frameId !== b.frameId || a.tag !== b.tag) return false;
    if ((a.type || '') !== (b.type || '')) return false;

    const sameId = Boolean(a.elementId && b.elementId && a.elementId === b.elementId);
    if (sameId) return true;

    const sameTestId = Boolean(a.dataTestId && b.dataTestId && a.dataTestId === b.dataTestId);
    if (sameTestId) return true;

    const sameRegion = Boolean(a.region && b.region && a.region === b.region);
    const sameContainer = Boolean(
      a.container?.selector &&
        b.container?.selector &&
        a.container.selector === b.container.selector
    );

    const aLabel = getNormalizedIdentityLabel(a);
    const bLabel = getNormalizedIdentityLabel(b);
    const sameLabel = Boolean(aLabel && bLabel && aLabel === bLabel);

    if (
      sameLabel &&
      (sameContainer || sameRegion || (!a.container && !b.container))
    ) {
      return true;
    }

    const sameHref = Boolean(a.href && b.href && a.href === b.href);
    if (sameHref && (sameContainer || sameRegion)) {
      return true;
    }

    // Fallback for genuinely unnamed/unlabeled repeating structural controls
    if (
      !aLabel &&
      !bLabel &&
      a.containerPath &&
      b.containerPath &&
      a.containerPath === b.containerPath &&
      sameRegion
    ) {
      return true;
    }

    return false;
  }

  // Deduplicate and merge elements across initial, settled, periodic watch ticks, and final scans
  // 1. All initial elements are preserved (Background DOM preservation)
  const allElements: DiscoveredElement[] = initialElements.map((e) => ({
    ...e,
    isDynamic: false,
    firstAppearedMs: 0,
    appearsAfter: 'on load',
    transient: Boolean(e.isOverlay),
  }));

  const modalMap = new Map<string, DiscoveredModal>();
  for (const m of [...initialModals, ...settledModals]) {
    modalMap.set(m.modalId, m);
  }

  function mergeScanBatch(
    batchElements: DiscoveredElement[],
    defaultAppearedMs: number
  ): number {
    let newlyAdded = 0;
    const matchedInThisBatch = new Set<number>();
    const existingPoolLength = allElements.length;

    for (const scannedEl of batchElements) {
      let matchedIdx = -1;

      for (let i = 0; i < existingPoolLength; i++) {
        if (matchedInThisBatch.has(i)) continue;
        if (areElementsEquivalent(allElements[i], scannedEl)) {
          matchedIdx = i;
          break;
        }
      }

      if (matchedIdx !== -1) {
        matchedInThisBatch.add(matchedIdx);
        allElements[matchedIdx].isVisible = scannedEl.isVisible;
        if (scannedEl.isForegroundOverlay) {
          allElements[matchedIdx].isForegroundOverlay = true;
          allElements[matchedIdx].overlayContext = scannedEl.overlayContext;
        }
        if (scannedEl.isOverlay) {
          allElements[matchedIdx].isOverlay = true;
          allElements[matchedIdx].overlayType = scannedEl.overlayType;
          allElements[matchedIdx].region = scannedEl.region;
        }
      } else {
        const cloned: DiscoveredElement = { ...scannedEl, isDynamic: true };
        const matchingTrans = allTransitions.find(
          (t) =>
            (cloned.elementId && t.elementId === cloned.elementId) ||
            (cloned.containerSelector && t.targetSelector.includes(cloned.containerSelector)) ||
            t.targetSelector.includes(cloned.tag)
        );
        const matchingMut = allMutations.find(
          (m) =>
            (cloned.elementId && m.targetId === cloned.elementId) ||
            m.classification === 'dialog' ||
            m.classification === 'modal' ||
            m.classification === 'popup'
        );
        const appearedMs = matchingTrans
          ? matchingTrans.transitionAtMs
          : matchingMut
            ? matchingMut.timestampMs
            : defaultAppearedMs;
        cloned.firstAppearedMs = appearedMs;
        cloned.appearsAfter = `after mutation @ ${(appearedMs / 1000).toFixed(1)}s`;
        cloned.transient = true;
        allElements.push(cloned);
        newlyAdded++;
      }
    }

    return newlyAdded;
  }

  await harvestAllFramesTemporal();
  mergeScanBatch(settledElements, settleMs);

  // 5. Continuous Dynamic Monitoring Loop (every 500ms until monitoringTimeoutMs or stop signal)
  const elapsedSoFar = Date.now() - startTime;
  const remainingMonitoringMs = monitoringTimeoutMs - elapsedSoFar;
  const pollIntervalMs = Math.max(100, options.pollIntervalMs ?? 500);

  if (enableMutationObserver && remainingMonitoringMs > 0) {
    const deadline = Date.now() + remainingMonitoringMs;
    let previousModalCount = settledModals.length;

    while (Date.now() < deadline) {
      if (page.isClosed() || options.shouldStop?.()) break;

      // Sleep in short slices up to pollIntervalMs so stop commands break the loop promptly
      const tickTarget = Math.min(deadline, Date.now() + pollIntervalMs);
      while (Date.now() < tickTarget) {
        if (page.isClosed() || options.shouldStop?.()) break;
        const slice = Math.min(100, tickTarget - Date.now());
        if (slice > 0) {
          await new Promise((r) => setTimeout(r, slice));
        }
      }

      if (page.isClosed() || options.shouldStop?.()) break;

      try {
        latestUrl = page.url();
      } catch {
        break;
      }

      // Ensure MutationObserver stays attached after client/full route navigations & new iframes
      try {
        await installTemporalMonitor(page, 'main');
      } catch {
        // Ignore transient navigation execution context errors
      }
      for (const frame of page.frames()) {
        if (frame !== page.mainFrame()) {
          try {
            await installTemporalMonitor(frame, frame.name() || 'frame');
          } catch {
            // Cross-origin frame ignore
          }
        }
      }

      await harvestAllFramesTemporal();

      // Check if new modal or overlay appeared during monitoring
      const currentActiveModals = await page
        .evaluate(() => {
          (window as any).__name = (window as any).__name || ((fn: any) => fn);
          return document.querySelectorAll(
            'dialog[open], dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [popover]:popover-open, [role="menu"], [role="listbox"]'
          ).length;
        })
        .catch(() => previousModalCount);

      if (currentActiveModals > previousModalCount) {
        timeline.push({
          timestampMs: Date.now() - startTime,
          phase: 'modal_detected',
          description: `Detected ${currentActiveModals} active modal(s)/dialog(s) in DOM`,
          elementCount: allElements.length,
          modalCount: currentActiveModals,
        });
        previousModalCount = currentActiveModals;
      }

      // In interactiveWatch mode (or when new modal/dialog opens), snapshot elements every tick
      if (options.interactiveWatch || currentActiveModals > settledModals.length) {
        try {
          const tickFrame = await scanFrameRecursive(page, 'main', 'window.document', 1, maxDepth, options.includeHidden);
          latestMainFrame = tickFrame;
          const tickElements = collectAllElements(tickFrame);
          const tickModals = collectAllModals(tickFrame);
          for (const m of tickModals) {
            modalMap.set(m.modalId, m);
          }

          const tickElapsedMs = Date.now() - startTime;
          const addedNow = mergeScanBatch(tickElements, tickElapsedMs);
          if (addedNow > 0) {
            options.onWatchProgress?.({
              elapsedMs: tickElapsedMs,
              newElementsCount: addedNow,
              totalUniqueElements: allElements.length,
            });
          }
        } catch {
          // Page may be mid-navigation during user interaction; retry next 500ms tick
        }
      }
    }
  }

  // 6. Final Scan & Harvest (skipped safely if user closed browser window to stop watching)
  let finalMainFrame: DiscoveredFrame = latestMainFrame;
  if (!page.isClosed()) {
    try {
      latestUrl = page.url();
      finalMainFrame = await scanFrameRecursive(page, 'main', 'window.document', 1, maxDepth, options.includeHidden);
      await harvestAllFramesTemporal();
    } catch {
      // Fall back cleanly to latest captured snapshot
    }
  }

  const finalElements = collectAllElements(finalMainFrame);
  const finalModals = collectAllModals(finalMainFrame);
  for (const m of finalModals) {
    modalMap.set(m.modalId, m);
  }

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

  // Merge final scan batch into accumulated elements
  mergeScanBatch(finalElements, Math.min(settleMs, Date.now() - startTime));

  // Compute Duplicate Across Regions flag:
  // Group elements by normalized (role/tag + accessibleName) across distinct regions
  const nameRegionMap = new Map<string, Set<string>>();
  for (const el of allElements) {
    const keyName = (el.accessibleName || el.label || '').toLowerCase().trim();
    if (!keyName) continue;
    const keyRole = (el.role || el.tag).toLowerCase();
    const key = `${keyRole}::${keyName}`;
    const reg = el.region || 'unknown';
    if (!nameRegionMap.has(key)) {
      nameRegionMap.set(key, new Set<string>());
    }
    nameRegionMap.get(key)!.add(reg);
  }

  allElements.forEach((el, idx) => {
    el.id = `elem-${idx + 1}`;
    if (!el.frameContext) {
      el.frameContext = el.frameId === 'main' ? 'main' : el.frameId;
    }
    if (!el.appearsAfter) {
      el.appearsAfter = el.isDynamic && el.firstAppearedMs
        ? `after mutation @ ${(el.firstAppearedMs / 1000).toFixed(1)}s`
        : 'on load';
    }
    if (el.transient === undefined) {
      el.transient = Boolean(el.isDynamic || el.isOverlay);
    }

    const keyName = (el.accessibleName || el.label || '').toLowerCase().trim();
    if (keyName) {
      const keyRole = (el.role || el.tag).toLowerCase();
      const key = `${keyRole}::${keyName}`;
      const regions = nameRegionMap.get(key);
      el.isDuplicateAcrossRegions = Boolean(regions && regions.size > 1);
    } else {
      el.isDuplicateAcrossRegions = false;
    }
  });

  const dynamicElements = allElements.filter((e) => e.isDynamic);
  const modalElements = Array.from(modalMap.values());

  timeline.push({
    timestampMs: Date.now() - startTime,
    phase: 'monitoring_complete',
    description: `${
      options.shouldStop?.() ? 'Stopped by user' : 'Monitoring completed'
    } after ${Math.round((Date.now() - startTime) / 100) / 10}s`,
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
    url: latestUrl,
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
    recordedInteractions: allRecordedInteractions,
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

  if (report.interactionDiscovery) {
    lines.push('## 6. Interaction Discovery');
    lines.push(`Branches attempted: ${report.interactionDiscovery.attempts.length}. Remaining paths: ${report.interactionDiscovery.truncated ? 'yes (budget or stop signal)' : 'no'}.`);
    lines.push('');
    for (const element of report.elements) {
      if (!element.interactionPath?.length) continue;
      const label = (element.accessibleName || element.elementId || element.id).replace(/[\r\n]/g, ' ');
      lines.push(`### ${label}`);
      lines.push(`Initial visibility: ${element.initialVisibility}. Path: ${element.pathValidation}. Approval: ${element.approvalStatus}.`);
      element.interactionPath.forEach((step, index) => {
        lines.push(`${index + 1}. ${step.action}: ${JSON.stringify(step.target)}${step.framePath?.length ? ` (frame: ${step.framePath.join(' > ')})` : ''}`);
      });
      lines.push('');
    }
    const failed = report.interactionDiscovery.attempts.filter(attempt => !attempt.success);
    lines.push(`Failed or blocked branches: ${failed.length}. Full step diagnostics are in the JSON report.`);
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * @file src/types.ts
 *
 * ============================================================================
 * CONFIGURATION SCHEMA DOCUMENTATION
 * ============================================================================
 *
 * 1. ElementBaseline (`pages.json` -> `elements[]`):
 *    - name (string, required): Human-readable label for the UI element.
 *    - selector (string, required): CSS or Playwright selector to locate the element.
 *    - _placeholder (boolean, optional, default false): Indicates generic/provisional selector.
 *      Triggers a pre-run console warning so teams replace them with domain selectors.
 *    - optional (boolean, optional, default false): If true, element is checked; failure
 *      is logged as an informational annotation rather than a failing soft assertion.
 *    - expectText (boolean, optional, default false): When true, asserts that the element
 *      contains non-empty, trimmed text content (element.innerText().trim().length > 0).
 *    - timeoutMs (number, optional): Per-element timeout override (defaults to 10000ms).
 *    - check ("visible" | "attached", optional, default "visible"):
 *      With "visible", asserts the element is visible in the viewport.
 *      With "attached", only asserts that the element exists in the DOM, useful for
 *      elements that remain hidden until user interaction (e.g. search suggestions, dropdown panels).
 *    - multiple (boolean, optional, default false):
 *      When true, allows the selector to match several elements: asserts count >= 1 and
 *      evaluates check against the FIRST matched element.
 *      When false (strict mode), asserts the selector matches exactly 1 element. If more than
 *      one element matches, fails with "matched N elements, expected 1".
 *    - frame (string, optional): Selector of an iframe. When specified, the element is looked
 *      up inside that iframe via page.frameLocator(frame).locator(selector).
 *
 * 2. PageConfig (`pages.json` item):
 *    - id (string, required): Unique kebab-case identifier (e.g. "vest-studio").
 *    - name (string, required): Friendly display name (e.g. "VestStudio").
 *    - description (string, optional): Contextual description of the page view.
 *    - url (string, required): Fully qualified HTTP/HTTPS URL to test.
 *    - requiresAuth (boolean, required): Flag indicating if page requires authentication.
 *    - storageState (string, optional): Relative path to Playwright saved storageState file.
 *      If requiresAuth is true and file is absent, test skips with an explicit notice.
 *    - elements (ElementBaseline[], required): Ordered baseline element expectations.
 *    - watchedContainer (string, optional): Container selector to monitor for extra elements.
 *      Extra unexpected DOM children are recorded as non-failing test annotations.
 *    - interactions (InteractionConfig[], optional): Scripted actions for INP measurement.
 *
 * 3. SettingsConfig (`settings.json`):
 *    - viewport ({ width: number, height: number }): Fixed dimensions for all tests.
 *    - timeouts ({ navigationMs: number, defaultElementMs: number, testTimeoutMs: number }):
 *      Navigation wait, element assertion auto-wait, and suite timeout limits.
 *    - slowRequestThresholdMs (number): Network threshold flagging slow resource responses.
 *    - throttling (object): Fixed CDP throttling profiles reserved for future phases.
 * ============================================================================
 */

import type { ElementInteractionMetadata } from './interactionSchema.ts';

export interface ElementBaseline extends Partial<ElementInteractionMetadata> {
  /** Descriptive name of the element (e.g. "Search Input", "Account Card") */
  name: string;

  /** Playwright or CSS selector targeting the DOM element */
  selector: string;

  /** Indicates a placeholder/generic selector that should be replaced with a real selector */
  _placeholder?: boolean;

  /** If true, missing element does not fail the test (defaults to false) */
  optional?: boolean;

  /** If true, asserts element has non-empty text (defaults to false) */
  expectText?: boolean;

  /** Per-element assertion timeout override in ms (defaults to 10000ms) */
  timeoutMs?: number;

  /** Assertion mode: "visible" (default) or "attached" (element in DOM, even if hidden) */
  check?: 'visible' | 'attached';

  /** When true, allows matching multiple elements (count >= 1) and checks first. Defaults to false. */
  multiple?: boolean;

  /** Optional iframe selector to scope element search within (via frameLocator) */
  frame?: string;
  pageId?: string;
  mode?: Mode;

  /** Detected page region where the element resides (e.g. "top-bar", "primary-nav", "footer", "modal") */
  region?: string;

  /** Detected semantic component type (e.g. "button", "nav-link", "input", "card-link") */
  componentType?: string;

  /** Optional nearest stable ancestor selector used to scope the locator */
  containerSelector?: string;

  /** Frame context identifier: "main" or iframe name/URL */
  frameContext?: string;

  /** True if the element is transient (appears after mutation or inside a modal/overlay) */
  transient?: boolean;

  /** Optional selector of the trigger element that opens a transient modal/dropdown before checking */
  triggeredBy?: string;

  /** Precondition action or sequence of actions required to reveal or prepare the element */
  preconditions?: ElementPrecondition | ElementPrecondition[];

  /** Identifier of a shared precondition group (e.g. "nav-products-menu") so the trigger runs once for the group */
  sharedPreconditionGroup?: string;
}

export type PreconditionAction =
  | 'click'
  | 'hover'
  | 'focus'
  | 'scroll'
  | 'wait_visible'
  | 'wait_attached';

export interface ElementPrecondition {
  /** Target selector to perform the precondition action on */
  selector: string;

  /** Action type to execute */
  action: PreconditionAction;

  /** Optional timeout override for this precondition step in ms (defaults to 5000ms) */
  timeoutMs?: number;

  /** Optional description for error reporting and diagnostics */
  description?: string;

  /** Optional iframe selector if the trigger resides inside an iframe */
  frame?: string;
  pageId?: string;
  mode?: Mode;
}

export interface InteractionConfig {
  name: string;
  action: 'click' | 'type' | 'hover' | 'scroll' | 'press';
  selector: string;
  value?: string;
  waitMs?: number;
  expectedState?: { selector?: string; state?: 'visible' | 'hidden' | 'checked' | 'selected' | 'expanded'; text?: string; value?: string };
  preconditions?: Array<{ action: 'click' | 'hover' | 'press'; selector: string; value?: string; frame?: string; waitMs?: number }>;
  preconditionInteractionId?: string;
  closeAction?: { action?: 'click' | 'press'; selector?: string; value?: string; frame?: string; waitMs?: number };
  approvalId?: string;
  operation?: string;
  frame?: string;
  pageId?: string;
  mode?: Mode;
}

/** The two ways a page can be visited: anonymous or logged in. */
export type Mode = 'public' | 'auth';

/** Everything that differs between the public and the authenticated version of a page. */
export interface PageVariantConfig {
  url: string;
  /** Only meaningful for the "auth" variant (defaults to .auth/vest.json). */
  storageState?: string;
  elements: ElementBaseline[];
  /** Path of the generated baseline spec for this variant (optional). */
  baselineSpecs?: string;
  /** false = variant exists but has no approved baseline yet; runners skip it. Default true. */
  enabled?: boolean;
  watchedContainer?: string;
  interactions?: InteractionConfig[];
}

/** Shape stored in config/pages.json (schema v2): one entry per page, one variant per mode. */
export interface PageDefinition {
  id: string;
  name: string;
  description?: string;
  variants: Partial<Record<Mode, PageVariantConfig>>;
}

/**
 * Flat, single-mode view of a page. This is what runners and specs consume:
 * a PageDefinition resolved for exactly one mode.
 */
export interface PageConfig {
  id: string;
  name: string;
  description?: string;
  url: string;
  requiresAuth: boolean;
  storageState?: string;
  elements: ElementBaseline[];
  watchedContainer?: string;
  interactions?: InteractionConfig[];
  /** Mode this flat view was resolved for. */
  mode?: Mode;
  /** Modes the page supports (derived from which variants exist). */
  supportedModes?: Mode[];
  baselineSpecs?: string;
  enabled?: boolean;
}

export interface SettingsConfig {
  runs?: number;
  viewport: {
    width: number;
    height: number;
  };
  timeouts: {
    navigationMs: number;
    defaultElementMs: number;
    testTimeoutMs: number;
  };
  slowRequestMs?: number;
  slowRequestThresholdMs?: number;
  axe?: {
    tags: string[];
  };
  throttling?: {
    comment?: string;
    cpuThrottlingRate?: number;
    network?: {
      offline?: boolean;
      downloadThroughput?: number;
      uploadThroughput?: number;
      latency?: number;
    };
  };
}

export interface ElementVerificationResult {
  name: string;
  selector: string;
  passed: boolean;
  optional: boolean;
  expectText: boolean;
  error?: string;
}

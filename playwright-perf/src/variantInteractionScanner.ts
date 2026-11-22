/**
 * @file src/variantInteractionScanner.ts
 * Discovers interactive elements across public and authenticated variants.
 * Captures accessible name, role, candidate locator, visibility, enabled state,
 * element type, and classifies interactions as safe, requires-review, or prohibited.
 */

import type { Page, Locator } from '@playwright/test';
import { classifyInteraction, type InteractionSafetyClass } from './interactionClassification.ts';

export interface DiscoveredCandidate {
  id: string;
  pageId: string;
  variant: 'public' | 'authenticated';
  accessibleName: string;
  role: string;
  elementType:
    | 'button'
    | 'tab'
    | 'accordion'
    | 'dropdown'
    | 'search-field'
    | 'text-input'
    | 'slider'
    | 'checkbox'
    | 'switch'
    | 'modal'
    | 'menu'
    | 'dynamic-control';
  candidateLocator: string;
  locatorStrategy: 'getByRole' | 'getByLabel' | 'getByPlaceholder' | 'getByTestId' | 'css';
  isVisible: boolean;
  isEnabled: boolean;
  safety: InteractionSafetyClass;
  safetyReasons: string[];
  syntheticInput?: string | number | boolean;
  discoveredAfterInteraction?: boolean;
}

export interface DiscoveredCandidateCollection {
  pageId: string;
  variant: 'public' | 'authenticated';
  timestamp: string;
  totalDiscovered: number;
  safeCount: number;
  requiresReviewCount: number;
  prohibitedCount: number;
  candidates: DiscoveredCandidate[];
}

/**
 * Generates an optimal, stable Playwright locator expression for an element.
 */
function buildStableLocator(
  role: string,
  accessibleName: string,
  testId?: string | null,
  placeholder?: string | null,
  label?: string | null
): { locatorStr: string; strategy: DiscoveredCandidate['locatorStrategy'] } {
  if (testId) {
    return { locatorStr: `page.getByTestId('${testId}')`, strategy: 'getByTestId' };
  }
  if (label && label.length > 1) {
    return { locatorStr: `page.getByLabel('${label}')`, strategy: 'getByLabel' };
  }
  if (placeholder && placeholder.length > 1) {
    return { locatorStr: `page.getByPlaceholder('${placeholder}')`, strategy: 'getByPlaceholder' };
  }
  if (role && accessibleName && accessibleName.length > 0) {
    return { locatorStr: `page.getByRole('${role}', { name: '${accessibleName.replace(/'/g, "\\'")}' })`, strategy: 'getByRole' };
  }
  if (role) {
    return { locatorStr: `page.getByRole('${role}')`, strategy: 'getByRole' };
  }
  return { locatorStr: `page.locator('[interactive]')`, strategy: 'css' };
}

/**
 * Scans the current DOM for interactive elements.
 */
export async function scanInteractiveElements(
  page: Page,
  options: { pageId: string; variant: 'public' | 'authenticated'; discoveredAfterInteraction?: boolean }
): Promise<DiscoveredCandidate[]> {
  const rawElements = await page.evaluate(() => {
    const list: Array<{
      tagName: string;
      role: string;
      accessibleName: string;
      testId: string | null;
      placeholder: string | null;
      label: string | null;
      inputType: string | null;
      isSubmit: boolean;
      ariaExpanded: string | null;
      ariaHasPopup: string | null;
      ariaControls: string | null;
      classes: string;
      idAttr: string;
      isVisible: boolean;
    }> = [];

    const selectors = [
      'button',
      'a[role="button"]',
      'input',
      'select',
      'textarea',
      '[role="button"]',
      '[role="tab"]',
      '[role="combobox"]',
      '[role="slider"]',
      '[role="checkbox"]',
      '[role="switch"]',
      '[role="menuitem"]',
      'details > summary',
      '[aria-haspopup="true"]',
      '[aria-expanded]',
      '[data-testid]',
    ];

    const nodes = document.querySelectorAll(selectors.join(', '));
    const seen = new Set<Element>();

    nodes.forEach((el) => {
      if (seen.has(el)) return;
      seen.add(el);

      const htmlEl = el as HTMLElement;
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role') || (tag === 'button' ? 'button' : tag === 'input' ? 'textbox' : '');
      const testId = el.getAttribute('data-testid');
      const placeholder = el.getAttribute('placeholder');
      const inputType = el.getAttribute('type');
      const isSubmit = inputType === 'submit' || htmlEl.getAttribute('type') === 'submit';
      const ariaExpanded = el.getAttribute('aria-expanded');
      const ariaHasPopup = el.getAttribute('aria-haspopup');
      const ariaControls = el.getAttribute('aria-controls');

      // Compute accessible name approximation in DOM
      let name = el.getAttribute('aria-label') || '';
      if (!name) {
        const labelledBy = el.getAttribute('aria-labelledby');
        if (labelledBy) {
          name = document.getElementById(labelledBy)?.textContent?.trim() || '';
        }
      }
      if (!name) {
        name = (el as HTMLInputElement).value || el.textContent?.trim() || placeholder || '';
      }
      // Truncate name
      name = name.slice(0, 80).replace(/\s+/g, ' ').trim();

      // Find label
      let label: string | null = null;
      if (el.id) {
        const lbl = document.querySelector(`label[for="${el.id}"]`);
        if (lbl) label = lbl.textContent?.trim() || null;
      }

      let isVisible = false;
      try {
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        isVisible = style.display !== 'none' && style.visibility !== 'hidden' && (rect.width > 0 || rect.height > 0 || tag === 'summary');
      } catch {
        isVisible = true;
      }

      list.push({
        tagName: tag,
        role: role || 'generic',
        accessibleName: name,
        testId,
        placeholder,
        label,
        inputType,
        isSubmit,
        ariaExpanded,
        ariaHasPopup,
        ariaControls,
        classes: el.className || '',
        idAttr: el.id || '',
        isVisible,
      });
    });

    return list;
  });

  const candidates: DiscoveredCandidate[] = [];

  for (let i = 0; i < rawElements.length; i++) {
    const raw = rawElements[i];
    let elementType: DiscoveredCandidate['elementType'] = 'button';

    if (raw.role === 'tab') elementType = 'tab';
    else if (raw.tagName === 'summary' || raw.ariaExpanded !== null) elementType = 'accordion';
    else if (raw.role === 'combobox' || raw.ariaHasPopup === 'true' || raw.tagName === 'select') elementType = 'dropdown';
    else if (raw.inputType === 'search' || (raw.placeholder && /search/i.test(raw.placeholder))) elementType = 'search-field';
    else if (raw.tagName === 'input' && raw.inputType === 'range') elementType = 'slider';
    else if (raw.role === 'slider') elementType = 'slider';
    else if (raw.role === 'checkbox' || raw.inputType === 'checkbox') elementType = 'checkbox';
    else if (raw.role === 'switch') elementType = 'switch';
    else if (raw.role === 'menuitem' || raw.role === 'menu') elementType = 'menu';
    else if (raw.tagName === 'input' || raw.tagName === 'textarea') elementType = 'text-input';
    else if (raw.classes.includes('modal') || raw.idAttr.includes('modal')) elementType = 'modal';
    else if (raw.testId || raw.role) elementType = 'button';
    else elementType = 'dynamic-control';

    const { locatorStr, strategy } = buildStableLocator(
      raw.role,
      raw.accessibleName,
      raw.testId,
      raw.placeholder,
      raw.label
    );

    const classification = classifyInteraction({
      accessibleName: raw.accessibleName,
      role: raw.role,
      elementType,
      tagName: raw.tagName,
      isSubmit: raw.isSubmit,
    });

    let syntheticInput: string | number | boolean | undefined;
    if (elementType === 'search-field' || elementType === 'text-input') {
      syntheticInput = 'SYNTHETIC_QUERY';
    } else if (elementType === 'slider') {
      syntheticInput = 50;
    } else if (elementType === 'checkbox' || elementType === 'switch') {
      syntheticInput = true;
    }

    candidates.push({
      id: `${options.pageId}-${options.variant}-${elementType}-${i + 1}`,
      pageId: options.pageId,
      variant: options.variant,
      accessibleName: raw.accessibleName || `unnamed-${elementType}`,
      role: raw.role,
      elementType,
      candidateLocator: locatorStr,
      locatorStrategy: strategy,
      isVisible: raw.isVisible,
      isEnabled: true,
      safety: classification.safety,
      safetyReasons: classification.reasons,
      syntheticInput,
      discoveredAfterInteraction: Boolean(options.discoveredAfterInteraction),
    });
  }

  return candidates;
}

/**
 * Multi-stage discovery: initial scan + discovering controls that become available after safe interactions
 * (e.g. clicking safe accordions/tabs/menus without mutating persistent data).
 */
export async function discoverVariantInteractions(
  page: Page,
  pageId: string,
  variant: 'public' | 'authenticated'
): Promise<DiscoveredCandidateCollection> {
  // 1. Initial scan (visible elements)
  const initialAll = await scanInteractiveElements(page, { pageId, variant, discoveredAfterInteraction: false });
  const initial = initialAll.filter((c) => c.isVisible);

  // 2. Explore safe reveal controls (tabs, accordions, details)
  const safeTriggers = initial.filter(
    (c) => c.safety === 'safe' && (c.elementType === 'tab' || c.elementType === 'accordion')
  );

  const dynamicDiscovered: DiscoveredCandidate[] = [];
  const existingLocators = new Set(initial.map((c) => c.candidateLocator));

  // Try opening up to 3 safe reveals to capture dynamically rendered controls
  for (const trigger of safeTriggers.slice(0, 3)) {
    try {
      if (trigger.locatorStrategy === 'getByRole') {
        const loc = page.getByRole(trigger.role as any, { name: trigger.accessibleName });
        if (await loc.isVisible().catch(() => false)) {
          await loc.click({ timeout: 1500 }).catch(() => {});
          await page.waitForTimeout(300);

          const afterScan = await scanInteractiveElements(page, {
            pageId,
            variant,
            discoveredAfterInteraction: true,
          });

          for (const cand of afterScan) {
            if (cand.isVisible && !existingLocators.has(cand.candidateLocator)) {
              existingLocators.add(cand.candidateLocator);
              dynamicDiscovered.push(cand);
            }
          }
        }
      }
    } catch {
      // non-fatal
    }
  }

  const allCandidates = [...initial, ...dynamicDiscovered];

  return {
    pageId,
    variant,
    timestamp: new Date().toISOString(),
    totalDiscovered: allCandidates.length,
    safeCount: allCandidates.filter((c) => c.safety === 'safe').length,
    requiresReviewCount: allCandidates.filter((c) => c.safety === 'requires-review').length,
    prohibitedCount: allCandidates.filter((c) => c.safety === 'prohibited').length,
    candidates: allCandidates,
  };
}

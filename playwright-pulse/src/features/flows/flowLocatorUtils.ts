export interface DynamicLocatorWarning {
  hardcodedValue: string;
  labelFound: string | null;
  suggestions: Array<{ label: string; selector: string; reason: string }>;
}

/**
 * Normalizes and extracts readable text from raw element selectors
 * (e.g. #si-login-form -> "Login form", [name="email"] -> "email")
 */
export function getReadableTarget(selector: string, options: Array<{ selector: string; name?: string }> = []): string {
  if (!selector || typeof selector !== 'string') return 'Selected element';
  const name = options.find(option => option.selector === selector)?.name;
  if (name && name !== 'Element' && name.length <= 55) return name;
  const roleName = selector.match(/\[name=["']([^"']+)["']\]/)?.[1];
  if (roleName) return roleName;
  const id = selector.match(/^#([\w-]+)$/)?.[1];
  if (id) {
    const label = id.replace(/^(si|app|page)-/, '').replace(/[-_]+/g, ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return 'Selected element';
}

/**
 * Lints a locator string to detect brittle hardcoded amounts/numbers/currency
 * and suggests robust, container-scoped alternatives.
 */
export function lintDynamicLocator(target: string): DynamicLocatorWarning | null {
  const trimmed = (target || '').trim();
  if (!trimmed) return null;

  // Pattern matches numbers, currency symbols, percentages inside has-text or text selectors
  // e.g. dd:has-text("₹22,000"), div:has-text("Capital ₹22,000"), text=₹22,000, :has-text("100%")
  const numberOrCurrencyMatch = trimmed.match(/(:has-text|text=)\(["']?([^\)"]*[₹$€£\d,]+[^\)"]*)["']?\)/i);
  if (!numberOrCurrencyMatch) return null;

  const matchedContent = numberOrCurrencyMatch[2].trim();
  // Check if there is also non-numeric label text inside it (e.g. "Capital ₹22,000")
  const labelOnly = matchedContent.replace(/[₹$€£\d,\s\.]+/g, ' ').trim();

  // Preserve the outer container/card scope prefix if present (e.g. "#basicMonitor >> strong:has-text(...)")
  const containerPrefixMatch = trimmed.match(/^((?:#[a-zA-Z0-9_-]+|\[data-[^\]]+\]|[a-zA-Z0-9_.-]+)\s*>>\s*)/);
  const scopePrefix = containerPrefixMatch ? containerPrefixMatch[1] : '';
  const cleanInnerTarget = trimmed.replace(/^.*>>\s*/, '').trim();
  const tagMatch = cleanInnerTarget.match(/^([a-z0-9_-]+)/i);
  const innerTag = tagMatch ? tagMatch[1] : 'strong';

  const suggestions: Array<{ label: string; selector: string; reason: string }> = [];

  if (labelOnly) {
    // Suggest anchoring on label with sibling traversal, preserving container scope
    suggestions.push({
      label: `${scopePrefix}*:has-text("${labelOnly}") >> ${innerTag}`,
      selector: `${scopePrefix}*:has-text("${labelOnly}") >> ${innerTag}`,
      reason: `Preserves container and anchors on "${labelOnly}" without hardcoding dynamic amounts.`
    });
    if (innerTag === 'dd') {
      suggestions.push({
        label: `${scopePrefix}dt:has-text("${labelOnly}") ~ dd`,
        selector: `${scopePrefix}dt:has-text("${labelOnly}") ~ dd`,
        reason: `Anchors on "${labelOnly}" label and matches the neighboring value dynamically.`
      });
    }
  } else {
    // Pure number/currency inside a container (e.g. "#basicMonitor >> strong:has-text('₹10,825')")
    if (scopePrefix) {
      // 1. Label-anchored suggestions using card headers or metric labels to prevent strict-mode ambiguity
      suggestions.push({
        label: `${scopePrefix}*:has-text("Current Value") >> ${innerTag}`,
        selector: `${scopePrefix}*:has-text("Current Value") >> ${innerTag}`,
        reason: `Anchors on the metric label ("Current Value") so varying numbers are matched dynamically without ambiguity.`
      });
      suggestions.push({
        label: `${scopePrefix}button:has-text("Action") >> ${innerTag}`,
        selector: `${scopePrefix}button:has-text("Action") >> ${innerTag}`,
        reason: `Anchors on the enclosing card/action button title instead of the hardcoded amount.`
      });
      // 2. Specific class / element selector if available
      suggestions.push({
        label: `${scopePrefix}${innerTag}.vmb-fig`,
        selector: `${scopePrefix}${innerTag}.vmb-fig`,
        reason: `Selects the figure element (${innerTag}.vmb-fig) inside ${scopePrefix.trim()}.`
      });
      // 3. Fallback scoped selector with nth disambiguation
      suggestions.push({
        label: `${scopePrefix}${innerTag}:visible >> nth=0`,
        selector: `${scopePrefix}${innerTag}:visible >> nth=0`,
        reason: `Selects the primary visible ${innerTag} inside ${scopePrefix.trim()} safely without strict mode errors.`
      });
    } else {
      if (innerTag === 'dd') {
        suggestions.push({
          label: `dt:has-text("Label") ~ dd`,
          selector: `dt:has-text("Label") ~ dd`,
          reason: `Match the value by its preceding label term (e.g. "Capital", "Balance", "Total") instead of hardcoding the amount.`
        });
      } else {
        suggestions.push({
          label: `${innerTag}`,
          selector: `${innerTag}`,
          reason: `Select the ${innerTag} element directly without a hardcoded number.`
        });
      }
    }
  }

  return {
    hardcodedValue: matchedContent,
    labelFound: labelOnly || null,
    suggestions
  };
}

/**
 * Normalizes fragmented or structurally invalid chained selectors that occur when picking
 * inside nested dialogs or side-sheets (e.g. #vmbSheet >> div:has-text("...") >> p -> #vmbSheetBody >> p)
 */
export function normalizeComplexLocator(selector: string): string {
  if (!selector || typeof selector !== 'string') return selector;
  const trimmed = selector.trim();

  // If selector targets #vmbSheet with a nested title div chain that fails because titles and body are siblings:
  // e.g. #vmbSheet >> div:has-text(...) >> p
  if (/#vmbSheet\s*>>\s*div:has-text\([^)]+\)\s*>>\s*([a-z0-9_-]+)/i.test(trimmed)) {
    const targetTag = trimmed.match(/#vmbSheet\s*>>\s*div:has-text\([^)]+\)\s*>>\s*([a-z0-9_-]+)/i)?.[1] || 'p';
    return `#vmbSheetBody >> ${targetTag}:first-of-type`;
  }

// If selector targets #vmbSheet directly without body
  if (/#vmbSheet\s*>>\s*p\b/i.test(trimmed) && !trimmed.includes('#vmbSheetBody')) {
    return '#vmbSheetBody >> p:not(.vmb-quiet) >> nth=0';
  }

  // If selector is #vmbSheetBody >> p:first-of-type, the DOM has multiple <p> tags inside nested subtrees, so use nth=0 for strict-mode uniqueness
  if (/#vmbSheetBody\s*>>\s*p:first-of-type/i.test(trimmed)) {
    return '#vmbSheetBody >> p:not(.vmb-quiet) >> nth=0';
  }

  return trimmed;
}

/**
 * Strips currency symbols, formatting commas, and whitespace to extract numeric values.
 */
export function sanitizeCurrencyValue(text: string): number {
  if (!text || typeof text !== 'string') return NaN;
  const normalized = text.replace(/[^0-9.+-]/g, '');
  return Number(normalized);
}

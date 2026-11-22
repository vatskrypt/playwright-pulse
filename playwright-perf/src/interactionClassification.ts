/**
 * @file src/interactionClassification.ts
 * Safety and risk classification for discovered interactive controls.
 * Classifies candidate controls as 'safe' | 'requires-review' | 'prohibited'.
 */

export type InteractionSafetyClass = 'safe' | 'requires-review' | 'prohibited';

export interface ClassificationResult {
  safety: InteractionSafetyClass;
  reasons: string[];
}

/**
 * Words and phrases indicating destructive, irreversible, financial, or account-level changes.
 * These actions are strictly prohibited from automated execution.
 */
const PROHIBITED_KEYWORDS = [
  'buy',
  'sell',
  'order',
  'invest',
  'pay',
  'checkout',
  'purchase',
  'subscribe',
  'deposit',
  'withdraw',
  'delete',
  'destroy',
  'remove',
  'purge',
  'cancel subscription',
  'save changes',
  'update profile',
  'change password',
  'reset password',
  'send money',
  'transfer',
  'confirm transaction',
  'execute trade',
  'place order',
  'submit order',
  'disconnect broker',
  'connect broker',
];

/**
 * Words indicating potential form submission or mutations that require manual review.
 */
const REQUIRES_REVIEW_KEYWORDS = [
  'submit',
  'apply',
  'save',
  'upload',
  'send',
  'publish',
  'generate',
  'post',
  'create',
  'edit',
  'add account',
  'connect',
  'link',
];

/**
 * Known safe interaction roles and element types for public and exploratory interaction.
 */
const SAFE_ELEMENT_TYPES = new Set([
  'tab',
  'button-toggle',
  'accordion',
  'dropdown',
  'dropdown-trigger',
  'slider',
  'checkbox',
  'switch',
  'menu',
  'menu-item',
  'modal-close',
  'search-input',
  'text-input',
]);

export function classifyInteraction(input: {
  accessibleName: string;
  role: string;
  elementType: string;
  tagName?: string;
  isSubmit?: boolean;
}): ClassificationResult {
  const text = (input.accessibleName || '').toLowerCase().trim();
  const reasons: string[] = [];

  // 1. Check for prohibited actions
  for (const kw of PROHIBITED_KEYWORDS) {
    // Word boundary or substring check
    const regex = new RegExp(`\\b${kw}\\b`, 'i');
    if (regex.test(text)) {
      reasons.push(`Contains prohibited keyword: "${kw}"`);
      return { safety: 'prohibited', reasons };
    }
  }

  // 2. Check for form submit / mutating actions
  if (input.isSubmit) {
    reasons.push('Form submission button');
    return { safety: 'requires-review', reasons };
  }

  for (const kw of REQUIRES_REVIEW_KEYWORDS) {
    const regex = new RegExp(`\\b${kw}\\b`, 'i');
    if (regex.test(text)) {
      reasons.push(`Contains review-required keyword: "${kw}"`);
      return { safety: 'requires-review', reasons };
    }
  }

  // 3. Safe read-only controls
  if (
    input.role === 'tab' ||
    input.role === 'combobox' ||
    input.role === 'slider' ||
    input.role === 'switch' ||
    SAFE_ELEMENT_TYPES.has(input.elementType) ||
    ['tab', 'search', 'filter', 'sort', 'view', 'expand', 'collapse', 'select', 'open', 'close', 'show', 'hide'].some((k) => text.includes(k))
  ) {
    return { safety: 'safe', reasons: ['Read-only UI navigation or filter interaction'] };
  }

  // Fallback safe if generic button with non-mutating text
  if (input.role === 'button' && !input.isSubmit) {
    return { safety: 'safe', reasons: ['Non-submitting interactive button'] };
  }

  return { safety: 'requires-review', reasons: ['Unclassified control effect'] };
}

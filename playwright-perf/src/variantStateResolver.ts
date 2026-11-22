/**
 * @file src/variantStateResolver.ts
 * Real runtime page state resolver.
 * Inspects URL redirects, authentication cookies, and DOM markers
 * to classify the actual page into: 'public' | 'authenticated' | 'auth-gated'.
 */

import type { BrowserContext, Page } from '@playwright/test';
import { hasAuthCookies } from './authVerify.ts';
import type { PageState } from './variantInteractionConfig.ts';

export interface VariantResolutionResult {
  state: PageState;
  finalUrl: string;
  hasSessionCookies: boolean;
  isBlocked: boolean;
  reason?: string;
  markerFound?: string;
}

const LOGIN_URL_PATTERNS = [
  /\/login/i,
  /\/signin/i,
  /\/auth\/error/i,
  /\/sso/i,
];

const AUTH_GATED_DOM_SELECTORS = [
  '[data-testid="login-gate"]',
  '[data-testid="auth-required"]',
  'button:has-text("Sign in to continue")',
  'button:has-text("Log in to continue")',
  'a:has-text("Sign in to continue")',
  'text="Please log in to access this page"',
  'text="Authentication required"',
  '#login-required-modal',
];

const AUTHENTICATED_MARKERS = [
  '[data-testid="user-menu"]',
  '[data-testid="user-profile"]',
  'button:has-text("Sign out")',
  'button:has-text("Logout")',
  'a:has-text("Sign out")',
  'a:has-text("Logout")',
  'button[aria-label*="account" i]',
  'button[aria-label*="profile" i]',
  '#user-dropdown',
  '.user-avatar',
  'header.primary-menu--authenticated',
  '[data-vm-nav]',
];

const PUBLIC_MARKERS = [
  'a[href*="/login" i]',
  'a[href*="/signin" i]',
  'button:has-text("Sign in")',
  'button:has-text("Login")',
  'a:has-text("Sign in")',
  'a:has-text("Login")',
  'a:has-text("Get Started")',
  '#modal-login-btn',
  'header.primary-menu--public',
];

/**
 * Resolves the true state of a page post-navigation.
 */
export async function resolveActualPageState(
  page: Page,
  context: BrowserContext,
  expectedTarget?: PageState
): Promise<VariantResolutionResult> {
  const finalUrl = page.url();
  const cookies = await hasAuthCookies(context);

  // 1. URL redirect inspection
  const redirectedToLogin = LOGIN_URL_PATTERNS.some((pat) => pat.test(finalUrl));
  if (redirectedToLogin) {
    return {
      state: 'auth-gated',
      finalUrl,
      hasSessionCookies: cookies.hasTokens,
      isBlocked: expectedTarget === 'authenticated',
      reason: `Redirected to login/auth URL: ${finalUrl}`,
    };
  }

  // 2. DOM inspection for auth-gate / login barrier
  for (const selector of AUTH_GATED_DOM_SELECTORS) {
    try {
      const loc = page.locator(selector).first();
      if (await loc.isVisible({ timeout: 500 }).catch(() => false)) {
        return {
          state: 'auth-gated',
          finalUrl,
          hasSessionCookies: cookies.hasTokens,
          isBlocked: expectedTarget === 'authenticated',
          reason: `Auth-gated marker visible: ${selector}`,
          markerFound: selector,
        };
      }
    } catch {
      // ignore
    }
  }

  // 3. Check for authenticated markers if session tokens exist
  if (cookies.hasTokens) {
    for (const selector of AUTHENTICATED_MARKERS) {
      try {
        const loc = page.locator(selector).first();
        if (await loc.isVisible({ timeout: 500 }).catch(() => false)) {
          return {
            state: 'authenticated',
            finalUrl,
            hasSessionCookies: true,
            isBlocked: false,
            markerFound: selector,
          };
        }
      } catch {
        // ignore
      }
    }

    // Has tokens but didn't find explicit auth marker
    return {
      state: 'authenticated',
      finalUrl,
      hasSessionCookies: true,
      isBlocked: false,
      reason: `Active auth cookies present (${cookies.found.join(', ')})`,
    };
  }

  // 4. No tokens: check public markers
  for (const selector of PUBLIC_MARKERS) {
    try {
      const loc = page.locator(selector).first();
      if (await loc.isVisible({ timeout: 500 }).catch(() => false)) {
        return {
          state: 'public',
          finalUrl,
          hasSessionCookies: false,
          isBlocked: expectedTarget === 'authenticated',
          markerFound: selector,
          reason: expectedTarget === 'authenticated' ? 'Landed in public state without auth session' : undefined,
        };
      }
    } catch {
      // ignore
    }
  }

  // Fallback when anonymous
  const state: PageState = expectedTarget === 'authenticated' ? 'auth-gated' : 'public';
  return {
    state,
    finalUrl,
    hasSessionCookies: false,
    isBlocked: expectedTarget === 'authenticated',
    reason: expectedTarget === 'authenticated' ? 'No session tokens detected and expected authenticated state' : undefined,
  };
}

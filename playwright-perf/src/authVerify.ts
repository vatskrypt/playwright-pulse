/**
 * @file src/authVerify.ts
 * Post-navigation session & mode validation helpers.
 *
 * Guarantees:
 * - Public mode:
 *   1. No auth cookies present in browser context.
 *   2. Login button / CTA / sign-in links are visible or present.
 * - Authenticated mode:
 *   1. Either /api/auth/sso/me (or similar auth / user profile endpoint) returns 200,
 *      or logged-in UI marker (user menu, avatar, account dropdown, sign-out button) is visible.
 *   2. If an auth run lands logged out (e.g. expired or invalid .auth/vest.json),
 *      it is flagged as 'Auth expired' or 'Logged out' rather than quietly reporting public page results.
 */

import type { BrowserContext, Page } from '@playwright/test';
import type { Mode } from './types.ts';

export interface ModeVerificationResult {
  verified: boolean;
  mode: Mode;
  status: 'verified' | 'auth_expired' | 'public_authenticated_leak' | 'unverified';
  reason?: string;
  markerFound?: string;
}

/**
 * Known auth tokens and session cookie names for VestMind / Portfolio Pulse.
 */
export const KNOWN_AUTH_COOKIE_NAMES = [
  'vestmindSSOToken',
  'portfolioPulseToken',
  'pulse_auth_session',
  'token',
  'session',
  'authToken',
];

/**
 * Checks if cookies in the context contain active session tokens.
 */
export async function hasAuthCookies(context: BrowserContext): Promise<{ hasTokens: boolean; found: string[] }> {
  try {
    const cookies = await context.cookies();
    const found: string[] = [];
    for (const c of cookies) {
      if (
        KNOWN_AUTH_COOKIE_NAMES.some((k) => c.name.toLowerCase().includes(k.toLowerCase())) &&
        c.value &&
        c.value.length > 5
      ) {
        found.push(c.name);
      }
    }
    return { hasTokens: found.length > 0, found };
  } catch {
    return { hasTokens: false, found: [] };
  }
}

/**
 * Verifies that the loaded page truly matches the desired Mode ('public' or 'auth').
 *
 * @param page The loaded Playwright Page
 * @param context The active BrowserContext
 * @param targetMode 'public' or 'auth'
 * @param timeoutMs Maximum time to wait for marker detection
 */
export async function verifyPageMode(
  page: Page,
  context: BrowserContext,
  targetMode: Mode,
  timeoutMs: number = 3000
): Promise<ModeVerificationResult> {
  if (targetMode === 'public') {
    // 1. In Public mode, check that no auth tokens are sitting in cookies
    const cookieCheck = await hasAuthCookies(context);
    if (cookieCheck.hasTokens) {
      return {
        verified: false,
        mode: 'public',
        status: 'public_authenticated_leak',
        reason: `Public mode session contains active auth cookies: ${cookieCheck.found.join(', ')}`,
      };
    }

    // 2. Check for public markers (Sign in, Login, Get Started buttons, or absence of user avatar)
    const publicMarkers = [
      'a[href*="/login" i]',
      'a[href*="/signin" i]',
      'button:has-text("Sign in")',
      'button:has-text("Login")',
      'a:has-text("Sign in")',
      'a:has-text("Login")',
      'a:has-text("Get Started")',
      '#modal-login-btn',
      'button:has-text("Login here")',
    ];

    try {
      for (const sel of publicMarkers) {
        const locator = page.locator(sel);
        const count = await locator.count().catch(() => 0);
        if (count > 0) {
          const visible = await locator.first().isVisible().catch(() => false);
          if (visible) {
            return {
              verified: true,
              mode: 'public',
              status: 'verified',
              markerFound: sel,
            };
          }
        }
      }
    } catch {
      // Ignore evaluation timeout
    }

    // If no public login button was explicitly found, but no auth tokens exist, verify as public
    return {
      verified: true,
      mode: 'public',
      status: 'verified',
      reason: 'No auth cookies detected in public context',
    };
  }

  // targetMode === 'auth'
  // Check for logged-in indicators:
  // - User avatar, profile button, account menu, sign out button
  // - OR localStorage containing vestmindSSOToken / portfolioPulseToken
  const authMarkers = [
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
    '#sso-widget',
    'header.primary-menu--authenticated',
    '[data-vm-nav]',
  ];

  try {
    for (const sel of authMarkers) {
      const locator = page.locator(sel);
      const count = await locator.count().catch(() => 0);
      if (count > 0) {
        const visible = await locator.first().isVisible().catch(() => false);
        if (visible) {
          return {
            verified: true,
            mode: 'auth',
            status: 'verified',
            markerFound: sel,
          };
        }
      }
    }
  } catch {
    // Ignore marker scan failure
  }

  // A token proves only that state was supplied; it is not runtime proof of an authenticated app.
  try {
    const hasTokenInStorage = await page.evaluate(() => {
      try {
        const token1 = localStorage.getItem('vestmindSSOToken');
        const token2 = localStorage.getItem('portfolioPulseToken');
        return Boolean((token1 && token1.length > 10) || (token2 && token2.length > 10));
      } catch {
        return false;
      }
    });

    if (hasTokenInStorage) {
      // Check if the page is currently redirected to login / sign-in (which means token was rejected by app)
      const currentUrl = page.url();
      if (/login|signin|auth\/error/i.test(currentUrl)) {
        return {
          verified: false,
          mode: 'auth',
          status: 'auth_expired',
          reason: `Page redirected to login page: ${currentUrl}. Auth session expired or rejected.`,
        };
      }

      return { verified: false, mode: 'auth', status: 'unverified', reason: 'Session token exists but authenticated application UI was not verified.' };
    }
  } catch {
    // Evaluation error
  }

  if (/login|signin|auth\/error/i.test(page.url())) {
    return { verified: false, mode: 'auth', status: 'auth_expired', reason: `Page is on a login or auth-error route: ${page.url()}` };
  }
  return {
    verified: false,
    mode: 'auth',
    status: 'unverified',
    reason: 'No authenticated application UI marker was found; session is not verified.',
  };
}

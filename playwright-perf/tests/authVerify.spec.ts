/**
 * @file tests/authVerify.spec.ts
 * Tests for post-load mode & auth verification logic.
 */

import { test, expect } from '@playwright/test';
import { verifyPageMode, hasAuthCookies } from '../src/authVerify.ts';

test.describe('Auth Verification Logic', () => {
  test('verifies public mode on page without auth cookies and with login button', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.setContent(`
      <html>
        <body>
          <nav>
            <a href="/about">About</a>
            <a href="/login" id="login-link">Sign in</a>
          </nav>
          <h1>Public Welcome</h1>
        </body>
      </html>
    `);

    const result = await verifyPageMode(page, context, 'public');
    expect(result.verified).toBe(true);
    expect(result.mode).toBe('public');
    expect(result.status).toBe('verified');
    await context.close();
  });

  test('detects public_authenticated_leak if public context holds active auth cookies', async ({ browser }) => {
    const context = await browser.newContext();
    await context.addCookies([
      {
        name: 'vestmindSSOToken',
        value: 'active_token_xyz_1234567890',
        domain: 'localhost',
        path: '/',
      },
    ]);

    const page = await context.newPage();
    await page.setContent(`<html><body><button>Sign in</button></body></html>`);

    const result = await verifyPageMode(page, context, 'public');
    expect(result.verified).toBe(false);
    expect(result.status).toBe('public_authenticated_leak');
    expect(result.reason).toContain('active auth cookies');
    await context.close();
  });

  test('verifies auth mode with user profile / sign-out button', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.setContent(`
      <html>
        <body>
          <header>
            <div data-testid="user-menu">
              <span>Jane Doe</span>
              <button>Sign out</button>
            </div>
          </header>
          <h1>Dashboard</h1>
        </body>
      </html>
    `);

    const result = await verifyPageMode(page, context, 'auth');
    expect(result.verified).toBe(true);
    expect(result.mode).toBe('auth');
    expect(result.status).toBe('verified');
    await context.close();
  });

  test('does not treat token presence alone as authenticated UI verification', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('vestmindSSOToken', 'mock.jwt.token.here.1234567890');
    });
    await page.setContent(`<html><body><h1>Studio</h1></body></html>`);

    const result = await verifyPageMode(page, context, 'auth');
    expect(result.verified).toBe(false);
    expect(result.mode).toBe('auth');
    expect(result.status).toBe('unverified');
    await context.close();
  });

  test('flags auth_expired when landing on signin redirect or lacking token/user UI', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.setContent(`
      <html>
        <body>
          <h1>Please Sign In</h1>
          <button>Login</button>
        </body>
      </html>
    `);

    const result = await verifyPageMode(page, context, 'auth');
    expect(result.verified).toBe(false);
    expect(result.status).toBe('unverified');
    expect(result.reason).toContain('not verified');
    await context.close();
  });
});


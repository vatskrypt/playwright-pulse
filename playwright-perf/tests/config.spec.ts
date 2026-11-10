/**
 * @file tests/config.spec.ts
 * Unit tests verifying configuration hardening, human-readable error messages,
 * schema validation with actionable hints, gitignore verification, and auth-state preflight/age warnings.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { test, expect } from '@playwright/test';
import {
  getSettings,
  getAllPages,
  getActivePages,
  getPageById,
  verifyGitignore,
  checkAuthStatePreflight,
} from '../src/config.ts';
import type { PageConfig } from '../src/types.ts';

test.describe('Configuration & Hardening Validation', () => {
  const tmpDir = path.join(os.tmpdir(), `config-test-${Date.now()}`);

  test.beforeAll(() => {
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
  });

  test.afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test.describe('verifyGitignore', () => {
    test('returns valid when all required entries are present', () => {
      const gitignoreFile = path.join(tmpDir, '.gitignore-valid');
      fs.writeFileSync(
        gitignoreFile,
        ['node_modules/', 'results/', 'reports/', '.auth/', '.env', '.env.local'].join('\n'),
        'utf-8'
      );
      const res = verifyGitignore(gitignoreFile);
      expect(res.valid).toBe(true);
      expect(res.missing.length).toBe(0);
    });

    test('identifies missing required entries', () => {
      const gitignoreFile = path.join(tmpDir, '.gitignore-missing');
      fs.writeFileSync(gitignoreFile, 'node_modules/\ndist/\n', 'utf-8');
      const res = verifyGitignore(gitignoreFile);
      expect(res.valid).toBe(false);
      expect(res.missing).toContain('results/');
      expect(res.missing).toContain('reports/');
      expect(res.missing).toContain('.auth/');
      expect(res.missing).toContain('.env');
    });
  });

  test.describe('getSettings readable error messages', () => {
    test('throws readable error when settings file is missing', () => {
      const missingPath = path.join(tmpDir, 'nonexistent-settings.json');
      expect(() => getSettings(missingPath)).toThrow(/Settings file does not exist/);
      expect(() => getSettings(missingPath)).toThrow(/How to fix:/);
    });

    test('throws readable error when settings JSON syntax is invalid', () => {
      const badJsonPath = path.join(tmpDir, 'bad-syntax-settings.json');
      fs.writeFileSync(badJsonPath, '{ "viewport": { width: 1280 } trailing, }', 'utf-8');
      expect(() => getSettings(badJsonPath)).toThrow(/Invalid JSON syntax/);
      expect(() => getSettings(badJsonPath)).toThrow(/trailing commas/);
    });

    test('throws readable error when viewport is invalid', () => {
      const badViewportPath = path.join(tmpDir, 'bad-viewport.json');
      fs.writeFileSync(
        badViewportPath,
        JSON.stringify({ viewport: { width: -10, height: 720 }, timeouts: { defaultElementMs: 1000 } }),
        'utf-8'
      );
      expect(() => getSettings(badViewportPath)).toThrow(/Missing or invalid "viewport" object/);
      expect(() => getSettings(badViewportPath)).toThrow(/Provide positive numbers/);
    });

    test('throws readable error when timeouts are missing or invalid', () => {
      const badTimeoutsPath = path.join(tmpDir, 'bad-timeouts.json');
      fs.writeFileSync(
        badTimeoutsPath,
        JSON.stringify({ viewport: { width: 1280, height: 720 }, timeouts: { defaultElementMs: -5 } }),
        'utf-8'
      );
      expect(() => getSettings(badTimeoutsPath)).toThrow(/Missing or invalid "timeouts.defaultElementMs"/);
    });
  });

  test.describe('getAllPages readable schema errors', () => {
    test('throws readable error when pages file does not exist', () => {
      const missingPages = path.join(tmpDir, 'nonexistent-pages.json');
      expect(() => getAllPages(missingPages)).toThrow(/Pages configuration file not found/);
    });

    test('throws readable error when pages file is not an array', () => {
      const notArray = path.join(tmpDir, 'not-array-pages.json');
      fs.writeFileSync(notArray, JSON.stringify({ id: 'test' }), 'utf-8');
      expect(() => getAllPages(notArray)).toThrow(/Root value must be a non-empty JSON array/);
    });

    test('throws readable error when an element is missing selector', () => {
      const badElementPath = path.join(tmpDir, 'bad-element-pages.json');
      const badConfig = [
        {
          id: 'test-page',
          name: 'Test Page',
          url: 'https://example.com',
          requiresAuth: false,
          elements: [{ name: 'Missing Selector' }],
        },
      ];
      fs.writeFileSync(badElementPath, JSON.stringify(badConfig), 'utf-8');
      expect(() => getAllPages(badElementPath)).toThrow(/missing a non-empty "selector" string/);
    });

    test('throws readable error on duplicate page IDs', () => {
      const dupPath = path.join(tmpDir, 'dup-pages.json');
      const dupConfig = [
        {
          id: 'same-id',
          name: 'First Page',
          url: 'https://example.com/1',
          requiresAuth: false,
          elements: [{ name: 'Body', selector: 'body' }],
        },
        {
          id: 'same-id',
          name: 'Second Page',
          url: 'https://example.com/2',
          requiresAuth: false,
          elements: [{ name: 'Body', selector: 'body' }],
        },
      ];
      fs.writeFileSync(dupPath, JSON.stringify(dupConfig), 'utf-8');
      expect(() => getAllPages(dupPath)).toThrow(/Duplicate page "id" found: "same-id"/);
    });
  });

  test.describe('getActivePages & PAGE filter', () => {
    test('filters to specific page when PAGE env is set', () => {
      process.env.PAGE = 'vest-fire';
      const active = getActivePages();
      expect(active.length).toBe(1);
      expect(active[0].id).toBe('vest-fire');
      delete process.env.PAGE;
    });

    test('throws readable error with valid choices when PAGE is invalid', () => {
      process.env.PAGE = 'non-existent-page-id-xyz';
      expect(() => getActivePages()).toThrow(/Unknown PAGE filter: PAGE="non-existent-page-id-xyz"/);
      expect(() => getActivePages()).toThrow(/Use one of the configured page IDs:/);
      delete process.env.PAGE;
    });
  });

  test.describe('checkAuthStatePreflight & Age Warnings', () => {
    test('skips when storageState file is missing', () => {
      const cfg: PageConfig = {
        id: 'mock-auth',
        name: 'Mock Auth Page',
        url: 'https://vestmind.in/auth',
        requiresAuth: true,
        storageState: '.auth/does-not-exist.json',
        elements: [{ name: 'Body', selector: 'body' }],
      };
      const res = checkAuthStatePreflight(cfg, 'test-browser');
      expect(res.shouldSkip).toBe(true);
      expect(res.skipReason).toContain('storageState file is missing');
    });

    test('warns when auth file on disk is older than 24 hours', () => {
      const oldAuthFile = path.join(tmpDir, 'old-auth.json');
      fs.writeFileSync(
        oldAuthFile,
        JSON.stringify({
          cookies: [],
          origins: [
            {
              origin: 'https://vestmind.in',
              localStorage: [{ name: 'vestmindSSOToken', value: 'opaque-non-jwt-token' }],
            },
          ],
        }),
        'utf-8'
      );

      // Backdate mtime by 26 hours
      const oldTime = (Date.now() - 26 * 3600 * 1000) / 1000;
      fs.utimesSync(oldAuthFile, oldTime, oldTime);

      const cfg: PageConfig = {
        id: 'mock-auth-old',
        name: 'Old Auth Page',
        url: 'https://vestmind.in/auth',
        requiresAuth: true,
        storageState: path.relative(process.cwd(), oldAuthFile),
        elements: [{ name: 'Body', selector: 'body' }],
      };

      const res = checkAuthStatePreflight(cfg, 'test-browser');
      expect(res.shouldSkip).toBe(false);
      expect(res.warnings.some((w) => w.includes('> 24h'))).toBe(true);
    });

    test('skips when JWT token is expired', () => {
      const expiredAuthFile = path.join(tmpDir, 'expired-jwt.json');
      const expiredPayload = {
        sub: 'user123',
        exp: Math.floor(Date.now() / 1000) - 3600, // 1 hour in the past
      };
      const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const payloadB64 = Buffer.from(JSON.stringify(expiredPayload)).toString('base64url');
      const mockExpiredJwt = `${headerB64}.${payloadB64}.fakesig`;

      fs.writeFileSync(
        expiredAuthFile,
        JSON.stringify({
          origins: [
            {
              origin: 'https://vestmind.in',
              localStorage: [{ name: 'vestmindSSOToken', value: mockExpiredJwt }],
            },
          ],
        }),
        'utf-8'
      );

      const cfg: PageConfig = {
        id: 'mock-auth-expired',
        name: 'Expired JWT Page',
        url: 'https://vestmind.in/auth',
        requiresAuth: true,
        storageState: path.relative(process.cwd(), expiredAuthFile),
        elements: [{ name: 'Body', selector: 'body' }],
      };

      const res = checkAuthStatePreflight(cfg, 'test-browser');
      expect(res.shouldSkip).toBe(true);
      expect(res.skipReason).toContain('is expired');
    });

    test('warns when JWT token is expiring within 24 hours', () => {
      const expiringAuthFile = path.join(tmpDir, 'expiring-jwt.json');
      const expiringPayload = {
        sub: 'user123',
        exp: Math.floor(Date.now() / 1000) + 2 * 3600, // 2 hours in the future
      };
      const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const payloadB64 = Buffer.from(JSON.stringify(expiringPayload)).toString('base64url');
      const mockExpiringJwt = `${headerB64}.${payloadB64}.fakesig`;

      fs.writeFileSync(
        expiringAuthFile,
        JSON.stringify({
          origins: [
            {
              origin: 'https://vestmind.in',
              localStorage: [{ name: 'vestmindSSOToken', value: mockExpiringJwt }],
            },
          ],
        }),
        'utf-8'
      );

      const cfg: PageConfig = {
        id: 'mock-auth-expiring',
        name: 'Expiring JWT Page',
        url: 'https://vestmind.in/auth',
        requiresAuth: true,
        storageState: path.relative(process.cwd(), expiringAuthFile),
        elements: [{ name: 'Body', selector: 'body' }],
      };

      const res = checkAuthStatePreflight(cfg, 'test-browser');
      expect(res.shouldSkip).toBe(false);
      expect(res.warnings.some((w) => w.includes('expiring within 24h'))).toBe(true);
    });
  });
});

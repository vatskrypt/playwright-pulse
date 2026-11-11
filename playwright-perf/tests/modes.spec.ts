/**
 * @file tests/modes.spec.ts
 * Phase 1 tests: config migration (v1 flat -> v2 variants), mode-scoped result storage,
 * privacy masking, and the "page lacks this mode" fallback used by the mode switch.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  migratePagesConfig,
  migrateLegacyEntry,
  flattenVariant,
  supportedModesOf,
  resolveMode,
  pickPageForMode,
} from '../src/modes.ts';
import { migrateProject } from '../src/migratePagesFile.ts';
import { getAllPages, getAllPageDefinitions, getPageById } from '../src/config.ts';
import { resultsDir } from '../src/modeStorage.ts';
import { maskText, maskDeep } from '../src/mask.ts';
import { saveElementCheckResult, DASHBOARD_SCHEMA_VERSION } from '../src/results.ts';

const el = (name: string) => ({ name, selector: `#${name}` });

const legacy = () => [
  { id: 'vest-studio', name: 'S', url: 'https://x/s', requiresAuth: true, storageState: '.auth/vest.json', elements: [el('a'), el('b')] },
  { id: 'vest-call', name: 'C', url: 'https://x/c', requiresAuth: false, elements: [el('c')], interactions: [{ name: 'i', action: 'click', selector: '#c' }], watchedContainer: 'main' },
  { id: 'vest-home', name: 'H', url: 'https://x/', requiresAuth: false, elements: [el('h')] },
];

test.describe('config migration', () => {
  test('flat entries map to their original mode and keep all data', () => {
    const { pages, convertedCount } = migratePagesConfig(legacy());
    expect(convertedCount).toBe(3);

    const studio = pages.find((p) => p.id === 'vest-studio')!;
    expect(supportedModesOf(studio)).toEqual(['auth']);
    expect(studio.variants.auth!.elements).toHaveLength(2);
    expect(studio.variants.auth!.storageState).toBe('.auth/vest.json');

    const call = pages.find((p) => p.id === 'vest-call')!;
    expect(call.variants.public!.elements).toEqual([el('c')]);
    expect(call.variants.public!.interactions).toHaveLength(1);
    expect(call.variants.public!.watchedContainer).toBe('main');

    const home = pages.find((p) => p.id === 'vest-home')!;
    expect(supportedModesOf(home)).toEqual(['public']);
  });

  test('dual-mode pages get an empty DISABLED auth variant; public data is untouched', () => {
    const { pages, addedAuthVariantFor } = migratePagesConfig(legacy());
    expect(addedAuthVariantFor).toEqual(['vest-call']);
    const call = pages.find((p) => p.id === 'vest-call')!;
    expect(supportedModesOf(call)).toEqual(['public', 'auth']);
    expect(call.variants.auth).toMatchObject({ url: 'https://x/c', storageState: '.auth/vest.json', elements: [], enabled: false });
    expect(call.variants.public!.elements).toHaveLength(1);
  });

  test('is idempotent', () => {
    const once = migratePagesConfig(legacy());
    const twice = migratePagesConfig(once.pages);
    expect(twice.convertedCount).toBe(0);
    expect(twice.addedAuthVariantFor).toEqual([]);
    expect(twice.pages).toEqual(once.pages);
  });

  test('flattenVariant exposes a single-mode view', () => {
    const def = migrateLegacyEntry(legacy()[0]);
    const flat = flattenVariant(def, 'auth')!;
    expect(flat).toMatchObject({ id: 'vest-studio', mode: 'auth', requiresAuth: true, supportedModes: ['auth'] });
    expect(flattenVariant(def, 'public')).toBeUndefined();
  });

  test('migrateProject: backs up, converts, moves results, second run is a no-op', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-'));
    try {
      fs.mkdirSync(path.join(dir, 'config'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'config/pages.json'), JSON.stringify(legacy(), null, 2));
      fs.mkdirSync(path.join(dir, 'results/vest-studio/chromium'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'results/vest-studio/chromium/r.json'), '{}');
      fs.mkdirSync(path.join(dir, 'results/vest-call/chromium'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'results/capabilities'), { recursive: true });

      const first = migrateProject(dir);
      expect(first.alreadyMigrated).toBe(false);
      expect(fs.existsSync(first.backupPath!)).toBe(true);
      expect(JSON.parse(fs.readFileSync(first.backupPath!, 'utf-8'))).toEqual(legacy());
      expect(fs.existsSync(path.join(dir, 'results/auth/vest-studio/chromium/r.json'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'results/public/vest-call/chromium'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'results/capabilities'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'results/vest-studio'))).toBe(false);

      const second = migrateProject(dir);
      expect(second.alreadyMigrated).toBe(true);
      expect(second.movedResults).toEqual([]);
      expect(second.backupPath).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('config loader reads both v1 and v2 files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
    try {
      const v1 = path.join(dir, 'v1.json');
      const v2 = path.join(dir, 'v2.json');
      fs.writeFileSync(v1, JSON.stringify(legacy()));
      fs.writeFileSync(v2, JSON.stringify(migratePagesConfig(legacy()).pages));

      expect(getAllPages(v1).map((p) => `${p.id}:${p.mode}`)).toEqual(['vest-studio:auth', 'vest-call:public', 'vest-home:public']);
      expect(getAllPages(v2).map((p) => `${p.id}:${p.mode}`)).toEqual(['vest-studio:auth', 'vest-call:public', 'vest-home:public']);
      // Explicit mode filters out pages without that variant
      expect(getAllPages(v2, 'auth').map((p) => p.id)).toEqual(['vest-studio', 'vest-call']);
      expect(getPageById('vest-call', v2, 'auth').enabled).toBe(false);
      expect(() => getPageById('vest-home', v2, 'auth')).toThrow(/not found/);
      expect(getAllPageDefinitions(v2)).toHaveLength(3);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('rejects unknown variant keys', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-bad-'));
    try {
      const p = path.join(dir, 'bad.json');
      fs.writeFileSync(p, JSON.stringify([{ id: 'x', name: 'X', variants: { guest: { url: 'https://x', elements: [el('a')] } } }]));
      expect(() => getAllPages(p)).toThrow(/unknown variant "guest"/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('mode-scoped result storage', () => {
  test('mode is part of the path', () => {
    const base = '/tmp/base';
    const pub = resultsDir('vest-call', 'chromium', 'public', base);
    const auth = resultsDir('vest-call', 'chromium', 'auth', base);
    expect(pub).not.toBe(auth);
    expect(pub.replace(/\\/g, '/')).toMatch(/results\/public\/vest-call\/chromium$/);
    expect(auth.replace(/\\/g, '/')).toMatch(/results\/auth\/vest-call\/chromium$/);
  });

  test('writing one mode never touches the other mode', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-'));
    const prevCwd = process.cwd();
    try {
      process.chdir(dir);
      const base = { schemaVersion: DASHBOARD_SCHEMA_VERSION, page: 'vest-call', browser: 'chromium', browserVersion: '1', missing: [], optionalMissing: [], durationMs: 1 };
      const pubFile = saveElementCheckResult({ ...base, mode: 'public', status: 'passed' });
      const authFile = saveElementCheckResult({ ...base, mode: 'auth', status: 'failed' }, '2030-01-01T00:00:00.000Z');

      expect(pubFile.replace(/\\/g, '/')).toContain('/results/public/vest-call/chromium/');
      expect(authFile.replace(/\\/g, '/')).toContain('/results/auth/vest-call/chromium/');
      expect(fs.readdirSync(path.join(dir, 'results/public/vest-call/chromium'))).toHaveLength(1);
      expect(fs.readdirSync(path.join(dir, 'results/auth/vest-call/chromium'))).toHaveLength(1);
      expect(JSON.parse(fs.readFileSync(pubFile, 'utf-8'))).toMatchObject({ mode: 'public', status: 'passed' });
      expect(JSON.parse(fs.readFileSync(authFile, 'utf-8'))).toMatchObject({ mode: 'auth', status: 'failed' });
    } finally {
      process.chdir(prevCwd);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('privacy masking', () => {
  test('masks emails, tokens and ids in text and URLs', () => {
    expect(maskText('/api/portfolio/user/jane.doe@example.com/holdings')).toBe('/api/portfolio/user/<email>/holdings');
    expect(maskText('/api/x?u=jane%40example.com')).toBe('/api/x?u=<email>');
    expect(maskText('Bearer abcdefghijklmnop123456')).toBe('Bearer <token>');
    expect(maskText('t=eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl')).toBe('t=<token>');
    expect(maskText('/api/u/123e4567-e89b-12d3-a456-426614174000/p')).toBe('/api/u/<id>/p');
    expect(maskText('/api/u/507f1f77bcf86cd799439011')).toBe('/api/u/<id>');
    expect(maskText('/assets/index-BUiPJGiR.css')).toBe('/assets/index-BUiPJGiR.css');
  });

  test('maskDeep drops cookie/token fields and does not mutate input', () => {
    const input = { url: '/u/a@b.co', headers: { cookie: 'sid=1', Authorization: 'Bearer zzzzzzzzzzzzzzzz', accept: 'x' }, list: ['a@b.co'] };
    const out: any = maskDeep(input);
    expect(out.url).toBe('/u/<email>');
    expect(out.headers).toEqual({ accept: 'x' });
    expect(out.list).toEqual(['<email>']);
    expect(input.url).toBe('/u/a@b.co');
  });
});

test.describe('mode switch fallback', () => {
  const defs = migratePagesConfig(legacy()).pages; // studio:auth, call:public+auth, home:public

  test('keeps the current page when it supports the new mode', () => {
    expect(pickPageForMode(defs, 'vest-call', 'auth')).toBe('vest-call');
    expect(pickPageForMode(defs, 'vest-call', 'public')).toBe('vest-call');
  });

  test('falls back to the first page that has the mode', () => {
    expect(pickPageForMode(defs, 'vest-home', 'auth')).toBe('vest-studio');
    expect(pickPageForMode(defs, 'vest-studio', 'public')).toBe('vest-call');
  });

  test('returns undefined when no page supports the mode', () => {
    expect(pickPageForMode(defs.filter((d) => d.id === 'vest-home'), 'vest-home', 'auth')).toBeUndefined();
    expect(resolveMode(defs[2], 'auth')).toBeUndefined();
  });
});

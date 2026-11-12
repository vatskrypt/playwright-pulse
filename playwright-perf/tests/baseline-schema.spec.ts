import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { migrateInteractionBaselines, normalizeBaseline } from '../src/baselineSchema.ts';
import { validateInteractionPath, validateUrlPolicy } from '../src/interactionSchema.ts';
import { getAllPages } from '../src/config.ts';
import type { ElementBaseline } from '../src/types.ts';

const element = (): ElementBaseline => ({ name: 'Menu child', selector: '#child', optional: false });
const pages = () => [{ id: 'fixture', name: 'Fixture', variants: {
  public: { url: 'https://fixture.invalid/', elements: [element()] },
  auth: { url: 'https://fixture.invalid/', elements: [], enabled: false, storageState: '.auth/fixture.json' },
} }];

test('upgrade preserves original fields, approval, and disabled variants without mutating input', () => {
  const raw = pages();
  const original = structuredClone(raw);
  const result = migrateInteractionBaselines(raw);
  expect(raw).toEqual(original);
  expect(result[0].variants.auth).toEqual(raw[0].variants.auth);
  expect(result[0].variants.public!.elements[0]).toMatchObject({ ...element(),
    elementSchemaVersion: 1, approvalStatus: 'approved', initialVisibility: 'unknown',
    discoveryState: 'unknown', pathValidation: 'not-validated', interactionPath: [],
    urlPolicy: { allowHashChanges: false, allowedQueryParameters: [] } });
});

test('migration is idempotent, preserves IDs across selector edits and ignores row order', () => {
  const raw = pages();
  raw[0].variants.public.elements.push({ name: 'Other', selector: '#other', optional: false });
  const once = migrateInteractionBaselines(raw);
  expect(migrateInteractionBaselines(once)).toEqual(once);
  const ids = once[0].variants.public!.elements.map(el => el.id);
  raw[0].variants.public.elements.reverse();
  expect(migrateInteractionBaselines(raw)[0].variants.public!.elements.map(el => el.id)).toEqual([...ids].reverse());
  once[0].variants.public!.elements[0].selector = '#changed';
  expect(migrateInteractionBaselines(once)[0].variants.public!.elements[0].id).toBe(ids[0]);
});

test('identity distinguishes page, mode, container, and frame', () => {
  const variants = [normalizeBaseline(element(), 'a', 'public'), normalizeBaseline(element(), 'b', 'public'),
    normalizeBaseline(element(), 'a', 'auth'), normalizeBaseline({ ...element(), frame: '#frame' }, 'a', 'public'),
    normalizeBaseline({ ...element(), containerSelector: 'nav' }, 'a', 'public')];
  expect(new Set(variants.map(el => el.id)).size).toBe(5);
});

test('legacy multi-step preconditions preserve order, timeouts and frame scope', () => {
  const input: ElementBaseline = { ...element(), check: 'attached', sharedPreconditionGroup: 'menu', preconditions: [
    { action: 'hover', selector: '#menu', frame: '#frame', timeoutMs: 1200 },
    { action: 'wait_visible', selector: '#submenu' }, { action: 'scroll', selector: '#child' },
    { action: 'wait_attached', selector: '#child' },
  ] };
  const result = normalizeBaseline(input, 'a', 'public');
  expect(result).toMatchObject({ ...input });
  expect(result.expectedState).toBe('attached');
  expect(result.interactionPath).toEqual([
    { action: 'hover', target: '#menu', framePath: ['#frame'], timeoutMs: 1200 },
    { action: 'waitFor', target: '#submenu', state: 'visible' },
    { action: 'scrollIntoView', target: '#child' }, { action: 'waitFor', target: '#child', state: 'attached' },
  ]);
  expect(result.pathValidation).toBe('not-validated');
});

test('legacy triggeredBy maps to an unvalidated click without inventing visibility', () => {
  const result = normalizeBaseline({ ...element(), triggeredBy: '#open', frame: '#f' }, 'a', 'auth');
  expect(result.interactionPath).toEqual([{ action: 'click', target: '#open', framePath: ['#f'] }]);
  expect(result.initialVisibility).toBe('unknown');
  expect(result.pathValidation).toBe('not-validated');
});

test('supports canonical fill, nested frames and hidden waits as schema data', () => {
  const result = normalizeBaseline({ ...element(), interactionPath: [
    { action: 'focus', target: '#search' },
    { action: 'fill', target: '#search', value: 'sample', framePath: ['#outer', '#inner'] },
    { action: 'waitFor', target: '#spinner', state: 'hidden' },
  ] }, 'a', 'public');
  expect(result.interactionPath).toHaveLength(3);
});

test('rejects malformed steps, unknown actions and non-finite timeouts', () => {
  for (const step of [null, { action: 'navigate', target: '/' }, { action: 'click', target: '' },
    { action: 'fill', target: '#q' }, { action: 'waitFor', target: '#q', state: 'gone' },
    { action: 'hover', target: '#q', timeoutMs: Infinity }, { action: 'hover', target: '#q', framePath: [''] }]) {
    expect(() => validateInteractionPath([step])).toThrow();
  }
});

test('URL policy allows explicit query keys but cannot permit origin or path changes', () => {
  expect(() => validateUrlPolicy({ allowHashChanges: true, allowedQueryParameters: ['tab'] })).not.toThrow();
  expect(() => validateUrlPolicy({ allowHashChanges: false, allowedQueryParameters: [], allowOriginChanges: true })).toThrow();
});

test('rejects conflicting contracts, duplicate identities and future schema versions', () => {
  expect(() => normalizeBaseline({ ...element(), check: 'attached', expectedState: 'visible' }, 'a', 'public')).toThrow(/expectedState/);
  expect(() => normalizeBaseline({ ...element(), preconditions: { action: 'hover', selector: '#x' }, interactionPath: [] }, 'a', 'public')).toThrow(/Conflicting/);
  expect(() => normalizeBaseline({ ...element(), elementSchemaVersion: 99 } as any, 'a', 'public')).toThrow(/Unsupported/);
  const raw = pages(); raw[0].variants.public.elements.push(element());
  expect(() => migrateInteractionBaselines(raw)).toThrow(/Duplicate/);
});

test('loader accepts legacy and upgraded files without changing their bytes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-baseline-schema-'));
  try {
    const file = path.join(dir, 'pages.json');
    const raw = [{ id: 'fixture', name: 'Fixture', url: 'https://fixture.invalid/', requiresAuth: false, elements: [element()] }];
    const original = JSON.stringify(raw);
    fs.writeFileSync(file, original);
    const legacy = getAllPages(file, 'public');
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
    fs.writeFileSync(file, JSON.stringify(migrateInteractionBaselines(raw)));
    expect(getAllPages(file, 'public')).toEqual(legacy);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('loader rejects unapproved entries and accepts canonical paths for shared replay', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-baseline-guard-'));
  try {
    const file = path.join(dir, 'pages.json');
    for (const extra of [
      { approvalStatus: 'unapproved' },
      { interactionPath: [{ action: 'hover', target: '#menu' }] },
      { framePath: ['#outer', '#inner'] },
      { expectedState: 'attached' },
    ]) {
      const raw = pages();
      Object.assign(raw[0].variants.public.elements[0], extra);
      fs.writeFileSync(file, JSON.stringify(raw));
      if ('approvalStatus' in extra) expect(() => getAllPages(file, 'public')).toThrow(/Unapproved/);
      else expect(() => getAllPages(file, 'public')).not.toThrow();
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

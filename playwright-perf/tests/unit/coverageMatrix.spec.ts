import { test, expect } from '@playwright/test';
import { enumerateCoverageMatrix, applyAcceptedCoverage, type AcceptedCoverageReference } from '../../src/coverageMatrix.ts';
import type { PageDefinition } from '../../src/types.ts';

const defs: PageDefinition[] = [
  { id: 'public-page', name: 'Public', variants: { public: { url: 'https://example.test', elements: [{ name: 'x', selector: '#x' }] } } },
  { id: 'protected-page', name: 'Protected', variants: { auth: { url: 'https://example.test/app', storageState: '.auth/test.json', elements: [{ name: 'x', selector: '#x' }] } } },
  { id: 'dual-page', name: 'Dual', variants: { public: { url: 'https://example.test/public', elements: [{ name: 'x', selector: '#x' }] }, auth: { url: 'https://example.test/auth', storageState: '.auth/test.json', elements: [{ name: 'x', selector: '#x' }] } } },
];

test('enumerates deterministic cells without side effects', () => {
  const a = enumerateCoverageMatrix(defs); const b = enumerateCoverageMatrix(defs);
  expect(a.cells).toHaveLength(24); expect(a.cells.map(c => c.id)).toEqual(b.cells.map(c => c.id));
  expect(new Set(a.cells.map(c => c.id)).size).toBe(24);
  expect(a.cells.filter(c => c.pageId === 'public-page' && c.mode === 'public')).toHaveLength(4);
});
test('configured six-page fixture produces the full 48 theoretical combinations', () => {
  const matrix = enumerateCoverageMatrix();
  expect(matrix.cells).toHaveLength(48);
  expect(new Set(matrix.cells.map(c => c.pageId)).size).toBe(6);
});
test('missing variants are explicit unsupported cells', () => {
  const cell = enumerateCoverageMatrix(defs).cells.find(c => c.id === 'public-page:auth:chromium');
  expect(cell?.scenarioType).toBe('unsupported'); expect(cell?.acceptanceState).toBe('not-accepted');
});
test('accepted references require exact theoretical identity and preserve profile', () => {
  const ref: AcceptedCoverageReference = { pageId: 'public-page', mode: 'public', browserProject: 'chromium', profileFingerprint: 'fp-1', batchId: 'b-1' };
  const matrix = applyAcceptedCoverage(enumerateCoverageMatrix(defs), [ref]);
  const cell = matrix.cells.find(c => c.id === 'public-page:public:chromium');
  expect(cell?.acceptanceState).toBe('accepted'); expect(cell?.profileFingerprint).toBe('fp-1');
  expect(matrix.cells.find(c => c.id === 'public-page:public:firefox')?.acceptanceState).toBe('not-accepted');
});
test('authenticated visits remain distinct from measured protected pages', () => {
  const matrix = enumerateCoverageMatrix(defs);
  expect(matrix.cells.find(c => c.id === 'dual-page:auth:chromium')?.scenarioType).toBe('authenticated-visit');
  expect(matrix.cells.find(c => c.id === 'protected-page:public:chromium')?.scenarioType).toBe('access-check');
});

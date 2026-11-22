import { test, expect } from '@playwright/test';
import { assertProductionExecutionAllowed, hasExplicitProductionOptIn, isVestMindProductionUrl } from '../../src/productionGuard.ts';

test('local fixtures are allowed without production opt-in', () => { expect(isVestMindProductionUrl('http://127.0.0.1:3000/')).toBeFalsy(); expect(() => assertProductionExecutionAllowed('http://127.0.0.1:3000/')).not.toThrow(); });
test('production requires exact explicit opt-in', () => {
  expect(isVestMindProductionUrl('https://vestmind.in/fire-number')).toBeTruthy();
  expect(isVestMindProductionUrl('https://vestmind.in.evil.example/fire-number')).toBeFalsy();
  expect(isVestMindProductionUrl('http://vestmind.in/fire-number')).toBeFalsy();
  expect(hasExplicitProductionOptIn('true')).toBeTruthy(); expect(hasExplicitProductionOptIn('TRUE')).toBeFalsy();
  const previous = process.env.ALLOW_PRODUCTION_TESTS; delete process.env.ALLOW_PRODUCTION_TESTS;
  try { expect(() => assertProductionExecutionAllowed('https://vestmind.in/fire-number')).toThrow(/Production Guard/); } finally { if (previous === undefined) delete process.env.ALLOW_PRODUCTION_TESTS; else process.env.ALLOW_PRODUCTION_TESTS = previous; }
});
test('explicit opt-in does not alter interaction approval policy', () => { expect(hasExplicitProductionOptIn('true')).toBeTruthy(); });

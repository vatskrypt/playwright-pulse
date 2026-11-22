import { test, expect } from '@playwright/test';
import { maskDeep } from '../../src/mask.ts';
import { assertExportPrivacy, validateAuthenticatedExport } from '../../src/privacy.ts';

test('safe performance metrics survive masking', () => {
  const value = maskDeep({ fcp: 1292, transferSize: 2048, url: 'https://vestmind.in/fire-number' });
  expect(value).toMatchObject({ fcp: 1292, transferSize: 2048 });
});

test('authenticated export rejects credentials and private artifacts', () => {
  expect(() => assertExportPrivacy({ mode: 'auth', token: 'secret-token', screenshotRelPath: 'private.png' }, 'auth')).toThrow(/privacy validation failed/i);
  expect(() => assertExportPrivacy({ mode: 'auth', html: '<div>private</div>' }, 'auth')).toThrow(/privacy validation failed/i);
});

test('sensitive values do not survive masking', () => {
  const output = JSON.stringify(maskDeep({ email: 'person@example.com', authorization: 'Bearer abcdefghijklmnop', holdings: ['ACME'] }));
  expect(output).not.toContain('person@example.com');
  expect(output).not.toContain('Bearer abcdefghijklmnop');
  expect(output).not.toContain('ACME');
});

test('public access-check metadata remains valid without auth material', () => {
  const result = validateAuthenticatedExport({ mode: 'public', outcome: 'login-gate-visible', requestedUrl: 'https://vestmind.in/portfolio' }, 'public');
  expect(result.errors).toEqual([]);
});

test('malformed authenticated export fails closed', () => {
  expect(() => assertExportPrivacy({ mode: 'auth', unknownPrivateField: 'value' }, 'auth')).toThrow();
  expect(() => assertExportPrivacy({ mode: 'auth', authorization: 'Bearer abcdefghijklmnop' }, 'auth')).toThrow();
});

import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateMonitoringIndexV2, validateVersionedMonitoringIndex, type MonitoringIndexV2 } from '../../src/monitoringIndex.ts';

function fixture(): { root: string; index: MonitoringIndexV2 } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'monitoring-index-v2-'));
  const refs = [
    ['chromium', 'fp-c', 'b-c', 'public'], ['chromium-unthrottled', 'fp-u', 'b-u', 'public'],
    ['firefox', 'fp-f', 'b-f', 'public'], ['webkit', 'fp-w', 'b-w', 'public'],
    ['chromium', 'fp-auth', 'b-auth', 'auth'],
  ] as const;
  const accepted = refs.map(([browser, profileFingerprint, batchId, mode]) => ({ pageId: 'vest-fire', mode, browser, profileFingerprint, batchId, measuredAt: '2026-01-01T00:00:00.000Z', reportPath: `pages/${mode}-${browser}-${profileFingerprint}.json`, diagnostics: 'investigation-only' as const }));
  for (const ref of accepted) { fs.mkdirSync(path.join(root, 'pages'), { recursive: true }); fs.writeFileSync(path.join(root, ref.reportPath), JSON.stringify({ pageId: ref.pageId, mode: ref.mode, browser: ref.browser, profileFingerprint: ref.profileFingerprint, batchId: ref.batchId })); }
  return { root, index: { schemaVersion: 2, generatedAt: '2026-01-01T00:00:00.000Z', pages: [{ pageId: 'vest-fire', pageName: 'VestFire', url: 'https://vestmind.in/fire-number', availability: 'measured', accepted }] } };
}

test('v2 preserves independent browser, mode, profile and batch references', () => { const { root, index } = fixture(); try { validateMonitoringIndexV2(index, root); expect(index.pages[0].accepted).toHaveLength(5); } finally { fs.rmSync(root, { recursive: true, force: true }); } });
test('v2 supports unavailable pages with empty accepted collections', () => { const index: MonitoringIndexV2 = { schemaVersion: 2, generatedAt: '2026-01-01T00:00:00.000Z', pages: [{ pageId: 'vest-home', pageName: 'Home', url: '/', availability: 'unavailable', accepted: [] }] }; const root = fs.mkdtempSync(path.join(os.tmpdir(), 'monitoring-index-v2-empty-')); try { validateMonitoringIndexV2(index, root); } finally { fs.rmSync(root, { recursive: true, force: true }); } });
test('v1 remains version-compatible and unknown versions fail closed', () => { const v1 = { schemaVersion: 1, generatedAt: '2026-01-01T00:00:00.000Z', pages: [] }; const root = fs.mkdtempSync(path.join(os.tmpdir(), 'monitoring-index-v1-')); try { expect(() => validateVersionedMonitoringIndex(v1, root)).not.toThrow(); expect(() => validateVersionedMonitoringIndex({ schemaVersion: 99 }, root)).toThrow(/Unsupported/); } finally { fs.rmSync(root, { recursive: true, force: true }); } });
test('v2 rejects duplicate identities and invalid browser/mode/path', () => { const { root, index } = fixture(); try { index.pages[0].accepted.push({ ...index.pages[0].accepted[0] }); expect(() => validateMonitoringIndexV2(index, root)).toThrow(/Duplicate accepted/); index.pages[0].accepted.pop(); index.pages[0].accepted[0].browser = 'edge' as never; expect(() => validateMonitoringIndexV2(index, root)).toThrow(/Invalid monitoring browser/); } finally { fs.rmSync(root, { recursive: true, force: true }); } });
test('v2 rejects report identity mismatch and traversal', () => { const { root, index } = fixture(); try { index.pages[0].accepted[0].reportPath = '../secret.json'; expect(() => validateMonitoringIndexV2(index, root)).toThrow(/Unsafe/); index.pages[0].accepted[0].reportPath = 'pages/public-chromium-fp-c.json'; index.pages[0].accepted[0].profileFingerprint = 'other'; expect(() => validateMonitoringIndexV2(index, root)).toThrow(/identity mismatch/); } finally { fs.rmSync(root, { recursive: true, force: true }); } });

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test, expect } from '@playwright/test';
import { publishInteractionArtifacts } from '../src/interactionArtifacts';

test('artifact publishing keeps traces local and rejects paths outside test results', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-artifacts-'));
  try {
    fs.mkdirSync(path.join(root, 'test-results'));
    const screenshot = path.join(root, 'test-results/failure.png'), trace = path.join(root, 'test-results/failure.zip');
    fs.writeFileSync(screenshot, 'fixture-png'); fs.writeFileSync(trace, 'fixture-zip');
    const record = { name: 'Child', selector: '#child', optional: false, status: 'blocked' as const, steps: [], matchCount: 0, durationMs: 20, expectedState: 'visible' as const, actualState: 'hidden', url: 'http://fixture', error: 'Missing trigger', screenshot, trace };
    const published = publishInteractionArtifacts([record], root)![0];
    expect(published.screenshot).toMatch(/^interaction-artifacts\/.+\.png$/);
    expect(published.trace).toBe('local-artifact:test-results/failure.zip');
    expect(fs.readdirSync(path.join(root, 'reports/dashboard/interaction-artifacts'))).toHaveLength(1);
    const outside = path.join(root, 'outside.png'); fs.writeFileSync(outside, 'private');
    expect(publishInteractionArtifacts([{ ...record, screenshot: outside }], root)![0].screenshot).toBeUndefined();
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('aggregation carries canonical metadata and blocked diagnostics into schema v2 reports', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-report-'));
  try {
    fs.mkdirSync(path.join(root, 'config'));
    fs.copyFileSync(path.resolve('config/settings.json'), path.join(root, 'config/settings.json'));
    fs.writeFileSync(path.join(root, 'config/pages.json'), JSON.stringify([{ id: 'fixture', name: 'Fixture', variants: {
      public: { url: 'http://fixture.local/', elements: [{ name: 'Child', selector: '#child', interactionPath: [{ action: 'hover', target: '#menu' }] }] },
    } }]));
    const directory = path.join(root, 'results/public/fixture/chromium'); fs.mkdirSync(directory, { recursive: true });
    const result = { schemaVersion: 2, page: 'fixture', mode: 'public', browser: 'chromium', browserVersion: 'fixture', status: 'failed', missing: ['Child'], optionalMissing: [], durationMs: 10,
      interactionResults: [{ name: 'Child', selector: '#child', optional: false, status: 'blocked', steps: [{ index: 0, target: '#menu', action: 'hover', status: 'failed', error: 'Trigger missing', matchCount: 0, durationMs: 10, beforeUrl: 'http://fixture.local/', url: 'http://fixture.local/' }], expectedState: 'visible', actualState: 'hidden', matchCount: 1, durationMs: 10, error: 'Trigger missing', url: 'http://fixture.local/' }] };
    fs.writeFileSync(path.join(directory, 'elements-2026-01-01T00-00-00.000Z.json'), JSON.stringify(result));
    await promisify(execFile)(process.execPath, [path.resolve('node_modules/tsx/dist/cli.mjs'), path.resolve('scripts/aggregate.ts')], { cwd: root, timeout: 30000 });
    const report = JSON.parse(fs.readFileSync(path.join(root, 'reports/dashboard/pages/fixture.json'), 'utf8'));
    expect(report.schemaVersion).toBe(2);
    expect(report.variants.public.elements[0].interaction.interactionPath).toEqual([{ action: 'hover', target: '#menu' }]);
    expect(report.variants.public.browsers.chromium.elements.interactionResults[0].status).toBe('blocked');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

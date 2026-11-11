/**
 * @file tests/a11yCollector.spec.ts
 * Verification spec for Phase 6: Accessibility collector and cross-browser discrepancies.
 */

import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  collectAccessibility,
  syncCrossBrowserA11yDiscrepancies,
} from '../src/collectors/accessibility.ts';
import { saveAccessibilityResult, type AccessibilityRunResult } from '../src/results.ts';
import { resultsDir } from '../src/modeStorage.ts';

test.describe('Phase 6: Accessibility Collector', () => {
  test('detects WCAG violations and groups them by impact', async ({ page }) => {
    // Provide a document with deliberate accessibility violations:
    // 1. Missing alt on image (critical/serious)
    // 2. Empty button without accessible name (critical/serious)
    // 3. Color contrast issue (serious)
    await page.setContent(`
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <title>A11y Test</title>
        </head>
        <body style="background-color: #ffffff; color: #eeeeee;">
          <h1>Heading</h1>
          <img src="test.jpg" />
          <button></button>
          <p>Very low contrast text</p>
        </body>
      </html>
    `);

    const result = await collectAccessibility(page, ['wcag2a', 'wcag2aa']);

    expect(result.tagsUsed).toEqual(['wcag2a', 'wcag2aa']);
    expect(result.totalViolationRules.status).toBe('measured');
    expect(result.totalViolationRules.value).toBeGreaterThan(0);
    expect(result.totalAffectedNodes.value).toBeGreaterThan(0);

    // Grouping check
    const allViolations = [
      ...result.groupedByImpact.Critical,
      ...result.groupedByImpact.Serious,
      ...result.groupedByImpact.Moderate,
      ...result.groupedByImpact.Minor,
    ];
    expect(allViolations.length).toBe(result.totalViolationRules.value);

    // Verify properties on violation
    const sample = allViolations[0];
    expect(typeof sample.id).toBe('string');
    expect(typeof sample.description).toBe('string');
    expect(Array.isArray(sample.affectedSelectors)).toBe(true);
    expect(sample.affectedSelectors.length).toBeGreaterThan(0);
    expect(Array.isArray(sample.wcagTags)).toBe(true);
  });

  test('reports zero violations cleanly on an accessible document', async ({ page }) => {
    await page.setContent(`
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <title>Accessible Page</title>
        </head>
        <body style="background-color: #ffffff; color: #000000;">
          <main>
            <h1>Accessible Title</h1>
            <p>High contrast visible content</p>
            <button aria-label="Submit Form">Submit</button>
          </main>
        </body>
      </html>
    `);

    const result = await collectAccessibility(page, ['wcag2a', 'wcag2aa']);

    expect(result.totalViolationRules.value).toBe(0);
    expect(result.totalAffectedNodes.value).toBe(0);
    expect(result.countsByImpact.Critical.value).toBe(0);
    expect(result.countsByImpact.Serious.value).toBe(0);
  });

  test('flags rules that appear in one browser but not others via syncCrossBrowserA11yDiscrepancies', async () => {
    const dummyPageId = 'test-discrepancy-page';
    const timestamp = new Date().toISOString();

    const createDummyResult = (
      browser: string,
      rules: { id: string; impact: 'critical' | 'serious' | 'moderate' | 'minor' }[]
    ): AccessibilityRunResult => ({
      pageId: dummyPageId,
      pageName: 'Dummy Page',
      url: 'http://local.test',
      browser,
      browserVersion: '1.0',
      timestamp,
      settingsSnapshot: {} as any,
      accessibility: {
        tagsUsed: ['wcag2a'],
        totalViolationRules: { value: rules.length, unit: 'rules', status: 'measured' },
        totalAffectedNodes: { value: rules.length, unit: 'elements', status: 'measured' },
        countsByImpact: {
          Critical: { value: 0, unit: 'rules', status: 'measured' },
          Serious: { value: rules.length, unit: 'rules', status: 'measured' },
          Moderate: { value: 0, unit: 'rules', status: 'measured' },
          Minor: { value: 0, unit: 'rules', status: 'measured' },
        },
        groupedByImpact: {
          Critical: [],
          Serious: rules.map((r) => ({
            id: r.id,
            impact: r.impact,
            description: `Description for ${r.id}`,
            help: r.id,
            helpUrl: `https://example.com/${r.id}`,
            wcagTags: ['wcag2a'],
            tags: ['wcag2a'],
            affectedSelectors: ['body'],
            nodeCount: 1,
          })),
          Moderate: [],
          Minor: [],
        },
        crossBrowserDiscrepancies: { evaluatedBrowsers: [], hasDiscrepancies: false, rules: [] },
      },
    });

    // Save a result for chromium with rule-a and rule-b
    saveAccessibilityResult(
      createDummyResult('chromium', [
        { id: 'rule-a', impact: 'serious' },
        { id: 'rule-b', impact: 'serious' },
      ])
    );

    // Save a result for firefox with rule-a only (missing rule-b)
    saveAccessibilityResult(
      createDummyResult('firefox', [{ id: 'rule-a', impact: 'serious' }])
    );

    // Save a result for webkit with rule-a only (missing rule-b)
    saveAccessibilityResult(
      createDummyResult('webkit', [{ id: 'rule-a', impact: 'serious' }])
    );

    const discrepancies = syncCrossBrowserA11yDiscrepancies(dummyPageId);

    expect(discrepancies.hasDiscrepancies).toBe(true);
    expect(discrepancies.evaluatedBrowsers).toEqual(['chromium', 'firefox', 'webkit']);
    expect(discrepancies.rules.length).toBe(1);
    expect(discrepancies.rules[0].ruleId).toBe('rule-b');
    expect(discrepancies.rules[0].presentInBrowsers).toEqual(['chromium']);
    expect(discrepancies.rules[0].missingInBrowsers).toEqual(['firefox', 'webkit']);

    // Clean up temporary dummy result directory
    const dummyDir = resultsDir(dummyPageId);
    if (fs.existsSync(dummyDir)) {
      fs.rmSync(dummyDir, { recursive: true, force: true });
    }
  });
});

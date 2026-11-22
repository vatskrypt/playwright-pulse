/**
 * @file tests/approval.spec.ts
 * Unit tests verifying DOM element approval and promotion into config/pages.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { approveDiscoveredElements, getDiscoveryStatus } from '../src/discover/approval.ts';

const PAGES_PATH = path.resolve(process.cwd(), 'config/pages.json');

test.describe('DOM Element Approval & Baseline Promotion Engine', () => {
  let originalPagesJson: string;

  test.beforeAll(() => {
    originalPagesJson = fs.readFileSync(PAGES_PATH, 'utf-8');
  });

  test.afterAll(() => {
    // Restore original pages.json to maintain clean test integrity
    fs.writeFileSync(PAGES_PATH, originalPagesJson, 'utf-8');
  });

  test('getDiscoveryStatus returns discovery metrics and element list', () => {
    const status = getDiscoveryStatus('vest-call');
    expect(status.pageId).toBe('vest-call');
    expect(status.hasDiscoveryReport).toBe(true);
    expect(status.monitoredElementCount).toBeGreaterThan(0);
    expect(status.discoveredElementCount).toBeGreaterThan(0);
    expect(Array.isArray(status.elements)).toBe(true);
    expect(status.elements.length).toBe(status.discoveredElementCount);

    const first = status.elements[0];
    expect(first).toHaveProperty('id');
    expect(first).toHaveProperty('candidateSelectors');
    expect(first).toHaveProperty('isAlreadyMonitored');
  });

  test('approveDiscoveredElements appends new elements and ignores duplicates', () => {
    const testSelector = 'button[data-test-approval-btn="true"]';
    const testName = 'Test Approved Button';

    // 1. Initial approval
    const result1 = approveDiscoveredElements('vest-call', [
      {
        name: testName,
        selector: testSelector,
        check: 'visible',
        optional: false,
        expectText: true,
      },
    ]);

    expect(result1.success).toBe(true);
    expect(result1.addedCount).toBe(1);
    expect(result1.skippedCount).toBe(0);
    expect(fs.existsSync(result1.backupPath!)).toBe(true);

    // Verify it exists in config/pages.json
    const updatedPages = JSON.parse(fs.readFileSync(PAGES_PATH, 'utf-8'));
    const vestCall = updatedPages.find((p: any) => p.id === 'vest-call');
    const elementsList = vestCall.variants ? (vestCall.variants.public?.elements || vestCall.variants.auth?.elements) : vestCall.elements;
    const addedElement = elementsList.find((e: any) => e.selector === testSelector);
    expect(addedElement).toBeDefined();
    expect(addedElement.name).toBe(testName);

    // 2. Duplicate approval attempt - should skip cleanly without duplicating
    const result2 = approveDiscoveredElements('vest-call', [
      {
        name: testName,
        selector: testSelector,
      },
    ]);

    expect(result2.addedCount).toBe(0);
    expect(result2.skippedCount).toBe(1);
    expect(result2.skippedElements[0].reason).toContain('already configured');
  });
});

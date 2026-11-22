/**
 * @file src/collectors/accessibility.ts
 * Accessibility collector using @axe-core/playwright.
 *
 * Implements AGENTS.md Section 3.5:
 * 1. Runs @axe-core/playwright with WCAG tags from config/settings.json.
 * 2. Groups violations by impact (Critical / Serious / Moderate / Minor) with:
 *    - rule id
 *    - description
 *    - WCAG tags
 *    - affected selectors
 * 3. Compares results across browsers (chromium, firefox, webkit) for the same page
 *    and flags any rule that appears in one browser but not the others.
 */

import fs from 'node:fs';
import path from 'node:path';
import { resultsDir } from '../modeStorage.ts';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  createMetric,
  type A11yImpact,
  type A11yRuleViolation,
  type A11yGroupedViolations,
  type A11yBrowserDiscrepancy,
  type AccessibilityMetrics,
  type AccessibilityRunResult,
} from '../results.ts';

const TARGET_BROWSERS = ['chromium', 'firefox', 'webkit'] as const;

/**
 * Normalizes axe impact string into one of the 4 standard impact buckets.
 */
function normalizeImpact(impact?: string | null): A11yImpact {
  switch ((impact || '').toLowerCase()) {
    case 'critical':
      return 'critical';
    case 'serious':
      return 'serious';
    case 'moderate':
      return 'moderate';
    case 'minor':
    default:
      return 'minor';
  }
}

/**
 * Extracts WCAG-specific tags from axe rule tags.
 */
function extractWcagTags(tags: string[]): string[] {
  return tags.filter((t) => t.toLowerCase().startsWith('wcag') || t.toLowerCase().startsWith('section508'));
}

/**
 * Runs @axe-core/playwright on the given page and returns structured AccessibilityMetrics.
 */
export async function collectAccessibility(
  page: Page,
  axeTags: string[] = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
): Promise<AccessibilityMetrics> {
  const builder = new AxeBuilder({ page });
  if (Array.isArray(axeTags) && axeTags.length > 0) {
    builder.withTags(axeTags);
  }

  const axeResults = await builder.analyze();

  const groupedByImpact: A11yGroupedViolations = {
    Critical: [],
    Serious: [],
    Moderate: [],
    Minor: [],
  };

  let totalAffectedNodes = 0;

  for (const v of axeResults.violations) {
    const impact = normalizeImpact(v.impact);
    const affectedSelectors: string[] = [];
    const affectedNodes: NonNullable<A11yRuleViolation['affectedNodes']> = [];

    for (const node of v.nodes || []) {
      if (Array.isArray(node.target)) {
        const selectorStr = node.target
          .map((t) => (typeof t === 'string' ? t : JSON.stringify(t)))
          .join(' ');
        if (selectorStr) {
          affectedSelectors.push(selectorStr);
          const checks = [...((node as any).any || []), ...((node as any).all || []), ...((node as any).none || [])];
          const contrastData = checks.map((check: any) => check?.data).find((data: any) =>
            data && typeof data.contrastRatio === 'number' && data.fgColor && data.bgColor
          );
          const requiredRaw = contrastData?.expectedContrastRatio;
          const requiredRatio = typeof requiredRaw === 'number'
            ? requiredRaw
            : Number.parseFloat(String(requiredRaw || '').replace(':1', ''));
          affectedNodes.push({
            selector: selectorStr,
            ...((node as any).html ? { html: (node as any).html } : {}),
            ...((node as any).failureSummary ? { failureSummary: (node as any).failureSummary } : {}),
            ...(contrastData && Number.isFinite(requiredRatio)
              ? {
                  contrast: {
                    ratio: Number(contrastData.contrastRatio),
                    requiredRatio,
                    foreground: String(contrastData.fgColor),
                    background: String(contrastData.bgColor),
                  },
                }
              : {}),
          });
        }
      }
    }

    totalAffectedNodes += affectedSelectors.length;

    const ruleRecord: A11yRuleViolation = {
      id: v.id,
      impact,
      description: v.description,
      help: v.help,
      helpUrl: v.helpUrl,
      wcagTags: extractWcagTags(v.tags || []),
      tags: v.tags || [],
      affectedSelectors,
      affectedNodes,
      nodeCount: affectedSelectors.length,
    };

    if (impact === 'critical') groupedByImpact.Critical.push(ruleRecord);
    else if (impact === 'serious') groupedByImpact.Serious.push(ruleRecord);
    else if (impact === 'moderate') groupedByImpact.Moderate.push(ruleRecord);
    else groupedByImpact.Minor.push(ruleRecord);
  }

  const totalRules =
    groupedByImpact.Critical.length +
    groupedByImpact.Serious.length +
    groupedByImpact.Moderate.length +
    groupedByImpact.Minor.length;

  return {
    tagsUsed: axeTags,
    totalViolationRules: createMetric(totalRules, 'rules', 'measured'),
    totalAffectedNodes: createMetric(totalAffectedNodes, 'elements', 'measured'),
    countsByImpact: {
      Critical: createMetric(groupedByImpact.Critical.length, 'rules', 'measured'),
      Serious: createMetric(groupedByImpact.Serious.length, 'rules', 'measured'),
      Moderate: createMetric(groupedByImpact.Moderate.length, 'rules', 'measured'),
      Minor: createMetric(groupedByImpact.Minor.length, 'rules', 'measured'),
    },
    groupedByImpact,
    crossBrowserDiscrepancies: {
      evaluatedBrowsers: [],
      hasDiscrepancies: false,
      rules: [],
    },
  };
}

/**
 * Finds the most recent a11y-*.json file in a browser results directory.
 */
function getLatestA11yFilePath(pageId: string, browser: string, mode?: 'public' | 'auth'): string | null {
  const dir = resultsDir(pageId, browser, mode);
  if (!fs.existsSync(dir)) return null;

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('a11y-') && f.endsWith('.json'))
    .sort();

  if (files.length === 0) return null;
  return path.join(dir, files[files.length - 1]);
}

/**
 * Compares the latest accessibility JSON files across chromium, firefox, and webkit
 * for a given pageId, flags any rule that appears in one browser but not the others,
 * and updates the crossBrowserDiscrepancies field in each browser's latest a11y JSON file.
 */
export function syncCrossBrowserA11yDiscrepancies(pageId: string, mode?: 'public' | 'auth'): {
  evaluatedBrowsers: string[];
  hasDiscrepancies: boolean;
  rules: A11yBrowserDiscrepancy[];
} {
  const latestByBrowser = new Map<string, { filePath: string; data: AccessibilityRunResult }>();

  for (const browser of TARGET_BROWSERS) {
    const filePath = getLatestA11yFilePath(pageId, browser, mode);
    if (!filePath) continue;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as AccessibilityRunResult;
      latestByBrowser.set(browser, { filePath, data: parsed });
    } catch (_) {}
  }

  const evaluatedBrowsers = Array.from(latestByBrowser.keys());
  if (evaluatedBrowsers.length <= 1) {
    const emptyResult = {
      evaluatedBrowsers,
      hasDiscrepancies: false,
      rules: [],
    };
    for (const { filePath, data } of latestByBrowser.values()) {
      data.accessibility.crossBrowserDiscrepancies = emptyResult;
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    }
    return emptyResult;
  }

  // Map ruleId -> { impact, description, browsers: Set<string> }
  const ruleMap = new Map<
    string,
    { impact: A11yImpact; description: string; presentIn: Set<string> }
  >();

  for (const [browser, { data }] of latestByBrowser.entries()) {
    const groups = data.accessibility.groupedByImpact;
    const allViolations = [
      ...groups.Critical,
      ...groups.Serious,
      ...groups.Moderate,
      ...groups.Minor,
    ];

    for (const v of allViolations) {
      const existing = ruleMap.get(v.id);
      if (existing) {
        existing.presentIn.add(browser);
      } else {
        ruleMap.set(v.id, {
          impact: v.impact,
          description: v.description,
          presentIn: new Set([browser]),
        });
      }
    }
  }

  const discrepancies: A11yBrowserDiscrepancy[] = [];
  for (const [ruleId, info] of ruleMap.entries()) {
    if (info.presentIn.size < evaluatedBrowsers.length) {
      const presentInBrowsers = evaluatedBrowsers.filter((b) => info.presentIn.has(b));
      const missingInBrowsers = evaluatedBrowsers.filter((b) => !info.presentIn.has(b));
      discrepancies.push({
        ruleId,
        impact: info.impact,
        description: info.description,
        presentInBrowsers,
        missingInBrowsers,
      });
    }
  }

  const summary = {
    evaluatedBrowsers,
    hasDiscrepancies: discrepancies.length > 0,
    rules: discrepancies,
  };

  for (const { filePath, data } of latestByBrowser.values()) {
    data.accessibility.crossBrowserDiscrepancies = summary;
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  return summary;
}

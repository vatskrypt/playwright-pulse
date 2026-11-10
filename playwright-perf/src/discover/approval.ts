/**
 * @file src/discover/approval.ts
 * Core logic for approving discovered DOM elements and promoting them into config/pages.json.
 * Updates both config/pages.json (baseline monitored elements) and reports/dom-discovery/<pageId>.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { PageConfig, ElementBaseline } from '../types.ts';
import { getAllPages } from '../config.ts';

export interface ElementToApprove {
  name: string;
  selector: string;
  check?: 'visible' | 'attached';
  optional?: boolean;
  expectText?: boolean;
  timeoutMs?: number;
}

export interface ApprovalResult {
  success: boolean;
  pageId: string;
  addedCount: number;
  skippedCount: number;
  addedElements: ElementToApprove[];
  skippedElements: { selector: string; reason: string }[];
  backupPath?: string;
  discoveryUpdated: boolean;
}

const PAGES_PATH = path.resolve(process.cwd(), 'config/pages.json');

/**
 * Approves a list of candidate elements for a target page:
 * 1. Backs up config/pages.json.
 * 2. Checks for duplicates against existing elements in config/pages.json.
 * 3. Appends new approved elements to config/pages.json.
 * 4. Marks matched candidate selectors in reports/dom-discovery/<pageId>.json as verified: true, approved: true.
 */
export function approveDiscoveredElements(
  pageId: string,
  elementsToApprove: ElementToApprove[]
): ApprovalResult {
  if (!fs.existsSync(PAGES_PATH)) {
    throw new Error(`Pages configuration file not found at ${PAGES_PATH}`);
  }

  const raw = fs.readFileSync(PAGES_PATH, 'utf-8');
  const pages: PageConfig[] = JSON.parse(raw);
  const targetPage = pages.find((p) => p.id.toLowerCase() === pageId.toLowerCase());

  if (!targetPage) {
    throw new Error(`Page with ID "${pageId}" not found in config/pages.json`);
  }

  // Create safety backup
  const backupDir = path.resolve(process.cwd(), '.backup');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/:/g, '-');
  const backupPath = path.join(backupDir, `pages-${timestamp}.json`);
  fs.writeFileSync(backupPath, raw, 'utf-8');

  // Existing selectors map
  const existingSelectors = new Set(targetPage.elements.map((e) => e.selector.trim()));
  const existingNames = new Set(targetPage.elements.map((e) => e.name.trim().toLowerCase()));

  const added: ElementToApprove[] = [];
  const skipped: { selector: string; reason: string }[] = [];

  for (const el of elementsToApprove) {
    const sel = el.selector.trim();
    if (!sel) {
      skipped.push({ selector: sel, reason: 'Selector cannot be empty' });
      continue;
    }

    if (existingSelectors.has(sel)) {
      skipped.push({ selector: sel, reason: 'Selector is already configured for this page' });
      continue;
    }

    let finalName = el.name?.trim() || `Discovered ${sel}`;
    if (existingNames.has(finalName.toLowerCase())) {
      finalName = `${finalName} (${sel})`;
    }

    const newElement: ElementBaseline = {
      name: finalName,
      selector: sel,
      check: el.check || 'visible',
      optional: el.optional ?? false,
      expectText: el.expectText ?? false,
      ...(el.timeoutMs ? { timeoutMs: el.timeoutMs } : {}),
    };

    targetPage.elements.push(newElement);
    existingSelectors.add(sel);
    existingNames.add(finalName.toLowerCase());
    added.push(el);
  }

  // Save updated config/pages.json
  if (added.length > 0) {
    fs.writeFileSync(PAGES_PATH, JSON.stringify(pages, null, 2), 'utf-8');
  }

  // Update discovery JSON file if it exists
  let discoveryUpdated = false;
  const discoveryJsonPath = path.resolve(process.cwd(), 'reports/dom-discovery', `${pageId}.json`);
  if (fs.existsSync(discoveryJsonPath)) {
    try {
      const discRaw = fs.readFileSync(discoveryJsonPath, 'utf-8');
      const discJson = JSON.parse(discRaw);
      const approvedSet = new Set(added.map((a) => a.selector.trim()));

      let modifiedCount = 0;
      if (Array.isArray(discJson.elements)) {
        for (const el of discJson.elements) {
          if (Array.isArray(el.candidateSelectors)) {
            for (const cand of el.candidateSelectors) {
              if (approvedSet.has(cand.selector?.trim())) {
                cand.verified = true;
                cand.approved = true;
                modifiedCount++;
              }
            }
          }
        }
      }

      if (Array.isArray(discJson.dynamicElements)) {
        for (const dyn of discJson.dynamicElements) {
          if (Array.isArray(dyn.candidateSelectors)) {
            for (const cand of dyn.candidateSelectors) {
              if (approvedSet.has(cand.selector?.trim())) {
                cand.verified = true;
                cand.approved = true;
                modifiedCount++;
              }
            }
          }
        }
      }

      if (modifiedCount > 0) {
        fs.writeFileSync(discoveryJsonPath, JSON.stringify(discJson, null, 2), 'utf-8');
        discoveryUpdated = true;
      }
    } catch {
      // Ignore non-fatal discovery file update error
    }
  }

  return {
    success: true,
    pageId,
    addedCount: added.length,
    skippedCount: skipped.length,
    addedElements: added,
    skippedElements: skipped,
    backupPath,
    discoveryUpdated,
  };
}

/**
 * Gets a summary comparison between discovered elements and currently monitored elements in config/pages.json.
 */
export function getDiscoveryStatus(pageId: string): {
  pageId: string;
  pageName: string;
  hasDiscoveryReport: boolean;
  monitoredElementCount: number;
  discoveredElementCount: number;
  approvedCount: number;
  unapprovedCount: number;
  elements: Array<{
    id: string;
    text: string;
    tagName: string;
    role?: string;
    framePath?: string;
    isDynamic: boolean;
    dynamicClassification?: string;
    isForegroundOverlay?: boolean;
    candidateSelectors: Array<{
      strategy: string;
      selector: string;
      isUnique: boolean;
      verified: boolean;
      approved: boolean;
    }>;
    bestSelector: string;
    isAlreadyMonitored: boolean;
  }>;
} {
  const allPages = getAllPages();
  const page = allPages.find((p) => p.id.toLowerCase() === pageId.toLowerCase());
  if (!page) {
    throw new Error(`Page "${pageId}" not found in config/pages.json`);
  }

  const existingSelectors = new Set(page.elements.map((e) => e.selector.trim()));
  const discoveryJsonPath = path.resolve(process.cwd(), 'reports/dom-discovery', `${page.id}.json`);

  if (!fs.existsSync(discoveryJsonPath)) {
    return {
      pageId: page.id,
      pageName: page.name,
      hasDiscoveryReport: false,
      monitoredElementCount: page.elements.length,
      discoveredElementCount: 0,
      approvedCount: 0,
      unapprovedCount: 0,
      elements: [],
    };
  }

  const discJson = JSON.parse(fs.readFileSync(discoveryJsonPath, 'utf-8'));
  const rawElements = Array.isArray(discJson.elements) ? discJson.elements : [];

  let approvedCount = 0;
  let unapprovedCount = 0;

  const elements = rawElements.map((el: any) => {
    const candidates = Array.isArray(el.candidateSelectors) ? el.candidateSelectors : [];
    const isApproved = candidates.some((c: any) => c.approved === true || existingSelectors.has(c.selector?.trim()));
    if (isApproved) {
      approvedCount++;
    } else {
      unapprovedCount++;
    }

    // Pick best candidate: preference to unique role-name, data-testid, or stable-id
    const bestCand =
      candidates.find((c: any) => c.isUnique && (c.strategy === 'data-testid' || c.strategy === 'role-name' || c.strategy === 'stable-id')) ||
      candidates.find((c: any) => c.isUnique) ||
      candidates[0];

    const bestSelector = bestCand?.selector || '';
    const isAlreadyMonitored = candidates.some((c: any) => existingSelectors.has(c.selector?.trim()));

    return {
      id: el.elementId || el.id || bestSelector,
      text: el.text || el.accessibleName || el.placeholder || '',
      tagName: el.tagName || '',
      role: el.role || undefined,
      framePath: el.framePath || 'Main Document',
      isDynamic: !!el.dynamicClassification && el.dynamicClassification !== 'standard',
      dynamicClassification: el.dynamicClassification || 'standard',
      isForegroundOverlay: !!el.isForegroundOverlay,
      candidateSelectors: candidates.map((c: any) => ({
        strategy: c.strategy,
        selector: c.selector,
        isUnique: !!c.isUnique,
        verified: !!c.verified || existingSelectors.has(c.selector?.trim()),
        approved: !!c.approved || existingSelectors.has(c.selector?.trim()),
      })),
      bestSelector,
      isAlreadyMonitored,
    };
  });

  return {
    pageId: page.id,
    pageName: page.name,
    hasDiscoveryReport: true,
    monitoredElementCount: page.elements.length,
    discoveredElementCount: elements.length,
    approvedCount,
    unapprovedCount,
    elements,
  };
}

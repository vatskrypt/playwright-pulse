/**
 * @file src/discover/approval.ts
 * Core logic for approving discovered DOM elements and promoting them into config/pages.json.
 * Updates both config/pages.json (baseline monitored elements) and reports/dom-discovery/<pageId>.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Mode, PageConfig, ElementBaseline } from '../types.ts';
import { isLegacyPageEntry, resolveMode } from '../modes.ts';
import { getAllPages } from '../config.ts';
import { normalizeBaseline } from '../baselineSchema.ts';

export interface ElementToApprove extends ElementBaseline {
  name: string;
  selector: string;
  check?: 'visible' | 'attached';
  optional?: boolean;
  expectText?: boolean;
  timeoutMs?: number;
  region?: string;
  componentType?: string;
  containerSelector?: string;
  frameContext?: string;
  frame?: string;
  transient?: boolean;
  triggeredBy?: string;
}

/**
 * Infers location, component type, spaced title/description, and region-scoped selectors
 * for discovered elements loaded from older discovery JSON files before re-scan.
 */
export function enrichDiscoveredElementsWithLocation(rawElements: any[]): any[] {
  const enriched = rawElements.map((el: any) => {
    const tag = (el.tag || el.tagName || 'div').toLowerCase();
    const role = el.role || (tag === 'button' ? 'button' : tag === 'a' ? 'link' : null);
    const containerTag = (el.container?.tag || '').toLowerCase();
    const containerId = (el.container?.id || '').toLowerCase();
    const containerSel = el.containerSelector || el.container?.selector || '';
    const overlayCls = el.overlayContext?.classification || el.dynamicClassification || 'standard';

    // 1. Clean accessible text if concatenated without spaces (e.g. "VestFolioUnderstand your portfolio→")
    const origAcc: string = el.accessibleName || el.text || el.label || el.placeholder || '';
    let rawText: string = origAcc;
    let title: string | null = el.title || null;
    let description: string | null = el.description || null;

    if (origAcc && !el.title) {
      // Split before the Capitalized word that starts a sentence/phrase (followed by lowercase + space)
      const sentenceSplit = origAcc.match(/^(.+?)([A-Z][a-z]+\s+[a-z].*)$/);
      if (sentenceSplit) {
        title = sentenceSplit[1].trim();
        description = sentenceSplit[2]
          .replace(/([^\s])(→|←|›|»)/g, '$1 $2')
          .replace(/\s+/g, ' ')
          .trim();
        rawText = `${title} ${description}`.trim();
      } else {
        rawText = origAcc
          .replace(/([^\s])(→|←|›|»)/g, '$1 $2')
          .replace(/\s+/g, ' ')
          .trim();
        title = rawText;
      }
    }

    // 2. Infer region & confidence if not already present
    let region: string = el.region || '';
    let regionConfidence: 'landmark' | 'heuristic' = el.regionConfidence || 'landmark';
    if (!region) {
      if (overlayCls === 'modal' || overlayCls === 'dialog') {
        region = 'modal';
      } else if (overlayCls === 'popup' || overlayCls === 'tooltip') {
        region = 'popup/popover';
      } else if (overlayCls === 'dropdown') {
        region = 'dropdown/menu';
      } else if (overlayCls === 'toast') {
        region = 'toast';
      } else if (overlayCls === 'banner' || /cookie|consent/i.test(containerId)) {
        region = 'cookie-banner';
      } else if (overlayCls === 'floating-panel') {
        region = 'sticky-floating';
      } else if (containerTag === 'nav' || el.container?.role === 'navigation') {
        region = /sidebar|side-nav|vm-sidebar/i.test(containerSel) ? 'sidebar-nav' : 'primary-nav';
      } else if (containerTag === 'header' || el.container?.role === 'banner') {
        region = 'top-bar';
      } else if (containerTag === 'aside' || el.container?.role === 'complementary') {
        region = 'sidebar';
      } else if (containerTag === 'footer' || el.container?.role === 'contentinfo') {
        region = 'footer';
      } else if (/hero/i.test(containerSel)) {
        region = 'hero';
      } else if (containerSel) {
        region = 'main-content';
      } else {
        region = 'main-content';
        regionConfidence = 'heuristic';
      }
    }

    // 3. Infer componentType if not already present
    let componentType: string = el.componentType || '';
    if (!componentType) {
      const inputType = (el.type || '').toLowerCase();
      if (role === 'tab') componentType = 'tab';
      else if (role === 'menuitem') componentType = 'menu-item';
      else if (role === 'combobox' || tag === 'select') componentType = 'combobox';
      else if (role === 'checkbox' || role === 'radio' || role === 'switch' || inputType === 'checkbox' || inputType === 'radio') {
        componentType = 'checkbox';
      } else if (tag === 'input' || tag === 'textarea' || role === 'textbox' || role === 'searchbox') {
        componentType = 'input';
      } else if (tag === 'a' || role === 'link') {
        if (description || rawText.length > 28) {
          componentType = 'card-link';
        } else if (region === 'primary-nav' || region === 'sidebar-nav' || region === 'top-bar') {
          componentType = 'nav-link';
        } else {
          componentType = 'link';
        }
      } else if (tag === 'button' || role === 'button') {
        componentType = rawText.length <= 2 ? 'icon-button' : 'button';
      } else {
        componentType = 'other';
      }
    }

    // 4. Container path & selector
    const effectiveContainerSelector =
      containerSel ||
      (region === 'top-bar'
        ? 'header'
        : region === 'primary-nav' || region === 'sidebar-nav'
          ? 'nav'
          : region === 'footer'
            ? 'footer'
            : region === 'sidebar'
              ? 'aside'
              : 'main');
    const containerPath =
      el.containerPath ||
      (containerSel ? `${containerSel} > ${tag}` : `${effectiveContainerSelector} > ${tag}`);

    // 5. Frame context (Fix bug: main-page elements must ALWAYS be 'main', never container.label)
    const frameId = el.frameId || 'main';
    const frameContext =
      el.frameContext || (frameId === 'main' ? 'main' : frameId);

    // 6. Temporal & overlay metadata
    const isOverlay = Boolean(
      el.isOverlay ??
        el.isForegroundOverlay ??
        (region === 'modal' ||
          region === 'popup/popover' ||
          region === 'dropdown/menu' ||
          region === 'cookie-banner' ||
          region === 'toast' ||
          region === 'sticky-floating')
    );
    const isDynamic = Boolean(el.isDynamic);
    const firstAppearedMs = el.firstAppearedMs ?? 0;
    const appearsAfter =
      el.appearsAfter ||
      (isDynamic && firstAppearedMs > 0
        ? `after mutation @ ${(firstAppearedMs / 1000).toFixed(1)}s`
        : 'on load');
    const transient = Boolean(el.transient ?? (isDynamic || isOverlay));

    // 7. Ensure region-scoped candidate selector exists when container & accessibleName/role exist
    const candidates = Array.isArray(el.candidateSelectors) ? [...el.candidateSelectors] : [];
    const hasRegionScoped = candidates.some((c: any) => c.strategy === 'region-scoped');
    const originalAccName = el.accessibleName || el.text || '';
    if (!hasRegionScoped && effectiveContainerSelector && (role || originalAccName)) {
      const esc = (v: string) => v.replace(/["\\]/g, '\\$&');
      const sqEsc = (v: string) => v.replace(/['\\]/g, '\\$&');
      const scopedSel =
        role && originalAccName
          ? `${effectiveContainerSelector} >> role=${role}[name="${esc(originalAccName)}"]`
          : `${effectiveContainerSelector} >> ${tag}:has-text("${esc(originalAccName)}")`;
      const pwExpr =
        role && originalAccName
          ? `page.locator('${sqEsc(effectiveContainerSelector)}').getByRole('${sqEsc(role)}', { name: '${sqEsc(originalAccName)}' })`
          : `page.locator('${sqEsc(effectiveContainerSelector)}').getByText('${sqEsc(originalAccName)}')`;
      const containerCand = candidates.find((c: any) => c.strategy === 'container-scoped');
      const isUniqueScoped = containerCand ? Boolean(containerCand.isUnique) : true;
      candidates.unshift({
        strategy: 'region-scoped',
        selector: scopedSel,
        playwrightExpression: pwExpr,
        matchCount: 1,
        visibleMatchCount: 1,
        hiddenMatchCount: 0,
        matchesTarget: true,
        isTargetVisible: true,
        isUnique: isUniqueScoped,
        isUniqueVisible: isUniqueScoped,
        isUniqueInContainer: true,
        containerSelector: effectiveContainerSelector,
        verified: false,
        approved: false,
      });
    }

    return {
      ...el,
      accessibleName: rawText || el.accessibleName,
      title,
      description,
      region,
      regionConfidence,
      componentType,
      containerPath,
      containerSelector: effectiveContainerSelector,
      frameContext,
      isOverlay,
      overlayType: el.overlayType || (isOverlay ? region : undefined),
      isFixedOrSticky: Boolean(el.isFixedOrSticky ?? (region === 'sticky-floating')),
      appearsAfter,
      transient,
      candidateSelectors: candidates,
    };
  });

  // Compute Duplicate Across Regions flag
  const nameRegionMap = new Map<string, Set<string>>();
  for (const item of enriched) {
    const keyName = (item.accessibleName || item.label || '').toLowerCase().trim();
    if (!keyName) continue;
    const keyRole = (item.role || item.tag || item.tagName || '').toLowerCase();
    const key = `${keyRole}::${keyName}`;
    if (!nameRegionMap.has(key)) nameRegionMap.set(key, new Set<string>());
    nameRegionMap.get(key)!.add(item.region || 'unknown');
  }

  for (const item of enriched) {
    const keyName = (item.accessibleName || item.label || '').toLowerCase().trim();
    if (!keyName) {
      item.isDuplicateAcrossRegions = false;
      continue;
    }
    const keyRole = (item.role || item.tag || item.tagName || '').toLowerCase();
    const key = `${keyRole}::${keyName}`;
    const regions = nameRegionMap.get(key);
    item.isDuplicateAcrossRegions = Boolean(regions && regions.size > 1);
  }

  return enriched;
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
  elementsToApprove: ElementToApprove[],
  mode?: Mode,
  pagesPath = PAGES_PATH
): ApprovalResult {
  if (!fs.existsSync(pagesPath)) {
    throw new Error(`Pages configuration file not found at ${PAGES_PATH}`);
  }

  const raw = fs.readFileSync(pagesPath, 'utf-8');
  const pages: PageConfig[] = JSON.parse(raw);
  const pageEntry = pages.find((p) => p.id.toLowerCase() === pageId.toLowerCase()) as any;
  const targetMode: Mode = mode || (pageEntry?.variants ? resolveMode(pageEntry) : pageEntry?.requiresAuth ? 'auth' : 'public') || 'public';
  const targetPage = pageEntry?.variants ? pageEntry.variants[targetMode] : pageEntry;
  const baseDir = path.dirname(path.dirname(pagesPath));

  if (!targetPage) {
    throw new Error(`Page with ID "${pageId}" not found in config/pages.json`);
  }

  // Create safety backup
  const backupDir = path.resolve(baseDir, '.backup');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/:/g, '-');
  const backupPath = path.join(backupDir, `pages-${timestamp}.json`);
  fs.writeFileSync(backupPath, raw, 'utf-8');

  // Existing selectors map
  const existingSelectors = new Set(targetPage.elements.map((e: ElementBaseline) => e.selector.trim()));
  const existingNames = new Set(targetPage.elements.map((e: ElementBaseline) => e.name.trim().toLowerCase()));

  const added: ElementToApprove[] = [];
  const skipped: { selector: string; reason: string }[] = [];

  for (const el of elementsToApprove) {
    const sel = el.selector.trim();
    if (!sel) {
      skipped.push({ selector: sel, reason: 'Selector cannot be empty' });
      continue;
    }

    if (targetPage.elements.some((existing: ElementBaseline) => existing.id && existing.id === el.id || existing.selector.trim() === sel && JSON.stringify(existing.framePath ?? (existing.frame ? [existing.frame] : [])) === JSON.stringify(el.framePath ?? (el.frame ? [el.frame] : [])))) {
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
      ...(el.region ? { region: el.region } : {}),
      ...(el.componentType ? { componentType: el.componentType } : {}),
      ...(el.containerSelector ? { containerSelector: el.containerSelector } : {}),
      ...(el.frameContext ? { frameContext: el.frameContext } : {}),
      ...(el.frame ? { frame: el.frame } : {}),
      ...(el.transient !== undefined ? { transient: el.transient } : {}),
      ...(el.triggeredBy ? { triggeredBy: el.triggeredBy } : {}),
    };

    const canonical = normalizeBaseline({ ...el, ...newElement, approvalStatus: 'approved',
      check: el.expectedState || el.check || 'visible', triggeredBy: el.interactionPath ? undefined : el.triggeredBy }, pageId, targetMode);
    targetPage.elements.push(canonical);
    existingSelectors.add(sel);
    existingNames.add(finalName.toLowerCase());
    added.push(el);
  }

  // Save updated config/pages.json
  if (added.length > 0) {
    // A variant that had no baseline yet becomes active once it has approved elements.
    if (targetPage.enabled === false) targetPage.enabled = true;
    fs.writeFileSync(pagesPath, JSON.stringify(pages, null, 2), 'utf-8');
  }

  // Update discovery JSON file if it exists (both mode-specific and base file)
  let discoveryUpdated = false;
  const targetReportPaths = [
    path.resolve(baseDir, 'reports/dom-discovery', `${pageId}.${targetMode}.json`),
    path.resolve(baseDir, 'reports/dom-discovery', `${pageId}.json`),
  ];
  const uniqueReportPaths = Array.from(new Set(targetReportPaths));

  for (const discoveryJsonPath of uniqueReportPaths) {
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
 * Resolves the discovery report path for a page and mode.
 * Checks for `<pageId>.<mode>.json` first, then falls back to `<pageId>.json`.
 */
export function resolveDiscoveryReportPath(pageId: string, mode?: Mode): string {
  const dir = path.resolve(process.cwd(), 'reports/dom-discovery');
  const safeId = pageId.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  if (mode) {
    const modePath = path.join(dir, `${safeId}.${mode}.json`);
    if (fs.existsSync(modePath)) return modePath;
  }
  return path.join(dir, `${safeId}.json`);
}

/**
 * Gets a summary comparison between discovered elements and currently monitored elements in config/pages.json.
 */
export function getDiscoveryStatus(pageId: string, mode?: Mode): {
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
  const allPages = getAllPages(undefined, mode);
  const page = allPages.find((p) => p.id.toLowerCase() === pageId.toLowerCase());
  if (!page) {
    throw new Error(`Page "${pageId}" not found in config/pages.json`);
  }

  const existingSelectors = new Set(page.elements.map((e) => e.selector.trim()));
  const discoveryJsonPath = resolveDiscoveryReportPath(page.id, mode);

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
  const enrichedElements = enrichDiscoveredElementsWithLocation(rawElements);

  let approvedCount = 0;
  let unapprovedCount = 0;

  const elements = enrichedElements.map((el: any) => {
    const candidates = Array.isArray(el.candidateSelectors) ? el.candidateSelectors : [];
    const isApproved = candidates.some((c: any) => c.approved === true || existingSelectors.has(c.selector?.trim()));
    if (isApproved) {
      approvedCount++;
    } else {
      unapprovedCount++;
    }

    // Pick best candidate: preference to unique data-testid, region-scoped, role-name, or stable-id
    const bestCand =
      candidates.find((c: any) => c.isUnique && (c.strategy === 'data-testid' || c.strategy === 'region-scoped' || c.strategy === 'role-name' || c.strategy === 'stable-id')) ||
      candidates.find((c: any) => c.isUnique) ||
      candidates[0];

    const bestSelector = bestCand?.selector || '';
    const isAlreadyMonitored = candidates.some((c: any) => existingSelectors.has(c.selector?.trim()));
    const frameCtx = el.frameContext || (el.frameId === 'main' || !el.frameId ? 'main' : el.frameId);

    return {
      id: el.elementId || el.id || bestSelector,
      text: el.accessibleName || el.text || el.label || el.placeholder || '',
      title: el.title || null,
      description: el.description || null,
      tagName: el.tag || el.tagName || '',
      role: el.role || undefined,
      region: el.region || 'main-content',
      regionConfidence: el.regionConfidence || 'landmark',
      unknownReason: el.unknownReason || undefined,
      componentType: el.componentType || 'other',
      containerPath: el.containerPath || '',
      containerSelector: el.containerSelector || '',
      position: el.position || undefined,
      isFixedOrSticky: Boolean(el.isFixedOrSticky),
      isOverlay: Boolean(el.isOverlay),
      overlayType: el.overlayType || undefined,
      frameContext: frameCtx,
      frameSelector: el.frameSelector || undefined,
      framePath: frameCtx === 'main' ? 'Main Document' : frameCtx,
      appearsAfter: el.appearsAfter || 'on load',
      transient: Boolean(el.transient),
      triggeredBy: el.triggeredBy || undefined,
      isDuplicateAcrossRegions: Boolean(el.isDuplicateAcrossRegions),
      isDynamic: Boolean(el.isDynamic || (el.dynamicClassification && el.dynamicClassification !== 'standard')),
      dynamicClassification: el.overlayContext?.classification || el.dynamicClassification || 'standard',
      isForegroundOverlay: Boolean(el.isForegroundOverlay),
      candidateSelectors: candidates.map((c: any) => ({
        strategy: c.strategy,
        selector: c.selector,
        playwrightExpression: c.playwrightExpression || undefined,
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

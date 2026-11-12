import type { Page } from '@playwright/test';
import type { DiscoveryReport, DiscoveredElement } from './discovery.ts';
import { createBaselineId } from '../baselineSchema.ts';
import { DEFAULT_URL_POLICY, validateInteractionPath, type InteractionStep, type UrlPolicy } from '../interactionSchema.ts';
import { guardDiscoveryPage, interactionLocator, replayInteractionPath, sameLogicalRequestUrl, type ReplayStepResult } from '../interactionReplay.ts';

export interface ExplorationOptions {
  maxPaths?: number;
  maxDepth?: number;
  timeoutMs?: number;
  urlPolicy?: UrlPolicy;
  /** Explicitly approved paths only; required for arbitrary clicks or typing. */
  approvedPaths?: InteractionStep[][];
}
export interface ExplorationAttempt { path: InteractionStep[]; success: boolean; steps: ReplayStepResult[]; error?: string }

function framePaths(report: DiscoveryReport): Map<string, string[]> {
  const paths = new Map<string, string[]>([['main', []]]);
  const visit = (frames: DiscoveryReport['frames'], parent: string[]) => {
    for (const frame of frames) {
      if (paths.has(frame.frameId)) continue;
      const current = [...parent, frame.selector];
      paths.set(frame.frameId, current);
      visit(frame.nestedFrames || [], current);
    }
  };
  visit(report.frames, []);
  return paths;
}

async function validateSelector(page: Page, element: DiscoveredElement) {
  if (!element.observationSelector) return undefined;
  const reference = interactionLocator(page, element.observationSelector, element.framePath);
  if (await reference.count() !== 1) return undefined;
  const expected = await reference.elementHandle({ timeout: 1000 }).catch(() => null);
  if (!expected) return undefined;
  try {
    const rank = ['role-name', 'data-testid', 'stable-id', 'label', 'region-scoped', 'container-scoped'];
    const candidates = [...element.candidateSelectors].sort((a, b) => {
      const priority = (strategy: string) => rank.includes(strategy) ? rank.indexOf(strategy) : rank.length;
      return priority(a.strategy) - priority(b.strategy);
    });
    for (const candidate of candidates) {
      try {
        const locator = interactionLocator(page, candidate.selector, element.framePath);
        const count = await locator.count();
        candidate.matchCount = count;
        candidate.isUnique = count === 1;
        if (count !== 1) continue;
        if (!await locator.evaluate((node, target) => node === target, expected)) continue;
        candidate.verified = true;
        return candidate.selector;
      } catch { candidate.verified = false; }
    }
  } finally { await expected.dispose(); }
  return undefined;
}

/** Only semantic reveal controls are auto-clicked. Other controls stay visible for review. */
async function safeActions(page: Page, element: DiscoveredElement, selector: string): Promise<InteractionStep[]> {
  const locator = interactionLocator(page, selector, element.framePath);
  const safety = await locator.evaluate(node => {
    const el = node as HTMLElement;
    const label = `${el.textContent || ''} ${el.getAttribute('aria-label') || ''}`;
    const dangerous = /delete|remove|purchase|buy|pay|submit|sign.?out|log.?out|confirm|unsubscribe/i.test(label);
    const link = Boolean(el.closest('a[href]'));
    const submit = el.tagName === 'INPUT' || el.tagName === 'BUTTON' && Boolean((el as HTMLButtonElement).form) && (el as HTMLButtonElement).type !== 'button';
    const controlled = (el.getAttribute('aria-controls') || '').split(/\s+/).map(id => document.getElementById(id)).filter(Boolean);
    const nativePopover = el.getAttribute('popovertarget');
    const reveal = el.tagName === 'SUMMARY' && el.parentElement?.tagName === 'DETAILS' ||
      Boolean(nativePopover && document.getElementById(nativePopover)?.hasAttribute('popover')) ||
      el.getAttribute('aria-expanded') === 'false' && controlled.length > 0 ||
      el.getAttribute('role') === 'tab' && el.getAttribute('aria-selected') !== 'true' && controlled.length > 0 ||
      el.hasAttribute('aria-haspopup') && controlled.length > 0;
    return { dangerous, safe: !dangerous && !link && !submit, reveal, input: el.matches('input:not([type=password]):not([type=file]),textarea'),
      hover: el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded'),
      offscreen: el.getBoundingClientRect().top >= innerHeight || el.getBoundingClientRect().bottom <= 0 };
  });
  const base = { target: selector, framePath: element.framePath };
  if (safety.dangerous) return [];
  const steps: InteractionStep[] = [];
  if (safety.hover) steps.push({ ...base, action: 'hover' });
  if (safety.safe && safety.reveal) steps.push({ ...base, action: 'click' });
  if (safety.input) steps.push({ ...base, action: 'focus' });
  if (safety.offscreen) steps.push({ ...base, action: 'scrollIntoView' });
  return steps;
}

export async function exploreInteractions(source: Page, initial: DiscoveryReport, options: ExplorationOptions,
  scan: (page: Page) => Promise<DiscoveryReport>, shouldStop?: () => boolean) {
  for (const value of [options.maxPaths, options.maxDepth, options.timeoutMs]) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new Error('Exploration limits must be finite and non-negative');
  }
  const maxPaths = Math.max(0, Math.min(30, options.maxPaths ?? 12));
  const maxDepth = Math.max(1, Math.min(5, options.maxDepth ?? 3));
  const timeout = Math.max(100, Math.min(5000, options.timeoutMs ?? 1200));
  for (const path of options.approvedPaths || []) {
    validateInteractionPath(path);
    if (path.length > maxDepth) throw new Error('Approved path exceeds the configured exploration depth');
  }
  const policy = options.urlPolicy ?? DEFAULT_URL_POLICY;
  const inventory = new Map<string, DiscoveredElement>();
  const queue: InteractionStep[][] = (options.approvedPaths || []).map(path => path.map(step => ({ ...step, timeoutMs: Math.min(step.timeoutMs ?? timeout, timeout) })));
  const visited = new Set<string>();
  const attempts: ExplorationAttempt[] = [];
  const initialVisible = new Set<string>();
  const initialKnown = new Set<string>();

  async function capture(page: Page, report: DiscoveryReport, path: InteractionStep[], first = false) {
    const paths = framePaths(report);
    const semanticIdentity = (element: DiscoveredElement) => {
      const label = element.label || element.placeholder || element.name || element.identityText || element.href;
      return label ? JSON.stringify([element.frameId, element.tag, element.role, element.type,
        element.container?.selector || '', label, element.href || '']) : undefined;
    };
    const semanticCounts = new Map<string, number>();
    for (const element of report.elements) {
      const key = semanticIdentity(element);
      if (key) semanticCounts.set(key, (semanticCounts.get(key) || 0) + 1);
    }
    for (const element of report.elements) {
      element.framePath = paths.get(element.frameId) || [];
      if (element.observationSelector) {
        element.isVisible = await interactionLocator(page, element.observationSelector, element.framePath).isVisible().catch(() => false);
      }
      const selector = await validateSelector(page, element);
      const stableCandidate = element.candidateSelectors.find(c => c.isUnique && (c.strategy === 'data-testid' || c.strategy === 'stable-id'));
      const semantic = semanticIdentity(element);
      const uniqueSemantic = semantic && semanticCounts.get(semantic) === 1 ? semantic : undefined;
      const identitySelector = stableCandidate?.selector || uniqueSemantic || element.observationSelector || element.id;
      element.id = createBaselineId(initial.pageId, initial.mode ?? 'public', {
        name: element.accessibleName || '', selector: identitySelector, framePath: element.framePath,
        containerSelector: stableCandidate || uniqueSemantic ? undefined : element.container?.selector,
      });
      const key = element.id;
      if (first && !element.isDynamic) { initialKnown.add(key); if (element.isVisible) initialVisible.add(key); }
      const existing = inventory.get(key);
      const revealed = element.isVisible && !initialVisible.has(key);
      const relevantPath = revealed ? path : [];
      // Keep the first validated, shortest successful path. Hidden candidates stay in inventory.
      if (!existing || element.isVisible && existing.pathValidation !== 'validated') {
        inventory.set(key, { ...element, elementSchemaVersion: 1, pageId: initial.pageId, mode: initial.mode ?? 'public',
          selector,
          initialVisibility: initialVisible.has(key) ? 'visible' : initialKnown.has(key) ? 'hidden' : 'detached',
          discoveryState: first ? (element.isDynamic ? 'delayed' : element.isVisible ? 'initial' : 'unknown') : revealed ? 'interaction-required' : 'initial',
          approvalStatus: 'unapproved', expectedState: 'visible',
          interactionPath: structuredClone(relevantPath), urlPolicy: structuredClone(policy),
          selectorCandidates: [...new Set([...(selector ? [selector] : []), ...element.candidateSelectors.map(c => c.selector)])],
          pathValidation: selector && element.isVisible ? 'validated' : 'not-validated',
          reviewReasons: [...(selector ? element.isVisible ? [] : ['Hidden; no validated reveal path yet'] : ['No unique Playwright-validated selector']),
            ...(stableCandidate || uniqueSemantic ? [] : ['Structural identity fallback; review after DOM reorder'])],
        });
      }
      if (selector && element.isVisible && path.length < maxDepth && queue.length < maxPaths * 4) {
        for (const action of await safeActions(page, element, selector)) {
          if (path.some(step => step.target === action.target && step.action === action.action && JSON.stringify(step.framePath) === JSON.stringify(action.framePath))) continue;
          queue.push([...path, { ...action, timeoutMs: timeout }]);
        }
      }
    }
  }

  await capture(source, initial, [], true);
  const browser = source.context().browser();
  if (!browser) throw new Error('Interaction discovery requires an isolated browser context');
  const storageState = await source.context().storageState();
  while (queue.length && attempts.length < maxPaths && !shouldStop?.()) {
    const path = queue.shift()!;
    const key = JSON.stringify(path);
    if (visited.has(key) || path.length > maxDepth) continue;
    visited.add(key);
    const context = await browser.newContext({ storageState, viewport: source.viewportSize(), serviceWorkers: 'block' });
    let completedSteps: ReplayStepResult[] = [];
    try {
      // No writes even during isolated setup. Initial document/iframe loads are allowed.
      await context.route('**/*', route => {
        const request = route.request();
        if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.abort();
        if (request.isNavigationRequest() && !request.frame().parentFrame() && !sameLogicalRequestUrl(initial.url, request.url(), policy)) return route.abort();
        return route.continue();
      });
      const page = await context.newPage();
      await page.goto(initial.url, { waitUntil: 'load', timeout: 15000 });
      if (page.url() !== initial.url) throw new Error('Isolated setup redirected away from the discovery URL');
      const guard = await guardDiscoveryPage(page, policy);
      try {
        const before = await page.evaluate(() => ({ html: document.body.innerHTML,
          visible: [...document.querySelectorAll('*')].filter(el => {
            const style = getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
          }).length }));
        const replay = await replayInteractionPath(page, path, guard);
        completedSteps = replay.steps;
        if (!replay.success) { attempts.push({ path, ...replay }); continue; }
        // Observe changes through condition-based animation-frame polling, including CSS-only changes.
        await page.waitForFunction(previous => document.body.innerHTML !== previous.html ||
          [...document.querySelectorAll('*')].filter(el => {
            const style = getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
          }).length !== previous.visible, before, { timeout }).catch(() => {});
        await guard.assert();
        const snapshot = await scan(page);
        await guard.assert();
        await capture(page, snapshot, path);
        attempts.push({ path, ...replay });
      } finally { await guard.dispose(); }
    } catch (error) { attempts.push({ path, success: false, steps: completedSteps, error: String(error) }); }
    finally { await context.close(); }
  }
  return { elements: [...inventory.values()], attempts, truncated: queue.length > 0 };
}

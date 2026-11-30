import type { Page, FrameLocator, Route } from '@playwright/test';
import { DEFAULT_URL_POLICY, validateInteractionPath, validateUrlPolicy, type InteractionStep, type UrlPolicy } from './interactionSchema.ts';
import { isMutationPermitted, type ApprovedNetworkMutation } from './journeyApproval.ts';

export function sameLogicalUrl(boundary: string, current: string, policy: UrlPolicy = DEFAULT_URL_POLICY): boolean {
  const a = new URL(boundary), b = new URL(current);
  if (a.origin !== b.origin || a.pathname !== b.pathname) return false;
  if (!policy.allowHashChanges && a.hash !== b.hash) return false;
  for (const key of policy.allowedQueryParameters) { a.searchParams.delete(key); b.searchParams.delete(key); }
  return a.search === b.search;
}

/** Network request URLs omit fragments; page/history checks must still enforce them. */
export function sameLogicalRequestUrl(boundary: string, requestUrl: string, policy: UrlPolicy = DEFAULT_URL_POLICY): boolean {
  return sameLogicalUrl(boundary, requestUrl, { ...policy, allowHashChanges: true });
}

export function interactionLocator(page: Page, target: string, frames: string[] = []) {
  let root: Page | FrameLocator = page;
  for (const frame of frames) root = root.frameLocator(frame);
  return root.locator(target);
}

export interface GuardDiscoveryOptions {
  allowedMutations?: ApprovedNetworkMutation[];
  onApiRequest?: (req: {
    method: string;
    url: string;
    status: 'permitted' | 'blocked' | 'telemetry' | 'get';
    payload?: string;
  }) => void;
}

/** Install for the entire observation session, not just the moment a click resolves. */
export async function guardDiscoveryPage(page: Page, policy: UrlPolicy = DEFAULT_URL_POLICY, options: GuardDiscoveryOptions = {}) {
  validateUrlPolicy(policy);
  const boundary = page.url();
  const violations: string[] = [];
  const invocationCounts = new Map<string, number>();
  const initialFrames = new Map(page.frames().map(frame => [frame, frame.url()]));
  for (const frame of initialFrames.keys()) {
    await frame.evaluate(({ policy, main }) => {
      const w = window as any;
      // tsx may preserve function names through this helper when serializing callbacks.
      w.__name = w.__name || ((fn: unknown) => fn);
      const baseline = location.href;
      const original = { open: window.open, push: history.pushState, replace: history.replaceState };
      const state = { errors: [] as string[], original };
      w.__pulseDiscoveryBoundary = state;
      window.open = () => { state.errors.push('Blocked popup'); return null; };
      const allowed = (url: string | URL | null | undefined) => {
        const a = new URL(baseline), b = new URL(url == null ? location.href : String(url), location.href);
        if (!main) return a.href === b.href;
        if (a.origin !== b.origin || a.pathname !== b.pathname || !policy.allowHashChanges && a.hash !== b.hash) return false;
        for (const key of policy.allowedQueryParameters) { a.searchParams.delete(key); b.searchParams.delete(key); }
        return a.search === b.search;
      };
      history.pushState = function(data, unused, url) {
        if (!allowed(url)) { state.errors.push('Blocked history navigation'); return; }
        original.push.call(history, data, unused, url);
      };
      history.replaceState = function(data, unused, url) {
        if (!allowed(url)) { state.errors.push('Blocked history navigation'); return; }
        original.replace.call(history, data, unused, url);
      };
    }, { policy, main: frame === page.mainFrame() });
  }
  const route = async (r: Route) => {
    const request = r.request();
    const method = request.method().toUpperCase();
    const url = request.url();
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
      // Allow analytics/telemetry POST requests to be aborted without failing discovery
      const isAnalytics = /\/api\/analytics\b|\/collect\b|\/telemetry\b|\/beacon\b|\/events\b/i.test(url);
      if (isAnalytics) {
        console.log(`[Replay Guard] Silently blocked telemetry POST request: ${url}`);
        options.onApiRequest?.({ method, url, status: 'telemetry' });
        await r.abort();
        return;
      }
      const postData = request.postData();
      const payloadPreview = postData ? ` payload: ${postData.slice(0, 200)}${postData.length > 200 ? '…' : ''}` : '';

      const check = isMutationPermitted(method, url, boundary, options.allowedMutations, invocationCounts);
      if (check.permitted) {
        console.log(`[Replay Guard] Permitted approved mutating request: ${method} ${url}${payloadPreview}`);
        options.onApiRequest?.({ method, url, status: 'permitted', payload: postData ? postData.slice(0, 250) : undefined });
        await r.continue();
        return;
      }

      const violationMsg = `Blocked potentially mutating request: ${method} ${url}${payloadPreview}${check.reason ? ` (${check.reason})` : ''}`;
      console.warn(`[Replay Guard] ${violationMsg}`);
      options.onApiRequest?.({ method, url, status: 'blocked', payload: postData ? postData.slice(0, 250) : undefined });
      violations.push(violationMsg);
      await r.abort(); return;
    }
    // Track non-static API GET requests
    if (method === 'GET' && /\/api\/|\/master-construct-api\/|\/graphql\b/i.test(url) && !/\.(js|css|svg|png|jpg|jpeg|woff2?|ico)(\?.*)?$/i.test(url)) {
      options.onApiRequest?.({ method: 'GET', url, status: 'get' });
    }
    if (request.isNavigationRequest()) {
      let frame: import('@playwright/test').Frame;
      try { frame = request.frame(); } catch { violations.push('Blocked popup navigation'); await r.abort(); return; }
      const initial = initialFrames.get(frame);
      if (!initial || (frame === page.mainFrame() ? !sameLogicalRequestUrl(boundary, request.url(), policy) : request.url() !== initial)) {
        violations.push('Blocked document/frame navigation'); await r.abort(); return;
      }
    }
    await r.fallback();
  };
  await page.context().route('**/*', route);
  const popup = (opened: Page) => {
    if (opened !== page) { violations.push('Blocked popup'); void opened.close().catch(() => {}); }
  };
  page.context().on('page', popup);
  const navigated = (frame: import('@playwright/test').Frame) => {
    const initial = initialFrames.get(frame);
    // Inline child documents have no destination URL; their first appearance is safe to observe.
    if (!initial && frame.parentFrame() && ['about:blank', 'about:srcdoc'].includes(frame.url())) {
      initialFrames.set(frame, frame.url()); return;
    }
    if (!initial || (frame === page.mainFrame() ? !sameLogicalUrl(boundary, frame.url(), policy) : frame.url() !== initial)) {
      violations.push('Unexpected URL change');
    }
  };
  page.on('framenavigated', navigated);
  return {
    boundary, violations,
    assert: async () => {
      for (const frame of initialFrames.keys()) {
        const errors = await frame.evaluate(() => (window as any).__pulseDiscoveryBoundary?.errors || []).catch(() => []);
        for (const error of errors) if (!violations.includes(error)) violations.push(error);
      }
      if (violations.length || !sameLogicalUrl(boundary, page.url(), policy)) throw new Error(violations[0] || 'Unexpected URL change');
    },
    dispose: async () => {
      for (const frame of initialFrames.keys()) {
        await frame.evaluate(() => {
          const w = window as any, state = w.__pulseDiscoveryBoundary;
          if (!state) return;
          window.open = state.original.open; history.pushState = state.original.push; history.replaceState = state.original.replace;
          delete w.__pulseDiscoveryBoundary;
        }).catch(() => {});
      }
      page.off('framenavigated', navigated); page.context().off('page', popup);
      await page.context().unroute('**/*', route);
    },
  };
}

export interface ReplayStepResult {
  index: number; action: string; target: string; matchCount: number; durationMs: number;
  status: 'passed' | 'failed'; beforeUrl: string; url: string; error?: string;
}

/** Shared executor introduced for discovery; verification will adopt it in Phase 4. */
export async function replayInteractionPath(page: Page, steps: InteractionStep[], guard: { assert(): Promise<void> }) {
  validateInteractionPath(steps);
  const outcomes: ReplayStepResult[] = [];
  for (const [index, step] of steps.entries()) {
    const started = Date.now(); let matchCount = 0;
    const beforeUrl = page.url();
    try {
      await guard.assert();
      matchCount = await executeInteractionStep(page, step);
      await guard.assert();
      outcomes.push({ index, action: step.action, target: step.target, matchCount, durationMs: Date.now() - started, status: 'passed', beforeUrl, url: page.url() });
    } catch (error) {
      outcomes.push({ index, action: step.action, target: step.target, matchCount, durationMs: Date.now() - started, status: 'failed', beforeUrl, url: page.url(), error: String(error) });
      return { success: false, steps: outcomes };
    }
  }
  return { success: true, steps: outcomes };
}

/** One native Playwright action, shared by discovery replay and functional flows. */
export async function executeInteractionStep(page: Page, step: InteractionStep): Promise<number> {
  validateInteractionPath([step]);
  let locator = interactionLocator(page, step.target, step.framePath);
  const timeout = step.timeoutMs ?? 1500;
  
  // If not waiting for hidden, ensure element is attached
  if (!(step.action === 'waitFor' && step.state === 'hidden')) {
    try {
      await locator.first().waitFor({ state: 'attached', timeout: Math.min(timeout, 5000) });
    } catch {
      // Allow count check below to throw informative error
    }
  }

  let matchCount = await locator.count();
  if (matchCount > 1) {
    // If ambiguous, disambiguate by visible=true
    const visibleLocator = locator.locator('visible=true');
    const visibleCount = await visibleLocator.count().catch(() => 0);
    if (visibleCount >= 1) {
      locator = visibleLocator.first();
      matchCount = 1;
    } else {
      // Fallback: use first matching occurrence
      locator = locator.first();
      matchCount = 1;
    }
  }

  if (matchCount === 0 && !(step.action === 'waitFor' && step.state === 'hidden')) {
    throw new Error(`Expected one target, found 0 for selector: "${step.target}"`);
  }

  switch (step.action) {
    case 'hover': await locator.hover({ timeout }); break;
    case 'click': {
      try {
        await locator.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
        await locator.click({ timeout });
      } catch (err: any) {
        // Fallback: try dispatching click directly or force clicking
        try {
          await locator.dispatchEvent('click', {}, { timeout: 2000 });
        } catch {
          await locator.click({ force: true, timeout: 3000 });
        }
      }
      break;
    }
    case 'focus': await locator.focus({ timeout }); break;
    case 'fill': await locator.fill(step.value, { timeout }); break;
    case 'scrollIntoView': await locator.scrollIntoViewIfNeeded({ timeout }); break;
    case 'waitFor': await locator.waitFor({ state: step.state, timeout }); break;
  }
  return matchCount;
}

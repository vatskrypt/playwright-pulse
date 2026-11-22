import type { Page, FrameLocator, Route } from '@playwright/test';
import { DEFAULT_URL_POLICY, validateInteractionPath, validateUrlPolicy, type InteractionStep, type UrlPolicy } from './interactionSchema.ts';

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

/** Install for the entire observation session, not just the moment a click resolves. */
export async function guardDiscoveryPage(page: Page, policy: UrlPolicy = DEFAULT_URL_POLICY) {
  validateUrlPolicy(policy);
  const boundary = page.url();
  const violations: string[] = [];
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
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
      const url = request.url();
      // Allow analytics/telemetry POST requests to be aborted without failing discovery
      const isAnalytics = /\/api\/analytics\b|\/collect\b|\/telemetry\b|\/beacon\b|\/events\b/i.test(url);
      if (isAnalytics) {
        console.log(`[Replay Guard] Silently blocked telemetry POST request: ${url}`);
        await r.abort();
        return;
      }
      const postData = request.postData();
      const payloadPreview = postData ? ` payload: ${postData.slice(0, 200)}${postData.length > 200 ? '…' : ''}` : '';
      const violationMsg = `Blocked potentially mutating request: ${method} ${url}${payloadPreview}`;
      console.warn(`[Replay Guard] ${violationMsg}`);
      violations.push(violationMsg);
      await r.abort(); return;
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
      const locator = interactionLocator(page, step.target, step.framePath);
      const timeout = step.timeoutMs ?? 1500;
      matchCount = await locator.count();
      if (matchCount > 1) throw new Error(`Expected one target, found ${matchCount}`);
      if (!(step.action === 'waitFor' && step.state === 'hidden')) await locator.waitFor({ state: 'attached', timeout });
      matchCount = await locator.count();
      if (matchCount > 1 || (matchCount === 0 && !(step.action === 'waitFor' && step.state === 'hidden'))) throw new Error(`Expected one target, found ${matchCount}`);
      switch (step.action) {
        case 'hover': await locator.hover({ timeout }); break;
        case 'click': await locator.click({ timeout }); break;
        case 'focus': await locator.focus({ timeout }); break;
        case 'fill': await locator.fill(step.value, { timeout }); break;
        case 'scrollIntoView': await locator.scrollIntoViewIfNeeded({ timeout }); break;
        case 'waitFor': await locator.waitFor({ state: step.state, timeout }); break;
      }
      await guard.assert();
      outcomes.push({ index, action: step.action, target: step.target, matchCount, durationMs: Date.now() - started, status: 'passed', beforeUrl, url: page.url() });
    } catch (error) {
      outcomes.push({ index, action: step.action, target: step.target, matchCount, durationMs: Date.now() - started, status: 'failed', beforeUrl, url: page.url(), error: String(error) });
      return { success: false, steps: outcomes };
    }
  }
  return { success: true, steps: outcomes };
}

/**
 * @file src/collectors/evidence/index.ts
 * Orchestrates culprit evidence collectors for a single performance run.
 */
import type { BrowserContext, Page } from '@playwright/test';
import type {
  ErrorSection,
  MainThreadTotalsEvidence,
  RunEvidence,
  UnsupportedSection,
} from './types.ts';
import { injectSelectorHelper } from './selectorHelper.ts';
import { injectLoafObserver, collectLoafEvidence } from './loaf.ts';
import { startCssCoverage, stopCssCoverage } from './cssCoverage.ts';
import { collectDomStats } from './domStats.ts';
import { collectFontsEvidence } from './fonts.ts';
import {
  attachResponseHeaderTracker,
  collectResourcesEvidence,
  type ResponseHeaderRecord,
} from './resources.ts';
import {
  injectVitalsAttributionObservers,
  collectVitalsAttribution,
} from './vitalsAttribution.ts';

export interface EvidenceSession {
  responseHeaders: Map<string, ResponseHeaderRecord>;
  cssCoverageStarted: boolean;
}

export async function prepareEvidenceCollectors(
  page: Page,
  browserName: string
): Promise<EvidenceSession> {
  await injectSelectorHelper(page);
  await injectVitalsAttributionObservers(page);
  await injectLoafObserver(page);
  const responseHeaders = attachResponseHeaderTracker(page);
  const cssCoverageStarted = await startCssCoverage(page, browserName);
  return { responseHeaders, cssCoverageStarted };
}

async function collectMainThreadTotals(
  context: BrowserContext,
  page: Page,
  browserName: string
): Promise<MainThreadTotalsEvidence | UnsupportedSection | ErrorSection> {
  if (browserName !== 'chromium') return { unsupported: true };
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const { metrics } = await cdp.send('Performance.getMetrics');
    await cdp.detach().catch(() => {});

    const getSec = (name: string): number | null => {
      const m = metrics.find((x) => x.name === name);
      return m && typeof m.value === 'number' ? Math.round(m.value * 1000) : null;
    };

    return {
      scriptDurationMs: getSec('ScriptDuration'),
      layoutDurationMs: getSec('LayoutDuration'),
      recalcStyleDurationMs: getSec('RecalcStyleDuration'),
      taskDurationMs: getSec('TaskDuration'),
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function collectAllEvidence(
  context: BrowserContext,
  page: Page,
  browserName: string,
  session: EvidenceSession,
  throttlingMeta: { cpuRate: number | null; network: unknown }
): Promise<RunEvidence> {
  const { evidence: resources, blockingUrls } = await collectResourcesEvidence(
    page,
    session.responseHeaders
  );
  const loaf = await collectLoafEvidence(page);
  const loafCount = 'frames' in loaf ? loaf.frames.length : 0;
  const vitalsAttribution = await collectVitalsAttribution(page, loafCount);
  const cssCoverage = await stopCssCoverage(page, session.cssCoverageStarted, blockingUrls);
  const domStats = await collectDomStats(page);
  const fonts = await collectFontsEvidence(page);
  const mainThread = await collectMainThreadTotals(context, page, browserName);

  return {
    meta: { throttling: throttlingMeta },
    vitalsAttribution,
    loaf,
    resources,
    cssCoverage,
    domStats,
    fonts,
    mainThread,
  };
}

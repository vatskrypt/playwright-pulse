/**
 * @file scripts/runLighthouse.ts
 *
 * Runs Google Lighthouse against configured pages using Playwright's Chromium over CDP.
 * Supports public pages and opt-in authenticated pages using .auth/vest.json.
 * Saves standardized JSON audit artifacts to results/lighthouse/<page>/<timestamp>.json
 * and enriches dashboard page files under reports/dashboard/pages/<page>.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import lighthouse, { generateReport } from 'lighthouse';
import { chromium } from '@playwright/test';
import { getActivePages } from '../src/config.ts';
import type { PageConfig } from '../src/types.ts';
import type { LighthouseAuditResult, LighthouseRunArtifact } from '../src/types/lighthouse.ts';
import { printLighthouseWaterfall } from '../src/utils/lighthouseWaterfall.ts';

const root = path.resolve(import.meta.dirname, '..');
const resultsLighthouseDir = path.join(root, 'results', 'lighthouse');
const dashboardPagesDir = path.join(root, 'reports', 'dashboard', 'pages');

const requestedPage = process.env.PAGE?.trim();
const requestedMode = process.env.MODE?.trim().toLowerCase(); // 'public', 'auth', or 'all'
const includeAuth = process.env.LIGHTHOUSE_AUTH === '1' || requestedMode === 'auth' || requestedMode === 'all';
const saveHtmlReport = process.env.LIGHTHOUSE_HTML === '1' || process.env.LIGHTHOUSE_HTML === 'true' || true;
const showWaterfall = process.env.LIGHTHOUSE_WATERFALL !== '0' && process.env.LIGHTHOUSE_WATERFALL !== 'false';
const authStatePath = path.join(root, '.auth', 'vest.json');

function extractAudit(lhr: any): LighthouseAuditResult {
  const cats = lhr?.categories || {};
  const audits = lhr?.audits || {};

  const num = (val: any): number | null => (typeof val === 'number' && Number.isFinite(val) ? val : null);

  const rawRequests = audits['network-requests']?.details?.items;
  const networkRequests = Array.isArray(rawRequests)
    ? rawRequests.map((r: any) => ({
        url: String(r.url || ''),
        startTime: Number(r.startTime) || 0,
        endTime: Number(r.endTime) || 0,
        responseReceivedTime: typeof r.responseReceivedTime === 'number' ? r.responseReceivedTime : undefined,
        transferSize: typeof r.transferSize === 'number' ? r.transferSize : undefined,
        resourceSize: typeof r.resourceSize === 'number' ? r.resourceSize : undefined,
        statusCode: typeof r.statusCode === 'number' ? r.statusCode : undefined,
        mimeType: typeof r.mimeType === 'string' ? r.mimeType : undefined,
        resourceType: typeof r.resourceType === 'string' ? r.resourceType : undefined,
      }))
    : undefined;

  return {
    performanceScore: num(cats['performance']?.score),
    accessibilityScore: num(cats['accessibility']?.score),
    bestPracticesScore: num(cats['best-practices']?.score),
    seoScore: num(cats['seo']?.score),
    metrics: {
      lcp: num(audits['largest-contentful-paint']?.numericValue),
      fcp: num(audits['first-contentful-paint']?.numericValue),
      cls: num(audits['cumulative-layout-shift']?.numericValue),
      tbt: num(audits['total-blocking-time']?.numericValue),
      speedIndex: num(audits['speed-index']?.numericValue),
    },
    networkRequests,
  };
}

interface AuditExecutionResult {
  auditResult: LighthouseAuditResult;
  htmlReport?: string;
  lhr?: any;
}

async function runAuditForPage(
  pageConfig: PageConfig,
  mode: 'public' | 'auth',
  port: number,
  storageStateObj: any | null
): Promise<AuditExecutionResult | null> {
  const browser = await chromium.launch({
    headless: true,
    args: [`--remote-debugging-port=${port}`],
  });

  const context = await browser.newContext();

  if (mode === 'auth' && storageStateObj) {
    if (storageStateObj.cookies?.length) {
      await context.addCookies(storageStateObj.cookies);
    }
    for (const originEntry of storageStateObj.origins || []) {
      if (originEntry.localStorage?.length) {
        const prepPage = await context.newPage();
        try {
          await prepPage.goto(originEntry.origin, { timeout: 15000, waitUntil: 'commit' });
          await prepPage.evaluate((items) => {
            for (const item of items) {
              localStorage.setItem(item.name, item.value);
            }
          }, originEntry.localStorage);
        } catch (e) {
          console.warn(`[Lighthouse] Could not inject localStorage for ${originEntry.origin}: ${e}`);
        } finally {
          await prepPage.close().catch(() => {});
        }
      }
    }
  }

  // Pre-navigate to ensure connectivity and session readiness
  const page = await context.newPage();
  try {
    await page.goto(pageConfig.url, { timeout: 30000, waitUntil: 'domcontentloaded' });
  } catch (err) {
    console.warn(`[Lighthouse] Pre-navigation warning for ${pageConfig.id} (${mode}): ${err}`);
  }

  let executionResult: AuditExecutionResult | null = null;
  try {
    console.log(`[Lighthouse] Running audit on ${pageConfig.id} (${mode}) at ${pageConfig.url}...`);
    const runnerResult = await lighthouse(pageConfig.url, {
      port,
      output: 'json',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      disableStorageReset: mode === 'auth',
    });

    if (runnerResult?.lhr) {
      const auditResult = extractAudit(runnerResult.lhr);
      let htmlReport: string | undefined;
      try {
        if (saveHtmlReport) {
          htmlReport = generateReport(runnerResult.lhr, 'html') as string;
        }
      } catch (reportErr) {
        console.warn(`[Lighthouse] Could not generate HTML report for ${pageConfig.id}:`, reportErr);
      }

      executionResult = {
        auditResult,
        htmlReport,
        lhr: runnerResult.lhr,
      };
    }
  } catch (auditErr) {
    console.error(`[Lighthouse] Audit failed for ${pageConfig.id} (${mode}):`, auditErr);
  } finally {
    await browser.close().catch(() => {});
  }

  return executionResult;
}

async function main() {
  console.log('[Lighthouse] Starting Lighthouse audit run...');
  const activePages = getActivePages().filter(p => p.enabled !== false);
  const targetPages = requestedPage
    ? activePages.filter(p => p.id === requestedPage)
    : activePages;

  if (targetPages.length === 0) {
    console.log('[Lighthouse] No matching target pages found. Exiting.');
    return;
  }

  let storageStateObj: any = null;
  if (includeAuth && fs.existsSync(authStatePath)) {
    try {
      storageStateObj = JSON.parse(fs.readFileSync(authStatePath, 'utf8'));
      console.log(`[Lighthouse] Loaded authentication session from ${path.relative(root, authStatePath)}`);
    } catch (e) {
      console.warn(`[Lighthouse] Could not parse ${authStatePath}; skipping authenticated audits.`);
    }
  }

  // Collect page targets with their modes
  const auditTasks: Array<{ page: PageConfig; mode: 'public' | 'auth' }> = [];
  for (const page of targetPages) {
    const supported = page.supportedModes || (page.requiresAuth ? ['auth'] : ['public']);
    for (const mode of supported) {
      if (mode === 'auth' && (!includeAuth || !storageStateObj)) {
        continue;
      }
      if (requestedMode && requestedMode !== 'all' && requestedMode !== mode) {
        continue;
      }
      auditTasks.push({ page, mode });
    }
  }

  console.log(`[Lighthouse] Scheduled ${auditTasks.length} page audit(s).`);

  const port = 9222;
  const now = new Date();
  const timestamp = now.toISOString();

  for (const { page, mode } of auditTasks) {
    const execResult = await runAuditForPage(page, mode, port, storageStateObj);
    if (!execResult) {
      console.warn(`[Lighthouse] Skipping saving result for ${page.id} (${mode}) due to audit error.`);
      continue;
    }

    const { auditResult: result, htmlReport, lhr } = execResult;

    // 1. Save artifact under results/lighthouse/<page>/<timestamp>.json (and HTML report)
    const pageResultDir = path.join(resultsLighthouseDir, page.id, mode);
    fs.mkdirSync(pageResultDir, { recursive: true });
    const safeTimestamp = timestamp.replace(/[:.]/g, '-');
    const artifactPath = path.join(pageResultDir, `${safeTimestamp}.json`);

    const artifact: LighthouseRunArtifact = {
      schemaVersion: 1,
      timestamp,
      pageId: page.id,
      mode,
      url: page.url,
      audit: result,
    };

    fs.writeFileSync(artifactPath, JSON.stringify(artifact, null, 2), 'utf8');
    console.log(`[Lighthouse] Saved artifact: ${path.relative(root, artifactPath)}`);

    if (htmlReport) {
      const htmlPath = path.join(pageResultDir, `${safeTimestamp}.html`);
      fs.writeFileSync(htmlPath, htmlReport, 'utf8');
      console.log(`[Lighthouse] Saved interactive HTML report: ${path.relative(root, htmlPath)}`);
    }

    if (showWaterfall && lhr) {
      printLighthouseWaterfall(lhr);
    }

    // 2. Enrich dashboard JSON under reports/dashboard/pages/<page.id>.json
    const dashboardPagePath = path.join(dashboardPagesDir, `${page.id}.json`);
    if (fs.existsSync(dashboardPagePath)) {
      try {
        const pageData = JSON.parse(fs.readFileSync(dashboardPagePath, 'utf8'));
        // Attach to the specific variant and top-level
        if (pageData.variants && pageData.variants[mode]) {
          pageData.variants[mode].lighthouse = result;
        }
        if (!pageData.lighthouse || mode === 'public' || pageData.requiresAuth === (mode === 'auth')) {
          pageData.lighthouse = result;
        }
        fs.writeFileSync(dashboardPagePath, JSON.stringify(pageData, null, 2), 'utf8');
        console.log(`[Lighthouse] Attached lighthouse metrics to ${path.relative(root, dashboardPagePath)} (${mode})`);
      } catch (err) {
        console.error(`[Lighthouse] Error updating dashboard JSON ${dashboardPagePath}:`, err);
      }
    }
  }

  console.log('[Lighthouse] All audits completed.');
}

main().catch((err) => {
  console.error('[Lighthouse] Fatal runner error:', err);
  process.exit(1);
});

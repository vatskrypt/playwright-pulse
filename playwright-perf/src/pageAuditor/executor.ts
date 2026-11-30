import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { validatePublicUrl } from './security.ts';
import type { PageAuditRecord } from './types.ts';
import { PageAuditStore } from './store.ts';
import { collectPageAuditMetrics, installVitalObservers } from './metrics.ts';
import { randomUUID } from 'node:crypto';
import { summarizeMetricRuns, type AuditMetric } from './metrics.ts';
import { installInpObserver, collectInp } from './inp.ts';
import { collectExtraMetrics } from './extraMetrics.ts';
import { createNetworkCollector, analyzeNetworkEvidence, classifyAndFindDuplicates } from './network.ts';
import { generatePerformanceGuidance } from './guidance.ts';
import { collectCpuMetrics } from './cpuMetrics.ts';
import { startCpuTrace } from './cpuTrace.ts';
import { startPageCoverage } from './coverage.ts';

export async function executePageAudit(record: PageAuditRecord, store: PageAuditStore, evidenceRoot: string, signal?: AbortSignal, options: { validateUrl?: typeof validatePublicUrl } = {}): Promise<void> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const evidenceDir = path.join(evidenceRoot, record.auditId, record.runId);
  fs.mkdirSync(evidenceDir, { recursive: true });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const update = (status: PageAuditRecord['status'], phase: string, percent: number, message: string, error?: PageAuditRecord['error']) => { record.status = status; record.updatedAt = new Date().toISOString(); record.progress = { phase, percent, message }; if (error) record.error = error; store.save(record); };
  const timer = setTimeout(() => controller.abort(), record.config.timeoutMs);
  try {
    update('running', 'preparing-browser', 10, 'Preparing isolated browser');
    const validateUrl = options.validateUrl ?? validatePublicUrl;
    const url = await validateUrl(record.config.url);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: record.config.profile === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 720 } });
    const page = await context.newPage();
    await installVitalObservers(page);
    const cpuTrace = await startCpuTrace(page);
    const coverage = await startPageCoverage(page);
    const responses: Array<{ url: string; status: number }> = [];
    const network = await createNetworkCollector(page);
    page.on('response', (response) => responses.push({ url: response.url(), status: response.status() }));
    const consoleErrors: Array<{ text: string; location?: { url?: string; lineNumber?: number; columnNumber?: number }; timestamp: string }> = [];
    const pageErrors: Array<{ message: string; stack?: string; timestamp: string }> = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const loc = msg.location();
        consoleErrors.push({
          text: msg.text(),
          location: loc ? { url: loc.url || undefined, lineNumber: loc.lineNumber, columnNumber: loc.columnNumber } : undefined,
          timestamp: new Date().toISOString()
        });
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push({
        message: err?.message || String(err),
        stack: err?.stack,
        timestamp: new Date().toISOString()
      });
    });
    update('running', 'loading', 35, 'Loading webpage');
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: record.config.timeoutMs, referer: undefined });
    if (controller.signal.aborted) throw new Error('Audit timed out');
    const finalUrl = await validateUrl(page.url());
    await installInpObserver(page);
    const interactionEvidence: Array<{ action: string; selector: string; status: string; error?: string }> = [];
    const configuredInteractions = (record.config as PageAuditRecord['config'] & { interactions?: import('./types.ts').AuditInteraction[] }).interactions || [];
    for (const interaction of configuredInteractions) { if (!['click', 'hover', 'scroll'].includes(interaction.action) || !interaction.selector.trim()) { interactionEvidence.push({ action: interaction.action, selector: interaction.selector, status: 'rejected', error: 'Only non-destructive click, hover, and scroll actions are allowed' }); continue; } try { const locator = page.locator(interaction.selector).first(); if (interaction.action === 'click') await locator.click({ timeout: 5000 }); else if (interaction.action === 'hover') await locator.hover({ timeout: 5000 }); else await locator.scrollIntoViewIfNeeded({ timeout: 5000 }); if (interaction.waitMs) await page.waitForTimeout(Math.min(5000, Math.max(0, interaction.waitMs))); interactionEvidence.push({ action: interaction.action, selector: interaction.selector, status: 'completed' }); } catch (error: any) { interactionEvidence.push({ action: interaction.action, selector: interaction.selector, status: 'failed', error: error?.message || String(error) }); } }
    const trace = await cpuTrace.stop(); const codeCoverage = await coverage.stop(); const metrics = await collectPageAuditMetrics(page); Object.assign(metrics, await collectExtraMetrics(page), { cpu: await collectCpuMetrics(page) }); const observedVitals = await page.evaluate(() => (window as Window & { __pageAuditorVitals?: { lcp: number | null; cls: number } }).__pageAuditorVitals); if (observedVitals?.lcp !== null && observedVitals?.lcp !== undefined) metrics.lcp = { value: observedVitals.lcp, unit: 'ms', status: 'measured', source: 'Pre-navigation PerformanceObserver:largest-contentful-paint' }; if (observedVitals && observedVitals.cls > 0) metrics.cls = { value: observedVitals.cls, unit: 'score', status: 'measured', source: 'Pre-navigation PerformanceObserver:layout-shift' }; metrics.inp = await collectInp(page);
    const networkEvidence = network.snapshot(); const loadEventEndMs = await page.evaluate(() => { const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined; return entry && Number.isFinite(entry.loadEventEnd) && entry.loadEventEnd > 0 ? entry.loadEventEnd : undefined; }); const analysis = analyzeNetworkEvidence(networkEvidence, { loadEventEndMs }); const guidance = generatePerformanceGuidance(networkEvidence, analysis.opportunities); const snapshot = { finalUrl: finalUrl.href, title: await page.title(), capturedAt: new Date().toISOString(), responses, network: networkEvidence, networkAnalysis: { ...analysis, duplicateAndThirdParty: classifyAndFindDuplicates(networkEvidence, finalUrl.href), guidance }, cpuTrace: trace, codeCoverage, interactions: interactionEvidence, consoleErrors, pageErrors, metrics }; network.dispose();
    fs.writeFileSync(path.join(evidenceDir, 'navigation.json'), JSON.stringify(snapshot, null, 2));
    record.artifacts = [`${record.auditId}/${record.runId}/navigation.json`];
    update('completed', 'complete', 100, 'Audit navigation captured');
    await context.close();
  } catch (error: any) {
    update(controller.signal.aborted ? 'timed_out' : 'failed', 'failed', record.progress.percent, controller.signal.aborted ? 'Audit timed out' : 'Audit failed', { code: controller.signal.aborted ? 'TIMEOUT' : 'EXECUTION_FAILED', message: error?.message || String(error) });
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); await browser?.close().catch(() => undefined); }
}

export async function executePageAuditRuns(record: PageAuditRecord, store: PageAuditStore, evidenceRoot: string, signal?: AbortSignal, options: { validateUrl?: typeof validatePublicUrl } = {}): Promise<void> {
  const runCount = Math.max(1, Math.min(10, record.config.runs)); const artifacts: string[] = []; const metrics: Record<string, AuditMetric[]> = {};
  for (let index = 0; index < runCount; index += 1) { if (signal?.aborted) { record.status = 'cancelled'; store.save(record); return; } record.runId = randomUUID(); await executePageAudit(record, store, evidenceRoot, signal, options); const file = path.join(evidenceRoot, record.auditId, record.runId, 'navigation.json'); if (fs.existsSync(file)) { const evidence = JSON.parse(fs.readFileSync(file, 'utf8')); artifacts.push(`${record.auditId}/${record.runId}/navigation.json`); for (const [name, value] of Object.entries(evidence.metrics || {})) if (value && typeof value === 'object' && 'status' in value) (metrics[name] ||= []).push(value as AuditMetric); } if (record.status !== 'completed') { record.artifacts = artifacts; store.save(record); return; } }
  const summaryPath = path.join(evidenceRoot, record.auditId, 'summary.json'); fs.mkdirSync(path.dirname(summaryPath), { recursive: true }); fs.writeFileSync(summaryPath, JSON.stringify({ auditId: record.auditId, runCount, metrics: Object.fromEntries(Object.entries(metrics).map(([name, values]) => [name, summarizeMetricRuns(values)])) }, null, 2)); record.artifacts = [...artifacts, `${record.auditId}/summary.json`]; record.progress = { phase: 'complete', percent: 100, message: `Completed ${runCount} audit run${runCount === 1 ? '' : 's'}` }; record.updatedAt = new Date().toISOString(); store.save(record);
}

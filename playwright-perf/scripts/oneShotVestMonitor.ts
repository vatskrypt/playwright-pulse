import { chromium } from '@playwright/test';
import { loadInteractionApprovals, executeApprovedInteraction } from '../src/interactionApproval.ts';
import { createOneShotResult, recordStage, persistOneShotJournal, persistOneShotResult } from '../src/oneShotResult.ts';
import fs from 'node:fs';
import path from 'node:path';
import { assertProductionExecutionAllowed } from '../src/productionGuard.ts';

if (!['1', 'true'].includes((process.env.ALLOW_PRODUCTION_TESTS || '').toLowerCase())) throw new Error('Production opt-in required');
const root = path.resolve('results', 'one-shot'); const result = createOneShotResult('vest-monitor-auth-chat'); const journal = () => persistOneShotJournal(result, root); journal();
const fail = (stage: any, error: unknown) => { result.error = String(error instanceof Error ? error.message : error); recordStage(result, stage, result.error); journal(); persistOneShotResult(result, root); process.exitCode = 1; };
try {
  const browser = await chromium.launch({ headless: true }); const context = await browser.newContext({ storageState: '.auth/vest.json' }); const page = await context.newPage();
  recordStage(result, 'authorized', 'authenticated context created'); journal(); assertProductionExecutionAllowed('https://vestmind.in/portfolio-monitor'); await page.goto('https://vestmind.in/portfolio-monitor', { waitUntil: 'domcontentloaded', timeout: 30000 }); await page.waitForTimeout(1500);
  const frame = page.frames().find(f => f.url().includes('/monitor/basic/')); if (!frame) throw new Error('frame-pulse missing'); recordStage(result, 'authorized', 'frame-pulse resolved'); journal();
  const target = frame.locator('button[aria-label="Chat with your portfolio"][aria-controls="portfolio-chat"]'); if (await target.count() !== 1) throw new Error('target missing or ambiguous'); if (await target.getAttribute('aria-expanded') !== 'false') throw new Error('unexpected initial state'); if (await frame.locator('#portfolio-chat').isVisible()) throw new Error('panel initially visible'); recordStage(result, 'authorized', 'target and initial state verified'); journal();
  const approval = loadInteractionApprovals().find(a => a.id === result.interactionId); if (!approval) throw new Error('approval missing'); recordStage(result, 'authorized', 'approval validated'); journal(); recordStage(result, 'action-started'); journal();
  await executeApprovedInteraction({ id: approval.id, page: 'vest-monitor', variant: 'auth', selector: approval.selector, frame: 'frame-pulse', action: 'click', operation: 'open panel', expectedState: approval.expectedState }, async () => { await target.click(); }, [approval]);
  recordStage(result, 'action-completed'); journal(); if (await target.getAttribute('aria-expanded') !== 'true' || !await frame.locator('#portfolio-chat').isVisible()) throw new Error('panel assertion failed'); recordStage(result, 'assertion-passed'); journal(); recordStage(result, 'measurement-unavailable', 'Event Timing not collected by one-shot harness'); journal(); persistOneShotResult(result, root); await browser.close();
} catch (error) { fail(result.terminal === 'action-started' ? 'outcome-unknown' : 'harness-error', error); }

/**
 * @file src/server/api.ts
 * API Router / Middleware serving discovery inspection, element approvals,
 * and test execution for the frontend dashboard.
 */

import express, { type Request, type Response, type Router } from 'express';
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { getAllPages, getPageById } from '../config.ts';
import { approveDiscoveredElements, getDiscoveryStatus, type ElementToApprove } from '../discover/approval.ts';
import { hasExplicitProductionOptIn, isVestMindProductionUrl } from '../productionGuard.ts';
import { listInteractionApprovalEntries, prepareInteractionApproval, setInteractionApproval } from '../interactionApprovalStore.ts';

type SpawnLike = typeof spawn;
const ACTIONS = new Set(['test:elements', 'test:perf', 'test:a11y', 'discover', 'report', 'emit-dashboard', 'all']);
const PROJECTS = new Set(['chromium', 'chromium-unthrottled', 'firefox', 'webkit', 'public', 'auth']);
const REQUEST_KEYS = new Set(['action', 'pageId', 'runs', 'warmCache', 'project', 'headed', 'mode']);

export function createApiRouter(spawnProcess: SpawnLike = spawn): Router {
  const router = express.Router();
  router.use(express.json());

  // GET /api/interactions/:pageId?mode=public|auth - Review configured INP actions.
  router.get('/interactions/:pageId', (req: Request, res: Response) => {
    try {
      const mode = req.query.mode;
      if (mode !== 'public' && mode !== 'auth') return res.status(400).json({ success: false, error: 'mode must be public or auth' });
      const pagesPath = path.resolve(process.cwd(), 'config/pages.json');
      const approvalsPath = path.resolve(process.cwd(), 'INTERACTION_APPROVAL.json');
      const interactions = listInteractionApprovalEntries(req.params.pageId, mode, pagesPath, approvalsPath);
      return res.json({ success: true, pageId: req.params.pageId, mode, interactions });
    } catch (err: any) {
      return res.status(404).json({ success: false, error: err?.message || String(err) });
    }
  });

  // POST /api/interactions/:pageId/prepare - Give a legacy configured step a
  // stable ID and a pending review record. This never approves or executes it.
  router.post('/interactions/:pageId/prepare', (req: Request, res: Response) => {
    try {
      const { mode, index, expectedState } = req.body || {};
      if ((mode !== 'public' && mode !== 'auth') || !Number.isInteger(index) || index < 0) {
        return res.status(400).json({ success: false, error: 'mode and non-negative interaction index are required' });
      }
      const pagesPath = path.resolve(process.cwd(), 'config/pages.json');
      const approvalsPath = path.resolve(process.cwd(), 'INTERACTION_APPROVAL.json');
      const interaction = prepareInteractionApproval(req.params.pageId, mode, index, expectedState, pagesPath, approvalsPath);
      return res.json({ success: true, interaction });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || String(err) });
    }
  });

  // Read-only selector preview: inspect matches on the configured page without
  // performing the interaction or changing the page state.
  router.post('/interactions/:pageId/inspect-selector', async (req: Request, res: Response) => {
    let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
    try {
      const { mode, selector, frame = 'main' } = req.body || {};
      if ((mode !== 'public' && mode !== 'auth') || typeof selector !== 'string' || !selector.trim()) {
        return res.status(400).json({ success: false, error: 'mode and selector are required' });
      }
      const selected = getPageById(req.params.pageId, undefined, mode);
      if (isVestMindProductionUrl(selected.url) && !hasExplicitProductionOptIn()) {
        return res.status(403).json({ success: false, error: 'Selector preview on production requires server-side ALLOW_PRODUCTION_TESTS=true.' });
      }
      const frameKey = typeof frame === 'string' ? frame : 'main';
      const frameId = frameKey === 'main' ? null : ['frame-master', 'frame-pulse'].find((key) => frameKey === key || frameKey.startsWith(`${key} `));
      if (frameKey !== 'main' && !frameId) return res.status(400).json({ success: false, error: 'Unsupported frame. Use main, frame-master, or frame-pulse.' });

      const storageState = selected.requiresAuth && selected.storageState ? path.resolve(process.cwd(), selected.storageState) : undefined;
      if (selected.requiresAuth && (!storageState || !fs.existsSync(storageState))) {
        return res.status(409).json({ success: false, error: `Authenticated selector preview needs the saved session at ${selected.storageState || '.auth/vest.json'}.` });
      }
      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext(storageState ? { storageState } : {});
      const page = await context.newPage();
      await page.goto(selected.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const root = frameId ? page.frameLocator(`iframe#${frameId}`) : page;
      const locator = root.locator(selector);
      const count = await locator.count();
      const matches = await locator.evaluateAll((elements) => elements.slice(0, 5).map((element) => {
        const htmlElement = element as HTMLElement;
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id || null,
          role: element.getAttribute('role'),
          accessibleName: element.getAttribute('aria-label') || element.getAttribute('title'),
          text: (htmlElement.innerText || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 160),
          visible: Boolean(htmlElement.getClientRects().length) && getComputedStyle(element).visibility !== 'hidden',
        };
      }));
      return res.json({ success: true, pageId: req.params.pageId, mode, selector, frame: frameKey, count, unique: count === 1, matches });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || String(err) });
    } finally {
      if (browser) await browser.close().catch(() => undefined);
    }
  });

  // POST /api/interactions/:pageId/:approvalId - Approve or revoke a configured action.
  router.post('/interactions/:pageId/:approvalId', (req: Request, res: Response) => {
    try {
      const { mode, approve } = req.body || {};
      if ((mode !== 'public' && mode !== 'auth') || typeof approve !== 'boolean') return res.status(400).json({ success: false, error: 'mode and boolean approve are required' });
      const pagesPath = path.resolve(process.cwd(), 'config/pages.json');
      const approvalsPath = path.resolve(process.cwd(), 'INTERACTION_APPROVAL.json');
      const interaction = setInteractionApproval(req.params.pageId, mode, req.params.approvalId, approve, pagesPath, approvalsPath);
      return res.json({ success: true, interaction });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || String(err) });
    }
  });

  // GET /api/pages - List all configured target pages
  router.get('/pages', (req: Request, res: Response) => {
    try {
      const pages = getAllPages();
      const pagesSummary = pages.map((p) => ({
        id: p.id,
        name: p.name,
        url: p.url,
        requiresAuth: p.requiresAuth,
        elementCount: p.elements.length,
        hasInteractions: Array.isArray(p.interactions) && p.interactions.length > 0,
        hasDiscoveryReport: fs.existsSync(path.resolve(process.cwd(), 'reports/dom-discovery', `${p.id}.json`)),
      }));
      res.json({ success: true, pages: pagesSummary });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // GET /api/discovery/:pageId - Get detailed discovery status and elements
  router.get('/discovery/:pageId', (req: Request, res: Response) => {
    try {
      const { pageId } = req.params;
      const status = getDiscoveryStatus(pageId);
      res.json({ success: true, ...status });
    } catch (err: any) {
      res.status(404).json({ success: false, error: err?.message || String(err) });
    }
  });

  // POST /api/discovery/:pageId/approve - Approve selected elements
  router.post('/discovery/:pageId/approve', (req: Request, res: Response) => {
    try {
      const { pageId } = req.params;
      const elements: ElementToApprove[] = req.body?.elements || [];

      if (!Array.isArray(elements) || elements.length === 0) {
        return res.status(400).json({ success: false, error: 'Body must include a non-empty "elements" array' });
      }

      const result = approveDiscoveredElements(pageId, elements);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // GET /api/dashboard - Get latest dashboard aggregated data
  router.get('/dashboard', (req: Request, res: Response) => {
    try {
      const dashboardPath = path.resolve(process.cwd(), 'reports/dashboard/index.json');
      if (!fs.existsSync(dashboardPath)) {
        return res.status(404).json({ success: false, error: 'Dashboard data not generated yet. Run npm run emit-dashboard first.' });
      }
      const data = JSON.parse(fs.readFileSync(dashboardPath, 'utf-8'));
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // POST /api/run-command - Trigger test or discovery runs
  router.post('/run-command', (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const unknownKeys = Object.keys(body).filter((key) => !REQUEST_KEYS.has(key));
    if (unknownKeys.length) return res.status(400).json({ success: false, error: `Unsupported request field(s): ${unknownKeys.join(', ')}` });
    const { action, pageId, runs, warmCache, project, headed, mode } = body as Record<string, unknown>;
    if (typeof action !== 'string' || !ACTIONS.has(action)) return res.status(400).json({ success: false, error: `Unknown action: "${String(action ?? '')}"` });
    if (pageId !== undefined && (typeof pageId !== 'string' || !pageId.trim())) return res.status(400).json({ success: false, error: 'pageId must be a non-empty string' });
    if (project !== undefined && (typeof project !== 'string' || !PROJECTS.has(project))) return res.status(400).json({ success: false, error: `Unknown browser project: "${String(project)}"` });
    if (mode !== undefined && (mode !== 'public' && mode !== 'auth')) return res.status(400).json({ success: false, error: `Unknown mode: "${String(mode)}"` });
    if (runs !== undefined && (!Number.isInteger(runs) || Number(runs) < 1 || Number(runs) > 10)) return res.status(400).json({ success: false, error: 'runs must be an integer from 1 to 10' });
    if (pageId && ['test:elements', 'test:perf', 'test:a11y', 'discover'].includes(action)) {
      try {
        const selected = getPageById(pageId, undefined, mode === 'public' || mode === 'auth' ? mode : undefined);
        if (action === 'discover' && isVestMindProductionUrl(selected.url) && !hasExplicitProductionOptIn()) return res.status(403).json({ success: false, error: 'Production discovery requires server-side ALLOW_PRODUCTION_TESTS=true.' });
      }
      catch (error) { return res.status(400).json({ success: false, error: error instanceof Error ? error.message : String(error) }); }
    }

    let command = '';
    const env: NodeJS.ProcessEnv = { ...process.env };

    if (pageId) env.PAGE = pageId;
    if (mode) env.MODE = mode;
    if (runs) env.RUNS = String(runs);
    if (warmCache) env.WARM_CACHE = '1';

    let args: string[] = [];

    switch (action) {
      case 'test:elements':
        args = ['playwright', 'test', 'tests/elements'];
        if (project) args.push(`--project=${project}`);
        if (headed) args.push('--headed');
        break;
      case 'test:perf':
        args = ['playwright', 'test', 'tests/performance.spec.ts'];
        if (project) args.push(`--project=${project}`);
        if (headed) args.push('--headed');
        break;
      case 'test:a11y':
        args = ['playwright', 'test', 'tests/accessibility.spec.ts'];
        if (project) args.push(`--project=${project}`);
        if (headed) args.push('--headed');
        break;
      case 'discover':
        args = ['tsx', 'scripts/discover.ts', '--page', pageId || 'vest-call'];
        if (headed) args.push('--headed');
        break;
      case 'report':
        args = ['tsx', 'scripts/renderReport.ts'];
        break;
      case 'emit-dashboard':
        args = ['tsx', 'scripts/aggregate.ts'];
        break;
      case 'all':
        args = ['npm', 'run', 'all'];
        break;
    }

    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const child = spawnProcess(npxCmd, args, {
      cwd: process.cwd(),
      env,
      shell: true,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });

    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });

    child.on('close', (code) => {
      res.json({
        success: code === 0,
        exitCode: code,
        stdout,
        stderr,
        action,
        pageId,
      });
    });
  });

  return router;
}

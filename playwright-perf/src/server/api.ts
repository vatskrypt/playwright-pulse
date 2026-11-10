/**
 * @file src/server/api.ts
 * API Router / Middleware serving discovery inspection, element approvals,
 * and test execution for the frontend dashboard.
 */

import express, { type Request, type Response, type Router } from 'express';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { getAllPages } from '../config.ts';
import { approveDiscoveredElements, getDiscoveryStatus, type ElementToApprove } from '../discover/approval.ts';

export function createApiRouter(): Router {
  const router = express.Router();
  router.use(express.json());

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
    const { action, pageId, runs, warmCache, project, headed } = req.body || {};

    let command = '';
    const env: NodeJS.ProcessEnv = { ...process.env };

    if (pageId) env.PAGE = pageId;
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
        args = ['tsx', 'scripts/discover.ts', '--page', pageId || 'vest-call', '--allow-prod'];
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
      default:
        return res.status(400).json({ success: false, error: `Unknown action: "${action}"` });
    }

    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const child = spawn(npxCmd, args, {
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

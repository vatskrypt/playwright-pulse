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
import { PageAuditQueue, PageAuditStore } from '../pageAuditor/index.ts';
import {
  deleteManagedFlow,
  discoverySelectors,
  duplicateManagedFlow,
  importRecording,
  legacyFlowToDraft,
  listRecordings,
  renameManagedFlow,
  reorderManagedFlows,
  reviewManagedFlow,
  saveManagedFlow,
  suggestManagedChecks,
  FlowManagementError,
  defaultFlowPaths,
  type FlowPaths,
} from '../flowManagement.ts';
import {
  listFlows,
  runFlow,
  flowHistory,
  deleteFlow,
  isUnifiedFlow,
  type AnyFlowDefinition,
  type FlowRun,
  type FlowRunProgress,
} from '../flows.ts';
import { flowProductsFromPages, flowRevision, validateFlowDefinition } from '../flowValidation.ts';
import { readJourneyApprovals, writeJourneyApproval, createJourneyApproval, journeyAccountScope, journeyApprovalIssues } from '../journeyApproval.ts';
import { suggestApprovedMutations } from '../mutationEvidence.ts';
import { diagnoseFlowRun } from '../aiFlowDiagnosis.ts';
import { generateAiFlow } from '../aiFlowGeneration.ts';
import type { FlowDefinitionV1 } from '../flowSchema.ts';

type SpawnLike = typeof spawn;
const ACTIONS = new Set(['test:elements', 'test:perf', 'test:a11y', 'discover', 'report', 'emit-dashboard', 'all']);
const PROJECTS = new Set(['chromium', 'chromium-unthrottled', 'firefox', 'webkit', 'public', 'auth']);
const REQUEST_KEYS = new Set(['action', 'pageId', 'runs', 'warmCache', 'project', 'headed', 'mode']);

export function createApiRouter(spawnProcess: SpawnLike = spawn): Router {
  const router = express.Router();
  router.use(express.json());
  const pageAuditStore = new PageAuditStore({ rootDir: path.resolve(process.cwd(), 'results/page-auditor') });
  const pageAudits = new PageAuditQueue(pageAuditStore, { evidenceRoot: path.resolve(process.cwd(), 'results/page-auditor/evidence') });
  router.get('/page-auditor', (_req, res) => res.json({ success: true, audits: pageAudits.list() }));
  router.get('/page-auditor/:auditId', (req, res) => { const audit = pageAudits.get(req.params.auditId); return audit ? res.json({ success: true, audit }) : res.status(404).json({ success: false, error: 'Audit not found' }); });
  router.get('/page-auditor/:auditId/artifacts/*', (req, res) => {
    const audit = pageAudits.get(req.params.auditId);
    if (!audit) return res.status(404).json({ success: false, error: 'Audit not found' });
    const requested = String((req.params as Record<string, string>)['0'] || '').replace(/^\/+/, '').replace(/\\/g, '/');
    // The UI deliberately omits the audit-id prefix from the artifact URL. Resolve
    // that safe suffix against the allow-listed paths recorded on the audit.
    const relative = audit.artifacts.find((artifactPath) => {
      const normalized = artifactPath.replace(/\\/g, '/');
      return normalized === requested || normalized.endsWith(`/${requested}`);
    });
    if (!relative) return res.status(404).json({ success: false, error: 'Artifact not found' });
    const artifact = pageAuditStore.readArtifact(relative);
    if (!artifact) return res.status(404).json({ success: false, error: 'Artifact not found' });
    if (typeof (res as any).sendFile === 'function') {
      return (res as any).sendFile(artifact.path);
    }
    const ext = path.extname(artifact.path).toLowerCase();
    const mime = ext === '.json' ? 'application/json; charset=utf-8' : ext === '.html' ? 'text/html; charset=utf-8' : 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    return res.end(artifact.data);
  });
  router.post('/page-auditor', async (req, res) => { try { return res.status(202).json({ success: true, audit: await pageAudits.create(req.body || {}) }); } catch (err: any) { return res.status(400).json({ success: false, error: err?.message || String(err) }); } });
  router.post('/page-auditor/:auditId/cancel', (req, res) => { const audit = pageAudits.cancel(req.params.auditId); return audit ? res.json({ success: true, audit }) : res.status(404).json({ success: false, error: 'Audit not found' }); });

  // -------------------------------------------------------------
  // Functional Flows Endpoints (/api/flows/*)
  // -------------------------------------------------------------
  const flowPaths: FlowPaths = defaultFlowPaths;
  const flowResultsDir = path.resolve(process.cwd(), 'results/flows');

  // Active Live Run Controller state
  let currentRunController: {
    paused: boolean;
    assistRequested: boolean;
    aborted: boolean;
    flowId?: string;
    headed: boolean;
    logs: FlowRunProgress[];
  } | null = null;

  // GET /api/flows - List all products, active flows with history, and archived flows
  router.get('/flows', (_req: Request, res: Response) => {
    try {
      const rawPages = JSON.parse(fs.readFileSync(flowPaths.pagesPath, 'utf8'));
      const products = (Array.isArray(rawPages) ? rawPages : []).map((p: any) => ({
        id: p.id,
        name: p.name,
        modes: Object.keys(p.variants || {}).filter((m) => m === 'public' || m === 'auth'),
      }));
      const catalog = flowProductsFromPages(rawPages);
      const allFlows = listFlows(flowPaths.flowsDir);
      const configuredIds = new Set(allFlows.map((f) => f.id));

      const flows = allFlows.map((flow) => {
        const unified = !('actions' in flow);
        const editorFlow: FlowDefinitionV1 = unified ? (flow as FlowDefinitionV1) : legacyFlowToDraft(flow);
        const revision = 'revision' in flow ? flow.revision : flowRevision(flow);
        const history = flowHistory(flow.id, flowResultsDir);
        const validation = validateFlowDefinition(editorFlow, catalog);

        // Journey / production approval check
        const targetConfig = (Array.isArray(rawPages) ? rawPages : []).find((p: any) => p.id === flow.productId);
        const targetUrl = targetConfig?.variants?.[flow.mode as 'public' | 'auth']?.url || '';
        const storageState = targetConfig?.variants?.[flow.mode as 'public' | 'auth']?.storageState;
        const accountScope = journeyAccountScope(storageState);
        const journey = readJourneyApprovals().find((item) => item.flowId === flow.id && item.targetEnv === 'production');
        const approvalIssues = isVestMindProductionUrl(targetUrl)
          ? journeyApprovalIssues(editorFlow, journey, 'production', targetUrl, accountScope)
          : [];

        return {
          id: flow.id,
          name: flow.name,
          productId: flow.productId,
          collection: (flow as any).collection,
          tags: (flow as any).tags,
          mode: flow.mode,
          schemaVersion: (flow as any).schemaVersion ?? 1,
          revision,
          currentRevision: revision,
          editorFlow,
          approvalStatus: approvalIssues.length === 0 ? 'approved' : 'blocked',
          approvalIssues,
          targetUrl,
          accountScope,
          journeyApproval: journey,
          lifecycle: (flow as any).lifecycle || 'draft',
          parameters: (flow as any).parameters || [],
          validation,
          history,
          running: currentRunController?.flowId === flow.id && !currentRunController?.aborted,
        };
      });

      // Scan archived flow run directories
      const archived: { flowId: string; productId: string; history: FlowRun[] }[] = [];
      if (fs.existsSync(flowResultsDir)) {
        for (const dirName of fs.readdirSync(flowResultsDir)) {
          if (!configuredIds.has(dirName)) {
            const hist = flowHistory(dirName, flowResultsDir);
            if (hist.length > 0) {
              const productId = hist[0].productId || (products.find((p) => dirName.startsWith(p.id))?.id ?? '');
              archived.push({ flowId: dirName, productId, history: hist });
            }
          }
        }
      }

      return res.json({ products, flows, archived });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || String(err) });
    }
  });

  // GET /api/flows/recordings - List available DOM discovery recordings
  router.get('/flows/recordings', (_req: Request, res: Response) => {
    try {
      const recordings = listRecordings(flowPaths);
      return res.json({ recordings });
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 500;
      return res.status(status).json({ error: err?.message || String(err) });
    }
  });

  // GET /api/flows/discovery?productId=...&mode=... - Candidate element selectors
  router.get('/flows/discovery', (req: Request, res: Response) => {
    try {
      const productId = String(req.query?.productId || '');
      const mode = (String(req.query?.mode || '') as 'public' | 'auth') || 'public';
      if (!productId) return res.status(400).json({ error: 'productId is required' });
      const selectors = discoverySelectors(productId, mode, flowPaths);
      return res.json({ selectors });
    } catch (err: any) {
      console.error('[API /flows/discovery error]', err);
      const status = err instanceof FlowManagementError ? err.status : 500;
      return res.status(status).json({ error: err?.stack || err?.message || String(err), selectors: [] });
    }
  });

  // GET /api/flows/mutation-evidence?flowId=... - Suggested approved mutations
  router.get('/flows/mutation-evidence', (req: Request, res: Response) => {
    try {
      const flowId = String(req.query.flowId || '');
      if (!flowId) return res.status(400).json({ error: 'flowId is required' });
      const allFlows = listFlows(flowPaths.flowsDir);
      const targetFlow = allFlows.find((f) => f.id === flowId);
      if (!targetFlow) return res.status(404).json({ error: 'Flow not found' });
      const unified: FlowDefinitionV1 = !('actions' in targetFlow) ? (targetFlow as FlowDefinitionV1) : legacyFlowToDraft(targetFlow);
      const runs = flowHistory(flowId, flowResultsDir);
      const report = suggestApprovedMutations(unified, runs);
      return res.json(report);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || String(err) });
    }
  });

  // GET /api/flows/artifact/* - Serve flow run screenshot, trace, or video artifact safely
  router.get('/flows/artifact/*', (req: Request, res: Response) => {
    try {
      const requested = String((req.params as Record<string, string>)['0'] || '').replace(/^\/+/, '').replace(/\\/g, '/');
      const resolved = path.resolve(flowResultsDir, requested);
      // Containment guard: ensure requested path stays within flowResultsDir
      if (!resolved.startsWith(flowResultsDir)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      if (!fs.existsSync(resolved)) {
        return res.status(404).json({ error: 'Artifact not found' });
      }
      if (typeof (res as any).sendFile === 'function') {
        return (res as any).sendFile(resolved);
      }
      const ext = path.extname(resolved).toLowerCase();
      const mime =
        ext === '.json'
          ? 'application/json; charset=utf-8'
          : ext === '.png'
          ? 'image/png'
          : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webm'
          ? 'video/webm'
          : ext === '.zip'
          ? 'application/zip'
          : 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      return fs.createReadStream(resolved).pipe(res);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/save - Save flow draft
  router.post('/flows/save', (req: Request, res: Response) => {
    try {
      const { flow, expectedRevision } = req.body || {};
      const result = saveManagedFlow(flow, expectedRevision ?? null, flowPaths);
      return res.status(result.created ? 201 : 200).json(result);
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err), validation: err?.validation });
    }
  });

  // POST /api/flows/validate - Validate flow definition
  router.post('/flows/validate', (req: Request, res: Response) => {
    try {
      const { flow } = req.body || {};
      const catalog = flowProductsFromPages(JSON.parse(fs.readFileSync(flowPaths.pagesPath, 'utf8')));
      const validation = validateFlowDefinition(flow, catalog);
      const revision = flow ? flowRevision(flow) : '';
      return res.json({ flow: { ...flow, revision }, validation });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/review - Mark criteria reviewed
  router.post('/flows/review', (req: Request, res: Response) => {
    try {
      const { flowId, expectedRevision } = req.body || {};
      const reviewed = reviewManagedFlow(flowId, expectedRevision, flowPaths);
      return res.json({ flow: reviewed });
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err), validation: err?.validation });
    }
  });

  // POST /api/flows/rename - Rename flow
  router.post('/flows/rename', (req: Request, res: Response) => {
    try {
      const { flowId, name, expectedRevision } = req.body || {};
      const renamed = renameManagedFlow(flowId, name, expectedRevision, flowPaths);
      return res.json({ flow: renamed });
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/duplicate - Duplicate flow
  router.post('/flows/duplicate', (req: Request, res: Response) => {
    try {
      const { flowId } = req.body || {};
      const copy = duplicateManagedFlow(flowId, flowPaths);
      return res.status(201).json({ flow: copy });
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/reorder - Reorder flows for product
  router.post('/flows/reorder', (req: Request, res: Response) => {
    try {
      const { productId, order, expectedOrder } = req.body || {};
      const newOrder = reorderManagedFlows(productId, order, expectedOrder, flowPaths);
      return res.json({ order: newOrder });
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/import - Import recording
  router.post('/flows/import', (req: Request, res: Response) => {
    try {
      const { recordingId, flowId = `flow-${Date.now().toString(36)}` } = req.body || {};
      const report = importRecording(recordingId, flowId, flowPaths);
      return res.json(report);
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/suggest - Suggest checks from recording
  router.post('/flows/suggest', (req: Request, res: Response) => {
    try {
      const { flow } = req.body || {};
      const suggestions = suggestManagedChecks(flow, flowPaths);
      return res.json(suggestions);
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/approve-journey - Create & persist journey approval
  router.post('/flows/approve-journey', (req: Request, res: Response) => {
    try {
      const { flowId, expectedRevision, approvedBy, valueConstraints = [], allowedMutations = [] } = req.body || {};
      const allFlows = listFlows(flowPaths.flowsDir);
      const targetFlow = allFlows.find((f) => f.id === flowId);
      if (!targetFlow) return res.status(404).json({ error: 'Flow not found' });
      const unified: FlowDefinitionV1 = !('actions' in targetFlow) ? (targetFlow as FlowDefinitionV1) : legacyFlowToDraft(targetFlow);
      if (unified.revision !== expectedRevision) return res.status(409).json({ error: 'Flow revision changed; reload before approving' });
      const rawPages = JSON.parse(fs.readFileSync(flowPaths.pagesPath, 'utf8'));
      const targetConfig = (Array.isArray(rawPages) ? rawPages : []).find((p: any) => p.id === unified.productId);
      const targetUrl = targetConfig?.variants?.[unified.mode as 'public' | 'auth']?.url || '';
      const storageState = targetConfig?.variants?.[unified.mode as 'public' | 'auth']?.storageState;
      const account = journeyAccountScope(storageState);
      const approval = createJourneyApproval(unified, approvedBy, targetUrl, account, valueConstraints, allowedMutations);
      writeJourneyApproval(approval);
      return res.json({ success: true, approval });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || String(err) });
    }
  });

  // POST /api/flows/run - Execute a flow
  router.post('/flows/run', async (req: Request, res: Response) => {
    try {
      const { flowId, inputs = {}, headed = false } = req.body || {};
      if (!flowId) return res.status(400).json({ error: 'flowId is required' });

      currentRunController = {
        paused: false,
        assistRequested: false,
        aborted: false,
        flowId,
        headed,
        logs: [],
      };

      const controller = {
        isPaused: () => currentRunController?.paused ?? false,
        waitIfPaused: async () => {
          while (currentRunController?.paused && !currentRunController?.aborted) {
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        },
        shouldAssistNow: () => currentRunController?.assistRequested ?? false,
        clearAssistNow: () => {
          if (currentRunController) currentRunController.assistRequested = false;
        },
        isAborted: () => currentRunController?.aborted ?? false,
        abort: () => {
          if (currentRunController) currentRunController.aborted = true;
        },
      };

      const run = await runFlow(flowId, flowResultsDir, flowPaths.flowsDir, {
        inputs,
        headed,
        controller,
        onProgress: progress => currentRunController?.logs.push(progress),
      });

      currentRunController = null;
      return res.json({ run });
    } catch (err: any) {
      currentRunController = null;
      return res.status(400).json({ error: err?.message || String(err) });
    }
  });

  // Live Run Controller endpoints
  router.get('/flows/run/status', (_req: Request, res: Response) => {
    return res.json({
      status: currentRunController ? {
        active: !currentRunController.aborted,
        paused: currentRunController.paused,
        flowId: currentRunController.flowId,
        headed: currentRunController.headed,
        logs: currentRunController.logs
      } : null,
    });
  });

  router.post('/flows/run/pause', (_req: Request, res: Response) => {
    if (currentRunController) currentRunController.paused = true;
    return res.json({ success: true, paused: true });
  });

  router.post('/flows/run/resume', (_req: Request, res: Response) => {
    if (currentRunController) currentRunController.paused = false;
    return res.json({ success: true, paused: false });
  });

  router.post('/flows/run/assist', (_req: Request, res: Response) => {
    if (currentRunController) currentRunController.assistRequested = true;
    return res.json({ success: true });
  });

  router.post('/flows/run/stop', (_req: Request, res: Response) => {
    if (currentRunController) {
      currentRunController.aborted = true;
      currentRunController.paused = false;
    }
    return res.json({ success: true });
  });

  // Live Browser Recording endpoints (/api/flows/record/*)
  let activeRecordProcess: ReturnType<SpawnLike> | null = null;
  let activeRecordMeta: { productId: string; mode: string } | null = null;
  const playwrightPerfRoot = path.resolve(import.meta.dirname, '../..');

  router.post('/flows/record/start', (req: Request, res: Response) => {
    try {
      const { productId, mode = 'public', watchMinutes = 5 } = req.body || {};
      if (!productId) return res.status(400).json({ error: 'productId is required' });
      if (activeRecordProcess) {
        return res.status(409).json({ error: 'A recording session is already active' });
      }
      const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
      const args = [
        'tsx',
        'scripts/discover.ts',
        '--page',
        String(productId),
        '--mode',
        String(mode),
        '--interactive',
        '--watch-mins',
        String(watchMinutes),
      ];
      const child = spawnProcess(npxCmd, args, {
        cwd: playwrightPerfRoot,
        stdio: 'pipe',
        shell: process.platform === 'win32',
      });
      activeRecordProcess = child;
      activeRecordMeta = { productId: String(productId), mode: String(mode) };
      child.on('exit', () => {
        if (activeRecordProcess === child) {
          activeRecordProcess = null;
          activeRecordMeta = null;
        }
      });
      child.on('error', () => {
        if (activeRecordProcess === child) {
          activeRecordProcess = null;
          activeRecordMeta = null;
        }
      });
      return res.json({ success: true, pid: child.pid });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || String(err) });
    }
  });

  router.get('/flows/record/status', (_req: Request, res: Response) => {
    return res.json({
      active: activeRecordProcess !== null,
      ...(activeRecordMeta || {}),
    });
  });

  router.post('/flows/record/stop', (_req: Request, res: Response) => {
    if (activeRecordProcess) {
      try {
        activeRecordProcess.kill();
      } catch {}
      activeRecordProcess = null;
      activeRecordMeta = null;
    }
    return res.json({ success: true });
  });

  // POST /api/flows/test-selector - Test a selector (and optional candidates) against a live page
  router.post('/flows/test-selector', async (req: Request, res: Response) => {
    let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
    try {
      const { selector, candidates = [], framePath = [], productId = 'vest-studio', mode = 'auth' } = req.body || {};
      if (!selector) return res.status(400).json({ success: false, error: 'selector is required' });

      const rawPages = JSON.parse(fs.readFileSync(flowPaths.pagesPath, 'utf8'));
      const targetConfig = (Array.isArray(rawPages) ? rawPages : []).find((p: any) => p.id === productId);
      const variant = targetConfig?.variants?.[mode as 'public' | 'auth'];
      const targetUrl = variant?.url;
      if (!targetUrl) {
        return res.status(404).json({ success: false, error: `No URL configured for ${productId} (${mode})` });
      }

      const storageStatePath = variant?.storageState
        ? path.resolve(playwrightPerfRoot, variant.storageState)
        : undefined;
      const hasStorage = storageStatePath && fs.existsSync(storageStatePath);

      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext(hasStorage ? { storageState: storageStatePath } : {});
      const page = await context.newPage();
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(1000);

      let scope: any = page;
      for (const frameSel of Array.isArray(framePath) ? framePath : []) {
        if (frameSel) scope = scope.frameLocator(frameSel);
      }

      const inspectOne = async (sel: string) => {
        const loc = scope.locator(sel);
        const count = await loc.count();
        let visibleCount = 0;
        const elements: Array<{ tag: string; className: string; text: string; visible: boolean }> = [];
        const limit = Math.min(count, 5);
        for (let i = 0; i < limit; i++) {
          const item = loc.nth(i);
          const visible = await item.isVisible().catch(() => false);
          if (visible) visibleCount++;
          const info = await item
            .evaluate((el: Element) => ({
              tag: el.tagName.toLowerCase(),
              className: typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className : '',
              text: (el.textContent || '').trim().slice(0, 80),
            }))
            .catch(() => ({ tag: 'unknown', className: '', text: '' }));
          elements.push({ ...info, visible });
        }
        return { count, visibleCount, unique: count === 1, elements };
      };

      const main = await inspectOne(String(selector));
      const candidateResults: Record<string, any> = {};
      for (const cand of Array.isArray(candidates) ? candidates.slice(0, 8) : []) {
        if (cand && typeof cand === 'string') {
          try {
            candidateResults[cand] = { selector: cand, ...(await inspectOne(cand)) };
          } catch {}
        }
      }

      return res.json({
        success: true,
        count: main.count,
        visibleCount: main.visibleCount,
        unique: main.unique,
        isStrictModeSafe: main.unique,
        elements: main.elements,
        candidateResults,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || String(err) });
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  });

  // POST /api/flows/interactive-pick - Launch headed browser for Alt+Click / Shift+Click element picking
  router.post('/flows/interactive-pick', async (req: Request, res: Response) => {
    let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
    try {
      const { productId = 'vest-studio', mode = 'auth' } = req.body || {};
      const rawPages = JSON.parse(fs.readFileSync(flowPaths.pagesPath, 'utf8'));
      const targetConfig = (Array.isArray(rawPages) ? rawPages : []).find((p: any) => p.id === productId);
      const variant = targetConfig?.variants?.[mode as 'public' | 'auth'];
      const targetUrl = variant?.url;
      if (!targetUrl) {
        return res.status(404).json({ success: false, error: `No URL configured for ${productId} (${mode})` });
      }

      const storageStatePath = variant?.storageState
        ? path.resolve(playwrightPerfRoot, variant.storageState)
        : undefined;
      const hasStorage = storageStatePath && fs.existsSync(storageStatePath);

      browser = await chromium.launch({ headless: false });
      const context = await browser.newContext(hasStorage ? { storageState: storageStatePath } : {});
      const page = await context.newPage();
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

      const picked = await page.evaluate(() => {
        return new Promise<{ target: string; framePath: string[] }>((resolve) => {
          const handler = (e: MouseEvent) => {
            if (!e.altKey && !e.shiftKey) return;
            e.preventDefault();
            e.stopPropagation();
            document.removeEventListener('click', handler, true);
            const el = e.target as HTMLElement | null;
            if (!el) return resolve({ target: 'body', framePath: [] });
            const testId = el.getAttribute('data-testid');
            if (testId) return resolve({ target: `[data-testid="${testId}"]`, framePath: [] });
            if (el.id) return resolve({ target: `#${el.id}`, framePath: [] });
            const role = el.getAttribute('role') || (el.tagName === 'BUTTON' ? 'button' : el.tagName === 'A' ? 'link' : '');
            const name = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
            if (role && name) return resolve({ target: `role=${role}[name="${name}"]`, framePath: [] });
            return resolve({ target: el.tagName.toLowerCase(), framePath: [] });
          };
          document.addEventListener('click', handler, true);
        });
      });

      return res.json({ success: true, result: picked });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || String(err) });
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  });

  // DELETE /api/flows/:id - Delete flow definition
  router.delete('/flows/:id', (req: Request, res: Response) => {
    try {
      const flowId = req.params.id;
      const expectedRevision = (req.body?.expectedRevision || req.headers['if-match']) as string | undefined;
      if (expectedRevision) {
        deleteManagedFlow(flowId, expectedRevision, flowPaths);
      } else {
        deleteFlow(flowId, flowPaths.flowsDir);
      }
      return res.json({ success: true });
    } catch (err: any) {
      const status = err instanceof FlowManagementError ? err.status : 400;
      return res.status(status).json({ error: err?.message || String(err) });
    }
  });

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

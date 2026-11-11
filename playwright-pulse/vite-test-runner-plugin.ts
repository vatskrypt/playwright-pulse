import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'http';
import { spawn, type ChildProcess, spawnSync } from 'child_process';
import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

export type TestRunnerActionType =
  | 'all'
  | 'page'
  | 'vitals'
  | 'accessibility'
  | 'elements'
  | 'probe'
  | 'discover'
  | 'discover-fast'
  | 'report'
  | 'emit-dashboard'
  | 'emit-sample'
  | 'clean-results'
  | 'clean'
  | 'auth-build'
  | 'auth-save';

export interface TestRunRequest {
  type: TestRunnerActionType;
  pageId?: string;
  browser?: string;
  runs?: number;
  warmCache?: boolean;
  headed?: boolean;
}

interface RunStatus {
  isRunning: boolean;
  aborted?: boolean;
  type?: TestRunnerActionType;
  pageId?: string;
  browser?: string;
  runs?: number;
  warmCache?: boolean;
  headed?: boolean;
  commandSummary?: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  logs: string[];
}

interface CommandStep {
  label: string;
  cmd: string;
  args: string[];
}

let currentRun: RunStatus = {
  isRunning: false,
  logs: [],
};

let activeProc: ChildProcess | null = null;
let isAborted = false;

function killActiveProcessTree(): void {
  isAborted = true;
  if (!activeProc || !activeProc.pid) {
    activeProc = null;
    return;
  }

  const pid = activeProc.pid;
  activeProc = null;

  try {
    if (process.platform === 'win32') {
      // Force kill entire process tree on Windows (/T = tree, /F = force)
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
        shell: true,
        stdio: 'ignore',
      });
    } else {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // Fallback if not group leader
      }
    }
  } catch {
    // Ignore error if process already terminated
  }
}

const AUTH_COOKIE_NAME = 'pulse_auth_session';
const DEFAULT_DASHBOARD_PASSCODE = 'vestmind2026';

function getDashboardAuthConfig(): {
  enabled: boolean;
  passcode: string;
  hasSupabaseServiceKey: boolean;
} {
  const envPath = path.resolve(__dirname, '.env');
  let fileEnv: Record<string, string> = {};
  try {
    if (fs.existsSync(envPath)) {
      fileEnv = dotenv.parse(fs.readFileSync(envPath, 'utf-8'));
    }
  } catch {
    // Ignore malformed .env read error
  }

  const supabaseUrl = (
    process.env.VITE_SUPABASE_URL ??
    fileEnv.VITE_SUPABASE_URL ??
    ''
  ).trim();
  const supabaseAnonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ??
    fileEnv.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim();
  const supabaseServiceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    fileEnv.SUPABASE_SERVICE_ROLE_KEY ??
    ''
  ).trim();

  // When Supabase Email+Password auth is active, disable the legacy passcode cookie check on local dev endpoints
  if (supabaseUrl.length > 0 && supabaseAnonKey.length > 0) {
    return {
      enabled: false,
      passcode: '',
      hasSupabaseServiceKey: supabaseServiceKey.length > 0,
    };
  }

  const disabledRaw =
    process.env.DASHBOARD_AUTH_DISABLED ?? fileEnv.DASHBOARD_AUTH_DISABLED ?? 'false';
  const enabled = disabledRaw.toLowerCase() !== 'true' && disabledRaw !== '1';

  const passcode = (
    process.env.DASHBOARD_PASSCODE ??
    fileEnv.DASHBOARD_PASSCODE ??
    DEFAULT_DASHBOARD_PASSCODE
  ).trim();

  return {
    enabled: enabled && passcode.length > 0,
    passcode,
    hasSupabaseServiceKey: false,
  };
}

function getSigningKey(passcode: string): Buffer {
  return crypto.createHash('sha256').update(`${passcode}:playwright-pulse-session-v1`).digest();
}

function signSessionToken(passcode: string, ttlSeconds: number): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ iat: now, exp: now + ttlSeconds * 1000 }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningKey(passcode))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function verifySessionCookie(req: IncomingMessage, passcode: string): boolean {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[AUTH_COOKIE_NAME];
  if (!rawToken) return false;

  const dotIdx = rawToken.indexOf('.');
  if (dotIdx === -1) return false;

  const payload = rawToken.slice(0, dotIdx);
  const sig = rawToken.slice(dotIdx + 1);
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey(passcode))
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (typeof decoded.exp !== 'number' || Date.now() >= decoded.exp) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function constantTimePasscodeMatch(input: string, expected: string): boolean {
  const inputHash = crypto.createHash('sha256').update(input).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(inputHash, expectedHash);
}

function readJsonBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let bodyText = '';
    req.on('data', (chunk) => {
      bodyText += chunk;
      if (bodyText.length > 64 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(bodyText || '{}'));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

export function playwrightTestRunnerPlugin(): Plugin {
  const monitorRepoDir = path.resolve(__dirname, '../playwright-perf');
  const dashboardDataDir = path.resolve(__dirname, 'public/data');
  const sourceDashboardDir = path.resolve(monitorRepoDir, 'reports/dashboard');
  const pagesPath = path.resolve(monitorRepoDir, 'config/pages.json');

  return {
    name: 'playwright-test-runner',
    configureServer(server) {
      // Auto-sync initial dashboard reports from playwright-perf to public/data on startup
      try {
        if (fs.existsSync(sourceDashboardDir)) {
          const publicIndex = path.resolve(dashboardDataDir, 'index.json');
          const publicHistory = path.resolve(dashboardDataDir, 'history');
          if (!fs.existsSync(publicIndex) || !fs.existsSync(publicHistory)) {
            fs.mkdirSync(dashboardDataDir, { recursive: true });
            fs.cpSync(sourceDashboardDir, dashboardDataDir, { recursive: true });
            console.log('[playwright-test-runner] Auto-synced initial reports/dashboard -> public/data');
          }
        }
      } catch (err) {
        console.warn('[playwright-test-runner] Initial sync warning:', err);
      }

      // Ensure child processes terminate on server shutdown
      server.httpServer?.on('close', () => {
        if (currentRun.isRunning) {
          killActiveProcessTree();
        }
      });

      server.middlewares.use(async (req, res, next) => {
        const reqUrl = req.url || '';
        const parsedReqUrl = new URL(reqUrl, `http://${req.headers.host || 'localhost'}`);
        const pathname = parsedReqUrl.pathname;

        // --- Dashboard Access Gate Endpoints (/api/auth/*) ---
        if (pathname === '/api/auth/status' && req.method === 'GET') {
          const { enabled, passcode } = getDashboardAuthConfig();
          const authenticated = !enabled || verifySessionCookie(req, passcode);
          return sendJson(res, 200, { authEnabled: enabled, authenticated });
        }

        if (pathname === '/api/auth/login' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req);
            const submitted = typeof body?.passcode === 'string' ? body.passcode.trim() : '';
            const rememberMe = Boolean(body?.rememberMe);
            const { enabled, passcode } = getDashboardAuthConfig();

            if (!enabled) {
              return sendJson(res, 200, { success: true, authEnabled: false });
            }

            if (!submitted || !constantTimePasscodeMatch(submitted, passcode)) {
              return sendJson(res, 401, {
                success: false,
                error: 'Incorrect access passcode. Please try again.',
              });
            }

            const ttlSeconds = rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 12; // 7 days or 12 hours
            const token = signSessionToken(passcode, ttlSeconds);
            const maxAgePart = rememberMe ? `; Max-Age=${ttlSeconds}` : '';
            res.setHeader(
              'Set-Cookie',
              `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${maxAgePart}`
            );
            return sendJson(res, 200, { success: true, authEnabled: true });
          } catch (err: any) {
            return sendJson(res, 400, {
              success: false,
              error: err?.message || 'Invalid login payload',
            });
          }
        }

        if (pathname === '/api/auth/logout' && req.method === 'POST') {
          res.setHeader(
            'Set-Cookie',
            `${AUTH_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
          );
          return sendJson(res, 200, { success: true });
        }

        // Protect /api/* and /data/* routes when access gate is enabled
        if (pathname.startsWith('/api/') || pathname.startsWith('/data/')) {
          const { enabled, passcode } = getDashboardAuthConfig();
          if (enabled && !verifySessionCookie(req, passcode)) {
            return sendJson(res, 401, {
              success: false,
              error: 'Authentication required. Please unlock the dashboard.',
            });
          }
        }

        // Self-healing /data/ static file interceptor: if a requested file is missing in public/data,
        // automatically fallback to reports/dashboard in playwright-perf and copy it over.
        if (pathname.startsWith('/data/')) {
          const relPath = decodeURIComponent(pathname.replace(/^\/data\//, ''));
          const localFile = path.resolve(dashboardDataDir, relPath);
          const sourceFile = path.resolve(sourceDashboardDir, relPath);

          const contentType = relPath.toLowerCase().endsWith('.png')
            ? 'image/png'
            : 'application/json';

          if (localFile.startsWith(dashboardDataDir) && fs.existsSync(localFile)) {
            res.setHeader('Content-Type', contentType);
            res.end(fs.readFileSync(localFile));
            return;
          }

          if (sourceFile.startsWith(sourceDashboardDir) && fs.existsSync(sourceFile)) {
            try {
              fs.mkdirSync(path.dirname(localFile), { recursive: true });
              fs.copyFileSync(sourceFile, localFile);
            } catch (err) {
              console.warn('[playwright-test-runner] Auto-copy file failed:', err);
            }
            res.setHeader('Content-Type', contentType);
            res.end(fs.readFileSync(sourceFile));
            return;
          }
        }

        if (!pathname.startsWith('/api/')) {
          return next();
        }

        const url = parsedReqUrl;

        // GET /api/pages - List all configured target pages
        if (req.method === 'GET' && pathname === '/api/pages') {
          res.setHeader('Content-Type', 'application/json');
          try {
            if (!fs.existsSync(pagesPath)) {
              res.statusCode = 404;
              res.end(JSON.stringify({ success: false, error: 'config/pages.json not found' }));
              return;
            }
            const raw = fs.readFileSync(pagesPath, 'utf-8');
            const pages: any[] = JSON.parse(raw);
            const pagesSummary = pages.map((p) => ({
              id: p.id,
              name: p.name,
              url: p.url,
              requiresAuth: p.requiresAuth,
              elementCount: p.elements?.length || 0,
              hasInteractions: Array.isArray(p.interactions) && p.interactions.length > 0,
              hasDiscoveryReport: fs.existsSync(
                path.resolve(monitorRepoDir, 'reports/dom-discovery', `${p.id}.json`)
              ),
            }));
            res.end(JSON.stringify({ success: true, pages: pagesSummary }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
          }
          return;
        }

        // GET /api/discovery/:pageId - Get detailed discovery status and elements
        if (req.method === 'GET' && pathname.startsWith('/api/discovery/')) {
          const pageId = pathname.replace('/api/discovery/', '').trim();
          res.setHeader('Content-Type', 'application/json');

          try {
            if (!fs.existsSync(pagesPath)) {
              res.statusCode = 404;
              res.end(JSON.stringify({ success: false, error: 'config/pages.json not found' }));
              return;
            }

            const raw = fs.readFileSync(pagesPath, 'utf-8');
            const pages: any[] = JSON.parse(raw);
            const page = pages.find((p) => p.id.toLowerCase() === pageId.toLowerCase());

            if (!page) {
              res.statusCode = 404;
              res.end(JSON.stringify({ success: false, error: `Page "${pageId}" not found in config/pages.json` }));
              return;
            }

            const existingSelectors = new Set(page.elements.map((e: any) => e.selector.trim()));
            const discoveryJsonPath = path.resolve(monitorRepoDir, 'reports/dom-discovery', `${page.id}.json`);

            if (!fs.existsSync(discoveryJsonPath)) {
              res.end(
                JSON.stringify({
                  success: true,
                  pageId: page.id,
                  pageName: page.name,
                  hasDiscoveryReport: false,
                  monitoredElementCount: page.elements.length,
                  discoveredElementCount: 0,
                  approvedCount: 0,
                  unapprovedCount: 0,
                  elements: [],
                })
              );
              return;
            }

            const discRaw = fs.readFileSync(discoveryJsonPath, 'utf-8');
            const discData = JSON.parse(discRaw);
            const elementsRaw: any[] = discData.elements || [];

            let approvedCount = 0;
            let unapprovedCount = 0;

            const mappedElements = elementsRaw.map((el: any) => {
              const bestCandidate =
                el.candidateSelectors?.find((c: any) => c.isUnique && c.verified) ||
                el.candidateSelectors?.find((c: any) => c.isUnique) ||
                el.candidateSelectors?.[0];

              const bestSelector = bestCandidate?.selector || el.selector || '';
              const isAlreadyMonitored =
                el.candidateSelectors?.some((c: any) => existingSelectors.has(c.selector.trim())) ||
                existingSelectors.has(bestSelector.trim());

              if (isAlreadyMonitored) {
                approvedCount++;
              } else {
                unapprovedCount++;
              }

              return {
                id: el.id,
                text: el.accessibleName || el.text || el.label || '',
                tagName: el.tag || el.tagName || 'element',
                role: el.role || undefined,
                framePath: el.container?.label || el.framePath || 'Main Document',
                isDynamic: Boolean(el.insideForm || el.isForegroundOverlay || el.dynamicClassification),
                dynamicClassification: el.dynamicClassification || (el.isForegroundOverlay ? 'modal' : 'standard'),
                isForegroundOverlay: Boolean(el.isForegroundOverlay),
                candidateSelectors: (el.candidateSelectors || []).map((c: any) => ({
                  strategy: c.strategy,
                  selector: c.selector,
                  isUnique: Boolean(c.isUnique),
                  verified: Boolean(c.verified),
                  approved: Boolean(c.approved || existingSelectors.has(c.selector.trim())),
                })),
                bestSelector,
                isAlreadyMonitored,
              };
            });

            res.end(
              JSON.stringify({
                success: true,
                pageId: page.id,
                pageName: page.name,
                hasDiscoveryReport: true,
                monitoredElementCount: page.elements.length,
                discoveredElementCount: elementsRaw.length,
                approvedCount,
                unapprovedCount,
                elements: mappedElements,
              })
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
          }
          return;
        }

        // POST /api/discovery/:pageId/approve - Approve selected elements
        if (req.method === 'POST' && pathname.includes('/approve')) {
          const match = pathname.match(/\/api\/discovery\/([^/]+)\/approve/);
          const pageId = match ? match[1] : '';

          let bodyText = '';
          req.on('data', (chunk) => {
            bodyText += chunk;
          });

          req.on('end', () => {
            res.setHeader('Content-Type', 'application/json');
            try {
              const body = JSON.parse(bodyText || '{}');
              const elementsToApprove: any[] = body.elements || [];

              if (!fs.existsSync(pagesPath)) {
                res.statusCode = 404;
                res.end(JSON.stringify({ success: false, error: 'config/pages.json not found' }));
                return;
              }

              const raw = fs.readFileSync(pagesPath, 'utf-8');
              const pages: any[] = JSON.parse(raw);
              const targetPage = pages.find((p) => p.id.toLowerCase() === pageId.toLowerCase());

              if (!targetPage) {
                res.statusCode = 404;
                res.end(JSON.stringify({ success: false, error: `Page "${pageId}" not found in config/pages.json` }));
                return;
              }

              // Create backup
              const backupDir = path.resolve(monitorRepoDir, '.backup');
              if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
              }
              const timestamp = new Date().toISOString().replace(/:/g, '-');
              const backupPath = path.join(backupDir, `pages-${timestamp}.json`);
              fs.writeFileSync(backupPath, raw, 'utf-8');

              const existingSelectors = new Set(targetPage.elements.map((e: any) => e.selector.trim()));
              const existingNames = new Set(targetPage.elements.map((e: any) => e.name.trim().toLowerCase()));

              const added: any[] = [];
              const skipped: any[] = [];

              for (const el of elementsToApprove) {
                const sel = (el.selector || '').trim();
                if (!sel) {
                  skipped.push({ selector: sel, reason: 'Selector cannot be empty' });
                  continue;
                }
                if (existingSelectors.has(sel)) {
                  skipped.push({ selector: sel, reason: 'Already configured for this page' });
                  continue;
                }

                let finalName = (el.name || '').trim() || `Discovered ${sel}`;
                if (existingNames.has(finalName.toLowerCase())) {
                  finalName = `${finalName} (${sel})`;
                }

                const newElement: any = {
                  name: finalName,
                  selector: sel,
                  check: el.check || 'visible',
                  optional: Boolean(el.optional),
                };

                targetPage.elements.push(newElement);
                existingSelectors.add(sel);
                existingNames.add(finalName.toLowerCase());
                added.push(newElement);
              }

              fs.writeFileSync(pagesPath, JSON.stringify(pages, null, 2), 'utf-8');

              // Update reports/dom-discovery/<pageId>.json
              const discoveryJsonPath = path.resolve(monitorRepoDir, 'reports/dom-discovery', `${targetPage.id}.json`);
              if (fs.existsSync(discoveryJsonPath)) {
                try {
                  const discRaw = fs.readFileSync(discoveryJsonPath, 'utf-8');
                  const discJson = JSON.parse(discRaw);
                  const addedSelSet = new Set(added.map((a) => a.selector));

                  for (const discEl of discJson.elements || []) {
                    for (const cand of discEl.candidateSelectors || []) {
                      if (addedSelSet.has(cand.selector.trim())) {
                        cand.verified = true;
                        cand.approved = true;
                      }
                    }
                  }
                  fs.writeFileSync(discoveryJsonPath, JSON.stringify(discJson, null, 2), 'utf-8');
                } catch {
                  // Non-fatal
                }
              }

              res.end(
                JSON.stringify({
                  success: true,
                  pageId,
                  addedCount: added.length,
                  skippedCount: skipped.length,
                  addedElements: added,
                  skippedElements: skipped,
                  backupPath,
                })
              );
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
            }
          });
          return;
        }

        // GET /api/test-runner/status
        if (req.method === 'GET' && pathname === '/api/test-runner/status') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(currentRun));
          return;
        }

        // GET /api/test-runner/cdp-check - Poll if Chrome is running on port 9222
        if (req.method === 'GET' && pathname === '/api/test-runner/cdp-check') {
          res.setHeader('Content-Type', 'application/json');
          try {
            const http = await import('http');
            const checkReq = http.request(
              { host: '127.0.0.1', port: 9222, path: '/json/version', timeout: 800 },
              (checkRes) => {
                let data = '';
                checkRes.on('data', (c) => (data += c));
                checkRes.on('end', () => {
                  try {
                    const parsed = JSON.parse(data);
                    res.end(JSON.stringify({ ready: true, browser: parsed.Browser }));
                  } catch {
                    res.end(JSON.stringify({ ready: true }));
                  }
                });
              }
            );
            checkReq.on('error', () => {
              res.end(JSON.stringify({ ready: false }));
            });
            checkReq.on('timeout', () => {
              checkReq.destroy();
              res.end(JSON.stringify({ ready: false }));
            });
            checkReq.end();
          } catch {
            res.end(JSON.stringify({ ready: false }));
          }
          return;
        }

        // POST /api/test-runner/launch-chrome - Helper to start Chrome with port 9222
        if (req.method === 'POST' && pathname === '/api/test-runner/launch-chrome') {
          res.setHeader('Content-Type', 'application/json');
          try {
            const isWin = process.platform === 'win32';
            if (isWin) {
              const tempDir = process.env.TEMP || 'C:\\temp';
              const profileDir = path.join(tempDir, 'chrome-auth-profile');
              spawn(
                'cmd.exe',
                [
                  '/c',
                  'start',
                  'chrome.exe',
                  '--remote-debugging-port=9222',
                  `--user-data-dir=${profileDir}`,
                  'https://vestmind.in',
                ],
                {
                  detached: true,
                  stdio: 'ignore',
                  shell: true,
                  windowsHide: false,
                }
              );
              res.end(JSON.stringify({ success: true }));
            } else {
              spawn(
                'google-chrome',
                [
                  '--remote-debugging-port=9222',
                  '--user-data-dir=/tmp/chrome-auth-profile',
                  'https://vestmind.in',
                ],
                {
                  detached: true,
                  stdio: 'ignore',
                }
              );
              res.end(JSON.stringify({ success: true }));
            }
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
          }
          return;
        }

        // POST /api/test-runner/abort
        if (req.method === 'POST' && pathname === '/api/test-runner/abort') {
          if (!currentRun.isRunning) {
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                status: 'idle',
                message: 'No test run is currently active.',
                currentRun,
              })
            );
            return;
          }

          killActiveProcessTree();
          currentRun.logs.push(
            '[Runner] ⛔ Execution aborted by user (process tree terminated).'
          );
          currentRun.isRunning = false;
          currentRun.aborted = true;
          currentRun.finishedAt = new Date().toISOString();
          currentRun.exitCode = 130;

          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              status: 'aborted',
              currentRun,
            })
          );
          return;
        }

        // POST /api/test-runner/run
        if (req.method === 'POST' && pathname === '/api/test-runner/run') {
          if (currentRun.isRunning) {
            res.statusCode = 409;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: 'A test run or suite task is already in progress.',
                currentRun,
              })
            );
            return;
          }

          let bodyText = '';
          req.on('data', (chunk) => {
            bodyText += chunk;
          });

          req.on('end', () => {
            let requestData: TestRunRequest = { type: 'all' };
            try {
              if (bodyText) {
                requestData = JSON.parse(bodyText);
              }
            } catch {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Invalid JSON request payload' }));
              return;
            }

            if (!fs.existsSync(monitorRepoDir)) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: `Monitor repository not found at ${monitorRepoDir}`,
                })
              );
              return;
            }

            const {
              type,
              pageId,
              browser,
              runs,
              warmCache,
              headed,
            } = requestData;

            const isWindows = process.platform === 'win32';
            const npmCmd = isWindows ? 'npm.cmd' : 'npm';

            // Build environment variables per Section 3 of Frontend Integration Spec
            const env: Record<string, string> = {
              ...(process.env as Record<string, string>),
              FORCE_COLOR: '0',
            };

            const scopedPage = pageId && pageId !== 'all' ? pageId : undefined;
            if (
              scopedPage &&
              type !== 'all' &&
              type !== 'probe' &&
              type !== 'emit-dashboard' &&
              type !== 'emit-sample' &&
              type !== 'clean-results' &&
              type !== 'clean' &&
              type !== 'auth-build' &&
              type !== 'auth-save' &&
              type !== 'report'
            ) {
              env.PAGE = scopedPage;
            }

            if (typeof runs === 'number' && runs >= 1 && runs <= 10) {
              env.RUNS = String(runs);
            }

            if (warmCache !== undefined) {
              env.WARM_CACHE = warmCache ? '1' : '0';
            }

            if (headed) {
              env.HEADED = '1';
            }

            // Build extra Playwright CLI args (--project=<browser>, --headed)
            const pwExtraArgs: string[] = [];
            if (browser && browser !== 'all') {
              pwExtraArgs.push(`--project=${browser}`);
            }
            if (headed) {
              pwExtraArgs.push('--headed');
            }

            const makeNpmScriptStep = (
              label: string,
              scriptName: string,
              scriptArgs: string[] = []
            ): CommandStep => {
              const args = ['run', scriptName];
              if (scriptArgs.length > 0) {
                args.push('--', ...scriptArgs);
              }
              return { label, cmd: npmCmd, args };
            };

            const steps: CommandStep[] = [];
            let shouldSyncDashboard = true;
            let commandSummary = '';

            const envPrefixParts: string[] = [];
            if (env.PAGE) envPrefixParts.push(`PAGE=${env.PAGE}`);
            if (env.RUNS && (type === 'vitals' || type === 'page' || type === 'all')) {
              envPrefixParts.push(`RUNS=${env.RUNS}`);
            }
            if (env.WARM_CACHE === '1' && (type === 'vitals' || type === 'page' || type === 'all')) {
              envPrefixParts.push('WARM_CACHE=1');
            }
            const envPrefix = envPrefixParts.length > 0 ? `${envPrefixParts.join(' ')} ` : '';
            const pwFlagsDisplay = pwExtraArgs.length > 0 ? ` -- ${pwExtraArgs.join(' ')}` : '';

            switch (type) {
              case 'all':
                commandSummary = `${envPrefix}npm run all && npm run emit-dashboard`;
                steps.push(makeNpmScriptStep('Probe Capabilities', 'probe', pwExtraArgs));
                steps.push(makeNpmScriptStep('Element Baseline', 'test:elements', pwExtraArgs));
                steps.push(makeNpmScriptStep('Performance Benchmark', 'test:perf', pwExtraArgs));
                steps.push(makeNpmScriptStep('Accessibility Audit', 'test:a11y', pwExtraArgs));
                steps.push(makeNpmScriptStep('Render Summary Report', 'report'));
                steps.push(makeNpmScriptStep('Emit Dashboard JSON', 'emit-dashboard'));
                break;

              case 'page':
                commandSummary = `${envPrefix}npm run test:elements${pwFlagsDisplay} && npm run test:perf${pwFlagsDisplay} && npm run test:a11y${pwFlagsDisplay} && npm run emit-dashboard`;
                steps.push(makeNpmScriptStep('Element Baseline', 'test:elements', pwExtraArgs));
                steps.push(makeNpmScriptStep('Performance Benchmark', 'test:perf', pwExtraArgs));
                steps.push(makeNpmScriptStep('Accessibility Audit', 'test:a11y', pwExtraArgs));
                steps.push(makeNpmScriptStep('Emit Dashboard JSON', 'emit-dashboard'));
                break;

              case 'vitals':
                commandSummary = `${envPrefix}npm run test:perf${pwFlagsDisplay} && npm run emit-dashboard`;
                steps.push(makeNpmScriptStep('Performance Benchmark', 'test:perf', pwExtraArgs));
                steps.push(makeNpmScriptStep('Emit Dashboard JSON', 'emit-dashboard'));
                break;

              case 'accessibility':
                commandSummary = `${envPrefix}npm run test:a11y${pwFlagsDisplay} && npm run emit-dashboard`;
                steps.push(makeNpmScriptStep('Accessibility Audit', 'test:a11y', pwExtraArgs));
                steps.push(makeNpmScriptStep('Emit Dashboard JSON', 'emit-dashboard'));
                break;

              case 'elements':
                commandSummary = `${envPrefix}npm run test:elements${pwFlagsDisplay} && npm run emit-dashboard`;
                steps.push(makeNpmScriptStep('Element Baseline', 'test:elements', pwExtraArgs));
                steps.push(makeNpmScriptStep('Emit Dashboard JSON', 'emit-dashboard'));
                break;

              case 'probe':
                commandSummary = `npm run probe${pwFlagsDisplay} && npm run emit-dashboard`;
                steps.push(makeNpmScriptStep('Probe Browser Capabilities', 'probe', pwExtraArgs));
                steps.push(makeNpmScriptStep('Emit Dashboard JSON', 'emit-dashboard'));
                break;

              case 'discover': {
                const targetPage = scopedPage || 'vest-call';
                const discArgs = ['--page', targetPage, '--allow-prod'];
                if (headed) discArgs.push('--headed');
                commandSummary = `npm run discover -- ${discArgs.join(' ')}`;
                steps.push(
                  makeNpmScriptStep('Discover Dynamic DOM (15s Observer)', 'discover', discArgs)
                );
                shouldSyncDashboard = false;
                break;
              }

              case 'discover-fast': {
                const targetPage = scopedPage || 'vest-call';
                const discArgs = ['--page', targetPage, '--no-monitor', '--allow-prod'];
                if (headed) discArgs.push('--headed');
                commandSummary = `npm run discover -- ${discArgs.join(' ')}`;
                steps.push(
                  makeNpmScriptStep('Discover Dynamic DOM (Fast Static)', 'discover', discArgs)
                );
                shouldSyncDashboard = false;
                break;
              }

              case 'report':
                commandSummary = 'npm run report && npm run emit-dashboard';
                steps.push(makeNpmScriptStep('Generate Markdown & HTML Report', 'report'));
                steps.push(makeNpmScriptStep('Emit Dashboard JSON', 'emit-dashboard'));
                break;

              case 'emit-dashboard':
                commandSummary = 'npm run emit-dashboard';
                steps.push(makeNpmScriptStep('Refresh Dashboard Data', 'emit-dashboard'));
                break;

              case 'emit-sample':
                commandSummary = 'npm run emit-dashboard:sample';
                steps.push(makeNpmScriptStep('Load Mock Sample Data', 'emit-dashboard:sample'));
                break;

              case 'clean-results':
                commandSummary = 'npm run clean:results && npm run emit-dashboard:sample';
                steps.push(makeNpmScriptStep('Clear History & Results', 'clean:results'));
                steps.push(makeNpmScriptStep('Initialize Sample Dashboard Data', 'emit-dashboard:sample'));
                break;

              case 'clean':
                commandSummary = 'npm run clean';
                steps.push(makeNpmScriptStep('Clean Build & Test Artifacts', 'clean'));
                shouldSyncDashboard = false;
                break;

              case 'auth-build':
                commandSummary = 'npm run auth:build';
                steps.push(makeNpmScriptStep('Build Auth State from .env VEST_TOKEN', 'auth:build'));
                shouldSyncDashboard = false;
                break;

              case 'auth-save':
                commandSummary = 'npm run auth:save';
                steps.push(makeNpmScriptStep('Save Auth State via CDP (Port 9222)', 'auth:save'));
                shouldSyncDashboard = false;
                break;

              default:
                commandSummary = 'npm run emit-dashboard';
                steps.push(makeNpmScriptStep('Refresh Dashboard Data', 'emit-dashboard'));
                break;
            }

            isAborted = false;
            currentRun = {
              isRunning: true,
              aborted: false,
              type,
              pageId: scopedPage,
              browser,
              runs,
              warmCache,
              headed,
              commandSummary,
              startedAt: new Date().toISOString(),
              exitCode: null,
              logs: [
                `[Runner] Action: ${type}`,
                `[Runner] Command: ${commandSummary}`,
                `[Runner] Working Directory: ${monitorRepoDir}`,
              ],
            };

            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                status: 'started',
                currentRun,
              })
            );

            // Execute steps sequentially
            const runStepIndex = (idx: number, overallExitCode: number) => {
              if (isAborted) {
                return;
              }

              if (idx >= steps.length) {
                activeProc = null;
                if (shouldSyncDashboard && !isAborted) {
                  try {
                    if (fs.existsSync(sourceDashboardDir)) {
                      fs.rmSync(dashboardDataDir, { recursive: true, force: true });
                      fs.mkdirSync(dashboardDataDir, { recursive: true });
                      fs.cpSync(sourceDashboardDir, dashboardDataDir, { recursive: true });
                      currentRun.logs.push(
                        '[Runner] Synced reports/dashboard/*.json -> public/data/ successfully.'
                      );

                      // Also sync to Supabase if SUPABASE_SERVICE_ROLE_KEY is configured in .env
                      const { hasSupabaseServiceKey } = getDashboardAuthConfig();
                      if (hasSupabaseServiceKey) {
                        const uploadScript = path.resolve(
                          __dirname,
                          'scripts/uploadToSupabase.ts'
                        );
                        const uploadRes = spawnSync(
                          'npx',
                          ['tsx', uploadScript],
                          {
                            cwd: __dirname,
                            shell: true,
                            encoding: 'utf-8',
                          }
                        );
                        if (uploadRes.status === 0) {
                          currentRun.logs.push(
                            '[Runner] Synced latest batch to Supabase (monitor_snapshots) successfully.'
                          );
                        } else {
                          currentRun.logs.push(
                            `[Runner WARN] Supabase upload exited with ${uploadRes.status}: ${(
                              uploadRes.stderr || uploadRes.stdout || ''
                            ).trim()}`
                          );
                        }
                      }
                    } else {
                      currentRun.logs.push(
                        `[Runner WARN] ${sourceDashboardDir} not found to sync.`
                      );
                    }
                  } catch (copyErr) {
                    currentRun.logs.push(
                      `[Runner ERR] Failed to copy reports to public/data: ${String(copyErr)}`
                    );
                  }
                }

                currentRun.isRunning = false;
                currentRun.finishedAt = new Date().toISOString();
                currentRun.exitCode = overallExitCode;
                currentRun.logs.push(
                  `[Runner] Completed all steps (exit code: ${overallExitCode}).`
                );
                return;
              }

              const step = steps[idx];
              currentRun.logs.push(
                `$ ${step.cmd} ${step.args.join(' ')}  # [${idx + 1}/${steps.length}] ${step.label}`
              );

              const proc = spawn(step.cmd, step.args, {
                cwd: monitorRepoDir,
                env,
                shell: true,
                windowsHide: false,
              });
              activeProc = proc;

              proc.stdout.on('data', (chunk) => {
                if (isAborted) return;
                const text = chunk.toString();
                text
                  .split('\n')
                  .map((line: string) => line.trim())
                  .filter(Boolean)
                  .forEach((line: string) => {
                    currentRun.logs.push(line);
                  });
              });

              proc.stderr.on('data', (chunk) => {
                if (isAborted) return;
                const text = chunk.toString();
                text
                  .split('\n')
                  .map((line: string) => line.trim())
                  .filter(Boolean)
                  .forEach((line: string) => {
                    currentRun.logs.push(`[STDERR] ${line}`);
                  });
              });

              proc.on('close', (code) => {
                if (isAborted) {
                  activeProc = null;
                  return;
                }
                const exitCode = code ?? 0;
                currentRun.logs.push(
                  `[Runner] Step "${step.label}" exited with code ${exitCode}.`
                );
                const nextOverall = overallExitCode === 0 && exitCode === 0 ? 0 : 1;
                runStepIndex(idx + 1, nextOverall);
              });
            };

            runStepIndex(0, 0);
          });
          return;
        }

        next();
      });
    },
  };
}

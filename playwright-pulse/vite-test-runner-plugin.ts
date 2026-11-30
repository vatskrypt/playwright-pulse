import type { Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "http";
import { spawn, type ChildProcess, spawnSync } from "child_process";
import crypto from "crypto";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const pluginDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.resolve(pluginDir, ".env") });
import { normalizeBaseline } from "../playwright-perf/src/baselineSchema";
import { getInsightsForPage } from "./src/insights";
import { buildAiPayload } from "./src/ai/buildPayload";
import { explainPage } from "./src/ai/explain";
import { readAiEnvConfig } from "./src/ai/providers";
import {
  listInteractionApprovalEntries,
  prepareInteractionApproval,
  setInteractionApproval,
  deleteInteractionConfig,
  clearAllInteractionsConfig,
  reorderInteractionsConfig,
  syncInteractionsConfig,
} from "../playwright-perf/src/interactionApprovalStore.ts";
import {
  getPageById,
  checkAuthStatePreflight,
} from "../playwright-perf/src/config";
import { assertProductionExecutionAllowed } from "../playwright-perf/src/productionGuard";
import { verifyInteractionElement } from "../playwright-perf/src/verifyInteractionElement.ts";
let interactionPreviewRunning = false;
let selectorPreviewRunning = false;

export type TestRunnerActionType =
  | "all"
  | "full-monitor"
  | "page"
  | "vitals"
  | "accessibility"
  | "elements"
  | "probe"
  | "discover"
  | "discover-fast"
  | "discover-watch"
  | "report"
  | "emit-dashboard"
  | "emit-sample"
  | "clean-results"
  | "clean"
  | "auth-build"
  | "auth-save";

export interface TestRunRequest {
  type: TestRunnerActionType;
  pageId?: string;
  browser?: string;
  mode?: "public" | "auth" | "both";
  runs?: number;
  watchMinutes?: number;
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
  watchMinutes?: number;
  warmCache?: boolean;
  headed?: boolean;
  commandSummary?: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  logs: string[];
  currentStep?: number;
  totalSteps?: number;
  currentLabel?: string;
  progressPercent?: number;
}

interface CommandStep {
  label: string;
  cmd: string;
  args: string[];
  env?: Record<string, string | undefined>;
}

let currentRun: RunStatus = {
  isRunning: false,
  logs: [],
};

let activeProc: ChildProcess | null = null;
let isAborted = false;
let activeDiscoverStopFile: string | null = null;
let activeRunToken = 0;
let stepTestsRunning = 0;

function appendRunnerLog(line: string): void {
  currentRun.logs.push(line);
  const progress = /\[Full Monitoring\]\s+Step\s+(\d+)\/(\d+)/i.exec(line);
  if (progress) {
    const currentStep = Number(progress[1]);
    const totalSteps = Number(progress[2]);
    if (
      Number.isFinite(currentStep) &&
      Number.isFinite(totalSteps) &&
      totalSteps > 0
    ) {
      currentRun.currentStep = currentStep;
      currentRun.totalSteps = totalSteps;
      currentRun.progressPercent = Math.round(
        ((currentStep - 1) / totalSteps) * 100,
      );
      currentRun.currentLabel =
        line.replace(/^.*?Step\s+\d+\/\d+:\s*/i, "").trim() ||
        "Full Monitoring Run";
    }
  }

  // Playwright test execution progress (e.g. "Running 40 tests using 1 worker" and "✓ 1 [chromium]...")
  const runningMatch = /Running\s+(\d+)\s+tests?/i.exec(line);
  if (runningMatch) {
    stepTestsRunning = Number(runningMatch[1]);
    if (Number.isFinite(stepTestsRunning) && stepTestsRunning > 0) {
      currentRun.totalSteps = stepTestsRunning;
      currentRun.currentStep = 0;
      currentRun.progressPercent = 0;
    }
  }

  const testNumMatch = /^(?:[✓x✔✖·\s]|ok|not ok)+\s*(\d+)\s+\[/i.exec(line);
  if (testNumMatch && stepTestsRunning > 0) {
    const testIdx = Number(testNumMatch[1]);
    if (Number.isFinite(testIdx)) {
      currentRun.currentStep = testIdx;
      currentRun.totalSteps = stepTestsRunning;
      currentRun.progressPercent = Math.min(
        100,
        Math.round((testIdx / stepTestsRunning) * 100),
      );
    }
  }

  // Also catch "[Results] Saved cold-cache run 1/10" or similar results counters
  const resultsMatch = /\[Results\]\s+Saved.*run\s+(\d+)\/(\d+)/i.exec(line);
  if (resultsMatch && stepTestsRunning === 0) {
    const rCurrent = Number(resultsMatch[1]);
    const rTotal = Number(resultsMatch[2]);
    if (Number.isFinite(rCurrent) && Number.isFinite(rTotal) && rTotal > 0) {
      currentRun.currentStep = rCurrent;
      currentRun.totalSteps = rTotal;
      currentRun.progressPercent = Math.min(
        100,
        Math.round((rCurrent / rTotal) * 100),
      );
    }
  }

  // Collection itself has four ordered categories. Reflect those substeps in
  // the outer 1/3 phase so a long Playwright suite never appears idle.
  const collection =
    /\[Batch\]\s+(?:Starting|Finished)\s+(probe|elements|performance|accessibility)\s*(?:\((\d+)\/(\d+)\))?/i.exec(
      line,
    );
  if (
    collection &&
    currentRun.type === "full-monitor" &&
    currentRun.totalSteps === 3
  ) {
    const categoryOrder = ["probe", "elements", "performance", "accessibility"];
    const categoryIndex = categoryOrder.indexOf(collection[1].toLowerCase());
    if (categoryIndex >= 0) {
      const isFinished = /Finished/i.test(line);
      const completed = categoryIndex + (isFinished ? 1 : 0);
      currentRun.currentLabel = `Collection: ${collection[1]}`;
      currentRun.progressPercent = Math.round(
        (completed / categoryOrder.length) * (100 / 3),
      );
    }
  }
}

/**
 * Phase-1 compatibility: config/pages.json is schema v2 (variants per mode). Until the Pulse UI is
 * made mode-aware, endpoints see each page as a flat entry in its primary mode (public if present).
 */
function primaryModeOf(p: any): string {
  return p?.variants
    ? p.variants.public
      ? "public"
      : "auth"
    : p?.requiresAuth
      ? "auth"
      : "public";
}

function resolvePageVariant(p: any, requestedMode?: string | null): any {
  if (!p) return null;
  if (!p.variants) return p;
  const supported = Object.keys(p.variants);
  const targetMode =
    requestedMode && p.variants[requestedMode]
      ? requestedMode
      : primaryModeOf(p);
  const variant = p.variants[targetMode] || {};
  return {
    ...p,
    ...variant,
    mode: targetMode,
    requiresAuth: targetMode === "auth",
    supportedModes: supported,
    isRequestedModeAvailable: Boolean(
      requestedMode ? p.variants[requestedMode] : true,
    ),
  };
}

function flatPrimaryPage(p: any): any {
  return resolvePageVariant(p);
}

function killActiveProcessTree(): void {
  isAborted = true;
  if (activeDiscoverStopFile && fs.existsSync(activeDiscoverStopFile)) {
    try {
      fs.unlinkSync(activeDiscoverStopFile);
    } catch {}
  }
  activeDiscoverStopFile = null;
  if (!activeProc || !activeProc.pid) {
    activeProc = null;
    return;
  }

  const pid = activeProc.pid;
  activeProc = null;

  try {
    if (process.platform === "win32") {
      // Force kill entire process tree on Windows (/T = tree, /F = force)
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        shell: true,
        stdio: "ignore",
      });
    } else {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // Fallback if not group leader
      }
    }
  } catch {
    // Ignore error if process already terminated
  }
}

const AUTH_COOKIE_NAME = "pulse_auth_session";
const DEFAULT_DASHBOARD_PASSCODE = "vestmind2026";

function getDashboardAuthConfig(): {
  enabled: boolean;
  passcode: string;
  hasSupabaseServiceKey: boolean;
} {
  const envPath = path.resolve(pluginDir, ".env");
  let fileEnv: Record<string, string> = {};
  try {
    if (fs.existsSync(envPath)) {
      fileEnv = dotenv.parse(fs.readFileSync(envPath, "utf-8"));
    }
  } catch {
    // Ignore malformed .env read error
  }

  const supabaseUrl = (
    process.env.VITE_SUPABASE_URL ??
    fileEnv.VITE_SUPABASE_URL ??
    ""
  ).trim();
  const supabaseAnonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ??
    fileEnv.VITE_SUPABASE_ANON_KEY ??
    ""
  ).trim();
  const supabaseServiceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    fileEnv.SUPABASE_SERVICE_ROLE_KEY ??
    ""
  ).trim();

  // When Supabase Email+Password auth is active, disable the legacy passcode cookie check on local dev endpoints
  if (supabaseUrl.length > 0 && supabaseAnonKey.length > 0) {
    return {
      enabled: false,
      passcode: "",
      hasSupabaseServiceKey: supabaseServiceKey.length > 0,
    };
  }

  const disabledRaw =
    process.env.DASHBOARD_AUTH_DISABLED ??
    fileEnv.DASHBOARD_AUTH_DISABLED ??
    "false";
  const enabled = disabledRaw.toLowerCase() !== "true" && disabledRaw !== "1";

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
  return crypto
    .createHash("sha256")
    .update(`${passcode}:playwright-pulse-session-v1`)
    .digest();
}

function signSessionToken(passcode: string, ttlSeconds: number): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ iat: now, exp: now + ttlSeconds * 1000 }),
    "utf-8",
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningKey(passcode))
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function parseCookies(
  cookieHeader: string | undefined,
): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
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

  const dotIdx = rawToken.indexOf(".");
  if (dotIdx === -1) return false;

  const payload = rawToken.slice(0, dotIdx);
  const sig = rawToken.slice(dotIdx + 1);
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac("sha256", getSigningKey(passcode))
    .update(payload)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf-8"),
    );
    if (typeof decoded.exp !== "number" || Date.now() >= decoded.exp) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function constantTimePasscodeMatch(input: string, expected: string): boolean {
  const inputHash = crypto.createHash("sha256").update(input).digest();
  const expectedHash = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(inputHash, expectedHash);
}

function readJsonBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let bodyText = "";
    req.on("data", (chunk) => {
      bodyText += chunk;
      if (bodyText.length > 64 * 1024) {
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(bodyText || "{}"));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  data: unknown,
): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
}

export function playwrightTestRunnerPlugin(): Plugin {
  const configuredRunnerRoot = process.env.PULSE_RUNNER_REPO_DIR?.trim();
  const monitorRepoDir = configuredRunnerRoot
    ? path.resolve(configuredRunnerRoot)
    : path.resolve(pluginDir, "../playwright-perf");
  // Load the browser library, not the test runner. Importing a second
  // @playwright/test instance inside component-test workers is prohibited.
  let runnerRequire = createRequire(path.join(monitorRepoDir, "package.json"));
  try {
    runnerRequire.resolve("playwright");
  } catch {
    runnerRequire = createRequire(
      path.resolve(pluginDir, "../playwright-perf/package.json"),
    );
  }
  const { chromium } = runnerRequire("playwright");
  const dashboardDataDir = path.resolve(pluginDir, "public/data");
  const sourceDashboardDir = path.resolve(monitorRepoDir, "reports/dashboard");
  const pagesPath = path.resolve(monitorRepoDir, "config/pages.json");
  const interactionApprovalsPath = path.resolve(
    monitorRepoDir,
    "INTERACTION_APPROVAL.json",
  );

  return {
    name: "playwright-test-runner",
    configureServer(server) {
      // Auto-sync initial dashboard reports from playwright-perf to public/data on startup
      try {
        if (fs.existsSync(sourceDashboardDir)) {
          const publicIndex = path.resolve(dashboardDataDir, "index.json");
          const publicHistory = path.resolve(dashboardDataDir, "history");
          if (!fs.existsSync(publicIndex) || !fs.existsSync(publicHistory)) {
            fs.mkdirSync(dashboardDataDir, { recursive: true });
            fs.cpSync(sourceDashboardDir, dashboardDataDir, {
              recursive: true,
            });
            console.log(
              "[playwright-test-runner] Auto-synced initial reports/dashboard -> public/data",
            );
          }
        }
      } catch (err) {
        console.warn("[playwright-test-runner] Initial sync warning:", err);
      }

      // Ensure child processes terminate on server shutdown
      server.httpServer?.on("close", () => {
        if (currentRun.isRunning) {
          killActiveProcessTree();
        }
      });

      server.middlewares.use(async (req, res, next) => {
        const reqUrl = req.url || "";
        const parsedReqUrl = new URL(
          reqUrl,
          `http://${req.headers.host || "localhost"}`,
        );
        const pathname = parsedReqUrl.pathname;

        // --- AI Insights Explain Endpoint ---
        if (pathname === "/api/insights/explain" && req.method === "POST") {
          try {
            const body = await readJsonBody(req);
            const pageId =
              typeof body?.pageId === "string"
                ? body.pageId.replace(/[^a-zA-Z0-9_-]/g, "")
                : "";
            const browser =
              typeof body?.browser === "string" ? body.browser : "chromium";
            const mode = body?.mode === "auth" ? "auth" : "public";
            const force = Boolean(body?.force);
            const cacheOnly = Boolean(body?.cacheOnly);

            if (!pageId) {
              return sendJson(res, 400, {
                ok: false,
                reason: "unavailable",
                message: "Missing pageId",
              });
            }

            const dataDir = path.resolve(pluginDir, "public", "data");
            const pageFile = path.join(dataDir, "pages", `${pageId}.json`);
            if (!fs.existsSync(pageFile)) {
              return sendJson(res, 404, {
                ok: false,
                reason: "unavailable",
                message: `Page data not found for ${pageId}`,
              });
            }

            const pageReport = JSON.parse(fs.readFileSync(pageFile, "utf8"));
            const historyFile = path.join(dataDir, "history", `${pageId}.json`);
            const historyReport = fs.existsSync(historyFile)
              ? JSON.parse(fs.readFileSync(historyFile, "utf8"))
              : null;

            const {
              insights,
              browserReport,
              historyPoints,
              availableBrowsers,
            } = getInsightsForPage({
              pageReport,
              historyReport,
              browser: browser as any,
              mode,
              activeBrowserFilter: browser as any,
            });
            if (!browserReport) {
              return sendJson(res, 404, {
                ok: false,
                reason: "unavailable",
                message: `No ${browser} data for ${pageId}`,
              });
            }

            const envCfg = readAiEnvConfig();
            const payload = buildAiPayload({
              pageId,
              pageName: pageReport.pageName || pageId,
              pageUrl: pageReport.url,
              mode,
              browser: browser as any,
              report: browserReport,
              history: historyPoints,
              insights,
              partialBrowserView: availableBrowsers.length > 1,
              projectContext: envCfg.projectContext,
            });

            const result = await explainPage(payload, { force, cacheOnly });
            return sendJson(res, 200, { ...result, payload });
          } catch {
            return sendJson(res, 200, {
              ok: false,
              reason: "unavailable",
              message: "Failed to process AI explain request.",
            });
          }
        }

        // --- Dashboard Access Gate Endpoints (/api/auth/*) ---
        if (pathname === "/api/auth/status" && req.method === "GET") {
          const { enabled, passcode } = getDashboardAuthConfig();
          const authenticated = !enabled || verifySessionCookie(req, passcode);
          return sendJson(res, 200, { authEnabled: enabled, authenticated });
        }

        if (pathname === "/api/auth/login" && req.method === "POST") {
          try {
            const body = await readJsonBody(req);
            const submitted =
              typeof body?.passcode === "string" ? body.passcode.trim() : "";
            const rememberMe = Boolean(body?.rememberMe);
            const { enabled, passcode } = getDashboardAuthConfig();

            if (!enabled) {
              return sendJson(res, 200, { success: true, authEnabled: false });
            }

            if (!submitted || !constantTimePasscodeMatch(submitted, passcode)) {
              return sendJson(res, 401, {
                success: false,
                error: "Incorrect access passcode. Please try again.",
              });
            }

            const ttlSeconds = rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 12; // 7 days or 12 hours
            const token = signSessionToken(passcode, ttlSeconds);
            const maxAgePart = rememberMe ? `; Max-Age=${ttlSeconds}` : "";
            res.setHeader(
              "Set-Cookie",
              `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${maxAgePart}`,
            );
            return sendJson(res, 200, { success: true, authEnabled: true });
          } catch (err: any) {
            return sendJson(res, 400, {
              success: false,
              error: err?.message || "Invalid login payload",
            });
          }
        }

        if (pathname === "/api/auth/logout" && req.method === "POST") {
          res.setHeader(
            "Set-Cookie",
            `${AUTH_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`,
          );
          return sendJson(res, 200, { success: true });
        }

        // Protect /api/* and /data/* routes when access gate is enabled
        if (pathname.startsWith("/api/") || pathname.startsWith("/data/")) {
          const { enabled, passcode } = getDashboardAuthConfig();
          if (enabled && !verifySessionCookie(req, passcode)) {
            return sendJson(res, 401, {
              success: false,
              error: "Authentication required. Please unlock the dashboard.",
            });
          }
        }

        // Self-healing /data/ static file interceptor: if a requested file is missing in public/data,
        // automatically fallback to reports/dashboard in playwright-perf and copy it over.
        if (pathname.startsWith("/data/")) {
          const relPath = decodeURIComponent(pathname.replace(/^\/data\//, ""));
          const localFile = path.resolve(dashboardDataDir, relPath);
          const sourceFile = path.resolve(sourceDashboardDir, relPath);

          const contentType = relPath.toLowerCase().endsWith(".png")
            ? "image/png"
            : "application/json";

          if (
            localFile.startsWith(dashboardDataDir) &&
            fs.existsSync(localFile)
          ) {
            res.setHeader("Content-Type", contentType);
            res.end(fs.readFileSync(localFile));
            return;
          }

          if (
            sourceFile.startsWith(sourceDashboardDir) &&
            fs.existsSync(sourceFile)
          ) {
            try {
              fs.mkdirSync(path.dirname(localFile), { recursive: true });
              fs.copyFileSync(sourceFile, localFile);
            } catch (err) {
              console.warn(
                "[playwright-test-runner] Auto-copy file failed:",
                err,
              );
            }
            res.setHeader("Content-Type", contentType);
            res.end(fs.readFileSync(sourceFile));
            return;
          }
        }

        if (!pathname.startsWith("/api/")) {
          return next();
        }

        const url = parsedReqUrl;

        // GET /api/pages - List all configured target pages
        if (req.method === "GET" && pathname === "/api/pages") {
          res.setHeader("Content-Type", "application/json");
          try {
            if (!fs.existsSync(pagesPath)) {
              res.statusCode = 404;
              res.end(
                JSON.stringify({
                  success: false,
                  error: "config/pages.json not found",
                }),
              );
              return;
            }
            const requestedMode = url.searchParams.get("mode") as string | null;
            const raw = fs.readFileSync(pagesPath, "utf-8");
            const rawPages: any[] = JSON.parse(raw);
            const pagesSummary = rawPages.map((p) => {
              const flat = resolvePageVariant(p, requestedMode);
              const hasSpecificReport = requestedMode
                ? fs.existsSync(
                    path.resolve(
                      monitorRepoDir,
                      "reports/dom-discovery",
                      `${p.id}.${requestedMode}.json`,
                    ),
                  )
                : false;
              const hasBaseReport = fs.existsSync(
                path.resolve(
                  monitorRepoDir,
                  "reports/dom-discovery",
                  `${p.id}.json`,
                ),
              );
              return {
                id: p.id,
                name: p.name,
                url: flat.url,
                mode: flat.mode,
                requiresAuth: flat.requiresAuth,
                supportedModes: flat.supportedModes || ["public"],
                isAvailableInRequestedMode: flat.isRequestedModeAvailable,
                elementCount: flat.elements?.length || 0,
                hasInteractions:
                  Array.isArray(flat.interactions) &&
                  flat.interactions.length > 0,
                hasDiscoveryReport: hasSpecificReport || hasBaseReport,
              };
            });
            res.end(JSON.stringify({ success: true, pages: pagesSummary }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                success: false,
                error: err?.message || String(err),
              }),
            );
          }
          return;
        }

        // GET /api/interactions/:pageId?mode=public|auth - Configured INP actions and approval state
        if (
          req.method === "GET" &&
          /^\/api\/interactions\/[^/]+$/.test(pathname)
        ) {
          try {
            const pageId = decodeURIComponent(pathname.split("/")[3]);
            const mode = url.searchParams.get("mode");
            if (mode !== "public" && mode !== "auth")
              return sendJson(res, 400, {
                success: false,
                error: "mode must be public or auth",
              });
            if (!fs.existsSync(pagesPath))
              return sendJson(res, 404, {
                success: false,
                error: "config/pages.json not found",
              });
            const interactions = listInteractionApprovalEntries(
              pageId,
              mode,
              pagesPath,
              interactionApprovalsPath,
            );
            return sendJson(res, 200, {
              success: true,
              pageId,
              mode,
              interactions,
            });
          } catch (error) {
            return sendJson(res, 404, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        // POST /api/interactions/:pageId/prepare - Add an ID and pending review record.
        if (
          req.method === "POST" &&
          /^\/api\/interactions\/[^/]+\/prepare$/.test(pathname)
        ) {
          try {
            const pageId = decodeURIComponent(pathname.split("/")[3]);
            const body = await readJsonBody(req);
            if (
              (body.mode !== "public" && body.mode !== "auth") ||
              !Number.isInteger(body.index) ||
              body.index < 0
            ) {
              return sendJson(res, 400, {
                success: false,
                error: "mode and non-negative interaction index are required",
              });
            }
            if (!fs.existsSync(pagesPath))
              return sendJson(res, 404, {
                success: false,
                error: "config/pages.json not found",
              });
            const interaction = prepareInteractionApproval(
              pageId,
              body.mode,
              body.index,
              body.expectedState,
              pagesPath,
              interactionApprovalsPath,
              body.closeAction,
              body.preconditions,
              body.preconditionInteractionId,
            );
            return sendJson(res, 200, { success: true, interaction });
          } catch (error) {
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        // POST /api/interactions/:pageId/reorder - Move interaction up/down
        if (
          req.method === 'POST' &&
          /^\/api\/interactions\/[^/]+\/reorder$/.test(pathname)
        ) {
          try {
            const pageId = decodeURIComponent(pathname.split('/')[3]);
            const body = await readJsonBody(req);
            if (
              (body.mode !== 'public' && body.mode !== 'auth') ||
              !Number.isInteger(body.fromIndex) ||
              !Number.isInteger(body.toIndex)
            ) {
              return sendJson(res, 400, {
                success: false,
                error: 'mode, fromIndex, and toIndex are required',
              });
            }
            if (!fs.existsSync(pagesPath))
              return sendJson(res, 404, {
                success: false,
                error: 'config/pages.json not found',
              });
            const result = reorderInteractionsConfig(
              pageId,
              body.mode,
              body.fromIndex,
              body.toIndex,
              pagesPath
            );
            return sendJson(res, 200, { success: true, count: result.count });
          } catch (error) {
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        // DELETE /api/interactions/:pageId/:index - Remove configured interaction
        if (
          req.method === "DELETE" &&
          /^\/api\/interactions\/[^/]+\/\d+$/.test(pathname)
        ) {
          try {
            const [, , , rawPageId, rawIndex] = pathname.split("/");
            const pageId = decodeURIComponent(rawPageId);
            const index = parseInt(rawIndex, 10);
            const mode = url.searchParams.get("mode");
            if (mode !== "public" && mode !== "auth") {
              return sendJson(res, 400, {
                success: false,
                error: "mode query param must be public or auth",
              });
            }
            if (!Number.isInteger(index) || index < 0) {
              return sendJson(res, 400, {
                success: false,
                error: "valid non-negative interaction index is required",
              });
            }
            if (!fs.existsSync(pagesPath))
              return sendJson(res, 404, {
                success: false,
                error: "config/pages.json not found",
              });
            const result = deleteInteractionConfig(
              pageId,
              mode,
              index,
              pagesPath,
              interactionApprovalsPath,
            );
            return sendJson(res, 200, {
              success: true,
              removed: result.removed,
            });
          } catch (error) {
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        // DELETE /api/interactions/:pageId - Remove all configured interactions for variant
        if (
          req.method === "DELETE" &&
          /^\/api\/interactions\/[^/]+$/.test(pathname)
        ) {
          try {
            const pageId = decodeURIComponent(pathname.split("/")[3]);
            const mode = url.searchParams.get("mode");
            if (mode !== "public" && mode !== "auth") {
              return sendJson(res, 400, {
                success: false,
                error: "mode query param must be public or auth",
              });
            }
            if (!fs.existsSync(pagesPath))
              return sendJson(res, 404, {
                success: false,
                error: "config/pages.json not found",
              });
            const result = clearAllInteractionsConfig(
              pageId,
              mode,
              pagesPath,
              interactionApprovalsPath,
            );
            return sendJson(res, 200, { success: true, count: result.count });
          } catch (error) {
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        // POST /api/interactions/:pageId/sync - Sync interactions between public and auth variants.
        if (
          req.method === "POST" &&
          /^\/api\/interactions\/[^/]+\/sync$/.test(pathname)
        ) {
          try {
            const pageId = decodeURIComponent(pathname.split("/")[3]);
            const body = await readJsonBody(req);
            const sourceMode = body.sourceMode;
            const targetMode = body.targetMode;

            if (
              (sourceMode !== "public" && sourceMode !== "auth") ||
              (targetMode !== "public" && targetMode !== "auth")
            ) {
              return sendJson(res, 400, {
                success: false,
                error: "sourceMode and targetMode must be 'public' or 'auth'",
              });
            }

            if (!fs.existsSync(pagesPath)) {
              return sendJson(res, 404, {
                success: false,
                error: "config/pages.json not found",
              });
            }

            const result = syncInteractionsConfig(
              pageId,
              sourceMode,
              targetMode,
              pagesPath,
              interactionApprovalsPath,
            );
            return sendJson(res, 200, result);
          } catch (error) {
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        // POST /api/interactions/:pageId/inspect-selector - Read-only live match preview.
        if (
          req.method === "POST" &&
          /^\/api\/interactions\/[^/]+\/inspect-selector$/.test(pathname)
        ) {
          if (selectorPreviewRunning)
            return sendJson(res, 409, {
              success: false,
              error: "A selector preview is already running.",
            });
          let browser: any = null;
          try {
            const pageId = decodeURIComponent(pathname.split("/")[3]);
            const body = await readJsonBody(req);
            if (
              (body.mode !== "public" && body.mode !== "auth") ||
              typeof body.selector !== "string" ||
              !body.selector.trim()
            ) {
              return sendJson(res, 400, {
                success: false,
                error: "mode and selector are required",
              });
            }
            const frame = typeof body.frame === "string" ? body.frame : "main";
            const frameId =
              frame === "main"
                ? null
                : ["frame-master", "frame-pulse"].find(
                    (key) => frame === key || frame.startsWith(`${key} `),
                  );
            if (frame !== "main" && !frameId)
              return sendJson(res, 400, {
                success: false,
                error:
                  "Unsupported frame. Use main, frame-master, or frame-pulse.",
              });
            const pageConfig = getPageById(pageId, pagesPath, body.mode);
            assertProductionExecutionAllowed(pageConfig.url);
            const auth = pageConfig.requiresAuth
              ? checkAuthStatePreflight(pageConfig, "chromium")
              : undefined;
            if (auth?.shouldSkip)
              return sendJson(res, 409, {
                success: false,
                error: auth.skipReason,
              });
            selectorPreviewRunning = true;
            browser = await chromium.launch({ headless: true });
            const context = await browser.newContext({
              ...(auth?.resolvedPath
                ? { storageState: auth.resolvedPath }
                : {}),
              serviceWorkers: "block",
            });
            const page = await context.newPage();
            await page.goto(pageConfig.url, {
              waitUntil: "load",
              timeout: 30000,
            });
            // Allow dynamic SPAs (such as frame-pulse in VestMonitor) a brief settle window
            if (frameId) {
              await page.waitForTimeout(1500);
            }
            const root = frameId
              ? page.frameLocator(`iframe#${frameId}`)
              : page;

            // Check if there is an active blocking popup / tour dialog
            let detectedPopup: {
              name: string;
              selector: string;
              frame?: string;
            } | null = null;
            try {
              const tourSkipLocator = root
                .locator(
                  'button.vmb-tour-skip, [aria-label="Skip tour"], button:has-text("Skip tour")',
                )
                .first();
              const tourCount = await tourSkipLocator.count().catch(() => 0);
              const tourVis =
                tourCount > 0
                  ? await tourSkipLocator.isVisible().catch(() => false)
                  : false;
              if (tourVis) {
                detectedPopup = {
                  name: "Skip tour",
                  selector: "button.vmb-tour-skip",
                  frame: frameId || undefined,
                };
              } else {
                const genericModalLocator = root
                  .locator('dialog[open], [role="dialog"], [aria-modal="true"]')
                  .first();
                if (await genericModalLocator.isVisible().catch(() => false)) {
                  const closeBtn = genericModalLocator
                    .locator(
                      'button[aria-label="Close"], button:has-text("Close"), button:has-text("×")',
                    )
                    .first();
                  if (await closeBtn.isVisible().catch(() => false)) {
                    detectedPopup = {
                      name: "Modal dialog",
                      selector: 'button[aria-label="Close"]',
                      frame: frameId || undefined,
                    };
                  }
                }
              }
            } catch (popupErr) {
              console.warn("[inspect-selector] popup check error:", popupErr);
            }

            // If user supplied preconditions or a chained prerequisite interaction, execute them in preview browser first
            if (Array.isArray(body.preconditions) && body.preconditions.length > 0) {
              for (const pre of body.preconditions) {
                try {
                  const preFrame = pre.frame && pre.frame !== 'main' ? page.frame({ name: pre.frame }) ?? null : null;
                  const preRoot = preFrame ? page.frameLocator(`iframe#${pre.frame}`) : page;
                  const preLoc = preRoot.locator(pre.selector).first();
                  await preLoc.waitFor({ state: 'visible', timeout: 4000 });
                  if (pre.action === 'click') await preLoc.click();
                  else if (pre.action === 'type') { await preLoc.fill(''); await preLoc.pressSequentially(pre.value || '', { delay: 30 }); }
                  else if (pre.action === 'hover') await preLoc.hover();
                  else if (pre.action === 'press') await page.keyboard.press(pre.value || 'Escape');
                  await page.waitForTimeout(pre.waitMs ?? 400);
                } catch (preErr) {
                  console.warn('[inspect-selector] preview precondition error:', preErr);
                }
              }
            }

            // If dismissPopup was explicitly requested by user, perform click to dismiss
            let actuallyDismissed = false;
            if (body.dismissPopup && detectedPopup) {
              try {
                const skipBtn = root.locator(detectedPopup.selector).first();
                if (await skipBtn.isVisible().catch(() => false)) {
                  await skipBtn.click({ timeout: 2000 }).catch(() => {});
                  await page.waitForTimeout(500);
                  actuallyDismissed = true;
                  // Re-check popup so we don't prompt the user again if it is now gone
                  const tourVisAfter = await skipBtn
                    .isVisible()
                    .catch(() => false);
                  if (!tourVisAfter) {
                    detectedPopup = null;
                  }
                }
              } catch (dismissErr) {
                console.warn(
                  "[inspect-selector] dismiss popup error:",
                  dismissErr,
                );
              }
            }

            let locator = root.locator(body.selector);
            let count = await locator.count().catch(() => 0);
            let matches: any[] = [];

            if (count > 0) {
              matches = await locator
                .evaluateAll((elements: Element[]) =>
                  elements.slice(0, 5).map((element: Element) => {
                    const htmlElement = element as HTMLElement;
                    return {
                      tag: element.tagName.toLowerCase(),
                      id: element.id || null,
                      role: element.getAttribute("role"),
                      accessibleName:
                        element.getAttribute("aria-label") ||
                        element.getAttribute("title"),
                      text: (htmlElement.innerText || element.textContent || "")
                        .trim()
                        .replace(/\s+/g, " ")
                        .slice(0, 160),
                      visible:
                        Boolean(htmlElement.getClientRects().length) &&
                        getComputedStyle(element).visibility !== "hidden",
                    };
                  }),
                )
                .catch(() => []);
            } else {
              // Resilient fallback for text-based selectors like tag:has-text("...") where DOM innerText has line breaks / whitespace
              const hasTextMatch = body.selector.match(
                /^([a-zA-Z0-9_-]+):has-text\("(.+)"\)$/,
              );
              if (hasTextMatch) {
                const [, targetTag, rawExpectedText] = hasTextMatch;
                const normalizedQuery = rawExpectedText
                  .replace(/\s+/g, " ")
                  .trim();
                matches = await root
                  .locator(targetTag)
                  .evaluateAll((elements: Element[], query: string) => {
                    const norm = (s: string | null | undefined) =>
                      (s || "").replace(/\s+/g, " ").trim();
                    return elements
                      .filter((el) => {
                        const htmlEl = el as HTMLElement;
                        const it = norm(htmlEl.innerText);
                        const tc = norm(htmlEl.textContent);
                        return (
                          it.includes(query) ||
                          tc.includes(query) ||
                          it === query ||
                          tc === query
                        );
                      })
                      .slice(0, 5)
                      .map((element: Element) => {
                        const htmlElement = element as HTMLElement;
                        return {
                          tag: element.tagName.toLowerCase(),
                          id: element.id || null,
                          role: element.getAttribute("role"),
                          accessibleName:
                            element.getAttribute("aria-label") ||
                            element.getAttribute("title"),
                          text: norm(
                            htmlElement.innerText || element.textContent,
                          ).slice(0, 160),
                          visible:
                            Boolean(htmlElement.getClientRects().length) &&
                            getComputedStyle(element).visibility !== "hidden",
                        };
                      });
                  }, normalizedQuery)
                  .catch(() => []);
                count = matches.length;
              }
            }

            await browser.close();
            browser = null;
            selectorPreviewRunning = false;
            return sendJson(res, 200, {
              success: true,
              pageId,
              mode: body.mode,
              selector: body.selector,
              frame,
              count,
              unique: count === 1,
              matches,
              detectedPopup,
              dismissed: actuallyDismissed,
            });
          } catch (error) {
            selectorPreviewRunning = false;
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          } finally {
            if (browser) await browser.close().catch(() => undefined);
          }
        }

        // POST /api/interactions/:pageId/:approvalId - Approve or revoke a configured INP action
        if (
          req.method === "POST" &&
          /^\/api\/interactions\/[^/]+\/[^/]+$/.test(pathname)
        ) {
          try {
            const [, , , rawPageId, rawApprovalId] = pathname.split("/");
            const pageId = decodeURIComponent(rawPageId);
            const approvalId = decodeURIComponent(rawApprovalId);
            const body = await readJsonBody(req);
            if (
              (body.mode !== "public" && body.mode !== "auth") ||
              typeof body.approve !== "boolean"
            )
              return sendJson(res, 400, {
                success: false,
                error: "mode and boolean approve are required",
              });
            if (!fs.existsSync(pagesPath))
              return sendJson(res, 404, {
                success: false,
                error: "config/pages.json not found",
              });
            const interaction = setInteractionApproval(
              pageId,
              body.mode,
              approvalId,
              body.approve,
              pagesPath,
              interactionApprovalsPath,
              body.cascadeApprovalIds,
            );
            return sendJson(res, 200, { success: true, interaction });
          } catch (error) {
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        if (
          req.method === "POST" &&
          /^\/api\/discovery\/[^/]+\/test-interaction$/.test(pathname)
        ) {
          if (interactionPreviewRunning)
            return sendJson(res, 409, {
              success: false,
              error: "An interaction preview is already running.",
            });
          let browser: any = null;
          try {
            const body = await readJsonBody(req);
            const pageId = decodeURIComponent(pathname.split("/")[3]);
            if (
              !["public", "auth"].includes(body.mode) ||
              typeof body.id !== "string" ||
              typeof body.selector !== "string"
            )
              return sendJson(res, 400, {
                success: false,
                error: "Invalid interaction request",
              });
            interactionPreviewRunning = true;
            const pageConfig = getPageById(pageId, pagesPath, body.mode);
            assertProductionExecutionAllowed(pageConfig.url);
            const reportPath = path.resolve(
              monitorRepoDir,
              "reports/dom-discovery",
              `${pageId}.${body.mode}.json`,
            );
            if (!fs.existsSync(reportPath))
              throw new Error(
                "No mode-specific discovery report exists; rerun discovery for this variant.",
              );
            const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
            const element = report.elements?.find(
              (candidate: any) => candidate.id === body.id,
            );
            if (
              !element ||
              !element.candidateSelectors?.some(
                (candidate: any) => candidate.selector === body.selector,
              )
            )
              throw new Error("Candidate no longer exists; refresh discovery.");
            if (!Array.isArray(element.interactionPath))
              throw new Error("Rescan with interaction discovery first.");
            const auth = pageConfig.requiresAuth
              ? checkAuthStatePreflight(pageConfig, "chromium")
              : undefined;
            if (auth?.shouldSkip)
              throw new Error(
                auth.skipReason || "Authenticated page state is unavailable.",
              );
            browser = await chromium.launch({ headless: true });
            const context = await browser.newContext({
              ...(auth?.resolvedPath
                ? { storageState: auth.resolvedPath }
                : {}),
              serviceWorkers: "block",
            });
            const page = await context.newPage();
            await page.goto(pageConfig.url, {
              waitUntil: "load",
              timeout: 30000,
            });
            const result = await verifyInteractionElement(
              page as Parameters<typeof verifyInteractionElement>[0],
              {
                ...element,
                selector: body.selector,
                name: element.accessibleName || body.id,
              },
              5000,
            );
            await browser.close();
            browser = null;
            interactionPreviewRunning = false;
            return sendJson(res, 200, { success: true, result });
          } catch (error) {
            interactionPreviewRunning = false;
            return sendJson(res, 400, {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            });
          } finally {
            if (browser) await browser.close().catch(() => undefined);
          }
        }

        // GET /api/discovery/:pageId - Get detailed discovery status and elements
        if (req.method === "GET" && pathname.startsWith("/api/discovery/")) {
          const pageId = pathname.replace("/api/discovery/", "").trim();
          const requestedMode = url.searchParams.get("mode") as string | null;
          res.setHeader("Content-Type", "application/json");

          try {
            if (!fs.existsSync(pagesPath)) {
              res.statusCode = 404;
              res.end(
                JSON.stringify({
                  success: false,
                  error: "config/pages.json not found",
                }),
              );
              return;
            }

            const raw = fs.readFileSync(pagesPath, "utf-8");
            const rawPages: any[] = JSON.parse(raw);
            const pageDef = rawPages.find(
              (p) => p.id.toLowerCase() === pageId.toLowerCase(),
            );

            if (!pageDef) {
              res.statusCode = 404;
              res.end(
                JSON.stringify({
                  success: false,
                  error: `Page "${pageId}" not found in config/pages.json`,
                }),
              );
              return;
            }

            const page = resolvePageVariant(pageDef, requestedMode);
            const activeMode = page.mode;
            const existingSelectors = new Set(
              (page.elements || []).map((e: any) => e.selector.trim()),
            );

            // Check mode-specific discovery report first, then base
            let discoveryJsonPath = path.resolve(
              monitorRepoDir,
              "reports/dom-discovery",
              `${page.id}.${activeMode}.json`,
            );
            if (!fs.existsSync(discoveryJsonPath)) {
              discoveryJsonPath = path.resolve(
                monitorRepoDir,
                "reports/dom-discovery",
                `${page.id}.json`,
              );
            }

            // Also check alternate mode report for compare view
            const otherMode = activeMode === "public" ? "auth" : "public";
            const otherDiscoveryJsonPath = path.resolve(
              monitorRepoDir,
              "reports/dom-discovery",
              `${page.id}.${otherMode}.json`,
            );
            const otherReportExists = fs.existsSync(otherDiscoveryJsonPath);
            const otherElementKeys = new Set<string>();
            let otherElementsList: any[] = [];
            const buildCompareKey = (rawEl: any): string => {
              const roleOrTag = (
                rawEl.role ||
                rawEl.tag ||
                rawEl.tagName ||
                ""
              ).toLowerCase();
              const txt = (
                rawEl.accessibleName ||
                rawEl.text ||
                rawEl.label ||
                rawEl.placeholder ||
                rawEl.bestSelector ||
                ""
              )
                .toLowerCase()
                .trim();
              return `${roleOrTag}::${txt}`;
            };
            if (otherReportExists) {
              try {
                const otherData = JSON.parse(
                  fs.readFileSync(otherDiscoveryJsonPath, "utf-8"),
                );
                otherElementsList = Array.isArray(otherData.elements)
                  ? otherData.elements
                  : [];
                for (const el of otherElementsList) {
                  otherElementKeys.add(buildCompareKey(el));
                }
              } catch {
                // Ignore parse error
              }
            }

            if (!fs.existsSync(discoveryJsonPath)) {
              res.end(
                JSON.stringify({
                  success: true,
                  pageId: page.id,
                  pageName: page.name,
                  mode: activeMode,
                  supportedModes: page.supportedModes || ["public"],
                  hasDiscoveryReport: false,
                  hasOtherModeReport: otherReportExists,
                  monitoredElementCount: page.elements?.length || 0,
                  discoveredElementCount: 0,
                  approvedCount: 0,
                  unapprovedCount: 0,
                  elements: [],
                }),
              );
              return;
            }

            const discRaw = fs.readFileSync(discoveryJsonPath, "utf-8");
            const discData = JSON.parse(discRaw);
            const elementsRaw: any[] = discData.elements || [];

            // Enrich elements with location, componentType, spaced text/title/description, and region-scoped selectors
            const enrichedElements = elementsRaw.map((el: any) => {
              const tag = (el.tag || el.tagName || "div").toLowerCase();
              const role =
                el.role ||
                (tag === "button" ? "button" : tag === "a" ? "link" : null);
              const containerTag = (el.container?.tag || "").toLowerCase();
              const containerId = (el.container?.id || "").toLowerCase();
              const containerSel =
                el.containerSelector || el.container?.selector || "";
              const overlayCls =
                el.overlayContext?.classification ||
                el.dynamicClassification ||
                "standard";

              const origAcc: string =
                el.accessibleName ||
                el.text ||
                el.label ||
                el.placeholder ||
                "";
              let rawText: string = origAcc;
              let title: string | null = el.title || null;
              let description: string | null = el.description || null;

              if (origAcc && !el.title) {
                const sentenceSplit = origAcc.match(
                  /^(.+?)([A-Z][a-z]+\s+[a-z].*)$/,
                );
                if (sentenceSplit) {
                  title = sentenceSplit[1].trim();
                  description = sentenceSplit[2]
                    .replace(/([^\s])(→|←|›|»)/g, "$1 $2")
                    .replace(/\s+/g, " ")
                    .trim();
                  rawText = `${title} ${description}`.trim();
                } else {
                  rawText = origAcc
                    .replace(/([^\s])(→|←|›|»)/g, "$1 $2")
                    .replace(/\s+/g, " ")
                    .trim();
                  title = rawText;
                }
              }

              let region: string = el.region || "";
              let regionConfidence: "landmark" | "heuristic" =
                el.regionConfidence || "landmark";
              if (!region) {
                if (overlayCls === "modal" || overlayCls === "dialog") {
                  region = "modal";
                } else if (overlayCls === "popup" || overlayCls === "tooltip") {
                  region = "popup/popover";
                } else if (overlayCls === "dropdown") {
                  region = "dropdown/menu";
                } else if (overlayCls === "toast") {
                  region = "toast";
                } else if (
                  overlayCls === "banner" ||
                  /cookie|consent/i.test(containerId)
                ) {
                  region = "cookie-banner";
                } else if (overlayCls === "floating-panel") {
                  region = "sticky-floating";
                } else if (
                  containerTag === "nav" ||
                  el.container?.role === "navigation"
                ) {
                  region = /sidebar|side-nav|vm-sidebar/i.test(containerSel)
                    ? "sidebar-nav"
                    : "primary-nav";
                } else if (
                  containerTag === "header" ||
                  el.container?.role === "banner"
                ) {
                  region = "top-bar";
                } else if (
                  containerTag === "aside" ||
                  el.container?.role === "complementary"
                ) {
                  region = "sidebar";
                } else if (
                  containerTag === "footer" ||
                  el.container?.role === "contentinfo"
                ) {
                  region = "footer";
                } else if (/hero/i.test(containerSel)) {
                  region = "hero";
                } else if (containerSel) {
                  region = "main-content";
                } else {
                  region = "main-content";
                  regionConfidence = "heuristic";
                }
              }

              let componentType: string = el.componentType || "";
              if (!componentType) {
                const inputType = (el.type || "").toLowerCase();
                if (role === "tab") componentType = "tab";
                else if (role === "menuitem") componentType = "menu-item";
                else if (role === "combobox" || tag === "select")
                  componentType = "combobox";
                else if (
                  role === "checkbox" ||
                  role === "radio" ||
                  role === "switch" ||
                  inputType === "checkbox" ||
                  inputType === "radio"
                ) {
                  componentType = "checkbox";
                } else if (
                  tag === "input" ||
                  tag === "textarea" ||
                  role === "textbox" ||
                  role === "searchbox"
                ) {
                  componentType = "input";
                } else if (tag === "a" || role === "link") {
                  if (description || rawText.length > 28) {
                    componentType = "card-link";
                  } else if (
                    region === "primary-nav" ||
                    region === "sidebar-nav" ||
                    region === "top-bar"
                  ) {
                    componentType = "nav-link";
                  } else {
                    componentType = "link";
                  }
                } else if (tag === "button" || role === "button") {
                  componentType =
                    rawText.length <= 2 ? "icon-button" : "button";
                } else {
                  componentType = "other";
                }
              }

              const effectiveContainerSelector =
                containerSel ||
                (region === "top-bar"
                  ? "header"
                  : region === "primary-nav" || region === "sidebar-nav"
                    ? "nav"
                    : region === "footer"
                      ? "footer"
                      : region === "sidebar"
                        ? "aside"
                        : "main");
              const containerPath =
                el.containerPath ||
                (containerSel
                  ? `${containerSel} > ${tag}`
                  : `${effectiveContainerSelector} > ${tag}`);

              const frameId = el.frameId || "main";
              const frameContext =
                el.frameContext || (frameId === "main" ? "main" : frameId);

              const isOverlay = Boolean(
                el.isOverlay ??
                el.isForegroundOverlay ??
                (region === "modal" ||
                  region === "popup/popover" ||
                  region === "dropdown/menu" ||
                  region === "cookie-banner" ||
                  region === "toast" ||
                  region === "sticky-floating"),
              );
              const isDynamic = Boolean(el.isDynamic);
              const firstAppearedMs = el.firstAppearedMs ?? 0;
              const appearsAfter =
                el.appearsAfter ||
                (isDynamic && firstAppearedMs > 0
                  ? `after mutation @ ${(firstAppearedMs / 1000).toFixed(1)}s`
                  : "on load");
              const transient = Boolean(
                el.transient ?? (isDynamic || isOverlay),
              );

              const candidates = Array.isArray(el.candidateSelectors)
                ? [...el.candidateSelectors]
                : [];
              const hasRegionScoped = candidates.some(
                (c: any) => c.strategy === "region-scoped",
              );
              const originalAccName = el.accessibleName || el.text || "";
              if (
                !hasRegionScoped &&
                effectiveContainerSelector &&
                (role || originalAccName)
              ) {
                const esc = (v: string) => v.replace(/["\\]/g, "\\$&");
                const sqEsc = (v: string) => v.replace(/['\\]/g, "\\$&");
                const scopedSel =
                  role && originalAccName
                    ? `${effectiveContainerSelector} >> role=${role}[name="${esc(originalAccName)}"]`
                    : `${effectiveContainerSelector} >> ${tag}:has-text("${esc(originalAccName)}")`;
                const pwExpr =
                  role && originalAccName
                    ? `page.locator('${sqEsc(effectiveContainerSelector)}').getByRole('${sqEsc(role)}', { name: '${sqEsc(originalAccName)}' })`
                    : `page.locator('${sqEsc(effectiveContainerSelector)}').getByText('${sqEsc(originalAccName)}')`;
                const containerCand = candidates.find(
                  (c: any) => c.strategy === "container-scoped",
                );
                const isUniqueScoped = containerCand
                  ? Boolean(containerCand.isUnique)
                  : true;
                candidates.unshift({
                  strategy: "region-scoped",
                  selector: scopedSel,
                  playwrightExpression: pwExpr,
                  isUnique: isUniqueScoped,
                  verified: false,
                  approved: false,
                });
              }

              return {
                ...el,
                interaction: {
                  ...el,
                  framePath: Array.isArray(el.framePath) ? el.framePath : [],
                },
                text: rawText || el.accessibleName || el.text || el.label || "",
                title,
                description,
                tagName: tag,
                role: role || undefined,
                region,
                regionConfidence,
                unknownReason: el.unknownReason || undefined,
                componentType,
                containerPath,
                containerSelector: effectiveContainerSelector,
                position: el.position || undefined,
                isFixedOrSticky: Boolean(
                  el.isFixedOrSticky ?? region === "sticky-floating",
                ),
                isOverlay,
                overlayType: el.overlayType || (isOverlay ? region : undefined),
                frameContext,
                frameSelector: el.frameSelector || undefined,
                framePath:
                  frameContext === "main" ? "Main Document" : frameContext,
                appearsAfter,
                transient,
                triggeredBy: el.triggeredBy || undefined,
                candidateSelectors: candidates,
              };
            });

            // Flag duplicate elements across regions
            const nameRegionMap = new Map<string, Set<string>>();
            for (const item of enrichedElements) {
              const keyName = (item.text || "").toLowerCase().trim();
              if (!keyName) continue;
              const keyRole = (item.role || item.tagName || "").toLowerCase();
              const key = `${keyRole}::${keyName}`;
              if (!nameRegionMap.has(key))
                nameRegionMap.set(key, new Set<string>());
              nameRegionMap.get(key)!.add(item.region || "unknown");
            }

            let approvedCount = 0;
            let unapprovedCount = 0;
            const activeElementKeys = new Set<string>();

            const mappedElements = enrichedElements.map((el: any) => {
              const keyName = (el.text || el.label || el.placeholder || "")
                .toLowerCase()
                .trim();
              const keyRole = (el.role || el.tagName || "").toLowerCase();
              const regions = keyName
                ? nameRegionMap.get(`${keyRole}::${keyName}`)
                : undefined;
              const isDuplicateAcrossRegions = Boolean(
                el.isDuplicateAcrossRegions ?? (regions && regions.size > 1),
              );
              const compareKey = buildCompareKey(el);
              activeElementKeys.add(compareKey);
              const existsInOtherMode =
                otherReportExists && otherElementKeys.has(compareKey);

              const bestCandidate =
                el.candidateSelectors?.find(
                  (c: any) => c.isUnique && c.verified,
                ) ||
                (isDuplicateAcrossRegions
                  ? el.candidateSelectors?.find(
                      (c: any) => c.strategy === "region-scoped" && c.isUnique,
                    )
                  : undefined) ||
                el.candidateSelectors?.find(
                  (c: any) =>
                    c.isUnique &&
                    (c.strategy === "data-testid" ||
                      c.strategy === "region-scoped" ||
                      c.strategy === "role-name" ||
                      c.strategy === "stable-id"),
                ) ||
                el.candidateSelectors?.find((c: any) => c.isUnique) ||
                el.candidateSelectors?.[0];

              const bestSelector = bestCandidate?.selector || el.selector || "";
              const isAlreadyMonitored =
                el.candidateSelectors?.some((c: any) =>
                  existingSelectors.has(c.selector.trim()),
                ) || existingSelectors.has(bestSelector.trim());

              if (isAlreadyMonitored) {
                approvedCount++;
              } else {
                unapprovedCount++;
              }

              return {
                id: el.id,
                interaction: el.interaction,
                text: el.text,
                title: el.title || null,
                description: el.description || null,
                tagName: el.tagName,
                role: el.role,
                region: el.region,
                regionConfidence: el.regionConfidence,
                unknownReason: el.unknownReason,
                componentType: el.componentType,
                containerPath: el.containerPath,
                containerSelector: el.containerSelector,
                position: el.position,
                isFixedOrSticky: el.isFixedOrSticky,
                isOverlay: el.isOverlay,
                overlayType: el.overlayType,
                frameContext: el.frameContext,
                frameSelector: el.frameSelector,
                framePath: el.framePath,
                appearsAfter: el.appearsAfter,
                transient: el.transient,
                triggeredBy: el.triggeredBy,
                isDuplicateAcrossRegions,
                isDynamic: Boolean(el.isDynamic || el.isOverlay),
                dynamicClassification:
                  el.overlayContext?.classification ||
                  el.dynamicClassification ||
                  (el.isForegroundOverlay ? "modal" : "standard"),
                isForegroundOverlay: Boolean(el.isForegroundOverlay),
                candidateSelectors: (el.candidateSelectors || []).map(
                  (c: any) => ({
                    strategy: c.strategy,
                    selector: c.selector,
                    playwrightExpression: c.playwrightExpression || undefined,
                    isUnique: Boolean(c.isUnique),
                    verified: Boolean(
                      c.verified || existingSelectors.has(c.selector.trim()),
                    ),
                    approved: Boolean(
                      c.approved || existingSelectors.has(c.selector.trim()),
                    ),
                  }),
                ),
                bestSelector,
                isAlreadyMonitored,
                existsInOtherMode,
                variantAvailability: existsInOtherMode ? "both" : activeMode,
              };
            });

            const sharedCount = otherReportExists
              ? mappedElements.filter((e: any) => e.existsInOtherMode).length
              : 0;
            const onlyInActiveCount = otherReportExists
              ? mappedElements.length - sharedCount
              : mappedElements.length;
            const onlyInOtherCount = otherReportExists
              ? Array.from(otherElementKeys).filter(
                  (k) => !activeElementKeys.has(k),
                ).length
              : 0;

            res.end(
              JSON.stringify({
                success: true,
                pageId: page.id,
                pageName: page.name,
                mode: activeMode,
                supportedModes: page.supportedModes || ["public"],
                hasDiscoveryReport: true,
                hasOtherModeReport: otherReportExists,
                ...(otherReportExists
                  ? {
                      otherModeSummary: {
                        mode: otherMode,
                        totalElements: otherElementsList.length,
                        sharedCount,
                        onlyInActiveCount,
                        onlyInOtherCount,
                      },
                    }
                  : {}),
                monitoredElementCount: page.elements?.length || 0,
                discoveredElementCount: elementsRaw.length,
                approvedCount,
                unapprovedCount,
                elements: mappedElements,
              }),
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                success: false,
                error: err?.message || String(err),
              }),
            );
          }
          return;
        }

        // POST /api/discovery/:pageId/approve - Approve selected elements
        if (req.method === "POST" && pathname.includes("/approve")) {
          const match = pathname.match(/\/api\/discovery\/([^/]+)\/approve/);
          const pageId = match ? match[1] : "";

          let bodyText = "";
          req.on("data", (chunk) => {
            bodyText += chunk;
          });

          req.on("end", () => {
            res.setHeader("Content-Type", "application/json");
            try {
              const body = JSON.parse(bodyText || "{}");
              const elementsToApprove: any[] = body.elements || [];
              const requestedMode = (body.mode ||
                url.searchParams.get("mode")) as string | undefined;

              if (!fs.existsSync(pagesPath)) {
                res.statusCode = 404;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: "config/pages.json not found",
                  }),
                );
                return;
              }

              const raw = fs.readFileSync(pagesPath, "utf-8");
              const pages: any[] = JSON.parse(raw);
              const pageEntry = pages.find(
                (p) => p.id.toLowerCase() === pageId.toLowerCase(),
              );

              const targetMode =
                requestedMode && pageEntry?.variants?.[requestedMode]
                  ? requestedMode
                  : primaryModeOf(pageEntry);
              const targetPage = pageEntry?.variants
                ? pageEntry.variants[targetMode]
                : pageEntry;

              if (!targetPage) {
                res.statusCode = 404;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: `Page "${pageId}" not found in config/pages.json`,
                  }),
                );
                return;
              }

              // Create backup
              const backupDir = path.resolve(monitorRepoDir, ".backup");
              if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
              }
              const timestamp = new Date().toISOString().replace(/:/g, "-");
              const backupPath = path.join(
                backupDir,
                `pages-${timestamp}.json`,
              );
              fs.writeFileSync(backupPath, raw, "utf-8");

              const existingSelectors = new Set(
                targetPage.elements.map((e: any) => e.selector.trim()),
              );
              const existingNames = new Set(
                targetPage.elements.map((e: any) =>
                  e.name.trim().toLowerCase(),
                ),
              );

              const added: any[] = [];
              const skipped: any[] = [];

              for (const el of elementsToApprove) {
                const sel = (el.selector || "").trim();
                if (!sel) {
                  skipped.push({
                    selector: sel,
                    reason: "Selector cannot be empty",
                  });
                  continue;
                }
                if (
                  targetPage.elements.some(
                    (existing: any) =>
                      existing.selector.trim() === sel &&
                      JSON.stringify(
                        existing.framePath ??
                          (existing.frame ? [existing.frame] : []),
                      ) ===
                        JSON.stringify(
                          el.framePath ?? (el.frame ? [el.frame] : []),
                        ),
                  )
                ) {
                  skipped.push({
                    selector: sel,
                    reason: "Already configured for this page",
                  });
                  continue;
                }

                let finalName = (el.name || "").trim() || `Discovered ${sel}`;
                if (existingNames.has(finalName.toLowerCase())) {
                  finalName = `${finalName} (${sel})`;
                }

                const newElement: any = {
                  name: finalName,
                  selector: sel,
                  check: el.check || "visible",
                  optional: Boolean(el.optional),
                  ...(el.expectText !== undefined
                    ? { expectText: Boolean(el.expectText) }
                    : {}),
                  ...(el.region ? { region: el.region } : {}),
                  ...(el.componentType
                    ? { componentType: el.componentType }
                    : {}),
                  ...(el.containerSelector
                    ? { containerSelector: el.containerSelector }
                    : {}),
                  ...(el.frameContext ? { frameContext: el.frameContext } : {}),
                  ...(el.frame ? { frame: el.frame } : {}),
                  ...(el.transient !== undefined
                    ? { transient: Boolean(el.transient) }
                    : {}),
                  ...(el.triggeredBy ? { triggeredBy: el.triggeredBy } : {}),
                };

                const canonical = normalizeBaseline(
                  {
                    ...newElement,
                    ...el,
                    name: finalName,
                    selector: sel,
                    approvalStatus: "approved",
                    triggeredBy: el.interactionPath
                      ? undefined
                      : el.triggeredBy,
                  },
                  pageId,
                  targetMode as "public" | "auth",
                );
                if (
                  targetPage.elements.some(
                    (existing: any) =>
                      existing.id && existing.id === canonical.id,
                  )
                ) {
                  skipped.push({
                    selector: sel,
                    reason:
                      "Stable identity already approved; review changes before replacing it",
                  });
                  continue;
                }
                targetPage.elements.push(canonical);
                existingSelectors.add(sel);
                existingNames.add(finalName.toLowerCase());
                added.push(newElement);
              }

              if (added.length > 0 && targetPage.enabled === false) {
                targetPage.enabled = true;
              }

              fs.writeFileSync(
                pagesPath,
                JSON.stringify(pages, null, 2),
                "utf-8",
              );

              // Update reports/dom-discovery/<pageId>[.<mode>].json
              const targetReportPaths = [
                path.resolve(
                  monitorRepoDir,
                  "reports/dom-discovery",
                  `${pageEntry.id}.${targetMode}.json`,
                ),
                path.resolve(
                  monitorRepoDir,
                  "reports/dom-discovery",
                  `${pageEntry.id}.json`,
                ),
              ];
              for (const discoveryJsonPath of targetReportPaths) {
                if (fs.existsSync(discoveryJsonPath)) {
                  try {
                    const discRaw = fs.readFileSync(discoveryJsonPath, "utf-8");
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
                    fs.writeFileSync(
                      discoveryJsonPath,
                      JSON.stringify(discJson, null, 2),
                      "utf-8",
                    );
                  } catch {
                    // Non-fatal
                  }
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
                }),
              );
            } catch (err: any) {
              res.statusCode = 500;
              res.end(
                JSON.stringify({
                  success: false,
                  error: err?.message || String(err),
                }),
              );
            }
          });
          return;
        }

        // POST /api/discovery/:pageId/remove - Remove elements from baseline (config/pages.json)
        if (req.method === "POST" && pathname.includes("/remove")) {
          const match = pathname.match(/\/api\/discovery\/([^/]+)\/remove/);
          const pageId = match ? match[1] : "";

          let bodyText = "";
          req.on("data", (chunk) => {
            bodyText += chunk;
          });

          req.on("end", () => {
            res.setHeader("Content-Type", "application/json");
            try {
              const body = JSON.parse(bodyText || "{}");
              const selectorsToRemove: string[] = Array.isArray(body.selectors)
                ? body.selectors.map((s: any) => String(s).trim())
                : [];
              const namesToRemove: string[] = Array.isArray(body.names)
                ? body.names.map((n: any) => String(n).trim().toLowerCase())
                : [];
              const requestedMode = (body.mode ||
                url.searchParams.get("mode")) as string | undefined;

              if (
                selectorsToRemove.length === 0 &&
                namesToRemove.length === 0
              ) {
                res.statusCode = 400;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: "No selectors or names provided to remove",
                  }),
                );
                return;
              }

              if (!fs.existsSync(pagesPath)) {
                res.statusCode = 404;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: "config/pages.json not found",
                  }),
                );
                return;
              }

              const raw = fs.readFileSync(pagesPath, "utf-8");
              const pages: any[] = JSON.parse(raw);
              const pageEntry = pages.find(
                (p) => p.id.toLowerCase() === pageId.toLowerCase(),
              );

              const targetMode =
                requestedMode && pageEntry?.variants?.[requestedMode]
                  ? requestedMode
                  : primaryModeOf(pageEntry);
              const targetPage = pageEntry?.variants
                ? pageEntry.variants[targetMode]
                : pageEntry;

              if (!targetPage) {
                res.statusCode = 404;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: `Page "${pageId}" not found in config/pages.json`,
                  }),
                );
                return;
              }

              // Create backup
              const backupDir = path.resolve(monitorRepoDir, ".backup");
              if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
              }
              const timestamp = new Date().toISOString().replace(/:/g, "-");
              const backupPath = path.join(
                backupDir,
                `pages-${timestamp}.json`,
              );
              fs.writeFileSync(backupPath, raw, "utf-8");

              const selSet = new Set(selectorsToRemove);
              const nameSet = new Set(namesToRemove);

              const originalCount = targetPage.elements.length;
              const removedElements: any[] = [];
              const remainingElements: any[] = [];

              for (const el of targetPage.elements || []) {
                const sel = (el.selector || "").trim();
                const name = (el.name || "").trim().toLowerCase();
                if (selSet.has(sel) || nameSet.has(name)) {
                  removedElements.push(el);
                } else {
                  remainingElements.push(el);
                }
              }

              targetPage.elements = remainingElements;
              fs.writeFileSync(
                pagesPath,
                JSON.stringify(pages, null, 2),
                "utf-8",
              );

              // Also update reports/dom-discovery/<pageId>[.<mode>].json to un-verify/un-approve removed selectors
              const targetReportPaths = [
                path.resolve(
                  monitorRepoDir,
                  "reports/dom-discovery",
                  `${pageEntry.id}.${targetMode}.json`,
                ),
                path.resolve(
                  monitorRepoDir,
                  "reports/dom-discovery",
                  `${pageEntry.id}.json`,
                ),
              ];
              const removedSelSet = new Set(
                removedElements.map((r) => r.selector.trim()),
              );
              for (const discoveryJsonPath of targetReportPaths) {
                if (fs.existsSync(discoveryJsonPath)) {
                  try {
                    const discRaw = fs.readFileSync(discoveryJsonPath, "utf-8");
                    const discJson = JSON.parse(discRaw);

                    for (const discEl of discJson.elements || []) {
                      for (const cand of discEl.candidateSelectors || []) {
                        if (removedSelSet.has(cand.selector.trim())) {
                          cand.approved = false;
                        }
                      }
                    }
                    fs.writeFileSync(
                      discoveryJsonPath,
                      JSON.stringify(discJson, null, 2),
                      "utf-8",
                    );
                  } catch {
                    // Non-fatal
                  }
                }
              }

              // Run aggregate.ts in background/synchronously to keep reports and dashboard updated
              try {
                const aggregateScript = path.resolve(
                  monitorRepoDir,
                  "scripts/aggregate.ts",
                );
                if (fs.existsSync(aggregateScript)) {
                  spawnSync("npx", ["tsx", aggregateScript], {
                    cwd: monitorRepoDir,
                    shell: true,
                    encoding: "utf-8",
                  });
                }
              } catch {
                // Non-fatal
              }

              res.end(
                JSON.stringify({
                  success: true,
                  pageId,
                  mode: targetMode,
                  removedCount: removedElements.length,
                  remainingCount: remainingElements.length,
                  removedElements,
                  backupPath,
                }),
              );
            } catch (err: any) {
              res.statusCode = 500;
              res.end(
                JSON.stringify({
                  success: false,
                  error: err?.message || String(err),
                }),
              );
            }
          });
          return;
        }

        // POST /api/discovery/:pageId/toggle-optional - Toggle or set element optional status in config/pages.json
        if (req.method === "POST" && pathname.includes("/toggle-optional")) {
          const match = pathname.match(
            /\/api\/discovery\/([^/]+)\/toggle-optional/,
          );
          const pageId = match ? match[1] : "";

          let bodyText = "";
          req.on("data", (chunk) => {
            bodyText += chunk;
          });

          req.on("end", () => {
            res.setHeader("Content-Type", "application/json");
            try {
              const body = JSON.parse(bodyText || "{}");
              const selectors: string[] = Array.isArray(body.selectors)
                ? body.selectors.map((s: any) => String(s).trim())
                : body.selector
                  ? [String(body.selector).trim()]
                  : [];
              const targetOptionalState: boolean | undefined =
                typeof body.optional === "boolean" ? body.optional : undefined;
              const requestedMode = (body.mode ||
                url.searchParams.get("mode")) as string | undefined;

              if (selectors.length === 0) {
                res.statusCode = 400;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: "No selectors provided",
                  }),
                );
                return;
              }

              if (!fs.existsSync(pagesPath)) {
                res.statusCode = 404;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: "config/pages.json not found",
                  }),
                );
                return;
              }

              const raw = fs.readFileSync(pagesPath, "utf-8");
              const pages: any[] = JSON.parse(raw);
              const pageEntry = pages.find(
                (p) => p.id.toLowerCase() === pageId.toLowerCase(),
              );

              const targetMode =
                requestedMode && pageEntry?.variants?.[requestedMode]
                  ? requestedMode
                  : primaryModeOf(pageEntry);
              const targetPage = pageEntry?.variants
                ? pageEntry.variants[targetMode]
                : pageEntry;

              if (!targetPage) {
                res.statusCode = 404;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: `Page "${pageId}" not found in config/pages.json`,
                  }),
                );
                return;
              }

              // Create backup
              const backupDir = path.resolve(monitorRepoDir, ".backup");
              if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
              }
              const timestamp = new Date().toISOString().replace(/:/g, "-");
              const backupPath = path.join(
                backupDir,
                `pages-${timestamp}.json`,
              );
              fs.writeFileSync(backupPath, raw, "utf-8");

              const selSet = new Set(selectors);
              const updatedElements: any[] = [];
              const targetTimeoutMs: number | undefined =
                typeof body.timeoutMs === "number" && body.timeoutMs > 0
                  ? body.timeoutMs
                  : undefined;

              for (const el of targetPage.elements || []) {
                const sel = (el.selector || "").trim();
                if (selSet.has(sel)) {
                  if (targetOptionalState !== undefined) {
                    el.optional = targetOptionalState;
                  } else if (targetTimeoutMs === undefined) {
                    el.optional = !el.optional;
                  }

                  if (targetTimeoutMs !== undefined) {
                    el.timeoutMs = targetTimeoutMs;
                  }

                  updatedElements.push({
                    name: el.name,
                    selector: el.selector,
                    optional: el.optional,
                    timeoutMs: el.timeoutMs,
                  });
                }
              }

              fs.writeFileSync(
                pagesPath,
                JSON.stringify(pages, null, 2),
                "utf-8",
              );

              // Refresh aggregated report so counts stay in sync
              try {
                const aggregateScript = path.resolve(
                  monitorRepoDir,
                  "scripts/aggregate.ts",
                );
                if (fs.existsSync(aggregateScript)) {
                  spawnSync("npx", ["tsx", aggregateScript], {
                    cwd: monitorRepoDir,
                    shell: true,
                    encoding: "utf-8",
                  });
                }
              } catch {
                // Non-fatal
              }

              res.end(
                JSON.stringify({
                  success: true,
                  pageId,
                  mode: targetMode,
                  updatedCount: updatedElements.length,
                  updatedElements,
                  backupPath,
                }),
              );
            } catch (err: any) {
              res.statusCode = 500;
              res.end(
                JSON.stringify({
                  success: false,
                  error: err?.message || String(err),
                }),
              );
            }
          });
          return;
        }

        // GET /api/test-runner/status
        if (req.method === "GET" && pathname === "/api/test-runner/status") {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(currentRun));
          return;
        }

        // GET /api/test-runner/cdp-check - Poll if Chrome is running on port 9222
        if (req.method === "GET" && pathname === "/api/test-runner/cdp-check") {
          res.setHeader("Content-Type", "application/json");
          try {
            const http = await import("http");
            const checkReq = http.request(
              {
                host: "127.0.0.1",
                port: 9222,
                path: "/json/version",
                timeout: 800,
              },
              (checkRes) => {
                let data = "";
                checkRes.on("data", (c) => (data += c));
                checkRes.on("end", () => {
                  try {
                    const parsed = JSON.parse(data);
                    res.end(
                      JSON.stringify({ ready: true, browser: parsed.Browser }),
                    );
                  } catch {
                    res.end(JSON.stringify({ ready: true }));
                  }
                });
              },
            );
            checkReq.on("error", () => {
              res.end(JSON.stringify({ ready: false }));
            });
            checkReq.on("timeout", () => {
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
        if (
          req.method === "POST" &&
          pathname === "/api/test-runner/launch-chrome"
        ) {
          res.setHeader("Content-Type", "application/json");
          try {
            const isWin = process.platform === "win32";
            if (isWin) {
              const tempDir = process.env.TEMP || "C:\\temp";
              const profileDir = path.join(tempDir, "chrome-auth-profile");
              spawn(
                "cmd.exe",
                [
                  "/c",
                  "start",
                  "chrome.exe",
                  "--remote-debugging-port=9222",
                  `--user-data-dir=${profileDir}`,
                  "https://vestmind.in",
                ],
                {
                  detached: true,
                  stdio: "ignore",
                  shell: true,
                  windowsHide: false,
                },
              );
              res.end(JSON.stringify({ success: true }));
            } else if (process.platform === "darwin") {
              spawn(
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                [
                  "--remote-debugging-port=9222",
                  "--user-data-dir=/tmp/chrome-auth-profile",
                  "https://vestmind.in",
                ],
                {
                  detached: true,
                  stdio: "ignore",
                },
              );
              res.end(JSON.stringify({ success: true }));
            } else {
              spawn(
                "google-chrome",
                [
                  "--remote-debugging-port=9222",
                  "--user-data-dir=/tmp/chrome-auth-profile",
                  "https://vestmind.in",
                ],
                {
                  detached: true,
                  stdio: "ignore",
                },
              );
              res.end(JSON.stringify({ success: true }));
            }
          } catch (err: any) {
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                success: false,
                error: err?.message || String(err),
              }),
            );
          }
          return;
        }

        // POST /api/test-runner/open-folder - Open target results/reports directory in native file explorer
        if (
          req.method === "POST" &&
          pathname === "/api/test-runner/open-folder"
        ) {
          res.setHeader("Content-Type", "application/json");
          try {
            const body = await readJsonBody(req);
            const targetFolder =
              body?.folder === "results" ? "results" : "reports";
            const fullPath = path.resolve(monitorRepoDir, targetFolder);
            if (fs.existsSync(fullPath)) {
              const isWin = process.platform === "win32";
              if (isWin) {
                spawn("explorer.exe", [fullPath], {
                  detached: true,
                  stdio: "ignore",
                });
              } else if (process.platform === "darwin") {
                spawn("open", [fullPath], { detached: true, stdio: "ignore" });
              } else {
                spawn("xdg-open", [fullPath], {
                  detached: true,
                  stdio: "ignore",
                });
              }
              res.end(JSON.stringify({ success: true, path: fullPath }));
            } else {
              res.statusCode = 404;
              res.end(
                JSON.stringify({
                  success: false,
                  error: "Directory does not exist yet",
                }),
              );
            }
          } catch (err: any) {
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                success: false,
                error: err?.message || String(err),
              }),
            );
          }
          return;
        }

        // GET /api/test-runner/results-count - Counts existing results files
        if (
          req.method === "GET" &&
          pathname === "/api/test-runner/results-count"
        ) {
          res.setHeader("Content-Type", "application/json");
          try {
            let count = 0;
            const resultsDir = path.resolve(monitorRepoDir, "results");
            function countFiles(dir: string) {
              if (!fs.existsSync(dir)) return;
              for (const entry of fs.readdirSync(dir, {
                withFileTypes: true,
              })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) countFiles(full);
                else if (entry.name.endsWith(".json")) count++;
              }
            }
            countFiles(resultsDir);
            res.end(JSON.stringify({ count }));
          } catch {
            res.end(JSON.stringify({ count: 0 }));
          }
          return;
        }

        // GET /api/test-runner/report-file?path=... - Serves a report or result file safely for in-browser viewing
        if (
          req.method === "GET" &&
          pathname === "/api/test-runner/report-file"
        ) {
          const reqPathParam = url.searchParams.get("path") || "";
          if (!reqPathParam) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                success: false,
                error: "Missing path query parameter",
              }),
            );
            return;
          }

          // Normalize either absolute path under monitorRepoDir or relative path
          const cleaned = reqPathParam.replace(/^file:\/\//i, "");
          const resolved = path.isAbsolute(cleaned)
            ? path.resolve(cleaned)
            : path.resolve(monitorRepoDir, cleaned);

          const reportsRoot = path.resolve(monitorRepoDir, "reports");
          const resultsRoot = path.resolve(monitorRepoDir, "results");
          const testResultsRoot = path.resolve(monitorRepoDir, "test-results");
          const roots = [reportsRoot, resultsRoot, testResultsRoot];
          const lexicalRoot = roots.find(
            (root) => resolved === root || resolved.startsWith(root + path.sep),
          );

          if (!lexicalRoot) {
            res.statusCode = 403;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                success: false,
                error:
                  "Access restricted to reports/, results/, and test-results/",
              }),
            );
            return;
          }

          let realResolved: string;
          if (!fs.existsSync(resolved)) {
            res.statusCode = 404;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                success: false,
                error: `Report file not found: ${reqPathParam}`,
              }),
            );
            return;
          }
          try {
            realResolved = fs.realpathSync(resolved);
            const realRoot = fs.realpathSync(lexicalRoot);
            if (
              realResolved !== realRoot &&
              !realResolved.startsWith(realRoot + path.sep)
            )
              throw new Error("outside root");
          } catch {
            res.statusCode = 403;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                success: false,
                error: "Report path is outside the authorized artifact root",
              }),
            );
            return;
          }

          const stat = fs.lstatSync(resolved);
          if (!stat.isFile()) {
            res.statusCode = 404;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                success: false,
                error: `Report file not found: ${reqPathParam}`,
              }),
            );
            return;
          }

          const ext = path.extname(realResolved).toLowerCase();
          const mimeMap: Record<string, string> = {
            ".json": "application/json; charset=utf-8",
            ".md": "text/plain; charset=utf-8",
            ".txt": "text/plain; charset=utf-8",
            ".log": "text/plain; charset=utf-8",
            ".html": "text/html; charset=utf-8",
            ".png": "image/png",
          };
          res.setHeader(
            "Content-Type",
            mimeMap[ext] || "application/octet-stream",
          );
          fs.createReadStream(realResolved).pipe(res);
          return;
        }

        // POST /api/test-runner/stop-discover - Gracefully stops interactive watch so captured DOM elements are saved
        if (
          req.method === "POST" &&
          pathname === "/api/test-runner/stop-discover"
        ) {
          res.setHeader("Content-Type", "application/json");
          if (!currentRun.isRunning || !activeDiscoverStopFile) {
            res.end(
              JSON.stringify({
                status: "idle",
                message:
                  "No interactive DOM discovery watch session is currently running.",
                currentRun,
              }),
            );
            return;
          }

          try {
            fs.mkdirSync(path.dirname(activeDiscoverStopFile), {
              recursive: true,
            });
            fs.writeFileSync(
              activeDiscoverStopFile,
              `stop:${Date.now()}\n`,
              "utf-8",
            );
            currentRun.logs.push(
              "[Runner] Stop & Save requested — finishing DOM watch and writing reports...",
            );
            res.end(
              JSON.stringify({
                status: "stopping",
                currentRun,
              }),
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err?.message || String(err) }));
          }
          return;
        }

        // POST /api/test-runner/abort
        if (req.method === "POST" && pathname === "/api/test-runner/abort") {
          if (!currentRun.isRunning) {
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                status: "idle",
                message: "No test run is currently active.",
                currentRun,
              }),
            );
            return;
          }

          killActiveProcessTree();
          currentRun.logs.push(
            "[Runner] ⛔ Execution aborted by user (process tree terminated).",
          );
          currentRun.isRunning = false;
          currentRun.aborted = true;
          currentRun.finishedAt = new Date().toISOString();
          currentRun.exitCode = 130;

          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              status: "aborted",
              currentRun,
            }),
          );
          return;
        }

        // POST /api/test-runner/run
        if (req.method === "POST" && pathname === "/api/test-runner/run") {
          if (currentRun.isRunning) {
            res.statusCode = 409;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                error: "A test run or suite task is already in progress.",
                currentRun,
              }),
            );
            return;
          }

          let bodyText = "";
          req.on("data", (chunk) => {
            bodyText += chunk;
          });

          req.on("end", () => {
            let requestData: TestRunRequest = { type: "all" };
            try {
              if (bodyText) {
                requestData = JSON.parse(bodyText);
              }
            } catch {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({ error: "Invalid JSON request payload" }),
              );
              return;
            }

            if (!fs.existsSync(monitorRepoDir)) {
              res.statusCode = 500;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  error: `Monitor repository not found at ${monitorRepoDir}`,
                }),
              );
              return;
            }

            const {
              type,
              pageId,
              browser,
              mode,
              runs,
              watchMinutes,
              warmCache,
              headed,
            } = requestData;

            const allowedTypes = new Set<TestRunRequest["type"]>([
              "all",
              "full-monitor",
              "page",
              "vitals",
              "accessibility",
              "elements",
              "probe",
              "discover",
              "discover-fast",
              "discover-watch",
              "report",
              "emit-dashboard",
              "emit-sample",
              "clean-results",
              "clean",
              "auth-build",
              "auth-save",
            ]);
            const allowedKeys = new Set([
              "type",
              "pageId",
              "browser",
              "mode",
              "runs",
              "watchMinutes",
              "warmCache",
              "headed",
            ]);
            const unknownKeys = Object.keys(
              requestData as unknown as Record<string, unknown>,
            ).filter((key) => !allowedKeys.has(key));
            if (
              !allowedTypes.has(type) ||
              unknownKeys.length ||
              (mode !== undefined &&
                mode !== "public" &&
                mode !== "auth" &&
                mode !== "both") ||
              (browser !== undefined &&
                browser !== "all" &&
                ![
                  "chromium",
                  "chromium-unthrottled",
                  "firefox",
                  "webkit",
                  "public",
                  "auth",
                ].includes(browser)) ||
              (runs !== undefined &&
                (!Number.isInteger(runs) || runs < 1 || runs > 10))
            ) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  error: "Invalid runner scope or unsupported request fields.",
                }),
              );
              return;
            }
            let effectiveMode = mode;
            if (pageId && pageId !== "all") {
              let configuredPages: Array<{
                id?: string;
                variants?: Record<string, { url?: string }>;
              }> = [];
              try {
                configuredPages = JSON.parse(
                  fs.readFileSync(pagesPath, "utf8"),
                );
              } catch {
                configuredPages = [];
              }
              const page = configuredPages.find(
                (candidate) => candidate.id === pageId,
              );
              if (!page) {
                res.statusCode = 400;
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ error: `Unknown page: ${pageId}` }));
                return;
              }
              if (
                effectiveMode &&
                effectiveMode !== "both" &&
                !page.variants?.[effectiveMode]
              ) {
                // If page only has one variant, auto-fallback to that variant instead of hard 400
                const availableVariantKeys = Object.keys(page.variants || {});
                if (availableVariantKeys.length > 0) {
                  effectiveMode = (
                    page.variants?.auth ? "auth" : availableVariantKeys[0]
                  ) as any;
                } else {
                  res.statusCode = 400;
                  res.setHeader("Content-Type", "application/json");
                  res.end(
                    JSON.stringify({
                      error: `Page ${pageId} does not support mode ${effectiveMode}`,
                    }),
                  );
                  return;
                }
              }
              if (
                (type === "discover" ||
                  type === "discover-fast" ||
                  type === "discover-watch") &&
                !process.env.ALLOW_PRODUCTION_TESTS
              ) {
                const selectedUrl =
                  page.variants?.[
                    effectiveMode === "both"
                      ? page.variants?.public
                        ? "public"
                        : "auth"
                      : effectiveMode ||
                        (page.variants?.public ? "public" : "auth")
                  ]?.url || "";
                if (
                  /^https:\/\/(www\.)?vestmind\.in(?:\/|$)/i.test(selectedUrl)
                ) {
                  // If requested explicitly via runner UI, allow it by setting env
                  process.env.ALLOW_PRODUCTION_TESTS = "true";
                }
              }
            }

            const clampedWatchMinutes =
              typeof watchMinutes === "number" && Number.isFinite(watchMinutes)
                ? Math.max(1, Math.min(10, Math.round(watchMinutes)))
                : 2;

            const isWindows = process.platform === "win32";
            const npmCmd = isWindows ? "npm.cmd" : "npm";

            // Build environment variables per Section 3 of Frontend Integration Spec
            // Also merge in monitorRepoDir/.env so ALLOW_PRODUCTION_TESTS, auth tokens, etc. are passed
            let perfFileEnv: Record<string, string> = {};
            try {
              const perfEnvPath = path.resolve(monitorRepoDir, ".env");
              if (fs.existsSync(perfEnvPath)) {
                perfFileEnv = dotenv.parse(
                  fs.readFileSync(perfEnvPath, "utf-8"),
                );
              }
            } catch {}

            const env: Record<string, string> = {
              ...perfFileEnv,
              ...(process.env as Record<string, string>),
              FORCE_COLOR: "0",
            };

            // Standalone dashboard performance runs still need a batch identity
            // so persistence and aggregation cannot accept anonymous samples.
            if (type === "vitals" && !env.PULSE_BATCH_ID) {
              const stamp = new Date()
                .toISOString()
                .replace(/[-:.TZ]/g, "")
                .slice(0, 14);
              env.PULSE_BATCH_ID = `batch-dashboard-${stamp}-${crypto.randomBytes(4).toString("hex")}`;
            }

            if (
              effectiveMode &&
              effectiveMode !== "both" &&
              type !== "full-monitor"
            ) {
              env.MODE = effectiveMode;
            }

            const scopedPage = pageId && pageId !== "all" ? pageId : undefined;
            if (
              scopedPage &&
              type !== "all" &&
              type !== "probe" &&
              type !== "emit-dashboard" &&
              type !== "emit-sample" &&
              type !== "clean-results" &&
              type !== "clean" &&
              type !== "auth-build" &&
              type !== "auth-save" &&
              type !== "report"
            ) {
              env.PAGE = scopedPage;
            } else if (!scopedPage) {
              delete env.PAGE;
            }

            if (typeof runs === "number" && runs >= 1 && runs <= 10) {
              env.RUNS = String(runs);
            }

            if (warmCache !== undefined) {
              env.WARM_CACHE = warmCache ? "1" : "0";
            }

            if (headed) {
              env.HEADED = "1";
            }

            // Build extra Playwright CLI args (--project=<browser>, --headed)
            const pwExtraArgs: string[] = [];
            if (browser && browser !== "all") {
              pwExtraArgs.push(`--project=${browser}`);
            }
            if (headed) {
              pwExtraArgs.push("--headed");
            }

            const makeNpmScriptStep = (
              label: string,
              scriptName: string,
              scriptArgs: string[] = [],
              stepEnv?: Record<string, string | undefined>,
            ): CommandStep => {
              const scopedScript = scriptArgs.some((arg) =>
                arg.startsWith("--project="),
              )
                ? (
                    {
                      "test:perf": "test:perf:scoped",
                      "test:elements": "test:elements:scoped",
                      "test:a11y": "test:a11y:scoped",
                      probe: "probe:scoped",
                    } as Record<string, string>
                  )[scriptName] || scriptName
                : scriptName;
              const args = ["run", scopedScript];
              if (scriptArgs.length > 0) {
                args.push("--", ...scriptArgs);
              }
              return { label, cmd: npmCmd, args, env: stepEnv };
            };

            const steps: CommandStep[] = [];
            const runToken = ++activeRunToken;
            const runnerTimeoutMs = Number(
              process.env.PULSE_RUNNER_TIMEOUT_MS || 0,
            );
            let shouldSyncDashboard = true;
            let commandSummary = "";

            const envPrefixParts: string[] = [];
            if (env.PAGE) envPrefixParts.push(`PAGE=${env.PAGE}`);
            if (
              env.RUNS &&
              (type === "vitals" || type === "page" || type === "all")
            ) {
              envPrefixParts.push(`RUNS=${env.RUNS}`);
            }
            if (
              env.WARM_CACHE === "1" &&
              (type === "vitals" || type === "page" || type === "all")
            ) {
              envPrefixParts.push("WARM_CACHE=1");
            }
            const envPrefix =
              envPrefixParts.length > 0 ? `${envPrefixParts.join(" ")} ` : "";
            const pwFlagsDisplay =
              pwExtraArgs.length > 0 ? ` -- ${pwExtraArgs.join(" ")}` : "";

            const runModes: Array<"public" | "auth" | undefined> =
              effectiveMode === "both" ? ["public", "auth"] : [effectiveMode];

            switch (type) {
              case "full-monitor":
                commandSummary = `${envPrefix}npm run full:monitor`;
                steps.push(
                  makeNpmScriptStep("Full Monitoring Run", "full:monitor"),
                );
                break;

              case "all":
                if (effectiveMode === "both") {
                  commandSummary = `MODE=public ${envPrefix}npm run all && MODE=auth ${envPrefix}npm run all && npm run emit-dashboard`;
                  for (const m of ["public", "auth"] as const) {
                    const stepEnv = { MODE: m };
                    const mTag = m === "public" ? " [Public]" : " [Auth]";
                    steps.push(
                      makeNpmScriptStep(`Probe Capabilities${mTag}`, "probe", pwExtraArgs, stepEnv),
                    );
                    steps.push(
                      makeNpmScriptStep(`Element Baseline${mTag}`, "test:elements", pwExtraArgs, stepEnv),
                    );
                    steps.push(
                      makeNpmScriptStep(`Performance Benchmark${mTag}`, "test:perf", pwExtraArgs, stepEnv),
                    );
                    steps.push(
                      makeNpmScriptStep(`Accessibility Audit${mTag}`, "test:a11y", pwExtraArgs, stepEnv),
                    );
                  }
                } else {
                  commandSummary = `${envPrefix}npm run all && npm run emit-dashboard`;
                  steps.push(
                    makeNpmScriptStep("Probe Capabilities", "probe", pwExtraArgs),
                  );
                  steps.push(
                    makeNpmScriptStep(
                      "Element Baseline",
                      "test:elements",
                      pwExtraArgs,
                    ),
                  );
                  steps.push(
                    makeNpmScriptStep(
                      "Performance Benchmark",
                      "test:perf",
                      pwExtraArgs,
                    ),
                  );
                  steps.push(
                    makeNpmScriptStep(
                      "Accessibility Audit",
                      "test:a11y",
                      pwExtraArgs,
                    ),
                  );
                }
                steps.push(
                  makeNpmScriptStep("Render Summary Report", "report"),
                );
                steps.push(
                  makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                );
                break;

              case "page":
                if (browser === "chromium-unthrottled") {
                  if (effectiveMode === "both") {
                    commandSummary = `MODE=public ${envPrefix}npm run test:perf${pwFlagsDisplay} && MODE=auth ${envPrefix}npm run test:perf${pwFlagsDisplay} && npm run emit-dashboard`;
                    steps.push(
                      makeNpmScriptStep(
                        "Performance Benchmark [Public]",
                        "test:perf",
                        pwExtraArgs,
                        { MODE: "public" },
                      ),
                    );
                    steps.push(
                      makeNpmScriptStep(
                        "Performance Benchmark [Auth]",
                        "test:perf",
                        pwExtraArgs,
                        { MODE: "auth" },
                      ),
                    );
                  } else {
                    commandSummary = `${envPrefix}npm run test:perf${pwFlagsDisplay} && npm run emit-dashboard`;
                    steps.push(
                      makeNpmScriptStep(
                        "Performance Benchmark",
                        "test:perf",
                        pwExtraArgs,
                      ),
                    );
                  }
                  steps.push(
                    makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                  );
                } else {
                  if (effectiveMode === "both") {
                    commandSummary = `MODE=public ${envPrefix}... && MODE=auth ${envPrefix}... && npm run emit-dashboard`;
                    for (const m of ["public", "auth"] as const) {
                      const stepEnv = { MODE: m };
                      const mTag = m === "public" ? " [Public]" : " [Auth]";
                      steps.push(
                        makeNpmScriptStep(
                          `Element Baseline${mTag}`,
                          "test:elements",
                          pwExtraArgs,
                          stepEnv,
                        ),
                      );
                      steps.push(
                        makeNpmScriptStep(
                          `Performance Benchmark${mTag}`,
                          "test:perf",
                          pwExtraArgs,
                          stepEnv,
                        ),
                      );
                      steps.push(
                        makeNpmScriptStep(
                          `Accessibility Audit${mTag}`,
                          "test:a11y",
                          pwExtraArgs,
                          stepEnv,
                        ),
                      );
                    }
                  } else {
                    commandSummary = `${envPrefix}npm run test:elements${pwFlagsDisplay} && npm run test:perf${pwFlagsDisplay} && npm run test:a11y${pwFlagsDisplay} && npm run emit-dashboard`;
                    steps.push(
                      makeNpmScriptStep(
                        "Element Baseline",
                        "test:elements",
                        pwExtraArgs,
                      ),
                    );
                    steps.push(
                      makeNpmScriptStep(
                        "Performance Benchmark",
                        "test:perf",
                        pwExtraArgs,
                      ),
                    );
                    steps.push(
                      makeNpmScriptStep(
                        "Accessibility Audit",
                        "test:a11y",
                        pwExtraArgs,
                      ),
                    );
                  }
                  steps.push(
                    makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                  );
                }
                break;

              case "vitals":
                if (effectiveMode === "both") {
                  commandSummary = `MODE=public ${envPrefix}npm run test:perf${pwFlagsDisplay} && MODE=auth ${envPrefix}npm run test:perf${pwFlagsDisplay} && npm run emit-dashboard`;
                  steps.push(
                    makeNpmScriptStep(
                      "Performance Benchmark [Public]",
                      "test:perf",
                      pwExtraArgs,
                      { MODE: "public" },
                    ),
                  );
                  steps.push(
                    makeNpmScriptStep(
                      "Performance Benchmark [Auth]",
                      "test:perf",
                      pwExtraArgs,
                      { MODE: "auth" },
                    ),
                  );
                } else {
                  commandSummary = `${envPrefix}npm run test:perf${pwFlagsDisplay} && npm run emit-dashboard`;
                  steps.push(
                    makeNpmScriptStep(
                      "Performance Benchmark",
                      "test:perf",
                      pwExtraArgs,
                    ),
                  );
                }
                steps.push(
                  makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                );
                break;

              case "accessibility":
                if (effectiveMode === "both") {
                  commandSummary = `MODE=public ${envPrefix}npm run test:a11y${pwFlagsDisplay} && MODE=auth ${envPrefix}npm run test:a11y${pwFlagsDisplay} && npm run emit-dashboard`;
                  steps.push(
                    makeNpmScriptStep(
                      "Accessibility Audit [Public]",
                      "test:a11y",
                      pwExtraArgs,
                      { MODE: "public" },
                    ),
                  );
                  steps.push(
                    makeNpmScriptStep(
                      "Accessibility Audit [Auth]",
                      "test:a11y",
                      pwExtraArgs,
                      { MODE: "auth" },
                    ),
                  );
                } else {
                  commandSummary = `${envPrefix}npm run test:a11y${pwFlagsDisplay} && npm run emit-dashboard`;
                  steps.push(
                    makeNpmScriptStep(
                      "Accessibility Audit",
                      "test:a11y",
                      pwExtraArgs,
                    ),
                  );
                }
                steps.push(
                  makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                );
                break;

              case "elements":
                if (effectiveMode === "both") {
                  commandSummary = `MODE=public ${envPrefix}npm run test:elements${pwFlagsDisplay} && MODE=auth ${envPrefix}npm run test:elements${pwFlagsDisplay} && npm run emit-dashboard`;
                  steps.push(
                    makeNpmScriptStep(
                      "Element Baseline [Public]",
                      "test:elements",
                      pwExtraArgs,
                      { MODE: "public" },
                    ),
                  );
                  steps.push(
                    makeNpmScriptStep(
                      "Element Baseline [Auth]",
                      "test:elements",
                      pwExtraArgs,
                      { MODE: "auth" },
                    ),
                  );
                } else {
                  commandSummary = `${envPrefix}npm run test:elements${pwFlagsDisplay} && npm run emit-dashboard`;
                  steps.push(
                    makeNpmScriptStep(
                      "Element Baseline",
                      "test:elements",
                      pwExtraArgs,
                    ),
                  );
                }
                steps.push(
                  makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                );
                break;

              case "probe":
                commandSummary = `npm run probe${pwFlagsDisplay} && npm run emit-dashboard`;
                steps.push(
                  makeNpmScriptStep(
                    "Probe Browser Capabilities",
                    "probe",
                    pwExtraArgs,
                  ),
                );
                steps.push(
                  makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                );
                break;

              case "discover": {
                const targetPage = scopedPage || "vest-call";
                const discArgs = ["--page", targetPage, "--explore"];
                if (effectiveMode && effectiveMode !== "both")
                  discArgs.push("--mode", effectiveMode);
                if (headed) discArgs.push("--headed");
                discArgs.push("--allow-prod");
                const stopFilePath = path.resolve(
                  monitorRepoDir,
                  ".auth",
                  ".discover-stop",
                );
                try {
                  fs.mkdirSync(path.dirname(stopFilePath), { recursive: true });
                  if (fs.existsSync(stopFilePath)) fs.unlinkSync(stopFilePath);
                } catch {}
                activeDiscoverStopFile = stopFilePath;
                env.DISCOVER_STOP_FILE = stopFilePath;
                commandSummary = `npm run discover -- ${discArgs.join(" ")}`;
                steps.push(
                  makeNpmScriptStep(
                    "Discover Dynamic DOM (15s Observer)",
                    "discover",
                    discArgs,
                  ),
                );
                shouldSyncDashboard = false;
                break;
              }

              case "discover-watch": {
                const targetPage = scopedPage || "vest-call";
                const discArgs = [
                  "--page",
                  targetPage,
                  "--interactive",
                  "--watch-mins",
                  String(clampedWatchMinutes),
                  "--headed",
                ];
                if (effectiveMode && effectiveMode !== "both")
                  discArgs.push("--mode", effectiveMode);
                discArgs.push("--allow-prod");
                const stopFilePath = path.resolve(
                  monitorRepoDir,
                  ".auth",
                  ".discover-stop",
                );
                try {
                  fs.mkdirSync(path.dirname(stopFilePath), { recursive: true });
                  if (fs.existsSync(stopFilePath)) fs.unlinkSync(stopFilePath);
                } catch {}
                activeDiscoverStopFile = stopFilePath;
                env.DISCOVER_STOP_FILE = stopFilePath;
                commandSummary = `npm run discover -- ${discArgs.join(" ")}`;
                steps.push(
                  makeNpmScriptStep(
                    `Interactive DOM Watch (max ${clampedWatchMinutes}m @ 0.5s)`,
                    "discover",
                    discArgs,
                  ),
                );
                shouldSyncDashboard = false;
                break;
              }

              case "discover-fast": {
                const targetPage = scopedPage || "vest-call";
                const discArgs = ["--page", targetPage, "--no-monitor"];
                if (effectiveMode && effectiveMode !== "both")
                  discArgs.push("--mode", effectiveMode);
                if (headed) discArgs.push("--headed");
                discArgs.push("--allow-prod");
                commandSummary = `npm run discover -- ${discArgs.join(" ")}`;
                steps.push(
                  makeNpmScriptStep(
                    "Discover Dynamic DOM (Fast Static)",
                    "discover",
                    discArgs,
                  ),
                );
                shouldSyncDashboard = false;
                break;
              }

              case "report":
                commandSummary = "npm run report && npm run emit-dashboard";
                steps.push(
                  makeNpmScriptStep(
                    "Generate Markdown & HTML Report",
                    "report",
                  ),
                );
                steps.push(
                  makeNpmScriptStep("Emit Dashboard JSON", "emit-dashboard"),
                );
                break;

              case "emit-dashboard":
                commandSummary = "npm run emit-dashboard";
                steps.push(
                  makeNpmScriptStep("Refresh Dashboard Data", "emit-dashboard"),
                );
                break;

              case "emit-sample":
                commandSummary = "npm run emit-dashboard:sample";
                steps.push(
                  makeNpmScriptStep(
                    "Load Mock Sample Data",
                    "emit-dashboard:sample",
                  ),
                );
                break;

              case "clean-results":
                commandSummary =
                  "npm run clean:results && npm run emit-dashboard:sample";
                steps.push(
                  makeNpmScriptStep("Clear History & Results", "clean:results"),
                );
                steps.push(
                  makeNpmScriptStep(
                    "Initialize Sample Dashboard Data",
                    "emit-dashboard:sample",
                  ),
                );
                break;

              case "clean":
                commandSummary = "npm run clean";
                steps.push(
                  makeNpmScriptStep("Clean Build & Test Artifacts", "clean"),
                );
                shouldSyncDashboard = false;
                break;

              case "auth-build":
                commandSummary = "npm run auth:build";
                steps.push(
                  makeNpmScriptStep(
                    "Build Auth State from .env VEST_TOKEN",
                    "auth:build",
                  ),
                );
                shouldSyncDashboard = false;
                break;

              case "auth-save":
                commandSummary = "npm run auth:save";
                steps.push(
                  makeNpmScriptStep(
                    "Save Auth State via CDP (Port 9222)",
                    "auth:save",
                  ),
                );
                shouldSyncDashboard = false;
                break;

              default:
                commandSummary = "npm run emit-dashboard";
                steps.push(
                  makeNpmScriptStep("Refresh Dashboard Data", "emit-dashboard"),
                );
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
              watchMinutes:
                type === "discover-watch" ? clampedWatchMinutes : undefined,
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
              currentStep: 0,
              totalSteps: steps.length,
              currentLabel: steps[0]?.label,
              progressPercent: 0,
            };

            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                status: "started",
                currentRun,
              }),
            );

            // Execute steps sequentially
            const runStepIndex = (idx: number, overallExitCode: number) => {
              if (isAborted || runToken !== activeRunToken) {
                return;
              }

              if (idx >= steps.length) {
                currentRun.progressPercent = 100;
                currentRun.currentStep = steps.length;
                currentRun.totalSteps = steps.length;
                currentRun.currentLabel = "Complete";
                activeProc = null;
                if (
                  activeDiscoverStopFile &&
                  fs.existsSync(activeDiscoverStopFile)
                ) {
                  try {
                    fs.unlinkSync(activeDiscoverStopFile);
                  } catch {}
                }
                activeDiscoverStopFile = null;
                if (shouldSyncDashboard && !isAborted) {
                  try {
                    if (fs.existsSync(sourceDashboardDir)) {
                      fs.rmSync(dashboardDataDir, {
                        recursive: true,
                        force: true,
                      });
                      fs.mkdirSync(dashboardDataDir, { recursive: true });
                      fs.cpSync(sourceDashboardDir, dashboardDataDir, {
                        recursive: true,
                      });
                      currentRun.logs.push(
                        "[Runner] Synced reports/dashboard/*.json -> public/data/ successfully.",
                      );

                      // Also sync to Supabase if SUPABASE_SERVICE_ROLE_KEY is configured in .env
                      const { hasSupabaseServiceKey } =
                        getDashboardAuthConfig();
                      if (hasSupabaseServiceKey) {
                        const uploadScript = path.resolve(
                          pluginDir,
                          "scripts/uploadToSupabase.ts",
                        );
                        const uploadRes = spawnSync(
                          "npx",
                          ["tsx", uploadScript],
                          {
                            cwd: pluginDir,
                            shell: true,
                            encoding: "utf-8",
                          },
                        );
                        if (uploadRes.status === 0) {
                          currentRun.logs.push(
                            "[Runner] Synced latest batch to Supabase (monitor_snapshots) successfully.",
                          );
                        } else {
                          currentRun.logs.push(
                            `[Runner WARN] Supabase upload exited with ${uploadRes.status}: ${(
                              uploadRes.stderr ||
                              uploadRes.stdout ||
                              ""
                            ).trim()}`,
                          );
                        }
                      }
                    } else {
                      currentRun.logs.push(
                        `[Runner WARN] ${sourceDashboardDir} not found to sync.`,
                      );
                    }
                  } catch (copyErr) {
                    currentRun.logs.push(
                      `[Runner ERR] Failed to copy reports to public/data: ${String(copyErr)}`,
                    );
                  }
                }

                const hasActualFailure = currentRun.logs.some((line) => {
                  const cleaned = line
                    .replace(/\[\d+\/\d+\]/g, "")
                    .replace(/run\s*#?\d+\s*of\s*\d+/gi, "");
                  return (
                    /\b([1-9]\d*)\s+failed\b/i.test(cleaned) ||
                    /\[Runner Step ERR\]/i.test(line) ||
                    /\[Runner ERR\]/i.test(line) ||
                    /Step\s+"[^"]+"\s+exited\s+with\s+code\s+[1-9]/i.test(line)
                  );
                });
                const noTests = currentRun.logs.some((line) =>
                  /\bno\s+tests?\s+found\b|^0\s+passed\b/i.test(line),
                );
                currentRun.isRunning = false;
                currentRun.finishedAt = new Date().toISOString();
                currentRun.exitCode = hasActualFailure
                  ? overallExitCode || 1
                  : noTests
                    ? 1
                    : overallExitCode;
                currentRun.logs.push(
                  `[Runner] Completed all steps (exit code: ${currentRun.exitCode}).${noTests ? " No tests were discovered." : ""}`,
                );
                return;
              }

              const step = steps[idx];
              currentRun.currentStep = idx + 1;
              currentRun.totalSteps = steps.length;
              currentRun.currentLabel = step.label;
              currentRun.progressPercent = Math.round(
                (idx / steps.length) * 100,
              );
              currentRun.logs.push(
                `$ ${step.cmd} ${step.args.join(" ")}  # [${idx + 1}/${steps.length}] ${step.label}`,
              );

              const stepEnv = step.env ? { ...env, ...step.env } : env;
              const proc = spawn(step.cmd, step.args, {
                cwd: monitorRepoDir,
                env: stepEnv,
                shell: true,
                windowsHide: false,
              });
              activeProc = proc;
              const timeout =
                runnerTimeoutMs > 0
                  ? setTimeout(() => {
                      if (runToken !== activeRunToken || !currentRun.isRunning)
                        return;
                      currentRun.logs.push(
                        `[Runner] Step "${step.label}" exceeded the configured timeout.`,
                      );
                      killActiveProcessTree();
                      currentRun.isRunning = false;
                      currentRun.aborted = true;
                      currentRun.finishedAt = new Date().toISOString();
                      currentRun.exitCode = 124;
                    }, runnerTimeoutMs)
                  : undefined;

              proc.stdout.on("data", (chunk) => {
                if (isAborted || runToken !== activeRunToken) return;
                const text = chunk.toString();
                text
                  .split("\n")
                  .map((line: string) => line.trim())
                  .filter(Boolean)
                  .forEach((line: string) => {
                    appendRunnerLog(line);
                  });
              });

              proc.stderr.on("data", (chunk) => {
                if (isAborted || runToken !== activeRunToken) return;
                const text = chunk.toString();
                text
                  .split("\n")
                  .map((line: string) => line.trim())
                  .filter(Boolean)
                  .forEach((line: string) => {
                    appendRunnerLog(`[STDERR] ${line}`);
                  });
              });

              proc.on("close", (code) => {
                if (timeout) clearTimeout(timeout);
                if (isAborted || runToken !== activeRunToken) {
                  activeProc = null;
                  return;
                }
                const exitCode = code ?? 0;
                currentRun.progressPercent = Math.round(
                  ((idx + 1) / steps.length) * 100,
                );
                currentRun.logs.push(
                  `[Runner] Step "${step.label}" exited with code ${exitCode}.`,
                );
                const nextOverall =
                  overallExitCode === 0 && exitCode === 0 ? 0 : 1;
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

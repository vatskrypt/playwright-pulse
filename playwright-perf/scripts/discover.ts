/**
 * @file scripts/discover.ts
 * CLI runner for DOM discovery.
 * Usage:
 *   npm run discover -- --page <id> [--headed] [--allow-prod]
 *   npm run discover -- --url <url> [--headed] [--allow-prod]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { getPageById, checkAuthStatePreflight } from '../src/config.ts';
import { isMode } from '../src/modes.ts';
import type { Mode } from '../src/types.ts';
import { verifyPageMode } from '../src/authVerify.ts';
import {
  assertProductionGuard,
  discoverPageElements,
  generateDiscoveryMarkdownReport,
  type DiscoveryReport,
} from '../src/discover/discovery.ts';

interface CliArgs {
  pageId?: string;
  url?: string;
  mode?: Mode;
  headed: boolean;
  headlessExplicit: boolean;
  allowProd: boolean;
  settleMs: number;
  maxDepth: number;
  readinessSelector?: string;
  secondPass: boolean;
  monitoringTimeoutMs: number;
  enableMutationObserver: boolean;
  interactiveWatch: boolean;
  watchMinutes?: number;
  stopFile?: string;
  explore?: boolean;
}

function clampWatchMinutes(raw: number): number {
  if (!Number.isFinite(raw)) return 2;
  return Math.max(1, Math.min(10, Math.round(raw)));
}

function parseCliArgs(args: string[]): CliArgs {
  const result: CliArgs = {
    headed: false,
    headlessExplicit: false,
    allowProd: false,
    settleMs: 1500,
    maxDepth: 3,
    secondPass: false,
    monitoringTimeoutMs: 15000,
    enableMutationObserver: true,
    interactiveWatch: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--explore') {
      result.explore = true;
    } else if (arg === '--page' && i + 1 < args.length) {
      result.pageId = args[++i];
    } else if (arg.startsWith('--page=')) {
      result.pageId = arg.split('=')[1];
    } else if (arg === '--mode' && i + 1 < args.length) {
      const m = args[++i];
      if (isMode(m)) result.mode = m;
    } else if (arg.startsWith('--mode=')) {
      const m = arg.split('=')[1];
      if (isMode(m)) result.mode = m;
    } else if (arg === '--url' && i + 1 < args.length) {
      result.url = args[++i];
    } else if (arg.startsWith('--url=')) {
      result.url = arg.split('=')[1];
    } else if (arg === '--headed') {
      result.headed = true;
    } else if (arg === '--headless') {
      result.headed = false;
      result.headlessExplicit = true;
    } else if (arg === '--allow-prod' || arg === '--allowProd') {
      result.allowProd = true;
    } else if (arg === '--settle' && i + 1 < args.length) {
      result.settleMs = parseInt(args[++i], 10) || 1500;
    } else if (arg.startsWith('--settle=')) {
      result.settleMs = parseInt(arg.split('=')[1], 10) || 1500;
    } else if (arg === '--depth' && i + 1 < args.length) {
      result.maxDepth = parseInt(args[++i], 10) || 3;
    } else if (arg.startsWith('--depth=')) {
      result.maxDepth = parseInt(arg.split('=')[1], 10) || 3;
    } else if (arg === '--ready' && i + 1 < args.length) {
      result.readinessSelector = args[++i];
    } else if (arg.startsWith('--ready=')) {
      result.readinessSelector = arg.split('=')[1];
    } else if (arg === '--second-pass') {
      result.secondPass = true;
    } else if (arg === '--interactive') {
      result.interactiveWatch = true;
      if (result.monitoringTimeoutMs === 15000 && result.watchMinutes === undefined) {
        result.watchMinutes = 2;
        result.monitoringTimeoutMs = 120000;
      }
    } else if ((arg === '--watch-mins' || arg === '--watch-min') && i + 1 < args.length) {
      const mins = clampWatchMinutes(parseInt(args[++i], 10));
      result.watchMinutes = mins;
      result.monitoringTimeoutMs = mins * 60000;
      result.interactiveWatch = true;
    } else if (arg.startsWith('--watch-mins=') || arg.startsWith('--watch-min=')) {
      const mins = clampWatchMinutes(parseInt(arg.split('=')[1], 10));
      result.watchMinutes = mins;
      result.monitoringTimeoutMs = mins * 60000;
      result.interactiveWatch = true;
    } else if (arg === '--stop-file' && i + 1 < args.length) {
      result.stopFile = args[++i];
    } else if (arg.startsWith('--stop-file=')) {
      result.stopFile = arg.split('=')[1];
    } else if ((arg === '--monitor-ms' || arg === '--watch') && i + 1 < args.length) {
      result.monitoringTimeoutMs = parseInt(args[++i], 10) || 15000;
    } else if (arg.startsWith('--monitor-ms=') || arg.startsWith('--watch=')) {
      result.monitoringTimeoutMs = parseInt(arg.split('=')[1], 10) || 15000;
    } else if (arg === '--no-monitor') {
      result.enableMutationObserver = false;
      result.monitoringTimeoutMs = 0;
      result.interactiveWatch = false;
    } else if (!arg.startsWith('-') && !result.pageId && !result.url) {
      if (/^https?:\/\//i.test(arg)) {
        result.url = arg;
      } else {
        result.pageId = arg;
      }
    }
  }

  if (result.interactiveWatch && !result.headlessExplicit) {
    result.headed = true;
  }

  return result;
}

export async function runDiscoveryCli(rawArgs: string[] = process.argv.slice(2)): Promise<DiscoveryReport> {
  const options = parseCliArgs(rawArgs);

  if (!options.pageId && !options.url) {
    console.error('Usage: npm run discover -- --page <pageId> [--headed] [--allow-prod]');
    console.error('   or: npm run discover -- --url <url> [--headed] [--allow-prod]');
    process.exit(1);
  }

  let targetUrl = options.url || '';
  let pageId = options.pageId || 'custom-page';
  let storageStatePath: string | undefined = undefined;
  let resolvedMode: Mode = options.mode || 'public';
  let requiresAuth = false;

  if (options.pageId) {
    const pageConfig = getPageById(options.pageId, undefined, options.mode);
    targetUrl = pageConfig.url;
    pageId = pageConfig.id;
    resolvedMode = pageConfig.mode || 'public';
    requiresAuth = pageConfig.requiresAuth;

    if (requiresAuth) {
      const preflight = checkAuthStatePreflight(pageConfig, 'discovery');
      if (preflight.shouldSkip) {
        console.error(`\n[Auth Error] ${preflight.skipReason}`);
        console.error('Cannot proceed with discovery on protected page without valid auth state.');
        process.exit(1);
      }
      storageStatePath = preflight.resolvedPath;
    }
  }

  // 1. Production guard check
  assertProductionGuard(targetUrl, options.allowProd);

  const stopFile = options.stopFile || process.env.DISCOVER_STOP_FILE;
  if (stopFile && fs.existsSync(stopFile)) {
    try {
      fs.unlinkSync(stopFile);
    } catch {}
  }

  console.log(`[DOM Discovery] Discovering interactive elements on: ${targetUrl}`);
  console.log(
    `[DOM Discovery] Page ID: ${pageId} | Mode: ${resolvedMode} | Headed: ${options.headed} | Auth: ${
      requiresAuth ? 'yes' : 'no'
    }${options.interactiveWatch ? ` | Interactive Watch: max ${(options.monitoringTimeoutMs / 60000).toFixed(0)}m @ 0.5s` : ''}`
  );

  let stopRequested = false;
  const handleSignal = (sig: string) => {
    if (stopRequested) {
      console.warn(`\n[DOM Discovery] Force exiting on second ${sig}.`);
      process.exit(130);
    }
    stopRequested = true;
    console.log(`\n[DOM Discovery] ${sig} received — finishing scan and saving captured elements...`);
  };
  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));

  const browser = await chromium.launch({
    headless: !options.headed,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    ...(storageStatePath ? { storageState: storageStatePath } : {}),
  });

  const page = await context.newPage();
  page.on('close', () => {
    if (!stopRequested) {
      stopRequested = true;
      console.log('\n[DOM Discovery] Browser tab closed — saving captured elements...');
    }
  });
  browser.on('disconnected', () => {
    stopRequested = true;
  });

  try {
    const response = await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });
    const finalUrl = page.url();

    // 2. Post-load mode verification
    const verification = await verifyPageMode(page, context, resolvedMode);
    if (!verification.verified) {
      if (verification.status === 'auth_expired') {
        console.error(`\n[Auth Failure] Target "${pageId}" in auth mode failed verification: ${verification.reason || 'Auth expired'}`);
        console.error('Session appears invalid or expired. Rebuild auth via: npm run auth:build');
        process.exit(1);
      } else if (verification.status === 'public_authenticated_leak') {
        console.error(`\n[Public Mode Leak] ${verification.reason}`);
        process.exit(1);
      }
    }

    console.log(`[DOM Discovery] Loaded ${finalUrl} (HTTP ${response?.status() ?? 'unknown'}, Mode: ${resolvedMode} verified)`);
    if (options.interactiveWatch) {
      // Proactively inject the interactive recorder HUD dock on the loaded page as well as on load
      const { RECORDER_HUD_SCRIPT } = await import('../src/discover/recorderHud.ts');
      try {
        await page.addInitScript({ content: RECORDER_HUD_SCRIPT });
        await page.evaluate(RECORDER_HUD_SCRIPT).catch(() => {});
      } catch (hudErr) {
        console.warn(`[DOM Watch] Warning injecting HUD dock:`, hudErr);
      }

      const maxMins = Math.max(1, Math.round(options.monitoringTimeoutMs / 60000));
      console.log(
        `[DOM Watch] Polling every 0.5s for up to ${maxMins}m. In-browser dock active. Interact freely — assert expectations in dock or click "Done" anytime.`
      );
    }

    // 3. Run recursive DOM, iframe & temporal element discovery
    const report = await discoverPageElements(page, {
      pageId,
      mode: resolvedMode,
      exploration: options.explore ? {} : undefined,
      settleMs: options.settleMs,
      allowProd: options.allowProd,
      maxIframeDepth: options.maxDepth,
      readinessSelector: options.readinessSelector,
      secondPass: options.secondPass,
      monitoringTimeoutMs: options.monitoringTimeoutMs,
      enableMutationObserver: options.enableMutationObserver,
      interactiveWatch: options.interactiveWatch,
      pollIntervalMs: 500,
      shouldStop: () =>
        stopRequested || Boolean(stopFile && fs.existsSync(stopFile)),
      onWatchProgress: options.interactiveWatch
        ? ({ elapsedMs, newElementsCount, totalUniqueElements }) => {
            console.log(
              `[DOM Watch @ ${(elapsedMs / 1000).toFixed(1)}s] +${newElementsCount} new element(s) detected (total unique: ${totalUniqueElements})`
            );
          }
        : undefined,
    });

    report.mode = resolvedMode;
    report.authVerified = verification.verified;

    // 4. Save JSON and Markdown reports to reports/dom-discovery/
    const outputDir = path.resolve(process.cwd(), 'reports', 'dom-discovery');
    fs.mkdirSync(outputDir, { recursive: true });

    const safeFileId = pageId.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const modeSuffix = `.${resolvedMode}`;
    const jsonPath = path.join(outputDir, `${safeFileId}${modeSuffix}.json`);
    const mdPath = path.join(outputDir, `${safeFileId}${modeSuffix}.md`);
    // Also save legacy non-suffixed for backwards compatibility if needed
    const legacyJsonPath = path.join(outputDir, `${safeFileId}.json`);

    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf-8');
    fs.writeFileSync(legacyJsonPath, JSON.stringify(report, null, 2), 'utf-8');

    const markdownContent = generateDiscoveryMarkdownReport(report);
    fs.writeFileSync(mdPath, markdownContent, 'utf-8');

    // 5. If interactive watch captured user actions, automatically stage them into config/pages.json
    if (options.interactiveWatch && Array.isArray(report.recordedInteractions) && report.recordedInteractions.length > 0) {
      try {
        const pagesConfigPath = path.resolve(process.cwd(), 'config', 'pages.json');
        if (fs.existsSync(pagesConfigPath)) {
          const rawPages = fs.readFileSync(pagesConfigPath, 'utf-8');
          const pages = JSON.parse(rawPages);
          const pageEntry = pages.find((p: any) => p.id === pageId);
          if (pageEntry) {
            if (!pageEntry.variants) pageEntry.variants = {};
            if (!pageEntry.variants[resolvedMode]) {
              pageEntry.variants[resolvedMode] = {
                url: pageEntry.url || targetUrl,
                elements: [],
                interactions: [],
              };
            }
            const variantObj = pageEntry.variants[resolvedMode];
            if (!Array.isArray(variantObj.interactions)) {
              variantObj.interactions = [];
            }

            let addedCount = 0;
            for (const rec of report.recordedInteractions) {
              // Only stage standard executable Playwright user actions (skip checks/assertions containers)
              if (!rec.action || rec.action === 'initial-check') continue;
              const alreadyExists = variantObj.interactions.some(
                (existing: any) =>
                  existing.selector === rec.selector &&
                  existing.action === rec.action &&
                  (existing.frame || 'main') === (rec.frame || 'main')
              );
              if (!alreadyExists) {
                variantObj.interactions.push({
                  name: rec.name,
                  action: rec.action,
                  selector: rec.selector,
                  ...(rec.value ? { value: rec.value } : {}),
                  ...(rec.frame ? { frame: rec.frame } : {}),
                  ...(rec.expectedState ? { expectedState: rec.expectedState } : {}),
                  waitMs: 300,
                });
                addedCount++;
              }
            }

            if (addedCount > 0) {
              fs.writeFileSync(pagesConfigPath, JSON.stringify(pages, null, 2) + '\n', 'utf-8');
              console.log(
                `\n[DOM Watch] Staged ${addedCount} recorded user interaction(s) into config/pages.json under "${pageId}" [${resolvedMode}] waiting for approval.`
              );
            }
          }
        }
      } catch (err: any) {
        console.warn(`[DOM Watch] Note: Could not automatically stage recorded interactions: ${err.message}`);
      }
    }

    console.log(`\n[DOM Discovery] Discovery Summary for "${pageId}":`);
    console.log(`  - Total Elements: ${report.totalElements} (Main: ${report.mainDocumentElements}, Iframes: ${report.iframeElements})`);
    console.log(`  - Dynamic Elements: ${report.summary.totalDynamicElements} | Modals/Dialogs: ${report.summary.totalModals}`);
    console.log(`  - Mutation Events: ${report.mutationEvents.length} | Visibility Transitions: ${report.visibilityTransitions.length}`);
    console.log(`  - Scanned Frames: ${report.frames.length}`);
    console.log(`  - Forms: ${report.summary.totalForms} | File Inputs: ${report.summary.totalFileInputs}`);
    console.log(`  - Selectors: ${report.summary.uniqueSelectorsCount} unique, ${report.summary.ambiguousSelectorsCount} ambiguous`);
    console.log(`  - Monitoring Duration: ${(report.summary.monitoringDurationMs / 1000).toFixed(1)}s`);
    console.log(`  - JSON Report: ${jsonPath}`);
    console.log(`  - Markdown Report: ${mdPath}`);

    return report;
  } finally {
    if (stopFile && fs.existsSync(stopFile)) {
      try {
        fs.unlinkSync(stopFile);
      } catch {}
    }
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

// Run when executed directly via tsx scripts/discover.ts
const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  runDiscoveryCli().catch((err: any) => {
    console.error(`\n[DOM Discovery Error] ${err.message}`);
    process.exit(1);
  });
}

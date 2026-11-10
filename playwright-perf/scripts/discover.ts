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
import {
  assertProductionGuard,
  discoverPageElements,
  generateDiscoveryMarkdownReport,
  type DiscoveryReport,
} from '../src/discover/discovery.ts';

interface CliArgs {
  pageId?: string;
  url?: string;
  headed: boolean;
  allowProd: boolean;
  settleMs: number;
  maxDepth: number;
  readinessSelector?: string;
  secondPass: boolean;
  monitoringTimeoutMs: number;
  enableMutationObserver: boolean;
}

function parseCliArgs(args: string[]): CliArgs {
  const result: CliArgs = {
    headed: false,
    allowProd: false,
    settleMs: 1500,
    maxDepth: 3,
    secondPass: false,
    monitoringTimeoutMs: 15000,
    enableMutationObserver: true,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--page' && i + 1 < args.length) {
      result.pageId = args[++i];
    } else if (arg.startsWith('--page=')) {
      result.pageId = arg.split('=')[1];
    } else if (arg === '--url' && i + 1 < args.length) {
      result.url = args[++i];
    } else if (arg.startsWith('--url=')) {
      result.url = arg.split('=')[1];
    } else if (arg === '--headed') {
      result.headed = true;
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
    } else if ((arg === '--monitor-ms' || arg === '--watch') && i + 1 < args.length) {
      result.monitoringTimeoutMs = parseInt(args[++i], 10) || 15000;
    } else if (arg.startsWith('--monitor-ms=') || arg.startsWith('--watch=')) {
      result.monitoringTimeoutMs = parseInt(arg.split('=')[1], 10) || 15000;
    } else if (arg === '--no-monitor') {
      result.enableMutationObserver = false;
      result.monitoringTimeoutMs = 0;
    } else if (!arg.startsWith('-') && !result.pageId && !result.url) {
      if (/^https?:\/\//i.test(arg)) {
        result.url = arg;
      } else {
        result.pageId = arg;
      }
    }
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
  let requiresAuth = false;

  if (options.pageId) {
    const pageConfig = getPageById(options.pageId);
    targetUrl = pageConfig.url;
    pageId = pageConfig.id;
    requiresAuth = pageConfig.requiresAuth;

    if (pageConfig.requiresAuth) {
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

  console.log(`[DOM Discovery] Discovering interactive elements on: ${targetUrl}`);
  console.log(`[DOM Discovery] Page ID: ${pageId} | Headed: ${options.headed} | Auth: ${requiresAuth ? 'yes' : 'no'}`);

  const browser = await chromium.launch({
    headless: !options.headed,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    ...(storageStatePath ? { storageState: storageStatePath } : {}),
  });

  const page = await context.newPage();

  try {
    const response = await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });
    const finalUrl = page.url();

    // 2. Detect auth / login redirects
    if (requiresAuth) {
      const parsedInitial = new URL(targetUrl);
      const parsedFinal = new URL(finalUrl);

      const redirectedToLogin =
        parsedFinal.pathname.includes('/login') ||
        parsedFinal.pathname.includes('/signin') ||
        (parsedInitial.pathname !== parsedFinal.pathname &&
          !parsedFinal.pathname.startsWith(parsedInitial.pathname));

      if (redirectedToLogin) {
        console.error(`\n[Auth Failure] Target requires authentication but was redirected to "${finalUrl}".`);
        console.error('Session in storageState appears invalid or expired. Rebuild auth via: npm run auth:build');
        process.exit(1);
      }
    }

    console.log(`[DOM Discovery] Loaded ${finalUrl} (HTTP ${response?.status() ?? 'unknown'})`);

    // 3. Run recursive DOM, iframe & temporal element discovery
    const report = await discoverPageElements(page, {
      pageId,
      settleMs: options.settleMs,
      allowProd: options.allowProd,
      maxIframeDepth: options.maxDepth,
      readinessSelector: options.readinessSelector,
      secondPass: options.secondPass,
      monitoringTimeoutMs: options.monitoringTimeoutMs,
      enableMutationObserver: options.enableMutationObserver,
    });

    // 4. Save JSON and Markdown reports to reports/dom-discovery/
    const outputDir = path.resolve(process.cwd(), 'reports', 'dom-discovery');
    fs.mkdirSync(outputDir, { recursive: true });

    const safeFileId = pageId.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const jsonPath = path.join(outputDir, `${safeFileId}.json`);
    const mdPath = path.join(outputDir, `${safeFileId}.md`);

    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf-8');

    const markdownContent = generateDiscoveryMarkdownReport(report);
    fs.writeFileSync(mdPath, markdownContent, 'utf-8');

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
    await context.close();
    await browser.close();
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

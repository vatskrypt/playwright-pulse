/**
 * @file scripts/runVariantDiscovery.ts
 * CLI runner for Stage 1: Variant-aware Interaction Discovery.
 *
 * Usage:
 *   npx tsx scripts/runVariantDiscovery.ts --page vest-call --variant public
 *   npx tsx scripts/runVariantDiscovery.ts --page vest-monitor --variant authenticated
 *   npx tsx scripts/runVariantDiscovery.ts --all
 */

import path from 'node:path';
import fs from 'node:fs';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { SIX_PAGES_VARIANT_CONFIG, getVariantConfig, type PageVariantType } from '../src/variantInteractionConfig.ts';
import { resolveActualPageState } from '../src/variantStateResolver.ts';
import { discoverVariantInteractions } from '../src/variantInteractionScanner.ts';
import { saveDiscoveredCandidates } from '../src/variantInteractionStorage.ts';
import { assertProductionExecutionAllowed } from '../src/productionGuard.ts';

interface CliOptions {
  pageId?: string;
  variant?: PageVariantType;
  all: boolean;
  headed: boolean;
  allowProd: boolean;
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {
    all: false,
    headed: false,
    allowProd: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--page' && i + 1 < args.length) options.pageId = args[++i];
    else if (a === '--variant' && i + 1 < args.length) options.variant = args[++i] as PageVariantType;
    else if (a === '--all') options.all = true;
    else if (a === '--headed') options.headed = true;
    else if (a === '--allow-prod') options.allowProd = true;
  }
  return options;
}

export async function runDiscoveryForTarget(
  browser: any,
  pageId: string,
  variant: PageVariantType,
  allowProd = false
) {
  const config = getVariantConfig(pageId, variant);
  if (!config) {
    console.warn(`[variantDiscovery] No ${variant} configuration found for ${pageId}`);
    return null;
  }

  assertProductionExecutionAllowed(config.url);

  console.log(`\n======================================================`);
  console.log(`[variantDiscovery] Starting: ${pageId} (${variant})`);
  console.log(`Target URL: ${config.url}`);

  let context: BrowserContext;
  if (variant === 'authenticated') {
    const authPath = config.storageStatePath ? path.resolve(config.storageStatePath) : null;
    if (!authPath || !fs.existsSync(authPath)) {
      console.error(`[variantDiscovery] BLOCKED: Auth storage state not found at: ${authPath}`);
      return { blocked: true, reason: 'missing_auth_storage_state' };
    }
    context = await browser.newContext({ storageState: authPath, viewport: { width: 1280, height: 720 } });
  } else {
    // Public variant: Anonymous context with zero credentials
    context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  }

  const page: Page = await context.newPage();

  try {
    console.log(`[variantDiscovery] Navigating to ${config.url}...`);
    await page.goto(config.url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(1000);

    // 1. Verify and resolve actual page state
    const resolvedState = await resolveActualPageState(page, context, config.expectedState);
    console.log(`[variantDiscovery] Actual Page State resolved: ${resolvedState.state} (isBlocked: ${resolvedState.isBlocked})`);

    if (resolvedState.isBlocked || (variant === 'authenticated' && resolvedState.state !== 'authenticated')) {
      console.warn(`[variantDiscovery] Page variant is BLOCKED or not in expected authenticated state: ${resolvedState.reason || 'unverified'}`);
      return {
        blocked: true,
        reason: resolvedState.reason || 'auth_verification_failed',
        resolvedState,
      };
    }

    // 2. Discover interactive elements
    console.log(`[variantDiscovery] Scanning interactive elements...`);
    const collection = await discoverVariantInteractions(page, pageId, variant);

    console.log(`[variantDiscovery] Discovered ${collection.totalDiscovered} total candidates:`);
    console.log(`   - Safe: ${collection.safeCount}`);
    console.log(`   - Requires Review: ${collection.requiresReviewCount}`);
    console.log(`   - Prohibited: ${collection.prohibitedCount}`);

    // 3. Save separated results
    const savedPath = saveDiscoveredCandidates(collection);
    console.log(`[variantDiscovery] Saved candidate inventory to: ${savedPath}`);

    return { blocked: false, collection, savedPath };
  } finally {
    await context.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.allowProd) process.env.ALLOW_PROD = '1';

  const browser = await chromium.launch({ headless: !options.headed });

  try {
    if (options.all) {
      for (const p of SIX_PAGES_VARIANT_CONFIG) {
        for (const v of Object.keys(p.variants) as PageVariantType[]) {
          await runDiscoveryForTarget(browser, p.id, v, options.allowProd);
        }
      }
    } else if (options.pageId && options.variant) {
      await runDiscoveryForTarget(browser, options.pageId, options.variant, options.allowProd);
    } else {
      console.log('Please specify --page <id> --variant <public|authenticated> or --all');
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && process.argv[1].includes('runVariantDiscovery')) {
  main().catch((err) => {
    console.error('[runVariantDiscovery] Fatal error:', err);
    process.exit(1);
  });
}

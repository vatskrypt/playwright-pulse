/**
 * @file scripts/record.ts
 * Visual interaction recorder for Google Core Web Vitals (INP).
 *
 * Spawns Playwright Codegen with the target URL, standard 1280x720 viewport,
 * and authenticated storage state pre-loaded (if required).
 * When the browser is closed, converts recorded actions into standard
 * InteractionConfig[] JSON ready to paste or apply to config/pages.json.
 *
 * Usage:
 *   # Record interactions for a page:
 *   npm run record -- --page vest-call
 *
 *   # Record for an authenticated page:
 *   npm run record -- --page vest-monitor
 *
 *   # Record and automatically save to config/pages.json:
 *   npm run record -- --page vest-call --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getPageById, getAllPages } from '../src/config.ts';
import type { InteractionConfig, PageConfig } from '../src/types.ts';

function promptUser(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

interface CliArgs {
  pageId?: string;
  url?: string;
  apply: boolean;
  outputFile?: string;
}

function parseCliArgs(args: string[]): CliArgs {
  const result: CliArgs = {
    apply: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--page' && i + 1 < args.length) {
      result.pageId = args[++i];
    } else if (a.startsWith('--page=')) {
      result.pageId = a.split('=')[1];
    } else if (a === '--url' && i + 1 < args.length) {
      result.url = args[++i];
    } else if (a.startsWith('--url=')) {
      result.url = a.split('=')[1];
    } else if (a === '--apply' || a === '--save') {
      result.apply = true;
    } else if (a === '--output' && i + 1 < args.length) {
      result.outputFile = args[++i];
    } else if (!a.startsWith('-') && !result.pageId) {
      result.pageId = a;
    }
  }

  return result;
}

/**
 * Parses Playwright-generated JavaScript code into InteractionConfig[] objects.
 */
export function parseCodegenScript(scriptContent: string): InteractionConfig[] {
  const lines = scriptContent.split(/\r?\n/);
  const interactions: InteractionConfig[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // Skip empty lines, imports, test wrappers, and initial navigation
    if (
      !line ||
      line.startsWith('import ') ||
      line.startsWith('test(') ||
      line.startsWith('});') ||
      line.startsWith('//') ||
      line.includes('page.goto(')
    ) {
      continue;
    }

    // Pattern 1: Fill / Type
    // Examples:
    // await page.locator('input#si-query').fill('RELIANCE');
    // await page.getByRole('textbox').fill('hello');
    // await page.getByPlaceholder('Search').fill('hello');
    const fillMatch = line.match(/await\s+page\.(.+?)\.fill\((['"`])(.*?)\2\);?/);
    if (fillMatch) {
      const rawTarget = fillMatch[1];
      const value = fillMatch[3];
      const selector = normalizeLocatorToSelector(rawTarget);

      // If the preceding step was just a click on the exact same input, remove the redundant click
      if (
        interactions.length > 0 &&
        interactions[interactions.length - 1].action === 'click' &&
        interactions[interactions.length - 1].selector === selector
      ) {
        interactions.pop();
      }

      interactions.push({
        name: `Type "${value}" into ${selector}`,
        action: 'type',
        selector,
        value,
        waitMs: 300,
      });
      continue;
    }

    // Pattern 2: Click
    // Examples:
    // await page.locator('button#submit').click();
    // await page.getByRole('button', { name: 'Submit' }).click();
    // await page.getByText('Continue').click();
    const clickMatch = line.match(/await\s+page\.(.+?)\.click\(.*?\);?/);
    if (clickMatch) {
      const rawTarget = clickMatch[1];
      const selector = normalizeLocatorToSelector(rawTarget);

      interactions.push({
        name: `Click ${selector}`,
        action: 'click',
        selector,
        waitMs: 300,
      });
      continue;
    }

    // Pattern 3: Hover
    // Example: await page.locator('.tooltip-trigger').hover();
    const hoverMatch = line.match(/await\s+page\.(.+?)\.hover\(.*?\);?/);
    if (hoverMatch) {
      const rawTarget = hoverMatch[1];
      const selector = normalizeLocatorToSelector(rawTarget);

      interactions.push({
        name: `Hover over ${selector}`,
        action: 'hover',
        selector,
        waitMs: 200,
      });
      continue;
    }
  }

  return interactions;
}

/**
 * Normalizes Playwright locator calls into valid selector strings.
 */
function normalizeLocatorToSelector(rawTarget: string): string {
  // Clean backslash escapes like \' or \" from rawTarget
  const unescaped = rawTarget.replace(/\\'/g, "'").replace(/\\"/g, '"');

  // 1. locator('...') or locator("...")
  const locMatch = unescaped.match(/^locator\((['"`])(.*?)\1\)$/);
  if (locMatch) {
    return locMatch[2];
  }

  // 2. getByRole('role', { name: 'Name' })
  // Use [name*="..."] substring match so dynamic suffixes, badges, or trailing spaces don't fail
  const roleMatch = unescaped.match(/^getByRole\((['"`])(.*?)\1(?:,\s*\{\s*name:\s*(['"`])(.*?)\3\s*\})?\)$/);
  if (roleMatch) {
    const role = roleMatch[2];
    const name = roleMatch[4];
    return name ? `role=${role}[name*="${name}"]` : `role=${role}`;
  }

  // 3. getByPlaceholder('...')
  const placeholderMatch = unescaped.match(/^getByPlaceholder\((['"`])(.*?)\1\)$/);
  if (placeholderMatch) {
    return `[placeholder*="${placeholderMatch[2]}"]`;
  }

  // 4. getByText('...')
  // Use :text("...") pseudo-class so it performs resilient substring matching instead of strict exact match
  const textMatch = unescaped.match(/^getByText\((['"`])(.*?)\1\)$/);
  if (textMatch) {
    return `:text("${textMatch[2].replace(/"/g, '\\"')}")`;
  }

  // 5. getByLabel('...')
  const labelMatch = unescaped.match(/^getByLabel\((['"`])(.*?)\1\)$/);
  if (labelMatch) {
    return `[aria-label*="${labelMatch[2]}"]`;
  }

  // 6. getByTestId('...')
  const testIdMatch = unescaped.match(/^getByTestId\((['"`])(.*?)\1\)$/);
  if (testIdMatch) {
    return `[data-testid="${testIdMatch[2]}"]`;
  }

  // Fallback: return as cleaned string
  return unescaped.replace(/^locator\((['"`])(.*?)\1\)$/, '$2');
}

/**
 * Updates config/pages.json with the recorded interactions.
 */
function applyInteractionsToConfig(pageId: string, newInteractions: InteractionConfig[]): string {
  const pagesPath = path.resolve(process.cwd(), 'config/pages.json');
  const raw = fs.readFileSync(pagesPath, 'utf-8');
  const pages: any[] = JSON.parse(raw);

  const pageEntry = pages.find((p) => p.id.toLowerCase() === pageId.toLowerCase());
  // Interactions belong to one variant (the primary mode: public if present, else auth).
  const targetPage = pageEntry?.variants
    ? pageEntry.variants[pageEntry.variants.public ? 'public' : 'auth']
    : pageEntry;
  if (!targetPage) {
    throw new Error(`Page "${pageId}" not found in config/pages.json`);
  }

  // Backup original config
  const backupDir = path.resolve(process.cwd(), '.backup');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `pages-before-interactions-${timestamp}.json`);
  fs.writeFileSync(backupPath, raw, 'utf-8');

  // Update interactions
  targetPage.interactions = newInteractions;
  fs.writeFileSync(pagesPath, JSON.stringify(pages, null, 2), 'utf-8');

  return backupPath;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));

  if (!args.pageId && !args.url) {
    const allPages = getAllPages();
    const pageList = allPages.map((p) => `  • ${p.id.padEnd(15)} (${p.name})`).join('\n');
    console.log('\nUsage: npm run record -- --page <pageId> [--apply]');
    console.log('Available configured pages:');
    console.log(pageList);
    process.exit(1);
  }

  let targetUrl = args.url || '';
  let pageName = 'Custom URL';
  let storageStatePath: string | null = null;
  let pageId = args.pageId;

  if (pageId) {
    try {
      const pageConfig = getPageById(pageId);
      targetUrl = pageConfig.url;
      pageName = pageConfig.name;

      if (pageConfig.requiresAuth) {
        const authFile = pageConfig.storageState
          ? path.resolve(process.cwd(), pageConfig.storageState)
          : path.resolve(process.cwd(), '.auth/vest.json');

        if (fs.existsSync(authFile)) {
          storageStatePath = authFile;
        } else {
          console.warn(`\n[AUTH WARNING] Page "${pageConfig.name}" requires authentication, but "${pageConfig.storageState || '.auth/vest.json'}" does not exist.`);
          console.warn('Consider running "npm run auth:save" or "npm run auth:build" first so you are pre-logged in.\n');
        }
      }
    } catch (err: any) {
      console.error(err.message);
      process.exit(1);
    }
  }

  const tmpCodeFile = path.join(os.tmpdir(), `playwright-record-${Date.now()}.js`);

  console.log('\n============================================================');
  console.log('  Playwright Interaction Recorder for INP (Core Web Vitals)');
  console.log('============================================================');
  console.log(`  Page ID:     ${pageId || 'custom'}`);
  console.log(`  Page Name:   ${pageName}`);
  console.log(`  Target URL:  ${targetUrl}`);
  console.log(`  Auth State:  ${storageStatePath ? `Active (${path.relative(process.cwd(), storageStatePath)})` : 'None (Public)'}`);
  console.log(`  Viewport:    1280 x 720 (Standard Benchmark Size)`);
  console.log('------------------------------------------------------------');
  console.log('  INSTRUCTIONS:');
  console.log('  1. The browser & Playwright Inspector have launched.');
  console.log('  2. Click, type, or switch tabs to record actions.');
  console.log('  3. When finished, simply CLOSE the browser window.');
  console.log('============================================================\n');

  const codegenArgs = [
    'playwright',
    'codegen',
    '--viewport-size=1280,720',
    `--output=${tmpCodeFile}`,
  ];

  if (storageStatePath) {
    codegenArgs.push(`--load-storage=${storageStatePath}`);
  }

  codegenArgs.push(targetUrl);

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawn(npxCmd, codegenArgs, {
    stdio: 'inherit',
    shell: true,
  });

  child.on('close', async (code) => {
    if (!fs.existsSync(tmpCodeFile)) {
      console.log('\n[Notice] No interactions were recorded.\n');
      return;
    }

    const recordedJs = fs.readFileSync(tmpCodeFile, 'utf-8');
    // Clean up temporary codegen file
    try {
      fs.unlinkSync(tmpCodeFile);
    } catch {}

    const interactions = parseCodegenScript(recordedJs);

    if (interactions.length === 0) {
      console.log('\n[Notice] Browser closed without any recorded click or type interactions.\n');
      return;
    }

    console.log(`\n[SUCCESS] Recorded ${interactions.length} interaction step(s)!\n`);
    const jsonFormatted = JSON.stringify(interactions, null, 2);

    console.log('------------------------------------------------------------');
    console.log('"interactions": ' + jsonFormatted);
    console.log('------------------------------------------------------------\n');

    if (args.outputFile) {
      fs.writeFileSync(args.outputFile, jsonFormatted, 'utf-8');
      console.log(`Saved JSON interactions to ${args.outputFile}\n`);
    }

    if (pageId) {
      let shouldApply = args.apply;

      // If --apply was not explicitly provided, ask interactively in the terminal
      if (!shouldApply) {
        const answer = await promptUser(
          `Apply these ${interactions.length} interaction(s) to config/pages.json for [${pageId}]? (y/N): `
        );
        shouldApply = answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes';
      }

      if (shouldApply) {
        try {
          const backupPath = applyInteractionsToConfig(pageId, interactions);
          console.log(`\n[Config Updated] Successfully applied ${interactions.length} interaction(s) to [${pageId}] in config/pages.json!`);
          console.log(`[Backup Saved] Original configuration saved to ${backupPath}`);
          console.log(`\nNext step: Run the benchmark to measure real INP:`);
          console.log(`  PAGE=${pageId} npm run test:perf\n`);
        } catch (err: any) {
          console.error(`\nFailed to apply interactions: ${err?.message || err}`);
        }
      } else {
        console.log(`\nInteractions were NOT applied to config/pages.json.`);
        console.log(`You can copy and paste the JSON block above manually whenever you wish.\n`);
      }
    }
  });
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

/**
 * @file scripts/saveAuth.ts
 *
 * Connects to a running Chrome instance launched by the owner with remote debugging:
 *   google-chrome --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-auth-profile
 *
 * Once the owner logs in manually via Google sign-in + OTP, this script attaches over CDP
 * and exports the storageState (cookies, localStorage, and IndexedDB) to `.auth/vest.json`.
 *
 * NOTE: This script never automates login or touches credentials. It only exports
 * an existing, manually established session.
 */

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const CDP_URL = process.env.CDP_URL || 'http://localhost:9222';
const OUTPUT_PATH = path.resolve(process.cwd(), '.auth/vest.json');

async function main() {
  console.log(`[saveAuth] Attempting to connect to Chrome over CDP at ${CDP_URL}...`);

  try {
    const browser = await chromium.connectOverCDP(CDP_URL);
    const contexts = browser.contexts();

    if (contexts.length === 0) {
      throw new Error('Connected to Chrome, but no active browser context was found.');
    }

    const context = contexts[0];
    const pages = context.pages();
    console.log(`[saveAuth] Connected successfully. Found ${pages.length} open tab(s).`);

    // Ensure .auth directory exists
    const authDir = path.dirname(OUTPUT_PATH);
    if (!fs.existsSync(authDir)) {
      fs.mkdirSync(authDir, { recursive: true });
    }

    // Save storageState (cookies and localStorage)
    await context.storageState({
      path: OUTPUT_PATH,
    });

    console.log(`[saveAuth] Storage state saved successfully to: ${OUTPUT_PATH}`);
    await browser.close();
  } catch (error: any) {
    console.error(`[saveAuth] Failed to connect or export session:`, error?.message || error);
    console.error('\nMake sure Chrome is running with remote debugging enabled:');
    console.error('  google-chrome --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-auth-profile');
    console.error('Then navigate to https://vestmind.in, sign in manually, and re-run:');
    console.error('  npx tsx scripts/saveAuth.ts\n');
    process.exit(1);
  }
}

main();

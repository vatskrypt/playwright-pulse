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
// Target all output locations used across playwright-perf, playwright-pulse, and root
const OUTPUT_PATHS = [
  path.resolve(process.cwd(), '.auth/vest.json'),
  path.resolve(process.cwd(), '../playwright-pulse/.auth/vest.json'),
  path.resolve(process.cwd(), '../.auth/vest.json'),
];
const OUTPUT_PATH = OUTPUT_PATHS[0];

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
    const storageStateData = await context.storageState();

    // Check if origins was empty; if so, extract directly from any open vestmind page
    const vestmindPage = pages.find(p => p.url().includes('vestmind.in')) || pages[0];
    if (vestmindPage) {
      try {
        const localStorageData = await vestmindPage.evaluate(() => {
          const items: { name: string; value: string }[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key) {
              items.push({ name: key, value: localStorage.getItem(key) || '' });
            }
          }
          return items;
        });

        if (localStorageData.length > 0) {
          const originUrl = new URL(vestmindPage.url()).origin;
          let targetOrigin = storageStateData.origins?.find(o => o.origin === originUrl);
          if (!targetOrigin) {
            if (!storageStateData.origins) storageStateData.origins = [];
            targetOrigin = { origin: originUrl, localStorage: [] };
            storageStateData.origins.push(targetOrigin);
          }
          for (const item of localStorageData) {
            const existing = targetOrigin.localStorage.find(x => x.name === item.name);
            if (existing) {
              existing.value = item.value;
            } else {
              targetOrigin.localStorage.push(item);
            }
          }
        }
      } catch (err: any) {
        console.warn('[saveAuth] Could not evaluate localStorage on page:', err?.message || err);
      }
    }

    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(storageStateData, null, 2), 'utf8');

    // Post-process to ensure both vestmindSSOToken and portfolioPulseToken are synced
    try {
      if (fs.existsSync(OUTPUT_PATH)) {
        const rawState = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
        let modified = false;

        for (const originEntry of rawState.origins || []) {
          if (originEntry.origin === 'https://vestmind.in' && Array.isArray(originEntry.localStorage)) {
            const hasPortfolioPulse = originEntry.localStorage.find((x: any) => x.name === 'portfolioPulseToken');
            const hasVestmindSSO = originEntry.localStorage.find((x: any) => x.name === 'vestmindSSOToken');
            const activeToken = hasPortfolioPulse?.value || hasVestmindSSO?.value;

            if (activeToken) {
              if (!hasPortfolioPulse) {
                originEntry.localStorage.push({ name: 'portfolioPulseToken', value: activeToken });
                modified = true;
              }
              if (!hasVestmindSSO) {
                originEntry.localStorage.push({ name: 'vestmindSSOToken', value: activeToken });
                modified = true;
              }
            }

            // Also mirror user objects if available
            const hasPortfolioUser = originEntry.localStorage.find((x: any) => x.name === 'portfolioPulseUser');
            const hasVestmindUser = originEntry.localStorage.find((x: any) => x.name === 'vestmindSSOUser');
            const activeUser = hasPortfolioUser?.value || hasVestmindUser?.value;

            if (activeUser) {
              if (!hasPortfolioUser) {
                originEntry.localStorage.push({ name: 'portfolioPulseUser', value: activeUser });
                modified = true;
              }
              if (!hasVestmindUser) {
                originEntry.localStorage.push({ name: 'vestmindSSOUser', value: activeUser });
                modified = true;
              }
            }
          }
        }

        if (modified) {
          fs.writeFileSync(OUTPUT_PATH, JSON.stringify(rawState, null, 2), 'utf8');
          console.log('[saveAuth] Synchronized vestmindSSOToken and portfolioPulseToken keys.');
        }
      }
    } catch (e: any) {
      console.warn('[saveAuth] Warning syncing token names:', e?.message || e);
    }

    // Sync storageState to all other target locations (playwright-pulse and root)
    for (const outPath of OUTPUT_PATHS.slice(1)) {
      try {
        const dir = path.dirname(outPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(OUTPUT_PATH, outPath);
        console.log(`[saveAuth] Synced to: ${outPath}`);
      } catch (err: any) {
        console.warn(`[saveAuth] Warning syncing to ${outPath}:`, err?.message || err);
      }
    }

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

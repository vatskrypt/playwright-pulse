import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

async function main() {
  const authPath = path.resolve('.auth/vest.json');
  const hasAuth = fs.existsSync(authPath);
  console.log(`[Browser Launcher] Launching headed Chromium... (Auth found: ${hasAuth})`);

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome', // Use installed Chrome if available or default chromium
  }).catch(() => {
    console.log('[Browser Launcher] Fallback to bundled chromium...');
    return chromium.launch({ headless: false });
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    ...(hasAuth ? { storageState: authPath } : {})
  });

  const page = await context.newPage();
  console.log('[Browser Launcher] Navigating to https://vestmind.in/portfolio-monitor ...');
  await page.goto('https://vestmind.in/portfolio-monitor', { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log('[Browser Launcher] Successfully loaded:', page.url());
  console.log('[Browser Launcher] Browser window is active. Close the browser window when finished.');

  await new Promise((resolve) => {
    page.on('close', resolve);
    browser.on('disconnected', resolve);
  });
  console.log('[Browser Launcher] Browser closed.');
}

main().catch((err) => {
  console.error('[Browser Launcher Error]', err);
  process.exit(1);
});

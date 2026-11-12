import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { getPageById, checkAuthStatePreflight } from '../src/config.ts';
import { verifyInteractionElement } from '../src/verifyInteractionElement.ts';
import { assertProductionGuard } from '../src/discover/discovery.ts';

const [pageId, mode, id, selector] = process.argv.slice(2);
async function main() {
  if (!['public', 'auth'].includes(mode)) throw new Error('Invalid mode');
  const config = getPageById(pageId, undefined, mode as 'public' | 'auth');
  assertProductionGuard(config.url);
  const report = JSON.parse(fs.readFileSync(path.resolve('reports/dom-discovery', `${config.id}.${mode}.json`), 'utf8'));
  const element = report.elements.find((el: any) => el.id === id);
  if (!element || !element.candidateSelectors.some((c: any) => c.selector === selector)) throw new Error('Candidate no longer exists; refresh discovery');
  if (!Array.isArray(element.interactionPath)) throw new Error('Rescan with interaction discovery first');
  const auth = config.requiresAuth ? checkAuthStatePreflight(config, 'interaction-preview') : undefined;
  if (auth?.shouldSkip) throw new Error(auth.skipReason);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ storageState: auth?.resolvedPath, serviceWorkers: 'block' });
    const page = await context.newPage();
    await context.route('**/*', route => {
      const req = route.request();
      if (req.isNavigationRequest() && !req.frame().parentFrame() && req.url() !== config.url) return route.abort();
      return route.continue();
    });
    await page.goto(config.url, { waitUntil: 'load', timeout: 15000 });
    const result = await verifyInteractionElement(page, { ...element, selector, name: element.accessibleName || id }, 5000);
    process.stdout.write(JSON.stringify({ success: true, result }));
  } finally { await browser.close(); }
}
main().catch(error => { process.stderr.write(String(error)); process.exitCode = 1; });

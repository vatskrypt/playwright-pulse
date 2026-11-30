import fs from 'node:fs';
import path from 'node:path';
import lighthouse, { generateReport } from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
import { validatePublicUrl } from './security.ts';

export interface LighthouseAuditArtifact { engine: 'lighthouse'; engineVersion: string; auditId: string; runId: string; url: string; capturedAt: string; deviceProfile: 'mobile' | 'desktop'; throttled: boolean; resultPath: string; htmlPath: string; }

export async function runIndependentLighthouse(input: { auditId: string; runId: string; url: string; profile: 'mobile' | 'desktop'; throttled: boolean; outputDir: string }, options: { validateUrl?: typeof validatePublicUrl } = {}): Promise<LighthouseAuditArtifact> {
  const url = await (options.validateUrl ?? validatePublicUrl)(input.url); const directory = path.resolve(input.outputDir); fs.mkdirSync(directory, { recursive: true }); const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless', '--no-sandbox', '--disable-gpu'] });
  try { const result = await lighthouse(url.href, { port: chrome.port, output: ['json', 'html'], onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'], throttlingMethod: input.throttled ? 'simulate' : 'provided' }); if (!result?.lhr) throw new Error('Lighthouse returned no result'); const base = `${input.auditId}-${input.runId}`; const resultPath = path.join(directory, `${base}.lhr.json`); const htmlPath = path.join(directory, `${base}.html`); fs.writeFileSync(resultPath, JSON.stringify(result.lhr, null, 2)); fs.writeFileSync(htmlPath, generateReport(result.lhr, 'html') as string); return { engine: 'lighthouse', engineVersion: result.lhr.lighthouseVersion, auditId: input.auditId, runId: input.runId, url: url.href, capturedAt: new Date().toISOString(), deviceProfile: input.profile, throttled: input.throttled, resultPath, htmlPath }; } finally { if (typeof chrome.kill === 'function') await chrome.kill(); }
}

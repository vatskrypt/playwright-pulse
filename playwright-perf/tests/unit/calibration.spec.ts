import http from 'node:http';
import { test, expect } from '@playwright/test';
import { installResponseIntervention } from '../../src/experimentRunner.ts';
import { compareSavings } from '../../src/savings.ts';
import fs from 'node:fs/promises';

test('calibrates simulated JS reduction against an actual local implementation', async ({ browser }, testInfo) => {
  const large = `window.__ready=true;${'/*payload*/'.repeat(1200)}`;
  const small = 'window.__ready=true;';
  const server = http.createServer((req, res) => {
    const optimized = new URL(req.url ?? '/', 'http://fixture').searchParams.get('optimized') === '1';
    if ((req.url ?? '').startsWith('/app.js')) { res.setHeader('content-type', 'application/javascript'); res.end(optimized ? small : large); return; }
    res.setHeader('content-type', 'text/html'); res.end('<main id="ready">Fixture</main><script src="/app.js"></script>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); const port = typeof address === 'object' && address ? address.port : 0;
  const origin = `http://127.0.0.1:${port}`;
  const measure = async (url: string, simulated: boolean): Promise<number> => {
    const context = await browser.newContext({ viewport: { width: 800, height: 600 } }); const page = await context.newPage();
    if (simulated) await installResponseIntervention(page, `${origin}/app.js`, () => Buffer.from(small));
    await page.goto(url, { waitUntil: 'load' });
    expect(await page.evaluate(() => Boolean((window as unknown as { __ready?: boolean }).__ready))).toBe(true);
    const value = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.duration ?? null); await context.close();
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('navigation timing unavailable'); return value;
  };
  try {
    const baseline: number[] = []; const simulated: number[] = []; const actual: number[] = [];
    for (let i = 0; i < 3; i += 1) { baseline.push(await measure(`${origin}/`, false)); simulated.push(await measure(`${origin}/`, true)); actual.push(await measure(`${origin}/?optimized=1`, false)); }
    const sim = compareSavings({ findingId: 'calibration-js-size', experimentId: 'calibration-js-size', metric: 'navigation', unit: 'ms', baseline, intervention: simulated, evidenceRefs: ['fixture:app.js'], method: 'estimate', minSamples: 3 });
    const real = compareSavings({ findingId: 'calibration-js-size', experimentId: 'calibration-js-size-actual', metric: 'navigation', unit: 'ms', baseline, intervention: actual, evidenceRefs: ['fixture:app.js'], method: 'measured', minSamples: 3 });
    const artifact = { schemaVersion: 1, optimization: 'Reduced JavaScript payload while preserving window.__ready behavior', baseline, simulated, actual, simulatedSavings: sim, actualSavings: real, predictionErrorMs: (sim.difference ?? 0) - (real.difference ?? 0), functionalValidation: true, profile: 'local-chromium-fixture', limitations: ['Local fixture only; no production accuracy claim'] };
    const out = testInfo.outputPath('calibration-js-size.json'); await fs.writeFile(out, JSON.stringify(artifact, null, 2));
    expect(artifact.functionalValidation).toBe(true); expect(artifact.baseline).toHaveLength(3); expect(artifact.actual).toHaveLength(3); expect(await fs.stat(out)).toBeTruthy();
  } finally { await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve())); }
});

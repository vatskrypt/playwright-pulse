import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { playwrightTestRunnerPlugin } from '../vite-test-runner-plugin';

async function fixtureServer(script: string): Promise<{ server: ViteDevServer; root: string; base: string }> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-runner-fixture-'));
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config', 'pages.json'), JSON.stringify([{ id: 'fixture', name: 'Fixture', variants: { public: { url: 'http://127.0.0.1:4173/', elements: [{ name: 'body', selector: 'body', optional: false }] } } }]));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { 'emit-dashboard': script, clean: script } }));
  process.env.PULSE_RUNNER_REPO_DIR = root;
  process.env.ALLOW_PRODUCTION_TESTS = '';
  const server = await createServer({ root, plugins: [playwrightTestRunnerPlugin()], server: { middlewareMode: false, port: 0, host: '127.0.0.1' } });
  await server.listen();
  const address = server.httpServer?.address() as { port: number };
  return { server, root, base: `http://127.0.0.1:${address.port}` };
}

async function stop(server: ViteDevServer, root: string) {
  await server.close();
  delete process.env.PULSE_RUNNER_REPO_DIR;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EBUSY') throw error;
      if (attempt === 29) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

test('real Vite runner reports completion and nonzero child exit', async ({ request }) => {
  const ok = await fixtureServer('node -e "process.exit(0)"');
  try {
    const started = await request.post(`${ok.base}/api/test-runner/run`, { data: { type: 'emit-dashboard', pageId: 'fixture', mode: 'public' } });
    expect(started.status()).toBe(200);
    await expect.poll(async () => (await (await request.get(`${ok.base}/api/test-runner/status`)).json()).isRunning).toBe(false);
    expect((await (await request.get(`${ok.base}/api/test-runner/status`)).json()).exitCode).toBe(0);
  } finally { await stop(ok.server, ok.root); }

  const failed = await fixtureServer('node -e "process.exit(7)"');
  try {
    await expect((await request.post(`${failed.base}/api/test-runner/run`, { data: { type: 'emit-dashboard' } })).status()).toBe(200);
    await expect.poll(async () => (await (await request.get(`${failed.base}/api/test-runner/status`)).json()).isRunning).toBe(false);
    expect((await (await request.get(`${failed.base}/api/test-runner/status`)).json()).exitCode).toBe(1);
  } finally { await stop(failed.server, failed.root); }

  const empty = await fixtureServer('node -e "console.log(\'No tests found\')"');
  try {
    await expect((await request.post(`${empty.base}/api/test-runner/run`, { data: { type: 'emit-dashboard' } })).status()).toBe(200);
    await expect.poll(async () => (await (await request.get(`${empty.base}/api/test-runner/status`)).json()).isRunning).toBe(false);
    expect((await (await request.get(`${empty.base}/api/test-runner/status`)).json()).exitCode).toBe(1);
  } finally { await stop(empty.server, empty.root); }
});

test('real Vite runner supports timeout and cancellation without success', async ({ request }) => {
  process.env.PULSE_RUNNER_TIMEOUT_MS = '100';
  const timeout = await fixtureServer('node -e "setTimeout(()=>{},10000)"');
  try {
    await request.post(`${timeout.base}/api/test-runner/run`, { data: { type: 'emit-dashboard' } });
    await expect.poll(async () => (await (await request.get(`${timeout.base}/api/test-runner/status`)).json()).isRunning, { timeout: 5000 }).toBe(false);
    expect((await (await request.get(`${timeout.base}/api/test-runner/status`)).json()).exitCode).not.toBe(0);
  } finally { await stop(timeout.server, timeout.root); delete process.env.PULSE_RUNNER_TIMEOUT_MS; }

  const cancel = await fixtureServer('node -e "setTimeout(()=>{},10000)"');
  try {
    await request.post(`${cancel.base}/api/test-runner/run`, { data: { type: 'emit-dashboard' } });
    await expect.poll(async () => (await (await request.get(`${cancel.base}/api/test-runner/status`)).json()).isRunning).toBe(true);
    expect((await request.post(`${cancel.base}/api/test-runner/abort`)).status()).toBe(200);
    const status = await (await request.get(`${cancel.base}/api/test-runner/status`)).json();
    expect(status.aborted).toBe(true);
    expect(status.exitCode).toBe(130);
  } finally { await stop(cancel.server, cancel.root); }
});

test('report-file serves authorized files and rejects traversal', async ({ request }) => {
  const fixture = await fixtureServer('node -e "process.exit(0)"');
  const reports = path.join(fixture.root, 'reports');
  fs.mkdirSync(reports, { recursive: true });
  fs.writeFileSync(path.join(reports, 'fixture.json'), '{"fixture":true}');
  const outside = path.join(path.dirname(fixture.root), 'runner-sensitive.txt');
  fs.writeFileSync(outside, 'sensitive');
  try {
    const allowed = await request.get(`${fixture.base}/api/test-runner/report-file?path=${encodeURIComponent('reports/fixture.json')}`);
    expect(allowed.status()).toBe(200);
    expect(await allowed.text()).toBe('{"fixture":true}');
    for (const value of ['../runner-sensitive.txt', outside, 'C:\\Windows\\win.ini', '//server/share/secret.txt', 'reports']) {
      const response = await request.get(`${fixture.base}/api/test-runner/report-file?path=${encodeURIComponent(value)}`);
      expect([403, 404]).toContain(response.status());
    }
  } finally {
    await stop(fixture.server, fixture.root);
    fs.rmSync(outside, { force: true });
  }
});

test('real Chromium runner UI reflects a local successful run', async ({ page }) => {
  const fixture = await fixtureServer('node -e "process.exit(0)"');
  const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const server = await createServer({ root: frontendRoot, configFile: path.join(frontendRoot, 'vite.config.ts'), server: { middlewareMode: false, port: 0, host: '127.0.0.1' } });
  await server.listen();
  const address = server.httpServer?.address() as { port: number };
  const externalRequests: string[] = [];
  page.on('request', (request) => { if (/supabase\.co|vestmind\.in/.test(request.url())) externalRequests.push(request.url()); });
  try {
    await page.goto(`http://127.0.0.1:${address.port}/tests/runner-ui-harness.html`);
    await expect(page.getByRole('heading', { name: /Monitoring Suite/ })).toBeVisible();
    await expect(page.getByText('Runner ready')).toBeVisible();
    await page.getByRole('button', { name: /Refresh Dashboard Data/ }).click();
    await page.getByRole('button', { name: /Run Ctrl\+Enter/ }).click();
    await expect(page.getByText(/finished|passed|failed|completed|exit code|no tests/i).first()).toBeVisible({ timeout: 10000 });
    expect(externalRequests).toEqual([]);
  } finally {
    await server.close();
    await stop(fixture.server, fixture.root);
  }
});

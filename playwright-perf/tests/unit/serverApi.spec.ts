import { test, expect } from '@playwright/test';
import express from 'express';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { createApiRouter } from '../../src/server/api.ts';

async function withServer(fn: (base: string, calls: unknown[][]) => Promise<void>) {
  const app = express(); const calls: unknown[][] = [];
  app.use('/api', createApiRouter(((...args: unknown[]) => { calls.push(args); const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter }; child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); setImmediate(() => child.emit('close', 0)); return child as never; }) as never));
  const server = http.createServer(app); await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  try { await fn(`http://127.0.0.1:${address.port}`, calls); } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('dashboard discovery rejects production before spawning and ignores client authorization fields', async () => {
  await withServer(async (base, calls) => {
    const denied = await fetch(`${base}/api/run-command`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'discover', pageId: 'vest-fire', allowProd: true }) });
    expect(denied.status).toBe(400);
    expect(calls.length).toBe(0);
    const production = await fetch(`${base}/api/run-command`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'discover', pageId: 'vest-fire' }) });
    expect(production.status).toBe(403);
    expect(calls.length).toBe(0);
  });
});

test('dashboard discovery preserves valid scope and does not append allow-prod', async () => {
  const previous = process.env.PAGES_CONFIG_PATH;
  const fixture = { id: 'local-fixture', name: 'Local fixture', variants: { public: { url: 'http://127.0.0.1:4173/', elements: [{ name: 'root', selector: 'body', optional: false }] } } };
  const fs = await import('node:fs'); const path = await import('node:path'); const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'api-pages-')); const file = path.join(dir, 'pages.json'); fs.writeFileSync(file, JSON.stringify([fixture])); process.env.PAGES_CONFIG_PATH = file;
  try {
    await withServer(async (base, calls) => {
      const response = await fetch(`${base}/api/run-command`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'discover', pageId: 'local-fixture', mode: 'public' }) });
      expect(response.status).toBe(200);
      expect(calls.length).toBe(1);
      expect(calls[0][1]).toEqual(['tsx', 'scripts/discover.ts', '--page', 'local-fixture']);
    });
  } finally { if (previous === undefined) delete process.env.PAGES_CONFIG_PATH; else process.env.PAGES_CONFIG_PATH = previous; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('dashboard dispatcher rejects unknown action, page, project, mode and extra flags', async () => {
  await withServer(async (base, calls) => {
    for (const body of [
      { action: 'nope' }, { action: 'discover', pageId: 'missing-page' },
      { action: 'test:perf', pageId: 'vest-fire', project: 'edge' },
      { action: 'discover', pageId: 'vest-fire', mode: 'other' },
      { action: 'discover', pageId: 'vest-fire', extraArgs: ['--allow-prod'] },
    ]) {
      const response = await fetch(`${base}/api/run-command`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect(response.status).toBe(400);
    }
    expect(calls.length).toBe(0);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { assertPublishable, type RunManifest } from '../../playwright-perf/src/batchIntegrity.ts';

const root = path.resolve(import.meta.dirname, '..');

export function syncDashboardData(source: string, destination: string): void {
  source = path.resolve(source); destination = path.resolve(destination);
  if (source === destination || destination.startsWith(`${source}${path.sep}`) || source.startsWith(`${destination}${path.sep}`)) throw new Error('Source and destination directories must not overlap');
  const staged = `${destination}.next`; const previous = `${destination}.previous`;
  const index = JSON.parse(fs.readFileSync(path.join(source, 'index.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'run-manifest.json'), 'utf8')) as RunManifest;
  assertPublishable(manifest, index);
  for (const page of index.pages || []) for (const part of ['pages', 'history']) {
    if (!fs.existsSync(path.join(source, part, `${page.id}.json`))) throw new Error(`Missing ${part}/${page.id}.json`);
  }
  if (fs.existsSync(staged)) fs.rmSync(staged, { recursive: true, force: true });
  fs.cpSync(source, staged, { recursive: true });
  if (fs.existsSync(previous)) fs.rmSync(previous, { recursive: true, force: true });
  if (fs.existsSync(destination)) {
    try {
      fs.renameSync(destination, previous);
    } catch {
      // Windows directory lock fallback (e.g. Vite dev server serving files): copy files into destination
      fs.cpSync(source, destination, { recursive: true });
      if (fs.existsSync(staged)) fs.rmSync(staged, { recursive: true, force: true });
      return;
    }
  }
  try { fs.renameSync(staged, destination); }
  catch (error) { if (fs.existsSync(previous)) fs.renameSync(previous, destination); throw error; }
  if (fs.existsSync(previous)) fs.rmSync(previous, { recursive: true, force: true });
}

if (process.argv[1]?.endsWith('syncData.ts')) try {
  const source = process.env.PULSE_DASHBOARD_SOURCE ? path.resolve(process.env.PULSE_DASHBOARD_SOURCE) : path.resolve(root, '..', 'playwright-perf', 'reports', 'dashboard');
  const destination = process.env.PULSE_DASHBOARD_DESTINATION ? path.resolve(process.env.PULSE_DASHBOARD_DESTINATION) : path.join(root, 'public', 'data');
  syncDashboardData(source, destination);
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'run-manifest.json'), 'utf8')) as RunManifest;
  console.log(`Synced validated batch ${manifest.batchId} to ${destination}`);
} catch (error) {
  console.error(`[sync-data] Rejected: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}

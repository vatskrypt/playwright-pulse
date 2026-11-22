import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { assertPublishable, type RunManifest } from '../src/batchIntegrity.ts';

function value(name: string): string | undefined { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }
const batchId = value('--batch');
if (!batchId) throw new Error('Usage: npm run local:pipeline -- --batch <id> [--dashboard-root <dir>] [--results-root <dir>] [--output <dir>] [--destination <dir>]');
const root = path.resolve(import.meta.dirname, '..');
const resultsRoot = path.resolve(value('--results-root') ?? path.join(root, 'results'));
const dashboardRoot = path.resolve(value('--dashboard-root') ?? path.join(root, 'reports', 'dashboard'));
const prepared = path.resolve(value('--output') ?? path.join(resultsRoot, 'prepared', batchId));
const destination = path.resolve(value('--destination') ?? path.join(root, '..', 'playwright-pulse', 'public', 'data'));
const manifestPath = path.join(resultsRoot, 'batches', batchId, 'run-manifest.json');
if (!fs.existsSync(manifestPath)) throw new Error(`Batch manifest not found for explicit batch ${batchId}: ${manifestPath}`);
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RunManifest;
if (manifest.batchId !== batchId) throw new Error(`Manifest identity mismatch: expected ${batchId}, received ${manifest.batchId}`);
const indexPath = path.join(dashboardRoot, 'index.json');
if (!fs.existsSync(indexPath)) throw new Error(`Dashboard index not found: ${indexPath}`);
const index = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as { batchId?: string };
if (index.batchId !== batchId) throw new Error(`Batch/index mismatch: manifest ${batchId}, index ${index.batchId ?? 'missing'}`);
assertPublishable(manifest, index);

const prepare = spawnSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'scripts/prepareDashboard.ts', '--batch', batchId, '--output', prepared, '--results-root', resultsRoot, '--dashboard-root', dashboardRoot], { cwd: root, stdio: 'inherit' });
if (prepare.status !== 0) throw new Error(`Preparation failed for batch ${batchId}`);
const syncScript = path.resolve(root, '..', 'playwright-pulse', 'scripts', 'syncData.ts');
const sync = spawnSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), syncScript], { cwd: path.resolve(root, '..', 'playwright-pulse'), env: { ...process.env, PULSE_DASHBOARD_SOURCE: prepared, PULSE_DASHBOARD_DESTINATION: destination }, stdio: 'inherit' });
if (sync.status !== 0) throw new Error(`Static synchronization failed for batch ${batchId}; existing dashboard data was preserved`);
console.log(JSON.stringify({ batchId, prepared, destination, diagnostics: 'validated' }));

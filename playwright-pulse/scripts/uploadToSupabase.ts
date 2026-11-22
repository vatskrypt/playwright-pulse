/** Publish a validated monitor batch to Supabase. No network call occurs before bundle validation. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { publishBatch, type PublishTransport } from './publishBatch.ts';
import { assertPublishable, type RunManifest } from '../../playwright-perf/src/batchIntegrity.ts';

const pulseRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(pulseRoot, '.env') });

function resolveSourceDir(explicit?: string): string {
  if (explicit) {
    const dir = path.resolve(explicit);
    validatePreparedSource(dir);
    return dir;
  }
  const perfRoot = path.resolve(pulseRoot, '..', 'playwright-perf');
  const currentBatchFile = path.join(perfRoot, 'results', 'current-batch-id.txt');
  const currentBatch = fs.existsSync(currentBatchFile) ? fs.readFileSync(currentBatchFile, 'utf8').trim() : '';
  const candidates = [
    currentBatch ? path.join(perfRoot, 'results', 'prepared', currentBatch) : '',
    path.join(pulseRoot, 'public', 'data'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.json')) && fs.existsSync(path.join(dir, 'preparation-report.json'))) {
      validatePreparedSource(dir);
      return dir;
    }
  }
  throw new Error('Validated prepared dashboard not found; run full monitoring or pass --source-dir explicitly');
}

export function validatePreparedSource(dir: string): void {
  const reportPath = path.join(dir, 'preparation-report.json');
  if (!fs.existsSync(reportPath)) throw new Error('Explicit dashboard source must contain preparation-report.json');
  let report: { batchId?: string; outcomes?: Array<{ pageId?: string; status?: string; reasons?: string[] }> };
  try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch { throw new Error('Malformed preparation-report.json'); }
  if (!report.batchId || !Array.isArray(report.outcomes) || report.outcomes.some((o) => !o.pageId || !['attached', 'investigation-only', 'metrics-only'].includes(o.status ?? ''))) throw new Error('Preparation report is not successful');
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')) as { batchId?: string; pages?: Array<{ id?: string }> };
  if (index.batchId !== report.batchId) throw new Error('Preparation report/index batch mismatch');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'run-manifest.json'), 'utf8')) as RunManifest;
  assertPublishable(manifest, index);
  const expected = new Set((index.pages ?? []).map((p) => p.id).filter((id): id is string => Boolean(id)));
  const outcomes = new Set(report.outcomes.map((o) => o.pageId));
  if (expected.size !== outcomes.size || [...expected].some((id) => !outcomes.has(id))) throw new Error('Preparation report does not cover every page');
}

export async function uploadPrepared(sourceDir: string, transport: PublishTransport): Promise<{ batchId: string; pages: number }> {
  validatePreparedSource(sourceDir);
  return publishBatch(sourceDir, transport);
}

async function main(): Promise<void> {
  const explicitSource = process.argv.includes('--source-dir') ? process.argv[process.argv.indexOf('--source-dir') + 1] : process.env.PULSE_DASHBOARD_SOURCE;
  const sourceDir = resolveSourceDir(explicitSource);
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
    .replace(/\/+$/, '').replace(/\/(rest|auth|storage)\/v1$/i, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await uploadPrepared(sourceDir, client as unknown as PublishTransport);
  console.log(`[uploadToSupabase] Published validated batch ${result.batchId} (${result.pages} pages)`);
}

if (process.argv[1]?.endsWith('uploadToSupabase.ts')) main().catch(error => {
  console.error('[uploadToSupabase] Error:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

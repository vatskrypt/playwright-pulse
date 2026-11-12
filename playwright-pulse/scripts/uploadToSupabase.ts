/**
 * @file scripts/uploadToSupabase.ts
 * Uploads the emitted Playwright monitor contract (index.json, pages/*.json, history/*.json)
 * to Supabase Postgres (`monitor_snapshots` & `monitor_batches`) and LCP screenshots
 * (`assets/*.png`) to Supabase Storage (`monitor-assets` bucket).
 *
 * Usage (from playwright-pulse/):
 *   npm run upload-supabase
 *
 * Required environment variables:
 *   SUPABASE_URL (or VITE_SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pulseRoot = path.resolve(__dirname, '..');

// Load playwright-pulse/.env if present
dotenv.config({ path: path.resolve(pulseRoot, '.env') });

const MONITOR_ASSETS_BUCKET = 'monitor-assets';

function resolveSourceDir(): string {
  const perfDashboardDir = path.resolve(
    pulseRoot,
    '..',
    'playwright-perf',
    'reports',
    'dashboard'
  );
  if (fs.existsSync(path.join(perfDashboardDir, 'index.json'))) {
    return perfDashboardDir;
  }

  const publicDataDir = path.resolve(pulseRoot, 'public', 'data');
  if (fs.existsSync(path.join(publicDataDir, 'index.json'))) {
    return publicDataDir;
  }

  throw new Error(
    `Dashboard contract not found at "${perfDashboardDir}" or "${publicDataDir}". Run "npm run emit-dashboard" in playwright-perf first.`
  );
}

async function main() {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(rest|auth|storage)\/v1$/i, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      '[uploadToSupabase] Missing SUPABASE_URL (or VITE_SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY.'
    );
    process.exit(1);
  }

  const sourceDir = resolveSourceDir();
  console.log(`[uploadToSupabase] Reading dashboard contract from: ${sourceDir}`);

  const indexRaw = fs.readFileSync(path.join(sourceDir, 'index.json'), 'utf-8');
  const indexPayload = JSON.parse(indexRaw);
  const batchId: string =
    indexPayload.batchId || `batch-${new Date().toISOString()}`;
  const generatedAt: string =
    indexPayload.generatedAt || new Date().toISOString();
  const schemaVersion: number = indexPayload.schemaVersion ?? 1;

  const pagesPayload: Record<string, unknown> = {};
  const historyPayload: Record<string, unknown> = {};

  for (const pageEntry of indexPayload.pages || []) {
    const pageId = pageEntry.id;
    const pagePath = path.join(sourceDir, 'pages', `${pageId}.json`);
    const historyPath = path.join(sourceDir, 'history', `${pageId}.json`);

    if (fs.existsSync(pagePath)) {
      pagesPayload[pageId] = JSON.parse(fs.readFileSync(pagePath, 'utf-8'));
    }
    if (fs.existsSync(historyPath)) {
      historyPayload[pageId] = JSON.parse(fs.readFileSync(historyPath, 'utf-8'));
    }
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  // 1. Upload LCP viewport screenshots and element failure screenshots to Supabase Storage
  const assetDirs = [
    { dir: path.join(sourceDir, 'interaction-artifacts'), prefix: 'interaction-artifacts' },
    { dir: path.join(sourceDir, 'assets'), prefix: 'assets' },
    { dir: path.join(sourceDir, 'element-failures'), prefix: 'element-failures' },
    { dir: path.join(sourceDir, 'lcp-paint'), prefix: 'lcp-paint' },
  ];
  let uploadedAssetsCount = 0;

  for (const { dir: targetDir, prefix } of assetDirs) {
    if (fs.existsSync(targetDir)) {
      const files = fs
        .readdirSync(targetDir)
        .filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f));

      for (const fileName of files) {
        const localFilePath = path.join(targetDir, fileName);
        const storagePath = `${prefix}/${fileName}`;
        const fileBuffer = fs.readFileSync(localFilePath);
        const contentType = fileName.toLowerCase().endsWith('.png')
          ? 'image/png'
          : 'image/jpeg';

        const { error: uploadErr } = await supabase.storage
          .from(MONITOR_ASSETS_BUCKET)
          .upload(storagePath, fileBuffer, {
            contentType,
            upsert: true,
          });

        if (uploadErr) {
          console.warn(
            `[uploadToSupabase] Warning: failed to upload ${storagePath}: ${uploadErr.message}`
          );
        } else {
          uploadedAssetsCount++;
        }
      }
    }
  }

  // 2. Upsert latest snapshot into public.monitor_snapshots
  const { error: snapshotError } = await supabase
    .from('monitor_snapshots')
    .upsert(
      {
        id: 'latest',
        batch_id: batchId,
        schema_version: schemaVersion,
        generated_at: generatedAt,
        index_payload: indexPayload,
        pages_payload: pagesPayload,
        history_payload: historyPayload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

  if (snapshotError) {
    throw new Error(
      `Failed to upsert monitor_snapshots: ${snapshotError.message}`
    );
  }

  // 3. Upsert batch archive into public.monitor_batches
  const { error: batchError } = await supabase.from('monitor_batches').upsert(
    {
      batch_id: batchId,
      schema_version: schemaVersion,
      generated_at: generatedAt,
      index_payload: indexPayload,
      pages_payload: pagesPayload,
      history_payload: historyPayload,
    },
    { onConflict: 'batch_id' }
  );

  if (batchError) {
    console.warn(
      `[uploadToSupabase] Warning: failed to archive batch "${batchId}" in monitor_batches: ${batchError.message}`
    );
  }

  console.log(
    `[uploadToSupabase] Successfully synced batch "${batchId}" (${
      Object.keys(pagesPayload).length
    } pages, ${uploadedAssetsCount} screenshots) to Supabase.`
  );
}

main().catch((err) => {
  console.error('[uploadToSupabase] Error:', err?.message || err);
  process.exit(1);
});

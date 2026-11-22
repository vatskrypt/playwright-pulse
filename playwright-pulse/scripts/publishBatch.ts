import fs from 'node:fs';
import path from 'node:path';
import { assertPublishable, type RunManifest } from '../../playwright-perf/src/batchIntegrity.ts';
import { validateDiagnostics } from '../../playwright-perf/src/diagnosticsPublishing.ts';

// The small transport surface lets tests provide a recorder instead of a network client.
export interface PublishTransport {
  from(table: string): { upsert(row: unknown, options: { onConflict: string }): Promise<{ error: { message: string } | null }> };
  storage: { from(bucket: string): { upload(key: string, body: Buffer, options: { contentType: string; upsert: boolean }): Promise<{ error: { message: string } | null }> } };
}

export async function publishBatch(sourceDir: string, transport: PublishTransport): Promise<{ batchId: string; pages: number }> {
  // Finish all local validation before the first transport call.
  const index = JSON.parse(fs.readFileSync(path.join(sourceDir, 'index.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(sourceDir, 'run-manifest.json'), 'utf8')) as RunManifest;
  assertPublishable(manifest, index);
  const pagesPayload: Record<string, unknown> = {};
  const historyPayload: Record<string, unknown> = {};
  for (const page of index.pages || []) {
    if (typeof page.id !== 'string' || !/^[a-z0-9-]+$/.test(page.id)) throw new Error('Invalid page ID in index');
    pagesPayload[page.id] = JSON.parse(fs.readFileSync(path.join(sourceDir, 'pages', `${page.id}.json`), 'utf8'));
    historyPayload[page.id] = JSON.parse(fs.readFileSync(path.join(sourceDir, 'history', `${page.id}.json`), 'utf8'));
    if ((pagesPayload[page.id] as any)?.pageId !== page.id || (historyPayload[page.id] as any)?.pageId !== page.id) throw new Error(`Page contract mismatch for ${page.id}`);
    const pagePayload = pagesPayload[page.id] as { diagnostics?: Parameters<typeof validateDiagnostics>[0] };
    if (pagePayload.diagnostics) {
      const diagnostics = pagePayload.diagnostics;
      if (diagnostics.batchId !== manifest.batchId || diagnostics.pageId !== page.id) throw new Error(`Diagnostics identity mismatch for ${page.id}`);
      // The staged page is the publisher's complete evidence boundary. Rehydrate
      // observation identities from its self-describing evidence references so
      // preflight can validate the same batch/page/profile context without a
      // second, potentially divergent, source of observations.
      const observations = diagnostics.findings.flatMap((finding) => finding.evidence ?? [])
        .filter((ref) => typeof ref.observationId === 'string')
        .map((ref) => ({ observationId: ref.observationId!, batchId: ref.batchId ?? diagnostics.batchId,
          runId: ref.observationId!, pageId: ref.pageId ?? diagnostics.pageId, mode: ref.mode ?? diagnostics.mode,
          browser: ref.browser ?? diagnostics.browser, profileFingerprint: ref.profileFingerprint ?? diagnostics.profileFingerprint,
          frameId: ref.frameId ?? 'main', collector: ref.category ?? 'diagnostics', metric: ref.metric ?? 'unknown' }));
      const validation = validateDiagnostics(diagnostics, observations);
      if (validation.kind === 'invalid-batch' || validation.kind === 'invalid-identity' || validation.kind === 'invalid-savings') throw new Error(`Diagnostics preflight failed for ${page.id}: ${validation.kind}`);
    }
  }

  const assetDirs = ['interaction-artifacts', 'assets', 'element-failures', 'lcp-paint'];
  const assets: Array<{ key: string; file: string; contentType: string }> = [];
  for (const prefix of assetDirs) {
    const dir = path.join(sourceDir, prefix);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter(f => /\.(png|jpe?g|webp)$/i.test(f))) {
      assets.push({ key: `${prefix}/${file}`, file: path.join(dir, file), contentType: file.toLowerCase().endsWith('.png') ? 'image/png' : file.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg' });
    }
  }

  for (const asset of assets) {
    const { error } = await transport.storage.from('monitor-assets').upload(asset.key, fs.readFileSync(asset.file), { contentType: asset.contentType, upsert: true });
    if (error) throw new Error(`Asset upload failed for ${asset.key}: ${error.message}`);
  }
  const shared = { batch_id: manifest.batchId, schema_version: index.schemaVersion, generated_at: index.generatedAt,
    index_payload: index, pages_payload: pagesPayload, history_payload: historyPayload };
  const archive = await transport.from('monitor_batches').upsert(shared, { onConflict: 'batch_id' });
  if (archive.error) throw new Error(`Batch archive failed: ${archive.error.message}`);
  const latest = await transport.from('monitor_snapshots').upsert({ id: 'latest', ...shared, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (latest.error) throw new Error(`Latest snapshot failed: ${latest.error.message}`);
  return { batchId: manifest.batchId, pages: Object.keys(pagesPayload).length };
}

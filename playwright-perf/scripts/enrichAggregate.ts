import fs from 'node:fs';
import path from 'node:path';
import { enrichAggregateFromAnalysis } from '../src/analysisEnrichment.ts';
import type { ObservationRecord } from '../src/analysis/observationIndex.ts';
import type { BatchState } from '../src/batchIntegrity.ts';

export interface EnrichmentCliOptions { aggregateFile: string; analysisFile: string; outputFile: string; batchId: string; pageId: string; mode: 'public' | 'auth'; browser: string; profileFingerprint: string | null; batchQuality: BatchState | undefined; observations: ObservationRecord[]; }
export function runEnrichment(options: EnrichmentCliOptions): { status: string; reasons: string[]; outputFile: string } {
  const aggregate = JSON.parse(fs.readFileSync(options.aggregateFile, 'utf8')) as Record<string, unknown>;
  const result = enrichAggregateFromAnalysis(aggregate, options);
  fs.mkdirSync(path.dirname(options.outputFile), { recursive: true });
  fs.writeFileSync(options.outputFile, JSON.stringify(result.output, null, 2));
  return { status: result.status, reasons: result.reasons, outputFile: options.outputFile };
}

if (process.argv[1]?.endsWith('enrichAggregate.ts')) {
  const [, , aggregateFile, analysisFile, outputFile, batchId, pageId, mode, browser, profileFingerprint, batchQuality] = process.argv;
  if (!aggregateFile || !analysisFile || !outputFile || !batchId || !pageId || (mode !== 'public' && mode !== 'auth') || !browser) throw new Error('Usage: enrichAggregate.ts <aggregate> <analysis> <output> <batchId> <pageId> <public|auth> <browser> [profileFingerprint] [batchQuality]');
  const result = runEnrichment({ aggregateFile, analysisFile, outputFile, batchId, pageId, mode, browser, profileFingerprint: profileFingerprint || null, batchQuality: batchQuality as BatchState | undefined, observations: [] });
  if (result.status === 'invalid') process.exitCode = 2;
  console.log(JSON.stringify(result));
}

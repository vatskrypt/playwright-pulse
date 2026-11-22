import fs from 'node:fs';
import path from 'node:path';
import { activateMonitoringIndex, activateMonitoringIndexV2, MONITORING_INDEX_SCHEMA_VERSION, MONITORING_INDEX_V2_SCHEMA_VERSION, type MonitoringIndex, type MonitoringIndexV2 } from '../src/monitoringIndex.ts';
const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const registry = arg('--registry');
const output = arg('--output');
if (!registry || !output) throw new Error('Usage: tsx scripts/buildMonitoringIndex.ts --registry <json> --output <monitoring-index.json>');
const entries = JSON.parse(fs.readFileSync(path.resolve(registry), 'utf8')) as { schemaVersion?: number; pages: unknown[] };
const root = path.dirname(path.resolve(output));
if (entries.schemaVersion === MONITORING_INDEX_V2_SCHEMA_VERSION) {
  const index: MonitoringIndexV2 = { schemaVersion: MONITORING_INDEX_V2_SCHEMA_VERSION, generatedAt: new Date().toISOString(), pages: entries.pages as MonitoringIndexV2['pages'] };
  activateMonitoringIndexV2(index, root, path.basename(output));
} else {
  const index: MonitoringIndex = { schemaVersion: MONITORING_INDEX_SCHEMA_VERSION, generatedAt: new Date().toISOString(), pages: entries.pages as MonitoringIndex['pages'] };
  activateMonitoringIndex(index, root, path.basename(output));
}
console.log(`Activated validated monitoring index at ${path.resolve(output)}`);

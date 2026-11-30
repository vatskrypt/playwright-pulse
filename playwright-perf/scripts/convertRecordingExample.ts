/** Deterministic sanitized fixture: recording -> draft + conversion report. No browser. */
import fs from 'node:fs';
import path from 'node:path';
import { convertRecordingToFlow } from '../src/recordingToFlow.ts';
import { flowProductsFromPages } from '../src/flowValidation.ts';

const root = path.resolve(import.meta.dirname, '..');
const exampleDir = path.join(root, 'config', 'flow-examples');
const recording = JSON.parse(fs.readFileSync(path.join(exampleDir, 'recording-stock-search.json'), 'utf8'));
const products = flowProductsFromPages(JSON.parse(fs.readFileSync(path.join(root, 'config', 'pages.json'), 'utf8')));
const result = convertRecordingToFlow({
  flowId: 'stock-search-draft', productId: recording.productId, mode: recording.mode,
  name: 'Search a stock', description: 'Recorded stock search awaiting functional requirements',
  recordingId: recording.recordingId, interactions: recording.recordedInteractions,
}, products);
fs.writeFileSync(path.join(exampleDir, 'converted-stock-search.json'), JSON.stringify(result.flow, null, 2) + '\n');
fs.writeFileSync(path.join(exampleDir, 'stock-search-conversion-report.json'), JSON.stringify({ validation: result.validation, issues: result.issues, convertedCount: result.convertedCount, recordingCount: result.recordingCount }, null, 2) + '\n');
console.log(`Converted ${result.convertedCount}/${result.recordingCount} recorded actions; validation errors: ${result.validation.errors.length}; review items: ${result.issues.length + result.validation.warnings.length}`);

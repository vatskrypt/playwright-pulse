/** Set the content hash after editing an authoring example or draft definition. */
import fs from 'node:fs';
import path from 'node:path';
import { flowRevision } from '../src/flowValidation.ts';

const file = process.argv[2];
if (!file) throw new Error('Usage: npx tsx scripts/updateFlowRevision.ts <flow.json>');
const resolved = path.resolve(file);
const workspace = path.resolve(import.meta.dirname, '..');
if (!resolved.startsWith(workspace + path.sep) || path.extname(resolved) !== '.json') throw new Error('Flow JSON must be inside playwright-perf');
const flow = JSON.parse(fs.readFileSync(resolved, 'utf8'));
flow.revision = flowRevision(flow);
fs.writeFileSync(resolved, JSON.stringify(flow, null, 2) + '\n');
console.log(`Revision set: ${flow.revision}`);

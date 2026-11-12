/** Dry-run by default. Writes a separate upgraded file, never overwrites the live baseline. */
import fs from 'node:fs';
import path from 'node:path';
import { getAllPageDefinitions } from '../src/config.ts';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--output')) throw new Error('Usage: npm run migrate:interactions [--output <new-file>]');
const pages = getAllPageDefinitions();
const count = pages.reduce((sum, page) => sum + Object.values(page.variants).reduce((n, v) => n + v.elements.length, 0), 0);
if (args[0] === '--output') {
  // Exclusive create also rejects the source path and any existing candidate output.
  fs.writeFileSync(path.resolve(args[1]), JSON.stringify(pages, null, 2) + '\n', { flag: 'wx' });
  console.log(`Wrote ${count} upgraded elements to the new output file. Review before replacing config/pages.json.`);
} else {
  console.log(`Dry run: ${count} elements across ${pages.length} pages validated and upgraded in memory. No files changed.`);
}

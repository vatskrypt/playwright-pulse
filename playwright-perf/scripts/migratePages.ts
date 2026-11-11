/**
 * @file scripts/migratePages.ts
 * One-time migration to the Public/Auth variants layout. Idempotent.
 * Usage: npm run migrate:pages            (apply)
 *        npm run migrate:pages -- --dry   (show what would change)
 */
import { migrateProject } from '../src/migratePagesFile.ts';

const dry = process.argv.includes('--dry');
const r = migrateProject(process.cwd(), dry);

console.log(`\n[Migrate] ${dry ? 'DRY RUN - nothing written' : 'Done'}`);
if (r.alreadyMigrated) console.log('[Migrate] config/pages.json is already in variants format.');
else {
  console.log(`[Migrate] Converted ${r.convertedCount} flat page entr${r.convertedCount === 1 ? 'y' : 'ies'}.`);
  if (r.addedAuthVariantFor.length) {
    console.log(`[Migrate] Added an empty, disabled "auth" variant for: ${r.addedAuthVariantFor.join(', ')}`);
  }
  if (r.backupPath) console.log(`[Migrate] Backup of the old file: ${r.backupPath}`);
}
for (const m of r.movedResults) console.log(`[Migrate] results/${m.pageId} -> results/${m.mode}/${m.pageId}`);
for (const s of r.skippedResults) console.log(`[Migrate] skipped results/${s.pageId}: ${s.reason}`);

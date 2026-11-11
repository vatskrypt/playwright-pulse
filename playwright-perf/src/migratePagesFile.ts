/**
 * @file src/migratePagesFile.ts
 * One-time, idempotent migration of a project folder to the Public/Auth variants layout.
 *
 * What it does (all relative to `baseDir`):
 *  1. config/pages.json  : flat (v1) entries -> variants (v2). Backs up the old file first.
 *  2. results/<page>/    : moved to results/<mode>/<page>/ (mode = the page's original mode).
 *
 * Safe to run twice: the second run finds nothing to do and changes nothing.
 */

import fs from 'node:fs';
import path from 'node:path';
import { isLegacyPageEntry, migratePagesConfig, resolveMode, DUAL_MODE_PAGE_IDS } from './modes.ts';
import type { Mode } from './types.ts';

const RESERVED_RESULT_DIRS = ['capabilities', 'public', 'auth'];

export interface MigrationReport {
  alreadyMigrated: boolean;
  backupPath?: string;
  convertedCount: number;
  addedAuthVariantFor: string[];
  movedResults: { pageId: string; mode: Mode }[];
  skippedResults: { pageId: string; reason: string }[];
}

export function migrateProject(baseDir: string = process.cwd(), dryRun = false): MigrationReport {
  const pagesPath = path.resolve(baseDir, 'config/pages.json');
  if (!fs.existsSync(pagesPath)) {
    throw new Error(`Pages configuration file not found at ${pagesPath}`);
  }

  const raw = fs.readFileSync(pagesPath, 'utf-8');
  const parsed: any[] = JSON.parse(raw);

  // The mode each page had BEFORE migration decides where its old results go.
  const originalModeById = new Map<string, Mode>();
  for (const entry of parsed) {
    if (isLegacyPageEntry(entry)) {
      originalModeById.set(entry.id, entry.requiresAuth === true ? 'auth' : 'public');
    } else {
      originalModeById.set(entry.id, resolveMode(entry) ?? 'public');
    }
  }

  const { pages, convertedCount, addedAuthVariantFor } = migratePagesConfig(parsed, DUAL_MODE_PAGE_IDS);
  const configChanged = convertedCount > 0 || addedAuthVariantFor.length > 0;

  const report: MigrationReport = {
    alreadyMigrated: !configChanged,
    convertedCount,
    addedAuthVariantFor,
    movedResults: [],
    skippedResults: [],
  };

  if (configChanged && !dryRun) {
    const backupDir = path.resolve(baseDir, '.backup');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    report.backupPath = path.join(backupDir, `pages-premigration-${stamp}.json`);
    fs.writeFileSync(report.backupPath, raw, 'utf-8');
    fs.writeFileSync(pagesPath, JSON.stringify(pages, null, 2) + '\n', 'utf-8');
  }

  // Move old results/<page>/ into results/<mode>/<page>/ (only for pages known to the config).
  const resultsRoot = path.resolve(baseDir, 'results');
  if (fs.existsSync(resultsRoot)) {
    for (const name of fs.readdirSync(resultsRoot)) {
      if (RESERVED_RESULT_DIRS.includes(name)) continue;
      const src = path.join(resultsRoot, name);
      if (!fs.statSync(src).isDirectory()) continue;
      const mode = originalModeById.get(name);
      if (!mode) {
        report.skippedResults.push({ pageId: name, reason: 'not a configured page id' });
        continue;
      }
      const dest = path.join(resultsRoot, mode, name);
      if (fs.existsSync(dest)) {
        report.skippedResults.push({ pageId: name, reason: `${path.relative(baseDir, dest)} already exists` });
        continue;
      }
      if (!dryRun) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.renameSync(src, dest);
      }
      report.movedResults.push({ pageId: name, mode });
    }
  }

  return report;
}

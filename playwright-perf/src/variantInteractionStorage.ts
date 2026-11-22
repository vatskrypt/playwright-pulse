/**
 * @file src/variantInteractionStorage.ts
 * Persists and retrieves discovered interaction candidate collections
 * separated by page and variant.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { DiscoveredCandidateCollection } from './variantInteractionScanner.ts';

export function getDiscoveredCandidatesDir(rootDir = process.cwd()): string {
  const custom = process.env.PLAYWRIGHT_RESULTS_ROOT || process.env.PULSE_RESULTS_ROOT;
  const base = custom ? path.resolve(custom) : path.resolve(rootDir, 'results');
  return path.join(base, 'interactions', 'discovered');
}

export function saveDiscoveredCandidates(
  collection: DiscoveredCandidateCollection,
  rootDir = process.cwd()
): string {
  const dir = path.join(getDiscoveredCandidatesDir(rootDir), collection.pageId);
  fs.mkdirSync(dir, { recursive: true });

  const filePath = path.join(dir, `${collection.variant}.json`);
  fs.writeFileSync(filePath, JSON.stringify(collection, null, 2), 'utf-8');
  return filePath;
}

export function loadDiscoveredCandidates(
  pageId: string,
  variant: 'public' | 'authenticated',
  rootDir = process.cwd()
): DiscoveredCandidateCollection | null {
  const filePath = path.join(getDiscoveredCandidatesDir(rootDir), pageId, `${variant}.json`);
  if (!fs.existsSync(filePath)) return null;

  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as DiscoveredCandidateCollection;
  } catch {
    return null;
  }
}

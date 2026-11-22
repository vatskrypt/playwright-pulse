/**
 * @file src/modeStorage.ts
 * Where per-run data lives on disk, keyed by (mode, pageId, browser):
 *
 *   results/<mode>/<pageId>/<browser>/<timestamp>.json
 *
 * Writing to one mode can never touch another mode's folder, because the mode is part of the path.
 */

import path from 'node:path';
import { getAllPageDefinitions } from './config.ts';
import { resolveMode } from './modes.ts';
import type { Mode } from './types.ts';

/** Top-level folders inside results/ that are NOT page ids. */
export const RESERVED_RESULT_DIRS = ['capabilities', 'public', 'auth'];

/**
 * Decides which mode a result belongs to when the caller did not say:
 * MODE env var if set, else the page's primary mode (public if it has one, else auth).
 */
export function resolveResultMode(pageId: string, explicit?: Mode): Mode {
  if (explicit) return explicit;
  const envMode = process.env.MODE?.trim().toLowerCase();
  if (envMode === 'public' || envMode === 'auth') return envMode;
  try {
    const def = getAllPageDefinitions().find((d) => d.id.toLowerCase() === pageId.toLowerCase());
    if (def) return resolveMode(def) ?? 'public';
  } catch {
    // Config unreadable: fall through to the safe default.
  }
  return 'public';
}

/** Absolute directory for a (mode, page[, browser]) result set. */
export function resultsDir(
  pageId: string,
  browser?: string,
  mode?: Mode,
  baseDir: string = process.env.PULSE_RESULTS_ROOT ?? process.cwd()
): string {
  const m = resolveResultMode(pageId, mode);
  const parts = [baseDir, 'results', m, pageId];
  if (browser) parts.push(browser);
  return path.resolve(...parts);
}

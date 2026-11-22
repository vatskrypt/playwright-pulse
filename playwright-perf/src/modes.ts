/**
 * @file src/modes.ts
 * Pure helpers for the Public / Authenticated "variant" model (no file or config access).
 *
 * Plain-language summary:
 * - config/pages.json (schema v2) stores each page once, with one variant per mode.
 * - Old (v1) entries were flat: { id, url, requiresAuth, elements, ... }. They are converted by
 *   migrateLegacyEntry(): requiresAuth=true becomes the "auth" variant, otherwise "public".
 * - Runners never see variants directly; they get a flat single-mode view from flattenVariant().
 */

import type { Mode, PageConfig, PageDefinition, PageVariantConfig } from './types.ts';

export const MODES: Mode[] = ['public', 'auth'];
export const DEFAULT_AUTH_STATE = '.auth/vest.json';

/**
 * Pages that really have BOTH a public and a logged-in version (decided by the owner).
 * The migration adds an (initially disabled, empty) auth variant for these.
 */
export const DUAL_MODE_PAGE_IDS = [
  'vest-call',
  'vest-folio',
  'vest-fire',
  'vest-studio',
  'vest-monitor',
  'vest-home',
];

export function isMode(value: unknown): value is Mode {
  return value === 'public' || value === 'auth';
}

/** Parses "public"/"auth" (case-insensitive). Returns undefined for anything else. */
export function parseMode(value: unknown): Mode | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase();
  return isMode(v) ? v : undefined;
}

/** True when an entry is still in the old flat shape (no "variants"). */
export function isLegacyPageEntry(entry: any): boolean {
  return !!entry && typeof entry === 'object' && !Array.isArray(entry) && entry.variants === undefined;
}

/** Modes a page supports = the variants that exist, in a stable order (public first). */
export function supportedModesOf(def: Pick<PageDefinition, 'variants'>): Mode[] {
  return MODES.filter((m) => !!def.variants?.[m]);
}

/**
 * Picks the mode to use when none is requested: public if it exists, otherwise auth.
 * If a mode IS requested but the page lacks it, returns undefined (caller decides what to do).
 */
export function resolveMode(def: Pick<PageDefinition, 'variants'>, requested?: Mode): Mode | undefined {
  const supported = supportedModesOf(def);
  if (requested) return supported.includes(requested) ? requested : undefined;
  return supported[0];
}

/**
 * Switch fallback: given the pages and the newly chosen mode, keeps the current page if it supports
 * the mode; otherwise returns the first page that does (undefined if none do).
 */
export function pickPageForMode(
  defs: Array<Pick<PageDefinition, 'id' | 'variants'>>,
  currentPageId: string | undefined,
  mode: Mode
): string | undefined {
  const current = defs.find((d) => d.id === currentPageId);
  if (current && supportedModesOf(current).includes(mode)) return current.id;
  return defs.find((d) => supportedModesOf(d).includes(mode))?.id;
}

/** Converts one v1 (flat) entry into a v2 definition. Nothing is dropped. */
export function migrateLegacyEntry(entry: any): PageDefinition {
  const { id, name, description, requiresAuth, url, storageState, elements, watchedContainer, interactions, ...rest } =
    entry;
  const mode: Mode = requiresAuth === true ? 'auth' : 'public';

  const variant: PageVariantConfig = {
    url,
    ...(mode === 'auth' ? { storageState: storageState || DEFAULT_AUTH_STATE } : {}),
    elements: elements ?? [],
    enabled: true,
    ...(watchedContainer !== undefined ? { watchedContainer } : {}),
    ...(interactions !== undefined ? { interactions } : {}),
    // Any unknown extra keys stay with the variant so no current data is lost.
    ...rest,
  };

  return {
    id,
    name,
    ...(description !== undefined ? { description } : {}),
    variants: { [mode]: variant },
  };
}

export interface MigrationResult {
  pages: PageDefinition[];
  /** How many entries were converted from v1 (0 = file was already v2). */
  convertedCount: number;
  /** Ids of pages that received a new, empty "auth" variant. */
  addedAuthVariantFor: string[];
}

/**
 * Idempotent migration of a whole pages.json array.
 * - v1 entries are converted; v2 entries are kept untouched.
 * - Pages listed in `dualModeIds` get an empty, DISABLED auth variant (same URL, shared storageState)
 *   if they do not have one yet. It has no baseline until the first auth scan is approved.
 * Running it twice produces the same output as running it once.
 */
export function migratePagesConfig(raw: any[], dualModeIds: string[] = DUAL_MODE_PAGE_IDS): MigrationResult {
  let convertedCount = 0;
  const addedAuthVariantFor: string[] = [];

  const pages = raw.map((entry) => {
    let def: PageDefinition;
    if (isLegacyPageEntry(entry)) {
      def = migrateLegacyEntry(entry);
      convertedCount++;
    } else {
      def = entry as PageDefinition;
    }

    if (dualModeIds.includes(def.id) && def.variants.public && !def.variants.auth) {
      def = {
        ...def,
        variants: {
          ...def.variants,
          auth: {
            url: def.variants.public.url,
            storageState: DEFAULT_AUTH_STATE,
            elements: [],
            enabled: false,
          },
        },
      };
      addedAuthVariantFor.push(def.id);
    }
    return def;
  });

  return { pages, convertedCount, addedAuthVariantFor };
}

/** Resolves a definition for one mode into the flat view runners use. Returns undefined if unsupported. */
export function flattenVariant(def: PageDefinition, mode: Mode): PageConfig | undefined {
  const v = def.variants?.[mode];
  if (!v) return undefined;
  return {
    id: def.id,
    name: def.name,
    ...(def.description !== undefined ? { description: def.description } : {}),
    url: v.url,
    requiresAuth: mode === 'auth',
    ...(mode === 'auth' ? { storageState: v.storageState || DEFAULT_AUTH_STATE } : {}),
    elements: v.elements,
    ...(v.watchedContainer !== undefined ? { watchedContainer: v.watchedContainer } : {}),
    ...(v.interactions !== undefined ? { interactions: v.interactions } : {}),
    ...(v.baselineSpecs !== undefined ? { baselineSpecs: v.baselineSpecs } : {}),
    enabled: v.enabled !== false,
    mode,
    supportedModes: supportedModesOf(def),
  };
}

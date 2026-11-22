/**
 * @file src/config.ts
 * Safe configuration loader, readable schema validator, gitignore verifier,
 * and shared auth-state preflight checker for pages.json and settings.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { migrateInteractionBaselines } from './baselineSchema.ts';
import type { Mode, PageConfig, PageDefinition, SettingsConfig } from './types.ts';
import {
  isLegacyPageEntry,
  isMode,
  migrateLegacyEntry,
  parseMode,
  resolveMode,
  flattenVariant,
} from './modes.ts';

const SETTINGS_PATH = path.resolve(process.cwd(), 'config/settings.json');
const PAGES_PATH = path.resolve(process.cwd(), 'config/pages.json');
const GITIGNORE_PATH = path.resolve(process.cwd(), '.gitignore');

let cachedSettings: SettingsConfig | null = null;
let warnedPlaceholders = false;
// Authentication preflight runs once per protected page/test. Keep a warning
// visible without flooding batch logs with the same stale-session message.
const emittedAuthWarnings = new Set<string>();

function warnAuthOnce(key: string, message: string): void {
  if (emittedAuthWarnings.has(key)) return;
  emittedAuthWarnings.add(key);
  console.warn(message);
}
let checkedGitignore = false;

/**
 * Formats a clean, human-readable configuration error message.
 */
function configError(filePath: string, detail: string, hint?: string): Error {
  const relPath = path.relative(process.cwd(), filePath) || filePath;
  const lines = [
    `\n[Config Validation Error] in "${relPath}":`,
    `  → Problem: ${detail}`,
  ];
  if (hint) {
    lines.push(`  → How to fix: ${hint}`);
  }
  return new Error(lines.join('\n'));
}

/**
 * Verifies that results/, reports/, .auth/, and .env* are listed in .gitignore.
 * Prints a clear warning if any required entry is missing.
 */
export function verifyGitignore(customGitignorePath?: string): {
  valid: boolean;
  missing: string[];
} {
  const filePath = customGitignorePath || GITIGNORE_PATH;
  const requiredEntries = ['results/', 'reports/', '.auth/', '.env'];
  if (!fs.existsSync(filePath)) {
    console.warn(
      `\n[GITIGNORE WARNING] .gitignore file not found at ${filePath}. Ensure results/, reports/, .auth/, and .env are ignored by git.\n`
    );
    return { valid: false, missing: requiredEntries };
  }

  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const missing: string[] = [];
  for (const req of requiredEntries) {
    const base = req.replace(/\/$/, '');
    const found = lines.some(
      (line) =>
        line === req ||
        line === base ||
        line === `${base}/` ||
        line === `${base}*` ||
        line === `/${base}` ||
        line === `/${base}/`
    );
    if (!found) {
      missing.push(req);
    }
  }

  if (missing.length > 0) {
    console.warn(
      `\n[GITIGNORE WARNING] The following required paths are missing from .gitignore: ${missing.join(', ')}\n`
    );
  }

  return { valid: missing.length === 0, missing };
}

/**
 * Loads and validates settings.json with readable error messages.
 */
export function getSettings(customPath?: string): SettingsConfig {
  if (!checkedGitignore && !customPath) {
    checkedGitignore = true;
    verifyGitignore();
  }

  const filePath = customPath || process.env.SETTINGS_CONFIG_PATH || SETTINGS_PATH;
  if (!fs.existsSync(filePath)) {
    throw configError(
      filePath,
      `Settings file does not exist at "${filePath}".`,
      `Create config/settings.json with "viewport" ({ width, height }) and "timeouts" ({ navigationMs, defaultElementMs, testTimeoutMs }).`
    );
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (err: any) {
    throw configError(
      filePath,
      `Invalid JSON syntax (${err?.message || 'parse error'}).`,
      `Check for trailing commas, missing quotes, or unclosed brackets in "${path.relative(process.cwd(), filePath)}".`
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw configError(
      filePath,
      `Root value must be a JSON object.`,
      `Ensure config/settings.json starts with "{" and ends with "}".`
    );
  }

  if (
    !parsed.viewport ||
    typeof parsed.viewport !== 'object' ||
    typeof parsed.viewport.width !== 'number' ||
    parsed.viewport.width <= 0 ||
    typeof parsed.viewport.height !== 'number' ||
    parsed.viewport.height <= 0
  ) {
    throw configError(
      filePath,
      `Missing or invalid "viewport" object (got: ${JSON.stringify(parsed.viewport)}).`,
      `Provide positive numbers for both "viewport.width" (e.g. 1280) and "viewport.height" (e.g. 720).`
    );
  }

  if (
    !parsed.timeouts ||
    typeof parsed.timeouts !== 'object' ||
    typeof parsed.timeouts.defaultElementMs !== 'number' ||
    parsed.timeouts.defaultElementMs <= 0
  ) {
    throw configError(
      filePath,
      `Missing or invalid "timeouts.defaultElementMs" (got: ${JSON.stringify(parsed.timeouts)}).`,
      `Provide a positive number in milliseconds for "timeouts.defaultElementMs" (e.g. 10000).`
    );
  }

  if (parsed.runs !== undefined && (typeof parsed.runs !== 'number' || parsed.runs < 1 || !Number.isInteger(parsed.runs))) {
    throw configError(
      filePath,
      `Invalid "runs" value (${JSON.stringify(parsed.runs)}).`,
      `"runs" must be a positive integer (e.g. 5).`
    );
  }

  if (parsed.axe !== undefined) {
    if (
      !parsed.axe ||
      typeof parsed.axe !== 'object' ||
      !Array.isArray(parsed.axe.tags) ||
      parsed.axe.tags.some((t: any) => typeof t !== 'string' || t.trim() === '')
    ) {
      throw configError(
        filePath,
        `Invalid "axe.tags" configuration.`,
        `"axe.tags" must be an array of non-empty WCAG tag strings (e.g. ["wcag2a", "wcag2aa"]).`
      );
    }
  }

  cachedSettings = parsed as SettingsConfig;
  return cachedSettings;
}

/**
 * Validates an individual PageConfig object with human-readable errors.
 */
function validatePageConfig(page: any, index: number, filePath: string): PageConfig {
  const prefix =
    page && typeof page === 'object' && typeof page.id === 'string' && page.id.trim()
      ? `Page "${page.id}" (entry #${index + 1})`
      : `Page entry #${index + 1} (index ${index})`;

  if (!page || typeof page !== 'object' || Array.isArray(page)) {
    throw configError(
      filePath,
      `${prefix} must be a JSON object.`,
      `Each item in config/pages.json must be an object with "id", "name", "url", "requiresAuth", and "elements".`
    );
  }

  if (!page.id || typeof page.id !== 'string' || page.id.trim() === '') {
    throw configError(
      filePath,
      `${prefix} is missing a required non-empty "id" string.`,
      `Add a unique kebab-case identifier, e.g. "id": "vest-fire".`
    );
  }

  if (!page.name || typeof page.name !== 'string' || page.name.trim() === '') {
    throw configError(
      filePath,
      `${prefix} is missing a required non-empty "name" string.`,
      `Add a human-readable display name, e.g. "name": "FIRE Number Calculator".`
    );
  }

  if (!page.url || typeof page.url !== 'string' || !/^https?:\/\/.+/i.test(page.url.trim())) {
    throw configError(
      filePath,
      `${prefix} has a missing or invalid "url" (${JSON.stringify(page.url)}).`,
      `"url" must be a full http:// or https:// URL (e.g. "https://vestmind.in/fire-number").`
    );
  }

  if (typeof page.requiresAuth !== 'boolean') {
    throw configError(
      filePath,
      `${prefix} has a missing or non-boolean "requiresAuth" field (${JSON.stringify(page.requiresAuth)}).`,
      `Set "requiresAuth": true or "requiresAuth": false.`
    );
  }

  if (!Array.isArray(page.elements) || (page.elements.length === 0 && page.enabled !== false)) {
    throw configError(
      filePath,
      `${prefix} must have a non-empty "elements" array.`,
      `Add at least one baseline element object with "name" and "selector".`
    );
  }

  for (let i = 0; i < page.elements.length; i++) {
    const el = page.elements[i];
    const elLabel =
      el && typeof el === 'object' && typeof el.name === 'string' && el.name.trim()
        ? `element "${el.name}" (elements[${i}])`
        : `elements[${i}]`;

    if (!el || typeof el !== 'object' || Array.isArray(el)) {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} must be an object.`,
        `Provide { "name": "...", "selector": "..." }.`
      );
    }
    if (typeof el.name !== 'string' || el.name.trim() === '') {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} is missing a non-empty "name" string.`,
        `Give the element a descriptive name, e.g. "name": "Primary Navigation".`
      );
    }
    if (typeof el.selector !== 'string' || el.selector.trim() === '') {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} is missing a non-empty "selector" string.`,
        `Provide a valid CSS or Playwright selector, e.g. "selector": "nav#primary-navigation".`
      );
    }
    if (el.check !== undefined && el.check !== 'visible' && el.check !== 'attached') {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} has invalid "check": ${JSON.stringify(el.check)}.`,
        `"check" must be either "visible" (default) or "attached".`
      );
    }
    if (el.multiple !== undefined && typeof el.multiple !== 'boolean') {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} has non-boolean "multiple": ${JSON.stringify(el.multiple)}.`,
        `"multiple" must be true or false.`
      );
    }
    if (el.optional !== undefined && typeof el.optional !== 'boolean') {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} has non-boolean "optional": ${JSON.stringify(el.optional)}.`,
        `"optional" must be true or false.`
      );
    }
    if (el.expectText !== undefined && typeof el.expectText !== 'boolean') {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} has non-boolean "expectText": ${JSON.stringify(el.expectText)}.`,
        `"expectText" must be true or false.`
      );
    }
    if (el.timeoutMs !== undefined && (typeof el.timeoutMs !== 'number' || el.timeoutMs <= 0)) {
      throw configError(
        filePath,
        `${prefix} → ${elLabel} has invalid "timeoutMs": ${JSON.stringify(el.timeoutMs)}.`,
        `"timeoutMs" must be a positive number in milliseconds (e.g. 10000).`
      );
    }
  }

  if (page.interactions !== undefined) {
    if (!Array.isArray(page.interactions)) {
      throw configError(
        filePath,
        `${prefix} → "interactions" must be an array when provided.`,
        `Provide an array of interaction steps ({ name, action, selector, value?, waitMs? }).`
      );
    }
    const validActions = ['click', 'type', 'hover', 'scroll', 'press'];
    for (let j = 0; j < page.interactions.length; j++) {
      const step = page.interactions[j];
      if (!step || typeof step !== 'object') {
        throw configError(
          filePath,
          `${prefix} → interactions[${j}] must be an object.`,
          `Provide { "name": "...", "action": "click"|"type"|"hover"|"scroll", "selector": "..." }.`
        );
      }
      if (!validActions.includes(step.action)) {
        throw configError(
          filePath,
          `${prefix} → interactions[${j}] has invalid "action": ${JSON.stringify(step.action)}.`,
          `"action" must be one of: ${validActions.map((a) => `"${a}"`).join(', ')}.`
        );
      }
      if (typeof step.selector !== 'string' || step.selector.trim() === '') {
        throw configError(
          filePath,
          `${prefix} → interactions[${j}] is missing a non-empty "selector" string.`,
          `Provide a selector for the element to interact with.`
        );
      }
    }
  }

  return page as PageConfig;
}

/**
 * Prints a warning listing all pages that still rely on placeholder elements.
 * Runs once per process execution.
 */
function warnOnPlaceholderElements(pages: PageConfig[]): void {
  if (warnedPlaceholders) return;
  warnedPlaceholders = true;

  const placeholderPages = pages.filter((p) =>
    p.elements.some((el) => el._placeholder === true)
  );

  if (placeholderPages.length > 0) {
    console.warn('\n============================================================');
    console.warn('[CONFIG WARNING] The following pages still use _placeholder baseline selectors:');
    for (const page of placeholderPages) {
      const placeholders = page.elements
        .filter((el) => el._placeholder)
        .map((el) => `"${el.name}" (${el.selector})`)
        .join(', ');
      console.warn(`  • [${page.id}] ${page.name}: ${placeholders}`);
    }
    console.warn('Replace these with domain-specific baseline selectors before production release.');
    console.warn('============================================================\n');
  }
}

/**
 * Loads config/pages.json as schema-v2 definitions (one entry per page, one variant per mode).
 * A not-yet-migrated v1 (flat) file is converted in memory, so nothing breaks before the
 * one-time migration script runs. Every variant is validated with readable errors.
 */
export function getAllPageDefinitions(customPagesPath?: string): PageDefinition[] {
  const filePath = customPagesPath || process.env.PAGES_CONFIG_PATH || PAGES_PATH;
  if (!fs.existsSync(filePath)) {
    throw configError(
      filePath,
      `Pages configuration file not found at "${filePath}".`,
      `Ensure config/pages.json exists and contains an array of page configurations.`
    );
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (err: any) {
    throw configError(
      filePath,
      `Invalid JSON syntax (${err?.message || 'parse error'}).`,
      `Check for syntax errors in "${path.relative(process.cwd(), filePath)}".`
    );
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw configError(
      filePath,
      `Root value must be a non-empty JSON array of PageConfig objects.`,
      `Ensure config/pages.json starts with "[" and contains at least one page object.`
    );
  }

  const seenIds = new Set<string>();
  const defs: PageDefinition[] = [];

  parsed.forEach((entry: any, idx: number) => {
    // v1 flat entry: validate as-is (keeps the old, familiar error messages), then convert.
    if (isLegacyPageEntry(entry)) {
      validatePageConfig(entry, idx, filePath);
      defs.push(migrateLegacyEntry(entry));
    } else {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.variants !== 'object' || entry.variants === null) {
        throw configError(
          filePath,
          `Page entry #${idx + 1} must be an object with a "variants" object.`,
          `Use { "id", "name", "variants": { "public": {...}, "auth": {...} } }.`
        );
      }
      const variantKeys = Object.keys(entry.variants);
      const badKey = variantKeys.find((k) => !isMode(k));
      if (badKey) {
        throw configError(
          filePath,
          `Page "${entry.id}" has an unknown variant "${badKey}".`,
          `Variant keys must be "public" or "auth".`
        );
      }
      if (variantKeys.length === 0) {
        throw configError(
          filePath,
          `Page "${entry.id}" has no variants.`,
          `Add at least one of "public" or "auth" under "variants".`
        );
      }
      for (const key of variantKeys as Mode[]) {
        const v = entry.variants[key];
        // Validate through the flat shape so every variant gets the same checks.
        validatePageConfig(
          { ...v, id: entry.id, name: entry.name, requiresAuth: key === 'auth' },
          idx,
          filePath
        );
        if (key === 'auth' && v.storageState !== undefined && typeof v.storageState !== 'string') {
          throw configError(filePath, `Page "${entry.id}" auth variant has a non-string "storageState".`);
        }
      }
      defs.push(entry as PageDefinition);
    }

    const lowerId = defs[defs.length - 1].id.toLowerCase();
    if (seenIds.has(lowerId)) {
      throw configError(
        filePath,
        `Duplicate page "id" found: "${defs[defs.length - 1].id}" at index ${idx}.`,
        `Every page in config/pages.json must have a unique "id".`
      );
    }
    seenIds.add(lowerId);
  });

  try {
    const upgraded = migrateInteractionBaselines(defs);
    // Canonical paths are consumed by shared replay; only approved entries may be baselines.
    for (const definition of upgraded) {
      for (const variant of Object.values(definition.variants)) {
        for (const element of variant.elements) {
          if (element.approvalStatus !== 'approved') {
            throw new Error(`Unapproved element "${element.name}" belongs in discovery inventory, not the verification baseline.`);
          }
        }
      }
    }
    return upgraded;
  } catch (error) {
    throw configError(filePath, error instanceof Error ? error.message : String(error));
  }
}

/** Mode requested through the MODE env var ("public" | "auth"), or undefined when unset. */
export function getRequestedMode(): Mode | undefined {
  const raw = process.env.MODE?.trim();
  if (!raw) return undefined;
  const mode = parseMode(raw);
  if (!mode) {
    throw configError(
      PAGES_PATH,
      `Unknown MODE="${raw}".`,
      `Use MODE=public or MODE=auth.`
    );
  }
  return mode;
}

/**
 * Loads all pages as flat single-mode views.
 * - With a mode (argument or MODE env var): only pages that support that mode.
 * - Without one: each page in its primary mode (public if it has one, otherwise auth),
 *   which keeps the pre-variants behaviour for existing commands.
 */
export function getAllPages(customPagesPath?: string, mode?: Mode): PageConfig[] {
  const defs = getAllPageDefinitions(customPagesPath);
  const rawMode = process.env.MODE?.trim().toLowerCase();
  const allModes = rawMode === 'all' || mode === ('all' as Mode);
  const wanted = allModes ? undefined : mode ?? getRequestedMode();

  const validatedPages: PageConfig[] = [];
  for (const def of defs) {
    const modes = allModes ? (['public', 'auth'] as const) : [wanted];
    for (const requested of modes) {
      const resolved = resolveMode(def, requested);
      if (!resolved) continue;
      const flat = flattenVariant(def, resolved);
      if (flat) validatedPages.push(flat);
    }
  }

  warnOnPlaceholderElements(validatedPages);

  return validatedPages;
}

/**
 * Retrieves the target page(s) taking into account the PAGE environment variable.
 * If PAGE is set (e.g. PAGE=vest-call or PAGE=VestCall), returns only that page.
 * If not set, returns all validated pages.
 */
export function getActivePages(customPagesPath?: string, mode?: Mode): PageConfig[] {
  const allPages = getAllPages(customPagesPath, mode);
  const pageFilter = process.env.PAGE?.trim().toLowerCase();

  if (!pageFilter) {
    return allPages;
  }

  const matched = allPages.filter(
    (p) => p.id.toLowerCase() === pageFilter || p.name.toLowerCase() === pageFilter
  );

  if (matched.length === 0) {
    const validIds = allPages.map((p) => `"${p.id}" (${p.name})`).join(', ');
    throw configError(
      customPagesPath || process.env.PAGES_CONFIG_PATH || PAGES_PATH,
      `Unknown PAGE filter: PAGE="${process.env.PAGE}".`,
      `Use one of the configured page IDs: ${validIds}`
    );
  }

  return matched;
}

/**
 * Looks up a single page by ID, resolved for one mode (see getAllPages for the default).
 */
export function getPageById(id: string, customPagesPath?: string, mode?: Mode): PageConfig {
  const allPages = getAllPages(customPagesPath, mode);
  const found = allPages.find((p) => p.id.toLowerCase() === id.toLowerCase());
  if (!found) {
    const validIds = allPages.map((p) => `"${p.id}"`).join(', ');
    throw configError(
      customPagesPath || process.env.PAGES_CONFIG_PATH || PAGES_PATH,
      `Page with ID "${id}" not found${mode ?? getRequestedMode() ? ` in mode "${mode ?? getRequestedMode()}"` : ''}.`,
      `Available page IDs: ${validIds}`
    );
  }
  return found;
}

export interface AuthPreflightResult {
  shouldSkip: boolean;
  skipReason?: string;
  resolvedPath?: string;
  authStateJson?: any;
  browserProject?: string;
  sessionSource?: 'browser-specific' | 'shared';
  warnings: string[];
}

/**
 * Shared authentication preflight check for protected pages (vest-studio, vest-monitor).
 * - Checks if storageState file exists (skips if missing).
 * - Checks file age on disk (warns if older than 24h).
 * - Decodes JWT payload `exp` ONLY (never logs or prints token values):
 *   - Skips if expired.
 *   - Warns if expiring within 24h.
 */
export function checkAuthStatePreflight(
  pageConfig: PageConfig,
  browserLabel: string
): AuthPreflightResult {
  if (!pageConfig.requiresAuth) {
    return { shouldSkip: false, warnings: [] };
  }

  const warnings: string[] = [];
  const baseDir = fs.existsSync(path.resolve(process.cwd(), 'playwright-perf'))
    ? path.resolve(process.cwd(), 'playwright-perf')
    : process.cwd();
  const configured = pageConfig.storageState
    ? (path.isAbsolute(pageConfig.storageState)
        ? pageConfig.storageState
        : (fs.existsSync(path.resolve(process.cwd(), pageConfig.storageState))
            ? path.resolve(process.cwd(), pageConfig.storageState)
            : path.resolve(baseDir, pageConfig.storageState)))
    : null;
  const browserSpecific = configured && browserLabel ? path.join(path.dirname(configured), `${path.basename(configured, path.extname(configured))}-${browserLabel}${path.extname(configured)}`) : null;
  const storageFile = browserSpecific && fs.existsSync(browserSpecific) ? browserSpecific : configured;
  const sessionSource = browserSpecific && storageFile === browserSpecific ? 'browser-specific' : 'shared';

  if (!storageFile || !fs.existsSync(storageFile)) {
    return {
      shouldSkip: true,
      browserProject: browserLabel,
      skipReason: `[${browserLabel}] Skipped "${pageConfig.name}": requiresAuth is true, but storageState file is missing: "${pageConfig.storageState || 'none'}"`,
      warnings,
    };
  }

  // Check file age on disk
  try {
    const stat = fs.statSync(storageFile);
    const ageHours = (Date.now() - stat.mtimeMs) / (1000 * 3600);
    if (ageHours > 24) {
      const msg = `[${browserLabel}] [AUTH WARNING] Auth state file "${pageConfig.storageState}" is ${ageHours.toFixed(1)}h old (> 24h). Consider refreshing via saveAuth.ts or buildAuthState.ts.`;
      warnings.push(msg);
      warnAuthOnce(`stale-file:${storageFile}:${browserLabel}`, msg);
    }
  } catch {
    // Ignore stat error
  }

  let authJson: any = null;
  try {
    const raw = fs.readFileSync(storageFile, 'utf-8');
    authJson = JSON.parse(raw);
  } catch (err: any) {
    return {
      shouldSkip: true,
      browserProject: browserLabel,
      sessionSource,
      skipReason: `[${browserLabel}] Skipped "${pageConfig.name}": could not parse storageState file "${pageConfig.storageState}": ${err?.message || err}`,
      warnings,
    };
  }

  // Locate token in origins[].localStorage (never log or print the token)
  let foundToken: string | null = null;
  if (Array.isArray(authJson?.origins)) {
    for (const origin of authJson.origins) {
      if (Array.isArray(origin.localStorage)) {
        for (const item of origin.localStorage) {
          if (
            (item.name === 'vestmindSSOToken' || item.name === 'portfolioPulseToken') &&
            typeof item.value === 'string'
          ) {
            foundToken = item.value;
            break;
          }
        }
      }
      if (foundToken) break;
    }
  }

  if (foundToken) {
    const parts = foundToken.split('.');
    if (parts.length === 3) {
      try {
        const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf-8');
        const payload = JSON.parse(payloadJson);
        if (typeof payload.exp === 'number') {
          const nowSeconds = Math.floor(Date.now() / 1000);
          const remainingSeconds = payload.exp - nowSeconds;
          const expIso = new Date(payload.exp * 1000).toISOString();

          if (remainingSeconds <= 0) {
            const expiredMsg = `[${browserLabel}] Skipped "${pageConfig.name}": auth state in "${pageConfig.storageState}" is expired (expired at ${expIso}).`;
            console.warn(`[AUTH WARNING] ${expiredMsg}`);
            return {
              shouldSkip: true,
              browserProject: browserLabel,
              sessionSource,
              skipReason: expiredMsg,
              warnings,
            };
          } else if (remainingSeconds < 24 * 3600) {
            const hoursLeft = (remainingSeconds / 3600).toFixed(1);
            const warnMsg = `[${browserLabel}] [AUTH WARNING] Token in "${pageConfig.storageState}" is expiring within 24h (~${hoursLeft}h remaining, expires at ${expIso}).`;
            warnings.push(warnMsg);
            warnAuthOnce(`expiring-token:${storageFile}:${browserLabel}`, warnMsg);
          }
        }
      } catch {
        // Non-JWT or unreadable payload: do nothing per AGENTS.md
      }
    }
  }

  return {
    shouldSkip: false,
    browserProject: browserLabel,
    sessionSource,
    resolvedPath: storageFile,
    authStateJson: authJson,
    warnings,
  };
}

/** Shared fail-closed guard for browser navigation to production. */
const PRODUCTION_HOST = 'vestmind.in';

export function isVestMindProductionUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.toLowerCase().replace(/\.$/, '') === PRODUCTION_HOST;
  } catch {
    return false;
  }
}

export function hasExplicitProductionOptIn(value = process.env.ALLOW_PRODUCTION_TESTS): boolean {
  return value === 'true' || value === '1';
}

export function assertProductionExecutionAllowed(targetUrl: string, allowOverride?: boolean): void {
  if (!isVestMindProductionUrl(targetUrl)) return;
  if (!hasExplicitProductionOptIn() && allowOverride !== true) {
    throw new Error(`[Production Guard] Navigation blocked for production URL ${new URL(targetUrl).origin}. Set ALLOW_PRODUCTION_TESTS=true to explicitly opt in.`);
  }
}

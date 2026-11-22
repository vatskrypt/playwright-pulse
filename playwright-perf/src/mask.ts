/**
 * @file src/mask.ts
 * Privacy masking for anything we store or show: emails, tokens and ids become placeholders,
 * and cookie / token-like fields are removed entirely.
 *
 * Why: authenticated runs capture API URLs such as /api/portfolio/user/<email>.
 * Those must never reach results/, reports/ or the UI.
 */

const EMAIL_RE = /[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** Mongo-style 24-hex ids. Only matched as a whole URL path segment. */
const HEX_SEGMENT_RE = /(\/)[0-9a-f]{24,}(?=[/?#]|$)/gi;
/** Long numeric ids as a whole URL path segment (e.g. /users/12345678). */
const NUM_SEGMENT_RE = /(\/)\d{7,}(?=[/?#]|$)/g;

/** Object keys whose values are never stored. */
const SECRET_KEY_RE = /^(cookie|cookies|set-cookie|authorization|proxy-authorization|x-auth-token|token|access_token|refresh_token|id_token|password|storagestate|localstorage|sessionstorage|postdata|requestbody|responsebody|html|domsnapshot|domhtml|video|trace|screenshot|holdings|portfolio|balance|account(name|number|id)?|username|email)$/i;

/** Masks emails, tokens and ids inside one string. */
export function maskText(input: string): string {
  return input
    .replace(JWT_RE, '<token>')
    .replace(BEARER_RE, '$1<token>')
    .replace(EMAIL_RE, '<email>')
    .replace(UUID_RE, '<id>')
    .replace(HEX_SEGMENT_RE, '$1<id>')
    .replace(NUM_SEGMENT_RE, '$1<id>');
}

/**
 * Deep-copies a JSON-compatible value, masking every string and dropping secret-named keys.
 * The input is never mutated.
 */
export function maskDeep<T>(value: T): T {
  if (typeof value === 'string') return maskText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => maskDeep(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k)) continue;
      out[k] = maskDeep(v);
    }
    return out as T;
  }
  return value;
}

/** Fail-closed validation for data crossing the authenticated export boundary. */
import { maskText } from './mask.ts';

const FORBIDDEN_KEYS = /^(cookie|cookies|set-cookie|authorization|proxy-authorization|x-auth-token|token|access_token|refresh_token|id_token|password|storagestate|localstorage|sessionstorage|postdata|requestbody|responsebody|html|domsnapshot|domhtml|video|trace|screenshot|holdings|portfolio|balance|account(name|number|id)?|username|email)$/i;
const ARTIFACT_KEY = /(screenshot|trace|video|domsnapshot|domhtml|html)/i;
const UNKNOWN_PRIVATE_KEY = /(private|secret|rawpayload|rawbody)/i;
const SENSITIVE_VALUE = /(eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i;

export interface PrivacyValidation { mode: 'public' | 'auth'; errors: string[]; }

export function validateAuthenticatedExport(value: unknown, mode: 'public' | 'auth'): PrivacyValidation {
  const errors: string[] = [];
  const walk = (node: unknown, location: string): void => {
    if (typeof node === 'string') {
      if (SENSITIVE_VALUE.test(node)) errors.push(`${location}: sensitive value`);
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((item, index) => walk(item, `${location}[${index}]`)); return; }
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.test(key)) errors.push(`${location}.${key}: forbidden field`);
      if (mode === 'auth' && UNKNOWN_PRIVATE_KEY.test(key)) errors.push(`${location}.${key}: unknown private field`);
      if (mode === 'auth' && (ARTIFACT_KEY.test(key) || /^frameMetrics$/i.test(key))) errors.push(`${location}.${key}: private authenticated frame data`);
      walk(child, `${location}.${key}`);
    }
  };
  walk(value, '$');
  return { mode, errors: [...new Set(errors)].slice(0, 20) };
}

export function assertExportPrivacy(value: unknown, mode: 'public' | 'auth'): void {
  const validation = validateAuthenticatedExport(value, mode);
  if (validation.errors.length) throw new Error(`Export privacy validation failed (${validation.errors.join('; ')})`);
}

export function sanitizePrivacyError(error: unknown): string {
  return maskText(String(error instanceof Error ? error.message : error)).replace(/\s+/g, ' ').slice(0, 500);
}

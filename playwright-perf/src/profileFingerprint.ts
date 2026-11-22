import { createHash } from 'node:crypto';
export function createProfileFingerprint(input: Record<string, unknown>): string { return createHash('sha256').update(JSON.stringify(input, Object.keys(input).sort())).digest('hex').slice(0, 16); }

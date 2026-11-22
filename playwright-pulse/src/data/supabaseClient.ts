import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta as any).env.VITE_SUPABASE_URL;
const rawAnonKey = (import.meta as any).env.VITE_SUPABASE_ANON_KEY;

function normalizeSupabaseProjectUrl(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(rest|auth|storage)\/v1$/i, '');
}

export const SUPABASE_URL = normalizeSupabaseProjectUrl(rawUrl);
export const SUPABASE_ANON_KEY =
  typeof rawAnonKey === 'string' ? rawAnonKey.trim() : '';

export const MONITOR_ASSETS_BUCKET = 'monitor-assets';

let clientInstance: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

/** Creates a short-lived URL for an asset in the private monitor bucket. */
export async function getSupabaseStorageUrl(relPath: string): Promise<string> {
  const cleanPath = relPath.replace(/^\/+/, '');
  const sb = getSupabaseClient();
  if (!sb) {
    return cleanPath;
  }
  const { data, error } = await sb.storage
    .from(MONITOR_ASSETS_BUCKET)
    .createSignedUrl(cleanPath, 60 * 60);
  if (error || !data?.signedUrl) return cleanPath;
  return data.signedUrl;
}

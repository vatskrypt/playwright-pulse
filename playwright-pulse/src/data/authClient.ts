import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

export interface AuthStatusResponse {
  authEnabled: boolean;
  authenticated: boolean;
  mode: 'supabase' | 'server' | 'static';
  hasLocalRunner: boolean;
  userEmail?: string;
}

const STATIC_STORAGE_KEY = "pulse_dashboard_static_session";
// Default SHA-256 hash for "vestmind2026" when running purely statically without Supabase or Vite backend
const DEFAULT_STATIC_HASH =
  "a59f613adf8087abd36a81dc28c5403081b5a8212ce7be7c60b5a0980e79ba58";

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return text;
}

async function getExpectedStaticHash(): Promise<string> {
  const envPass = (import.meta as any)?.env?.VITE_DASHBOARD_PASSCODE;
  if (typeof envPass === "string" && envPass.trim().length > 0) {
    return sha256Hex(envPass.trim());
  }
  return DEFAULT_STATIC_HASH;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get("content-type") || "";
  return ct.includes("application/json");
}

function isLocalOnlyMode(): boolean {
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('localOnly') === '1') return true;
  return String((import.meta as { env?: Record<string, unknown> }).env?.VITE_LOCAL_ONLY ?? '').toLowerCase() === 'true';
}

async function isApprovedSupabaseUser(userId: string): Promise<boolean> {
  const sb = getSupabaseClient();
  if (!sb) return false;
  const { data, error } = await sb
    .from('profiles')
    .select('approved')
    .eq('id', userId)
    .maybeSingle();
  return !error && data?.approved === true;
}

async function detectLocalRunnerServer(): Promise<{
  available: boolean;
  authEnabled: boolean;
  authenticated: boolean;
}> {
  try {
    const res = await fetch("/api/auth/status", {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (res.ok && isJsonResponse(res)) {
      const data = await res.json();
      return {
        available: true,
        authEnabled: Boolean(data.authEnabled),
        authenticated: Boolean(data.authenticated),
      };
    }
  } catch {
    // Not running on local Vite dev server
  }
  return { available: false, authEnabled: true, authenticated: false };
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const localServer = await detectLocalRunnerServer();
  // Local-only fixtures and static dashboard runs must not consult Supabase,
  // including for the access gate. The local runner status is authoritative.
  const sb = isLocalOnlyMode() ? null : getSupabaseClient();

  if (sb && isSupabaseConfigured()) {
    const { data, error } = await sb.auth.getSession();
    const session = !error ? data.session : null;
    const approved = session?.user ? await isApprovedSupabaseUser(session.user.id) : false;
    return {
      authEnabled: true,
      authenticated: approved,
      mode: 'supabase',
      hasLocalRunner: localServer.available,
      userEmail: session?.user?.email ?? undefined,
    };
  }

  if (localServer.available) {
    return {
      authEnabled: localServer.authEnabled,
      authenticated: localServer.authenticated,
      mode: 'server',
      hasLocalRunner: true,
    };
  }

  // Static fallback when neither Supabase nor local /api/auth/status middleware is active
  const expectedHash = await getExpectedStaticHash();
  const savedHash =
    localStorage.getItem(STATIC_STORAGE_KEY) ||
    sessionStorage.getItem(STATIC_STORAGE_KEY);
  return {
    authEnabled: true,
    authenticated: savedHash === expectedHash,
    mode: "static",
    hasLocalRunner: false,
  };
}

export async function submitEmailPasswordAuth(
  email: string,
  password: string,
  intent: 'signin' | 'signup'
): Promise<{
  success: boolean;
  error?: string;
  infoMessage?: string;
  userEmail?: string;
}> {
  const sb = getSupabaseClient();
  if (!sb) {
    return {
      success: false,
      error:
        'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    };
  }

  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail || !password) {
    return {
      success: false,
      error: 'Please enter both email and password.',
    };
  }

  if (intent === 'signup') {
    const { data, error } = await sb.auth.signUp({
      email: trimmedEmail,
      password,
    });

    if (error) {
      return {
        success: false,
        error: error.message,
      };
    }

    if (data.session) {
      await sb.auth.signOut();
      return {
        success: false,
        infoMessage: 'Account created. Ask the dashboard administrator to approve it before signing in.',
      };
    }

    return {
      success: false,
      infoMessage:
        'Account created! Check your email inbox to confirm your address, then sign in (or disable "Confirm email" in Supabase Auth → Providers → Email for instant access).',
    };
  }

  const { data, error } = await sb.auth.signInWithPassword({
    email: trimmedEmail,
    password,
  });

  if (error || !data.session) {
    return {
      success: false,
      error: error?.message || 'Invalid email or password.',
    };
  }

  if (!(await isApprovedSupabaseUser(data.session.user.id))) {
    await sb.auth.signOut();
    return {
      success: false,
      error: 'This account is awaiting dashboard access approval.',
    };
  }

  return {
    success: true,
    userEmail: data.user?.email ?? trimmedEmail,
  };
}

export async function submitPasscodeLogin(
  passcode: string,
  rememberMe: boolean,
): Promise<{ success: boolean; error?: string; mode: "server" | "static" }> {
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ passcode, rememberMe }),
    });

    if (isJsonResponse(res)) {
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, mode: "server" };
      }
      return {
        success: false,
        error: data.error || "Incorrect access passcode.",
        mode: "server",
      };
    }
  } catch {
    // Static fallback below
  }

  const expectedHash = await getExpectedStaticHash();
  const inputHash = await sha256Hex(passcode.trim());
  if (inputHash === expectedHash) {
    if (rememberMe) {
      localStorage.setItem(STATIC_STORAGE_KEY, inputHash);
    } else {
      sessionStorage.setItem(STATIC_STORAGE_KEY, inputHash);
    }
    return { success: true, mode: "static" };
  }

  return {
    success: false,
    error: "Incorrect access passcode. Please try again.",
    mode: "static",
  };
}

export async function logoutDashboard(): Promise<void> {
  localStorage.removeItem(STATIC_STORAGE_KEY);
  sessionStorage.removeItem(STATIC_STORAGE_KEY);

  const sb = getSupabaseClient();
  if (sb) {
    try {
      await sb.auth.signOut();
    } catch {
      // Ignore signout error
    }
  }

  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { Accept: "application/json" },
    });
  } catch {
    // Ignore if static mode
  }
}

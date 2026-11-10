export interface AuthStatusResponse {
  authEnabled: boolean;
  authenticated: boolean;
  mode: 'server' | 'static';
}

const STATIC_STORAGE_KEY = 'pulse_dashboard_static_session';
// Default SHA-256 hash for "vestmind2026" when running purely statically without Vite backend
const DEFAULT_STATIC_HASH =
  'a59f613adf8087abd36a81dc28c5403081b5a8212ce7be7c60b5a0980e79ba58';

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return text;
}

async function getExpectedStaticHash(): Promise<string> {
  const envPass = (import.meta as any)?.env?.VITE_DASHBOARD_PASSCODE;
  if (typeof envPass === 'string' && envPass.trim().length > 0) {
    return sha256Hex(envPass.trim());
  }
  return DEFAULT_STATIC_HASH;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json');
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  try {
    const res = await fetch('/api/auth/status', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });

    if (res.ok && isJsonResponse(res)) {
      const data = await res.json();
      return {
        authEnabled: Boolean(data.authEnabled),
        authenticated: Boolean(data.authenticated),
        mode: 'server',
      };
    }
  } catch {
    // Network / static fallback
  }

  // Static fallback when /api/auth/status middleware is unavailable
  const expectedHash = await getExpectedStaticHash();
  const savedHash =
    localStorage.getItem(STATIC_STORAGE_KEY) ||
    sessionStorage.getItem(STATIC_STORAGE_KEY);
  return {
    authEnabled: true,
    authenticated: savedHash === expectedHash,
    mode: 'static',
  };
}

export async function submitPasscodeLogin(
  passcode: string,
  rememberMe: boolean
): Promise<{ success: boolean; error?: string; mode: 'server' | 'static' }> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ passcode, rememberMe }),
    });

    if (isJsonResponse(res)) {
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, mode: 'server' };
      }
      return {
        success: false,
        error: data.error || 'Incorrect access passcode.',
        mode: 'server',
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
    return { success: true, mode: 'static' };
  }

  return {
    success: false,
    error: 'Incorrect access passcode. Please try again.',
    mode: 'static',
  };
}

export async function logoutDashboard(): Promise<void> {
  localStorage.removeItem(STATIC_STORAGE_KEY);
  sessionStorage.removeItem(STATIC_STORAGE_KEY);
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
  } catch {
    // Ignore if static mode
  }
}

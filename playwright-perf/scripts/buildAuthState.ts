/**
 * @file scripts/buildAuthState.ts
 *
 * Alternative to saveAuth.ts:
 * Reads `VEST_TOKEN` from `.env` (gitignored, never logged or printed) and generates
 * `.auth/vest.json` containing the required `vestmindSSOToken` and `portfolioPulseToken`
 * localStorage entries for origin `https://vestmind.in`.
 *
 * SECURITY RULE: Never log, print, or expose token values.
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load variables from .env if present
dotenv.config();

// Target all output locations used across playwright-perf, playwright-pulse, and root
const OUTPUT_PATHS = [
  path.resolve(process.cwd(), '.auth/vest.json'),
  path.resolve(process.cwd(), '../playwright-pulse/.auth/vest.json'),
  path.resolve(process.cwd(), '../.auth/vest.json'),
];
const OUTPUT_PATH = OUTPUT_PATHS[0];

/**
 * Decodes only the `exp` claim from a JWT payload locally without ever logging the token.
 */
function logJwtExpiry(token: string): void {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return;
  }

  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf-8');
    const payload = JSON.parse(payloadJson);
    if (typeof payload?.exp === 'number') {
      const expIso = new Date(payload.exp * 1000).toISOString();
      const remainingSeconds = payload.exp - Math.floor(Date.now() / 1000);
      const remainingHours = (remainingSeconds / 3600).toFixed(1);
      if (remainingSeconds <= 0) {
        console.warn(`[buildAuthState] Warning: JWT is already expired (exp: ${expIso}).`);
      } else {
        console.log(`[buildAuthState] JWT expiry (exp): ${expIso} (~${remainingHours}h remaining).`);
      }
    }
  } catch {
    // Not a readable JSON JWT payload; ignore silently without printing token
  }
}

/**
 * Resolves the serialized JSON string for `vestmindSSOUser` / `portfolioPulseUser`.
 * Accepts a JSON string from `VEST_USER` (or `vestmindSSOUser` / `portfolioPulseUser` in `.env`),
 * or derives the user object from the JWT payload if a JWT or no explicit JSON is provided.
 */
function resolveUserJson(rawUserEnv: string | undefined, token: string): string | null {
  const candidate = rawUserEnv?.trim();
  if (candidate) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') {
        return JSON.stringify(parsed);
      }
    } catch {
      const candParts = candidate.split('.');
      if (candParts.length === 3) {
        try {
          const payload = JSON.parse(Buffer.from(candParts[1], 'base64url').toString('utf-8'));
          const { iat, exp, ...userClaims } = payload;
          return JSON.stringify(userClaims);
        } catch {
          // Fall through to token payload
        }
      }
    }
  }

  const parts = token.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
      const { iat, exp, ...userClaims } = payload;
      return JSON.stringify(userClaims);
    } catch {
      return null;
    }
  }

  return candidate || null;
}

function main() {
  const token = (
    process.env.VEST_TOKEN ||
    process.env.vestmindSSOToken ||
    process.env.portfolioPulseToken
  )?.trim();

  if (!token) {
    console.error('[buildAuthState] Error: VEST_TOKEN environment variable is missing or empty.');
    console.error('Please define VEST_TOKEN and VEST_USER in your local .env file (which is gitignored):');
    console.error('  VEST_TOKEN="<your-session-token>"');
    console.error('  VEST_USER=\'{"id":"...","email":"..."}\'');
    console.error('Then re-run:');
    console.error('  npm run auth:build\n');
    process.exit(1);
  }

  const rawUserEnv =
    process.env.VEST_USER ||
    process.env.vestmindSSOUser ||
    process.env.portfolioPulseUser;
  const userJson = resolveUserJson(rawUserEnv, token);

  // Ensure .auth directory exists
  const authDir = path.dirname(OUTPUT_PATH);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }

  const localStorageEntries: { name: string; value: string }[] = [
    {
      name: 'vestmindSSOToken',
      value: token,
    },
    {
      name: 'portfolioPulseToken',
      value: token,
    },
  ];

  if (userJson) {
    localStorageEntries.push(
      {
        name: 'vestmindSSOUser',
        value: userJson,
      },
      {
        name: 'portfolioPulseUser',
        value: userJson,
      }
    );
  }

  const authState = {
    cookies: [],
    origins: [
      {
        origin: 'https://vestmind.in',
        localStorage: localStorageEntries,
      },
    ],
  };

  const content = JSON.stringify(authState, null, 2);
  for (const outPath of OUTPUT_PATHS) {
    try {
      const dir = path.dirname(outPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(outPath, content, 'utf-8');
      const stat = fs.statSync(outPath);
      console.log(`[buildAuthState] Successfully created ${outPath} (${stat.size} bytes).`);
    } catch (err: any) {
      console.warn(`[buildAuthState] Warning: could not write to ${outPath}:`, err?.message || err);
    }
  }

  const configuredKeys = localStorageEntries.map((e) => e.name).join(', ');
  console.log(`[buildAuthState] Configured localStorage keys: ${configuredKeys} for https://vestmind.in.`);
  console.log(`[buildAuthState] Configured localStorage keys: ${configuredKeys} for https://vestmind.in.`);
  logJwtExpiry(token);
}

main();

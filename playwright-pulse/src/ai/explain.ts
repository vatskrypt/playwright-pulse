import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AiPayload } from './buildPayload';
import { AI_RESPONSE_SCHEMA, PROMPT_VERSION, SYSTEM_PROMPT } from './prompt';
import { buildProviders, readAiEnvConfig, type AiEnvConfig } from './providers';
import { SlidingWindowRateLimiter } from './rateLimiter';
import { parseAndValidateAiOutput } from './schema';
import { applyAiGuards } from './guards';
import { AiProviderError, type AiExplainMeta, type AiExplainOutput, type AiProvider, type ExplainResult } from './types';

interface CachedEntry {
  data: AiExplainOutput;
  meta: Omit<AiExplainMeta, 'cached'>;
  payload?: AiPayload;
}

export interface ExplainOptions {
  force?: boolean;
  cacheOnly?: boolean;
  env?: Record<string, string | undefined>;
  providers?: AiProvider[];
  rateLimiter?: SlidingWindowRateLimiter;
  sleep?: (ms: number) => Promise<void>;
}

const inFlight = new Map<string, Promise<ExplainResult>>();
let defaultLimiter: SlidingWindowRateLimiter | null = null;
let defaultLimiterRpm = 0;

function getDefaultLimiter(rpm: number): SlidingWindowRateLimiter {
  if (!defaultLimiter || defaultLimiterRpm !== rpm) {
    defaultLimiter = new SlidingWindowRateLimiter(rpm);
    defaultLimiterRpm = rpm;
  }
  return defaultLimiter;
}

export function computePayloadHash(payload: AiPayload, model: string, promptVersion = PROMPT_VERSION): string {
  return createHash('sha256')
    .update(JSON.stringify({ payload, model, promptVersion }))
    .digest('hex');
}

async function readCache(cacheDir: string, hash: string): Promise<CachedEntry | null> {
  try {
    const raw = await fs.readFile(path.join(cacheDir, `${hash}.json`), 'utf8');
    const parsed = JSON.parse(raw) as CachedEntry;
    if (parsed && parsed.data && parsed.meta) return parsed;
    return null;
  } catch {
    return null;
  }
}

async function writeCache(cacheDir: string, hash: string, entry: CachedEntry): Promise<void> {
  try {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, `${hash}.json`), JSON.stringify(entry, null, 2), 'utf8');
  } catch {
    // Cache write failure is non-fatal
  }
}

async function callProviderWithRetry(
  provider: AiProvider,
  userPrompt: string,
  sleep: (ms: number) => Promise<void>
): Promise<string> {
  try {
    return await provider.generate({
      system: SYSTEM_PROMPT,
      user: userPrompt,
      schema: AI_RESPONSE_SCHEMA,
    });
  } catch (err) {
    if (err instanceof AiProviderError && (err.reason === 'timeout' || err.reason === 'unavailable')) {
      await sleep(500);
      return await provider.generate({
        system: SYSTEM_PROMPT,
        user: userPrompt,
        schema: AI_RESPONSE_SCHEMA,
      });
    }
    throw err;
  }
}

export async function explainPage(
  payload: AiPayload,
  options: ExplainOptions = {}
): Promise<ExplainResult> {
  const config: AiEnvConfig = readAiEnvConfig(options.env);
  const providers = options.providers ?? buildProviders(config);

  if (!config.enabled || providers.length === 0 || !config.model) {
    return { ok: false, reason: 'disabled', message: 'Set GEMINI_API_KEY and GEMINI_MODEL to enable AI Explain.' };
  }

  const hash = computePayloadHash(payload, config.model, PROMPT_VERSION);

  if (!options.force) {
    const cached = await readCache(config.cacheDir, hash);
    if (cached) {
      return {
        ok: true,
        data: cached.data,
        meta: { ...cached.meta, cached: true },
      };
    }
  }

  if (options.cacheOnly) {
    return { ok: false, reason: 'unavailable', message: 'No cached AI explanation yet.' };
  }

  const existing = inFlight.get(hash);
  if (existing) {
    return existing;
  }

  const runPromise = (async (): Promise<ExplainResult> => {
    try {
      const limiter = options.rateLimiter ?? getDefaultLimiter(config.maxRequestsPerMinute);
      const rateCheck = limiter.checkAndConsume();
      if (!rateCheck.allowed) {
        return {
          ok: false,
          reason: 'rate_limited',
          retryAfterSeconds: rateCheck.retryAfterSeconds,
          message: `Rate limit reached. Try again in ${rateCheck.retryAfterSeconds}s.`,
        };
      }

      const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
      const userPrompt = JSON.stringify(payload);
      const validIds = new Set(payload.insights.map((i) => i.id));

      let lastErr: AiProviderError | null = null;

      for (const provider of providers) {
        try {
          const rawText = await callProviderWithRetry(provider, userPrompt, sleep);
          const validated = parseAndValidateAiOutput(rawText, validIds);
          if (!validated) {
            return { ok: false, reason: 'invalid_output', message: 'AI returned invalid or ungrounded output.' };
          }

          const { output: guarded, guardNotes } = applyAiGuards(validated, payload);

          if (options.env?.PULSE_AI_DEBUG_PAYLOAD === '1' || process.env.PULSE_AI_DEBUG_PAYLOAD === '1') {
            try {
              await fs.mkdir(config.cacheDir, { recursive: true });
              await fs.writeFile(
                path.join(config.cacheDir, `${hash}.payload.json`),
                JSON.stringify(payload, null, 2),
                'utf8'
              );
            } catch {
              // Non-fatal
            }
          }

          const meta: Omit<AiExplainMeta, 'cached'> = {
            model: config.model!,
            provider: provider.name,
            generatedAt: new Date().toISOString(),
            payloadHash: hash,
            promptVersion: PROMPT_VERSION,
            profile: `${payload.profile.browser}${payload.profile.throttled ? ' (throttled)' : ''}`,
            guardNotes,
          };
          await writeCache(config.cacheDir, hash, { data: guarded, meta, payload });
          return { ok: true, data: guarded, meta: { ...meta, cached: false } };
        } catch (err) {
          if (err instanceof AiProviderError) {
            lastErr = err;
            if (err.reason === 'auth') {
              return { ok: false, reason: 'auth', message: 'Authentication failed. Check GEMINI_API_KEY.' };
            }
            if (err.reason === 'rate_limited') {
              return {
                ok: false,
                reason: 'rate_limited',
                retryAfterSeconds: err.retryAfterSeconds,
                message: err.retryAfterSeconds
                  ? `Provider rate limited. Retry in ${err.retryAfterSeconds}s.`
                  : 'Provider rate limited. Please try again shortly.',
              };
            }
            continue;
          }
          lastErr = new AiProviderError('unavailable', 'Unexpected provider failure');
        }
      }

      return {
        ok: false,
        reason: lastErr?.reason ?? 'unavailable',
        retryAfterSeconds: lastErr?.retryAfterSeconds,
        message: lastErr?.message ?? 'AI provider unavailable.',
      };
    } catch {
      return { ok: false, reason: 'unavailable', message: 'AI explanation failed unexpectedly.' };
    } finally {
      inFlight.delete(hash);
    }
  })();

  inFlight.set(hash, runPromise);
  return runPromise;
}

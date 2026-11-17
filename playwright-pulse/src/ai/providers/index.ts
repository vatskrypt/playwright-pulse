import type { AiProvider } from '../types';
import { GeminiProvider } from './gemini';

export interface AiEnvConfig {
  enabled: boolean;
  apiKey?: string;
  model?: string;
  maxRequestsPerMinute: number;
  cacheDir: string;
  timeoutMs: number;
  projectContext?: string;
}

export function readAiEnvConfig(env: Record<string, string | undefined> = process.env): AiEnvConfig {
  const apiKey = env.GEMINI_API_KEY?.trim() || undefined;
  const model = env.GEMINI_MODEL?.trim() || undefined;
  const enabledFlag = env.PULSE_AI_ENABLED?.trim().toLowerCase();
  const enabled = Boolean(apiKey && model && enabledFlag !== 'false' && enabledFlag !== '0');

  const rpmRaw = Number(env.PULSE_AI_MAX_REQUESTS_PER_MINUTE);
  const maxRequestsPerMinute = Number.isFinite(rpmRaw) && rpmRaw > 0 ? Math.floor(rpmRaw) : 8;

  const timeoutRaw = Number(env.PULSE_AI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.floor(timeoutRaw) : 60_000;

  const cacheDir = env.PULSE_AI_CACHE_DIR?.trim() || '.pulse-cache/ai';
  const projectContext = env.PULSE_AI_PROJECT_CONTEXT?.trim() || undefined;

  return {
    enabled,
    apiKey,
    model,
    maxRequestsPerMinute,
    cacheDir,
    timeoutMs,
    projectContext,
  };
}

export function buildProviders(config: AiEnvConfig): AiProvider[] {
  if (!config.enabled || !config.apiKey || !config.model) {
    return [];
  }

  return [
    new GeminiProvider({
      apiKey: config.apiKey,
      model: config.model,
      timeoutMs: config.timeoutMs,
    }),
  ];
}

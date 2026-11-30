import { AiProviderError, type AiGenerateInput, type AiProvider } from '../types';

export interface GeminiProviderOptions {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  maxOutputTokens?: number;
  fetchImpl?: typeof fetch;
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    const diff = Math.ceil((dateMs - Date.now()) / 1000);
    return diff > 0 ? diff : undefined;
  }
  return undefined;
}

export class GeminiProvider implements AiProvider {
  readonly name: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxOutputTokens: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.name = `gemini:${options.model}`;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.maxOutputTokens = options.maxOutputTokens ?? 4096;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generate(input: AiGenerateInput): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: input.system }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: input.user }, ...(input.image ? [{ inlineData: { mimeType: input.image.mimeType, data: input.image.data } }] : [])],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: this.maxOutputTokens,
            responseMimeType: 'application/json',
            responseSchema: input.schema,
          },
        }),
        signal: input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(this.timeoutMs)]) : AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (input.signal?.aborted) throw new AiProviderError('unavailable', 'Generation cancelled');
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new AiProviderError('timeout', `Gemini request timed out after ${this.timeoutMs}ms`);
      }
      throw new AiProviderError('unavailable', 'Failed to reach Gemini API');
    }

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
        throw new AiProviderError('rate_limited', 'Gemini API rate limit exceeded', retryAfter);
      }
      if (response.status === 401 || response.status === 403) {
        throw new AiProviderError('auth', 'Gemini API authentication failed');
      }
      if (response.status >= 500) {
        throw new AiProviderError('unavailable', `Gemini API server error (${response.status})`);
      }
      throw new AiProviderError('unavailable', `Gemini API error (${response.status})`);
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new AiProviderError('unavailable', 'Invalid JSON envelope from Gemini API');
    }

    const candidates = (json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })?.candidates;
    const text = candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== 'string' || text.trim().length === 0) {
      throw new AiProviderError('unavailable', 'Empty response from Gemini API');
    }

    return text;
  }
}

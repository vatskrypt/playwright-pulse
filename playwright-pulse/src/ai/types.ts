export type JsonSchema = Record<string, unknown>;

export interface AiGenerateInput {
  system: string;
  user: string;
  schema: JsonSchema;
  signal?: AbortSignal;
  image?: { mimeType: 'image/png'; data: string };
}

export interface AiProvider {
  name: string;
  generate(input: AiGenerateInput): Promise<string>;
}

export type AiErrorReason =
  | 'disabled'
  | 'rate_limited'
  | 'auth'
  | 'timeout'
  | 'invalid_output'
  | 'unavailable';

export class AiProviderError extends Error {
  readonly reason: Exclude<AiErrorReason, 'disabled' | 'invalid_output'>;
  readonly retryAfterSeconds?: number;

  constructor(
    reason: Exclude<AiErrorReason, 'disabled' | 'invalid_output'>,
    message: string,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'AiProviderError';
    this.reason = reason;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface UnverifiedSpan {
  text: string;
  start: number;
  end: number;
}

export interface AiRootCause {
  insightIds: string[];
  plainExplanation: string;
  hypothesis: string;
  alternativeHypothesis?: string;
  howToVerify: string;
  confidence: 'high' | 'medium' | 'low';
  cappedConfidence?: boolean;
  unverifiedFigures?: string[];
  unverifiedSpans?: UnverifiedSpan[];
}

export interface AiTopAction {
  plainAction: string;
  action: string;
  insightIds: string[];
  visitorBenefit: string;
  expectedImpact: string;
  effort: 'S' | 'M' | 'L';
  owner: 'developer' | 'designer' | 'devops' | 'content' | 'anyone';
  isEstimate?: boolean;
  unverifiedFigures?: string[];
  unverifiedSpans?: UnverifiedSpan[];
}

export interface AiExplainOutput {
  plainSummary: string;
  technicalSummary: string;
  dataCaveats: string[];
  rootCauses: AiRootCause[];
  topActions: AiTopAction[];
  coverage: {
    addressedInsightIds: string[];
    unaddressedInsightIds: string[];
  };
  summaryUnverifiedFigures?: string[];
  summaryUnverifiedSpans?: UnverifiedSpan[];
}

export interface AiExplainMeta {
  model: string;
  provider: string;
  generatedAt: string;
  cached: boolean;
  payloadHash?: string;
  promptVersion?: string;
  profile?: string;
  guardNotes?: string[];
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
}

export type ExplainResult =
  | { ok: true; data: AiExplainOutput; meta: AiExplainMeta; payload?: unknown }
  | { ok: false; reason: AiErrorReason; retryAfterSeconds?: number; message?: string; payload?: unknown };

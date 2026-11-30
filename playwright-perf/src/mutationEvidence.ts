import type { FlowDefinitionV1 } from './flowSchema.ts';
import type { FlowRun } from './flows.ts';
import { PROHIBITED_MUTATION_URL_PATTERN, type ApprovedNetworkMutation } from './journeyApproval.ts';

export type MutationCandidateStatus = 'blocked' | 'observed' | 'prohibited' | 'telemetry';
export type MutationCandidate = {
  mutation: ApprovedNetworkMutation;
  stepId?: string;
  stepName?: string;
  runId: string;
  observedAt: string;
  flowRevision?: string;
  currentRevision: boolean;
  observedCount: number;
  status: MutationCandidateStatus;
  evidenceSource: 'structured-event' | 'legacy-error';
};

export type MutationEvidenceReport = {
  flowId: string;
  currentRevision: string;
  candidates: MutationCandidate[];
  prohibitedRequests: MutationCandidate[];
  telemetryRequests: MutationCandidate[];
  inspectedRuns: number;
};

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const TELEMETRY_PATTERN = /(?:google-analytics|analytics|telemetry|sentry|datadog|newrelic|segment|mixpanel|amplitude|\/collect\b|\/beacon\b|\/events?\b)/i;
const LEGACY_BLOCKED_REQUEST = /Blocked potentially mutating request:\s*(POST|PUT|PATCH|DELETE)\s+(https?:\/\/[^\s)]+)/i;

function candidateStatus(method: string, url: string, status?: string): MutationCandidateStatus {
  if (status === 'telemetry' || TELEMETRY_PATTERN.test(url)) return 'telemetry';
  if (PROHIBITED_MUTATION_URL_PATTERN.test(url)) return 'prohibited';
  return status === 'blocked' ? 'blocked' : 'observed';
}

function mutationFrom(method: string, urlText: string): ApprovedNetworkMutation | undefined {
  try {
    const url = new URL(urlText);
    return {
      method: method.toUpperCase() as ApprovedNetworkMutation['method'],
      pathPattern: url.pathname,
      allowedOrigin: url.origin,
      purpose: 'Observed during journey execution'
    };
  } catch {
    return undefined;
  }
}

function addCandidate(target: Map<string, MutationCandidate>, candidate: MutationCandidate): void {
  const key = `${candidate.status}:${candidate.mutation.method}:${candidate.mutation.allowedOrigin}:${candidate.mutation.pathPattern}:${candidate.stepId ?? ''}`;
  const existing = target.get(key);
  if (existing) existing.observedCount += candidate.observedCount;
  else target.set(key, candidate);
}

export function suggestApprovedMutations(flow: FlowDefinitionV1, runs: FlowRun[]): MutationEvidenceReport {
  const candidates = new Map<string, MutationCandidate>();
  const prohibited = new Map<string, MutationCandidate>();
  const telemetry = new Map<string, MutationCandidate>();

  for (const run of runs) {
    let structuredMutationFound = false;
    for (const request of run.apiRequests ?? []) {
      const method = request.method.toUpperCase();
      if (!MUTATION_METHODS.has(method)) continue;
      const mutation = mutationFrom(method, request.url);
      if (!mutation) continue;
      const status = candidateStatus(method, request.url, request.status);
      if (status !== 'telemetry') structuredMutationFound = true;
      const step = request.stepId ? flow.steps.find(item => item.id === request.stepId) : undefined;
      const candidate: MutationCandidate = {
        mutation,
        ...(request.stepId ? { stepId: request.stepId } : {}),
        ...(request.stepName || step?.name ? { stepName: request.stepName ?? step?.name } : {}),
        runId: run.id,
        observedAt: request.timestamp || run.startedAt,
        flowRevision: run.definitionRevision,
        currentRevision: run.definitionRevision === flow.revision,
        observedCount: 1,
        status,
        evidenceSource: 'structured-event'
      };
      addCandidate(status === 'prohibited' ? prohibited : status === 'telemetry' ? telemetry : candidates, candidate);
    }

    if (structuredMutationFound) break;
    const evidence: Array<{ detail: string; step?: FlowRun['steps'][number] }> = [
      ...(run.reason ? [{ detail: run.reason }] : []),
      ...run.steps.flatMap(step => step.detail ? [{ detail: step.detail, step }] : [])
    ];
    let legacyMutationFound = false;
    for (const item of evidence) {
      const match = item.detail.match(LEGACY_BLOCKED_REQUEST);
      if (!match) continue;
      const mutation = mutationFrom(match[1], match[2]);
      if (!mutation) continue;
      const status = candidateStatus(match[1], match[2], 'blocked');
      if (status !== 'telemetry') legacyMutationFound = true;
      const sourceStep = item.step;
      const candidate: MutationCandidate = {
        mutation,
        ...(sourceStep ? { stepId: sourceStep.id, stepName: sourceStep.name } : {}),
        runId: run.id,
        observedAt: run.startedAt,
        flowRevision: run.definitionRevision,
        currentRevision: run.definitionRevision === flow.revision,
        observedCount: 1,
        status,
        evidenceSource: 'legacy-error'
      };
      addCandidate(status === 'prohibited' ? prohibited : status === 'telemetry' ? telemetry : candidates, candidate);
    }
    if (legacyMutationFound) break;
  }

  const newestFirst = (a: MutationCandidate, b: MutationCandidate) => b.observedAt.localeCompare(a.observedAt);
  return {
    flowId: flow.id,
    currentRevision: flow.revision,
    candidates: [...candidates.values()].sort(newestFirst),
    prohibitedRequests: [...prohibited.values()].sort(newestFirst),
    telemetryRequests: [...telemetry.values()].sort(newestFirst),
    inspectedRuns: runs.length
  };
}

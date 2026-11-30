import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { FlowDefinitionV1 } from './flowSchema.ts';
import { flowRevision } from './flowValidation.ts';
import { resolveFlowValue, bindFlowValues } from './flowValues.ts';

export type JourneyValueConstraint = { stepId: string; target: string; allowedType: 'numeric' | 'text' | 'enum'; minValue?: number; maxValue?: number; allowedValues?: string[] };
export type ApprovedNetworkMutation = { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; pathPattern: string; allowedOrigin?: string; maxCount?: number; purpose?: string };
export type JourneyApproval = { approvalId: string; flowId: string; revisionSha: string; targetEnv: 'production' | 'staging' | 'local'; targetUrl: string; account: string; approvedBy: string; approvedAt: string; valueConstraints: JourneyValueConstraint[]; allowedOperations: string[]; allowedMutations?: ApprovedNetworkMutation[]; riskClassification: 'safe' | 'low-risk' | 'state-changing' };
export const defaultJourneyApprovalsPath = path.resolve(import.meta.dirname, '..', 'JOURNEY_APPROVALS.json');
export function journeyAccountScope(storageState?: string): string {
  if (!storageState) return 'public';
  const file = path.resolve(import.meta.dirname, '..', storageState);
  if (!fs.existsSync(file)) return 'missing-auth-state';
  return `auth-state-sha256:${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`;
}

export const PROHIBITED_MUTATION_URL_PATTERN = /\b(?:transfer|withdraw|deposit|pay|checkout|order\/place|trade|broker\/link|auth\/password|auth\/otp|account\/delete)\b/i;

export function validateApprovedMutation(mutation: ApprovedNetworkMutation): void {
  if (!mutation || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(mutation.method)) throw new Error('Invalid mutation HTTP method');
  if (!mutation.pathPattern || typeof mutation.pathPattern !== 'string' || !mutation.pathPattern.trim()) throw new Error('Path pattern is required for approved mutation');
  if (PROHIBITED_MUTATION_URL_PATTERN.test(mutation.pathPattern)) throw new Error(`Mutation pattern matches prohibited sensitive operations: ${mutation.pathPattern}`);
  if (mutation.maxCount !== undefined && (!Number.isInteger(mutation.maxCount) || mutation.maxCount <= 0)) throw new Error('Mutation maxCount must be a positive integer');
}

export function createJourneyApproval(flow: FlowDefinitionV1, approvedBy: string, targetUrl: string, account: string, constraints: JourneyValueConstraint[], allowedMutations: ApprovedNetworkMutation[] = []): JourneyApproval {
  if (!approvedBy.trim() || !targetUrl || !account || account === 'missing-auth-state' || flow.lifecycle !== 'reviewed' || flowRevision(flow) !== flow.revision) throw new Error('A saved, reviewed journey, target, valid account state, and approver are required');
  for (const mut of allowedMutations) validateApprovedMutation(mut);
  const bindings = bindFlowValues(flow);
  for (const step of flow.steps) {
    if (step.action?.kind !== 'fill') continue;
    const constraint = constraints.find(item => item.stepId === step.id && item.target === step.action?.target);
    if (!constraint) throw new Error(`Input constraint required for ${step.id}`);
    const initial = String(resolveFlowValue(step.action.value!, bindings));
    const trial: JourneyApproval = { approvalId: '', flowId: flow.id, revisionSha: flow.revision, targetEnv: 'production', targetUrl, account, approvedBy, approvedAt: '', valueConstraints: [constraint], allowedOperations: [step.id], allowedMutations, riskClassification: 'low-risk' };
    const issue = journeyApprovalIssues({ ...flow, steps: [step] }, trial, 'production', targetUrl, account, { [step.id]: initial }).find(item => item.includes('input is outside'));
    if (issue) throw new Error(issue);
  }
  const approval: JourneyApproval = { approvalId: randomUUID(), flowId: flow.id, revisionSha: flow.revision, targetEnv: 'production', targetUrl, account, approvedBy: approvedBy.trim(), approvedAt: new Date().toISOString(), valueConstraints: constraints, allowedOperations: flow.steps.filter(step => step.action && step.action.kind !== 'waitFor').map(step => step.id), allowedMutations, riskClassification: flow.steps.some(step => step.risk === 'state-changing') || allowedMutations.length > 0 ? 'state-changing' : 'low-risk' };
  const issues = journeyApprovalIssues(flow, approval, 'production', targetUrl, account);
  if (issues.length) throw new Error(issues.join('; '));
  return approval;
}

export function readJourneyApprovals(file = defaultJourneyApprovalsPath): JourneyApproval[] {
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(data.approvals)) throw new Error('Invalid journey approval store');
  if (data.approvals.some((item: JourneyApproval) => !item || typeof item.approvalId !== 'string' || typeof item.flowId !== 'string' || !/^[a-f0-9]{64}$/.test(item.revisionSha) || !Array.isArray(item.valueConstraints) || !Array.isArray(item.allowedOperations))) throw new Error('Invalid journey approval record');
  return data.approvals;
}

export function writeJourneyApproval(approval: JourneyApproval, file = defaultJourneyApprovalsPath): void {
  const approvals = readJourneyApprovals(file).filter(item => item.flowId !== approval.flowId || item.targetEnv !== approval.targetEnv || item.account !== approval.account);
  approvals.push(approval);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temporary, JSON.stringify({ approvals }, null, 2) + '\n', { flag: 'wx' }); fs.renameSync(temporary, file); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}

export function matchesPathPattern(pattern: string, pathname: string): boolean {
  if (pattern === pathname || pattern === '*') return true;
  if (pattern.endsWith('/**')) {
    const prefix = pattern.slice(0, -3);
    return pathname === prefix || pathname.startsWith(prefix + '/');
  }
  if (pattern.endsWith('/*')) {
    const prefix = pattern.slice(0, -2);
    if (!pathname.startsWith(prefix + '/')) return false;
    const rest = pathname.slice(prefix.length + 1);
    return !rest.includes('/');
  }
  return false;
}

export function isMutationPermitted(
  method: string,
  urlStr: string,
  boundaryUrl: string,
  allowedMutations: ApprovedNetworkMutation[] = [],
  invocationCounts: Map<string, number> = new Map()
): { permitted: boolean; reason?: string } {
  const upperMethod = method.toUpperCase() as ApprovedNetworkMutation['method'];
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(upperMethod)) {
    return { permitted: true };
  }
  if (PROHIBITED_MUTATION_URL_PATTERN.test(urlStr)) {
    return { permitted: false, reason: `Mutating request matches prohibited sensitive operation pattern: ${urlStr}` };
  }

  let parsedUrl: URL;
  let parsedBoundary: URL;
  try {
    parsedUrl = new URL(urlStr);
    parsedBoundary = new URL(boundaryUrl);
  } catch {
    return { permitted: false, reason: `Malformed URL: ${urlStr}` };
  }

  for (const mutation of allowedMutations) {
    if (mutation.method !== upperMethod) continue;
    if (mutation.allowedOrigin && mutation.allowedOrigin !== parsedUrl.origin) continue;
    if (!mutation.allowedOrigin && parsedUrl.origin !== parsedBoundary.origin) continue;
    if (!matchesPathPattern(mutation.pathPattern, parsedUrl.pathname)) continue;

    const countKey = `${mutation.method}:${mutation.pathPattern}`;
    const currentCount = invocationCounts.get(countKey) ?? 0;
    if (mutation.maxCount !== undefined && currentCount >= mutation.maxCount) {
      return { permitted: false, reason: `Mutating request exceeded allowed count of ${mutation.maxCount} for ${mutation.method} ${mutation.pathPattern}` };
    }

    invocationCounts.set(countKey, currentCount + 1);
    return { permitted: true };
  }

  return { permitted: false, reason: `No matching allowed mutation found for ${upperMethod} ${parsedUrl.pathname}` };
}

export function journeyApprovalIssues(flow: FlowDefinitionV1, approval: JourneyApproval | undefined, targetEnv: JourneyApproval['targetEnv'], targetUrl: string, account: string, values: Record<string, string> = {}): string[] {
  if (!approval) return ['Journey revision approval is missing'];
  const issues: string[] = [];
  if (approval.flowId !== flow.id || approval.revisionSha !== flow.revision || flowRevision(flow) !== flow.revision) issues.push('Journey definition changed since approval');
  if (approval.targetEnv !== targetEnv || approval.targetUrl !== targetUrl || approval.account !== account) issues.push('Journey target or account differs from approval');
  for (const step of flow.steps) {
    const action = step.action;
    if (!action || action.kind === 'waitFor') continue;
    if (step.risk === 'financial' || step.risk === 'destructive' || step.risk === 'login' || step.risk === 'unknown') issues.push(`${step.id}: prohibited risk classification`);
    if (/\b(?:login|log in|sign in|otp|pin|password|buy|sell|purchase|pay|withdraw|deposit|transfer|trade|broker|delete|remove|destroy|submit|send|publish|upload|checkout)\b/i.test(`${step.name} ${action.target}`)) issues.push(`${step.id}: prohibited action`);
    if (!approval.allowedOperations.includes(step.id)) issues.push(`${step.id}: action is outside approved journey`);
    if (action.kind !== 'fill') continue;
    const constraint = approval.valueConstraints.find(item => item.stepId === step.id && item.target === action.target);
    if (!constraint) { issues.push(`${step.id}: no approved input constraint`); continue; }
    if (constraint.allowedType === 'numeric' && (!Number.isFinite(constraint.minValue) || !Number.isFinite(constraint.maxValue) || constraint.minValue! > constraint.maxValue!)) { issues.push(`${step.id}: invalid numeric approval bounds`); continue; }
    if (constraint.allowedType !== 'numeric' && (!Array.isArray(constraint.allowedValues) || !constraint.allowedValues.length || constraint.allowedValues.some(value => typeof value !== 'string' || !value))) { issues.push(`${step.id}: invalid approved values`); continue; }
    const value = values[step.id];
    if (value === undefined) continue;
    if (constraint.allowedType === 'numeric') {
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()) || !Number.isFinite(Number(value)) || (constraint.minValue !== undefined && Number(value) < constraint.minValue) || (constraint.maxValue !== undefined && Number(value) > constraint.maxValue)) issues.push(`${step.id}: input is outside approved numeric range`);
    } else if (!constraint.allowedValues?.includes(value)) issues.push(`${step.id}: input is outside approved values`);
  }
  return issues;
}

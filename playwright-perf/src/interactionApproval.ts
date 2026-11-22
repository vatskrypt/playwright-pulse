import fs from 'node:fs';
import path from 'node:path';
import type { InteractionConfig } from './types.ts';

export interface ApprovedInteraction {
  id: string; approval: 'approved'; page: string; variant: 'public' | 'auth'; selector: string; frame: string; action: InteractionConfig['action']; expectedState: NonNullable<InteractionConfig['expectedState']>; productionEligible: true; allowedOperations: string[]; prohibitedOperations: string[]; safety: 'read-only' | 'changes-ui-state';
}
export interface ApprovalDecision { allowed: boolean; reason?: string; interaction?: ApprovedInteraction; }
function isApproval(value: any): value is ApprovedInteraction { const e = value?.expectedState; const allowed = value?.allowedOperations; const prohibited = value?.prohibitedOperations; return value && value.approval === 'approved' && typeof value.id === 'string' && value.id.trim() && typeof value.page === 'string' && (value.variant === 'public' || value.variant === 'auth') && typeof value.selector === 'string' && value.selector.trim() && typeof value.frame === 'string' && ['main', 'frame-pulse', 'frame-master'].some(f => value.frame === f || value.frame.startsWith(`${f} `)) && ['click', 'type', 'hover', 'scroll', 'press'].includes(value.action) && e && typeof e.selector === 'string' && e.selector.trim() && ['visible', 'hidden', 'checked', 'selected', 'expanded'].includes(e.state) && value.productionEligible === true && Array.isArray(allowed) && allowed.length > 0 && allowed.every((x: any) => typeof x === 'string' && x.trim()) && Array.isArray(prohibited) && prohibited.every((x: any) => typeof x === 'string' && x.trim()) && !allowed.some((x: string) => prohibited.includes(x)) && ['read-only', 'changes-ui-state'].includes(value.safety); }
function validateApprovals(approvals: unknown[]): ApprovedInteraction[] { const ids = new Set<string>(); return approvals.map((c: any) => { if (!isApproval(c) || ids.has(c.id)) throw new Error(`Invalid or duplicate approved interaction: ${c?.id || 'unknown'}`); ids.add(c.id); return c; }); }
export function loadInteractionApprovals(file = path.resolve('INTERACTION_APPROVAL.json')): ApprovedInteraction[] { const raw = JSON.parse(fs.readFileSync(file, 'utf8')); return validateApprovals((raw.candidates || []).filter((c: any) => c.approval === 'approved' || c.productionEligible === true)); }
export function authorizeInteraction(input: { id: string; page: string; variant: 'public' | 'auth'; selector: string; frame: string; action: InteractionConfig['action']; operation: string; expectedState?: InteractionConfig['expectedState']; }, approvals = loadInteractionApprovals()): ApprovalDecision {
  let valid: ApprovedInteraction[]; try { valid = validateApprovals(approvals); } catch (error) { return { allowed: false, reason: String(error instanceof Error ? error.message : error) }; }
  const match = valid.find(a => a.id === input.id);
  if (!match) return { allowed: false, reason: 'Interaction is not explicitly approved for production.' };
  for (const key of ['page', 'variant', 'selector', 'frame', 'action'] as const) if (match[key] !== input[key]) return { allowed: false, reason: `Approved interaction mismatch: ${key}` };
  if (!match.allowedOperations.includes(input.operation)) return { allowed: false, reason: 'Requested operation is outside the approved scope.' };
  if (!input.expectedState || JSON.stringify(input.expectedState) !== JSON.stringify(match.expectedState)) return { allowed: false, reason: 'Expected-state assertion does not match the approved definition.' };
  return { allowed: true, interaction: match };
}
export async function executeApprovedInteraction(input: Parameters<typeof authorizeInteraction>[0], executor: (approval: ApprovedInteraction) => Promise<void>, approvals = loadInteractionApprovals()): Promise<ApprovalDecision> { const decision = authorizeInteraction(input, approvals); if (!decision.allowed || !decision.interaction) return decision; await executor(decision.interaction); return decision; }

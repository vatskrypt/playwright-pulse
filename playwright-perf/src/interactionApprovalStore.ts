import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

type Mode = 'public' | 'auth';
type ApprovalState = 'approved' | 'pending' | 'missing';

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stable((value as any)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function approvalReason(interaction: any, candidate: any, pageId: string, mode: Mode): string | null {
  if (!interaction.approvalId) return 'This configured step has no approval ID.';
  if (!candidate) return 'No matching candidate exists in INTERACTION_APPROVAL.json.';
  if (candidate.page !== pageId || candidate.variant !== mode) return 'Candidate page or variant does not match.';
  if (candidate.action !== interaction.action || candidate.selector !== interaction.selector || candidate.frame !== (interaction.frame || 'main')) return 'Candidate action, selector, or frame differs from pages.json.';
  if (!candidate.expectedState || typeof candidate.expectedState !== 'object' || stable(candidate.expectedState) !== stable(interaction.expectedState)) return 'A matching structured expected-state assertion is required.';
  if (!['read-only', 'changes-ui-state'].includes(candidate.safety || candidate.risk)) return 'A valid safety classification is required.';
  if (!Array.isArray(candidate.allowedOperations) || !candidate.allowedOperations.length || !candidate.allowedOperations.includes(interaction.operation)) return 'The allowed operation must explicitly include this configured step.';
  if (!Array.isArray(candidate.prohibitedOperations)) return 'A prohibited-operations list is required (it may be empty).';
  return null;
}

export function listInteractionApprovalEntries(pageId: string, mode: Mode, pagesPath: string, approvalsPath: string) {
  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  const definition = pages.find((page: any) => page.id === pageId);
  const variant = definition?.variants?.[mode];
  if (!definition || !variant) throw new Error(`Page "${pageId}" has no ${mode} variant.`);
  const approvals = fs.existsSync(approvalsPath)
    ? JSON.parse(fs.readFileSync(approvalsPath, 'utf8'))
    : { candidates: [] };
  const candidates = Array.isArray(approvals.candidates) ? approvals.candidates : [];

  return (variant.interactions || []).map((interaction: any, index: number) => {
    const candidate = candidates.find((item: any) => item.id === interaction.approvalId);
    const reason = approvalReason(interaction, candidate, pageId, mode);
    const status: ApprovalState = candidate?.approval === 'approved' && candidate?.productionEligible === true ? 'approved' : candidate ? 'pending' : 'missing';
    return {
      interaction,
      index,
      status,
      canApprove: !reason,
      reason,
      safety: candidate?.safety || candidate?.risk || null,
      allowedOperations: candidate?.allowedOperations || [],
      prohibitedOperations: candidate?.prohibitedOperations || [],
      candidateReason: candidate?.reason || null,
    };
  });
}

function writeJsonAtomic(filePath: string, value: unknown) {
  const tempPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
}

/** Create a pending review record for a configured step that predates approval IDs. */
export function prepareInteractionApproval(
  pageId: string,
  mode: Mode,
  index: number,
  expectedStateInput: unknown,
  pagesPath: string,
  approvalsPath: string,
  closeActionInput?: unknown,
  preconditionsInput?: unknown,
  preconditionInteractionIdInput?: string | null,
) {
  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  const page = pages.find((item: any) => item.id === pageId);
  const variant = page?.variants?.[mode];
  const interaction = variant?.interactions?.[index];
  if (!interaction) throw new Error('Configured interaction was not found for this page and variant.');

  const expectedState = expectedStateInput ?? interaction.expectedState;
  if (!expectedState || typeof expectedState !== 'object' || Array.isArray(expectedState)) {
    throw new Error('Choose an expected result before preparing this interaction for approval.');
  }
  const assertion = expectedState as Record<string, unknown>;
  const allowedStates = new Set(['visible', 'hidden', 'checked', 'selected', 'expanded']);
  if (typeof assertion.selector !== 'string' || !assertion.selector.trim() || typeof assertion.state !== 'string' || !allowedStates.has(assertion.state)) {
    throw new Error('Expected result needs a selector and a supported state (visible, hidden, checked, selected, or expanded).');
  }
  if (assertion.text !== undefined && typeof assertion.text !== 'string') throw new Error('Expected text must be a string.');
  if (assertion.value !== undefined && typeof assertion.value !== 'string') throw new Error('Expected value must be a string.');

  if (closeActionInput !== undefined) {
    if (closeActionInput && typeof closeActionInput === 'object') {
      interaction.closeAction = closeActionInput;
    } else if (closeActionInput === null) {
      delete interaction.closeAction;
    }
  }

  if (preconditionsInput !== undefined) {
    if (Array.isArray(preconditionsInput) && preconditionsInput.length > 0) {
      interaction.preconditions = preconditionsInput;
    } else if (preconditionsInput === null || (Array.isArray(preconditionsInput) && preconditionsInput.length === 0)) {
      delete interaction.preconditions;
    }
  }

  if (preconditionInteractionIdInput !== undefined) {
    if (preconditionInteractionIdInput) {
      interaction.preconditionInteractionId = preconditionInteractionIdInput;
    } else {
      delete interaction.preconditionInteractionId;
    }
  }

  const operation = typeof interaction.operation === 'string' && interaction.operation.trim()
    ? interaction.operation.trim()
    : `${interaction.action} configured target`;
  const frame = interaction.frame || 'main';
  const identity = `${pageId}\n${mode}\n${interaction.name}\n${interaction.action}\n${interaction.selector}\n${frame}`;
  const suffix = createHash('sha256').update(identity).digest('hex').slice(0, 10);
  const approvalId = interaction.approvalId || `${pageId}-${mode}-${suffix}`;

  const approvals = fs.existsSync(approvalsPath)
    ? JSON.parse(fs.readFileSync(approvalsPath, 'utf8'))
    : { status: 'pending-production-approval', generatedFrom: 'config/pages.json', policy: '', candidates: [] };
  if (!Array.isArray(approvals.candidates)) approvals.candidates = [];
  const existing = approvals.candidates.find((candidate: any) => candidate.id === approvalId);
  if (existing && (existing.page !== pageId || existing.variant !== mode || existing.selector !== interaction.selector || existing.action !== interaction.action)) {
    throw new Error(`Approval ID collision for ${approvalId}; no files were changed.`);
  }

  const candidate = existing || {
    id: approvalId,
    page: pageId,
    variant: mode,
    action: interaction.action,
    selector: interaction.selector,
    expectedState: assertion,
    risk: 'changes-ui-state',
    safety: 'changes-ui-state',
    frame,
    approval: 'pending',
    navigation: false,
    allowedOperations: [operation],
    prohibitedOperations: [],
    reason: 'Prepared from the configured step. Review the selector, expected result, and operation scope before approving.',
  };
  if (existing) {
    existing.expectedState = assertion;
    existing.allowedOperations = [operation];
    existing.prohibitedOperations = Array.isArray(existing.prohibitedOperations) ? existing.prohibitedOperations : [];
    existing.safety = existing.safety || existing.risk || 'changes-ui-state';
    existing.risk = existing.risk || existing.safety;
    existing.frame = frame;
    existing.approval = 'pending';
    delete existing.productionEligible;
    delete existing.approvedAt;
  } else {
    approvals.candidates.push(candidate);
  }

  interaction.approvalId = approvalId;
  interaction.expectedState = assertion;
  interaction.operation = operation;
  if (!interaction.pageId) interaction.pageId = pageId;
  if (!interaction.mode) interaction.mode = mode;

  // The candidate is written first; an interrupted update can leave only a harmless pending record.
  writeJsonAtomic(approvalsPath, approvals);
  writeJsonAtomic(pagesPath, pages);
  return listInteractionApprovalEntries(pageId, mode, pagesPath, approvalsPath).find((entry: any) => entry.interaction.approvalId === approvalId);
}

export function getInteractionApprovalChain(
  pageId: string,
  mode: Mode,
  approvalId: string,
  pagesPath: string
): string[] {
  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  const page = pages.find((p: any) => p.id === pageId);
  const interactions = page?.variants?.[mode]?.interactions || [];
  const chain: string[] = [];
  const visited = new Set<string>();

  let currentId: string | undefined = approvalId;
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const item = interactions.find((i: any) => i.approvalId === currentId);
    if (!item) break;
    const preId = item.preconditionInteractionId;
    if (preId && !visited.has(preId)) {
      chain.unshift(preId); // Ancestor first
      currentId = preId;
    } else {
      break;
    }
  }
  return chain;
}

export function setInteractionApproval(
  pageId: string,
  mode: Mode,
  approvalId: string,
  approve: boolean,
  pagesPath: string,
  approvalsPath: string,
  cascadeApprovalIds?: string[]
) {
  const entries = listInteractionApprovalEntries(pageId, mode, pagesPath, approvalsPath);
  const entry = entries.find((item: any) => item.interaction.approvalId === approvalId);
  if (!entry) throw new Error('Configured interaction was not found for this page and variant.');
  if (approve && !entry.canApprove) throw new Error(entry.reason || 'Interaction is not ready for approval.');

  const document = fs.existsSync(approvalsPath)
    ? JSON.parse(fs.readFileSync(approvalsPath, 'utf8'))
    : { status: 'pending-production-approval', generatedFrom: 'config/pages.json', policy: '', candidates: [] };
  if (!Array.isArray(document.candidates)) document.candidates = [];
  const candidate = document.candidates.find((item: any) => item.id === approvalId);
  if (!candidate) throw new Error('Matching approval candidate is missing.');

  const idsToProcess = Array.isArray(cascadeApprovalIds) && cascadeApprovalIds.length > 0
    ? Array.from(new Set([approvalId, ...cascadeApprovalIds]))
    : [approvalId];

  for (const id of idsToProcess) {
    const c = document.candidates.find((item: any) => item.id === id);
    if (c) {
      if (approve) {
        c.approval = 'approved';
        c.productionEligible = true;
        c.safety = c.safety || c.risk || 'changes-ui-state';
        c.risk = c.risk || c.safety;
        c.approvedAt = new Date().toISOString();
      } else if (id === approvalId) {
        c.approval = 'pending';
        delete c.productionEligible;
        delete c.approvedAt;
      }
    }
  }

  const tempPath = path.join(path.dirname(approvalsPath), `.interaction-approval-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, approvalsPath);
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
  return listInteractionApprovalEntries(pageId, mode, pagesPath, approvalsPath).find((item: any) => item.interaction.approvalId === approvalId);
}

export function deleteInteractionConfig(
  pageId: string,
  mode: Mode,
  index: number,
  pagesPath: string,
  approvalsPath: string
) {
  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  const page = pages.find((item: any) => item.id === pageId);
  const variant = page?.variants?.[mode];
  if (!variant || !Array.isArray(variant.interactions) || !variant.interactions[index]) {
    throw new Error('Configured interaction not found at specified index.');
  }

  const removed = variant.interactions.splice(index, 1)[0];
  writeJsonAtomic(pagesPath, pages);

  // If this interaction had an approvalId in INTERACTION_APPROVAL.json, clean it up as well
  if (removed.approvalId && fs.existsSync(approvalsPath)) {
    try {
      const approvals = JSON.parse(fs.readFileSync(approvalsPath, 'utf8'));
      if (Array.isArray(approvals.candidates)) {
        approvals.candidates = approvals.candidates.filter((c: any) => c.id !== removed.approvalId);
        writeJsonAtomic(approvalsPath, approvals);
      }
    } catch {}
  }

  return { success: true, removed };
}

export function reorderInteractionsConfig(
  pageId: string,
  mode: Mode,
  fromIndex: number,
  toIndex: number,
  pagesPath: string
) {
  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  const page = pages.find((item: any) => item.id === pageId);
  const variant = page?.variants?.[mode];
  if (!variant || !Array.isArray(variant.interactions)) {
    throw new Error(`Page "${pageId}" has no ${mode} interactions configured.`);
  }
  if (
    fromIndex < 0 ||
    fromIndex >= variant.interactions.length ||
    toIndex < 0 ||
    toIndex >= variant.interactions.length
  ) {
    throw new Error(`Invalid interaction reorder indices: ${fromIndex} -> ${toIndex}`);
  }

  const [moved] = variant.interactions.splice(fromIndex, 1);
  variant.interactions.splice(toIndex, 0, moved);
  writeJsonAtomic(pagesPath, pages);
  return { success: true, count: variant.interactions.length };
}

export function clearAllInteractionsConfig(
  pageId: string,
  mode: Mode,
  pagesPath: string,
  approvalsPath: string
) {
  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  const page = pages.find((item: any) => item.id === pageId);
  const variant = page?.variants?.[mode];
  if (!variant || !Array.isArray(variant.interactions)) {
    return { success: true, count: 0 };
  }

  const removedIds = variant.interactions.map((i: any) => i.approvalId).filter(Boolean);
  const count = variant.interactions.length;
  variant.interactions = [];
  writeJsonAtomic(pagesPath, pages);

  if (removedIds.length > 0 && fs.existsSync(approvalsPath)) {
    try {
      const approvals = JSON.parse(fs.readFileSync(approvalsPath, 'utf8'));
      if (Array.isArray(approvals.candidates)) {
        approvals.candidates = approvals.candidates.filter((c: any) => !removedIds.includes(c.id));
        writeJsonAtomic(approvalsPath, approvals);
      }
    } catch {}
  }

  return { success: true, count };
}

export function syncInteractionsConfig(
  pageId: string,
  sourceMode: Mode,
  targetMode: Mode,
  pagesPath: string,
  approvalsPath: string
) {
  if (sourceMode === targetMode) {
    throw new Error('Source and target modes must be different.');
  }

  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  const page = pages.find((item: any) => item.id === pageId);
  if (!page || !page.variants) {
    throw new Error(`Page "${pageId}" not found in ${pagesPath}`);
  }

  const sourceVariant = page.variants[sourceMode];
  if (!sourceVariant || !Array.isArray(sourceVariant.interactions) || sourceVariant.interactions.length === 0) {
    throw new Error(`No interactions configured on ${pageId} (${sourceMode}) to sync.`);
  }

  if (!page.variants[targetMode]) {
    throw new Error(`Page "${pageId}" has no ${targetMode} variant.`);
  }

  const targetVariant = page.variants[targetMode];
  const approvalsDoc = fs.existsSync(approvalsPath)
    ? JSON.parse(fs.readFileSync(approvalsPath, 'utf8'))
    : { status: 'pending-production-approval', generatedFrom: 'config/pages.json', policy: '', candidates: [] };
  if (!Array.isArray(approvalsDoc.candidates)) approvalsDoc.candidates = [];

  // Map each source interaction into target interaction and clone candidate
  const idMapping = new Map<string, string>();
  const clonedInteractions: any[] = [];

  for (let idx = 0; idx < sourceVariant.interactions.length; idx++) {
    const src = sourceVariant.interactions[idx];
    const frame = src.frame || 'main';
    const identity = `${pageId}\n${targetMode}\n${src.name}\n${src.action}\n${src.selector}\n${frame}`;
    const suffix = createHash('sha256').update(identity).digest('hex').slice(0, 10);
    const newApprovalId = `${pageId}-${targetMode}-${suffix}`;

    if (src.approvalId) {
      idMapping.set(src.approvalId, newApprovalId);
    }
    const fallbackSrcId = `${pageId}-${sourceMode}-${idx}`;
    idMapping.set(fallbackSrcId, `${pageId}-${targetMode}-${idx}`);

    const cloned: any = {
      ...JSON.parse(JSON.stringify(src)),
      approvalId: newApprovalId,
      pageId,
      mode: targetMode,
    };
    clonedInteractions.push(cloned);
  }

  // Remap preconditionInteractionId links in cloned interactions
  for (const cloned of clonedInteractions) {
    if (cloned.preconditionInteractionId && idMapping.has(cloned.preconditionInteractionId)) {
      cloned.preconditionInteractionId = idMapping.get(cloned.preconditionInteractionId);
    }
  }

  // Sync approval candidates in INTERACTION_APPROVAL.json
  for (const cloned of clonedInteractions) {
    const srcCandidate = approvalsDoc.candidates.find(
      (c: any) => c.page === pageId && c.variant === sourceMode && c.selector === cloned.selector && c.action === cloned.action
    );

    const existingTargetIndex = approvalsDoc.candidates.findIndex((c: any) => c.id === cloned.approvalId);
    const candidateData: any = {
      id: cloned.approvalId,
      page: pageId,
      variant: targetMode,
      action: cloned.action,
      selector: cloned.selector,
      expectedState: cloned.expectedState,
      risk: srcCandidate?.risk || srcCandidate?.safety || 'changes-ui-state',
      safety: srcCandidate?.safety || srcCandidate?.risk || 'changes-ui-state',
      frame: cloned.frame || 'main',
      approval: srcCandidate?.approval === 'approved' ? 'approved' : 'pending',
      navigation: false,
      allowedOperations: srcCandidate?.allowedOperations || [cloned.operation || `${cloned.action} configured target`],
      prohibitedOperations: srcCandidate?.prohibitedOperations || [],
      reason: srcCandidate?.reason || 'Synced from interaction configuration.',
    };

    if (srcCandidate?.approval === 'approved') {
      candidateData.productionEligible = true;
      candidateData.approvedAt = new Date().toISOString();
    }

    if (existingTargetIndex >= 0) {
      approvalsDoc.candidates[existingTargetIndex] = {
        ...approvalsDoc.candidates[existingTargetIndex],
        ...candidateData,
      };
    } else {
      approvalsDoc.candidates.push(candidateData);
    }
  }

  // Update target variant interactions
  targetVariant.interactions = clonedInteractions;

  writeJsonAtomic(pagesPath, pages);
  writeJsonAtomic(approvalsPath, approvalsDoc);

  return {
    success: true,
    count: clonedInteractions.length,
    sourceMode,
    targetMode,
    pageId,
  };
}

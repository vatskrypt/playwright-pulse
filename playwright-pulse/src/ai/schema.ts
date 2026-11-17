import type { AiExplainOutput, AiRootCause, AiTopAction } from './types';

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function toStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter(isNonEmptyString).map((s) => s.trim());
}

const VALID_OWNERS = new Set(['developer', 'designer', 'devops', 'content', 'anyone']);

export function parseAndValidateAiOutput(
  rawText: string,
  validInsightIds: Set<string>
): AiExplainOutput | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFences(rawText));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;

  const technicalSummary = isNonEmptyString(obj.technicalSummary)
    ? obj.technicalSummary.trim()
    : isNonEmptyString(obj.summary)
      ? obj.summary.trim()
      : '';
  if (!technicalSummary) return null;

  const plainSummary = isNonEmptyString(obj.plainSummary) ? obj.plainSummary.trim() : '';
  if (!Array.isArray(obj.rootCauses) || !Array.isArray(obj.topActions)) return null;

  const dataCaveats = toStringArray(obj.dataCaveats).slice(0, 4);

  const rootCauses: AiRootCause[] = [];
  for (const item of obj.rootCauses) {
    if (!item || typeof item !== 'object') continue;
    const rc = item as Record<string, unknown>;
    const insightIds = toStringArray(rc.insightIds);
    if (
      insightIds.length === 0 ||
      !isNonEmptyString(rc.hypothesis) ||
      !isNonEmptyString(rc.howToVerify) ||
      (rc.confidence !== 'high' && rc.confidence !== 'medium' && rc.confidence !== 'low')
    ) {
      continue;
    }
    rootCauses.push({
      insightIds,
      plainExplanation: isNonEmptyString(rc.plainExplanation) ? rc.plainExplanation.trim() : '',
      hypothesis: rc.hypothesis.trim(),
      ...(isNonEmptyString(rc.alternativeHypothesis)
        ? { alternativeHypothesis: rc.alternativeHypothesis.trim() }
        : {}),
      howToVerify: rc.howToVerify.trim(),
      confidence: rc.confidence,
    });
    if (rootCauses.length >= 5) break;
  }

  const topActions: AiTopAction[] = [];
  for (const item of obj.topActions) {
    if (!item || typeof item !== 'object') continue;
    const act = item as Record<string, unknown>;
    const insightIds = toStringArray(act.insightIds);
    if (
      !isNonEmptyString(act.action) ||
      insightIds.length === 0 ||
      !isNonEmptyString(act.expectedImpact) ||
      (act.effort !== 'S' && act.effort !== 'M' && act.effort !== 'L')
    ) {
      continue;
    }
    const owner =
      typeof act.owner === 'string' && VALID_OWNERS.has(act.owner)
        ? (act.owner as AiTopAction['owner'])
        : 'developer';
    topActions.push({
      plainAction: isNonEmptyString(act.plainAction) ? act.plainAction.trim() : '',
      action: act.action.trim(),
      insightIds,
      visitorBenefit: isNonEmptyString(act.visitorBenefit) ? act.visitorBenefit.trim() : '',
      expectedImpact: act.expectedImpact.trim(),
      effort: act.effort,
      owner,
    });
    if (topActions.length >= 6) break;
  }

  if (validInsightIds.size > 0 && rootCauses.length === 0 && topActions.length === 0) {
    return null;
  }

  return {
    plainSummary,
    technicalSummary,
    dataCaveats,
    rootCauses,
    topActions,
    coverage: {
      addressedInsightIds: [],
      unaddressedInsightIds: [],
    },
  };
}

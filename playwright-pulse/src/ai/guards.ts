import { BANNED_PLAIN_JARGON } from '../insights/plain';
import type { AiPayload } from './buildPayload';
import type { AiExplainOutput, UnverifiedSpan } from './types';

function collectPayloadNumbers(payload: AiPayload): Set<number> {
  const nums = new Set<number>();
  const walk = (val: unknown) => {
    if (typeof val === 'number' && Number.isFinite(val)) {
      nums.add(val);
      nums.add(Math.round(val));
      nums.add(Number(val.toFixed(1)));
      nums.add(Number((val / 1000).toFixed(1)));
      nums.add(Number((val / 1000).toFixed(2)));
      nums.add(Math.round(val * 1000));
    } else if (Array.isArray(val)) {
      for (const item of val) walk(item);
    } else if (val && typeof val === 'object') {
      for (const v of Object.values(val)) walk(v);
    }
  };
  walk(payload);

  const textRegex = /\b\d[\d,]*(?:\.\d+)?\b/g;
  for (const ins of payload.insights) {
    const matches = `${ins.title} ${ins.evidence}`.match(textRegex) ?? [];
    for (const m of matches) {
      const n = Number(m.replace(/,/g, ''));
      if (Number.isFinite(n)) {
        nums.add(n);
        nums.add(Math.round(n));
        nums.add(Number(n.toFixed(1)));
      }
    }
  }
  return nums;
}

function findUnverifiedSpans(text: string, payloadNums: Set<number>): UnverifiedSpan[] {
  const unitRegex = /\b(\d[\d,]*(?:\.\d+)?)\s*(ms|s|kb|mb|%)\b/gi;
  const spans: UnverifiedSpan[] = [];
  let match: RegExpExecArray | null;
  while ((match = unitRegex.exec(text)) !== null) {
    const rawNum = Number(match[1].replace(/,/g, ''));
    const unit = match[2].toLowerCase();
    if (!Number.isFinite(rawNum)) continue;
    const candidates = [
      rawNum,
      Math.round(rawNum),
      Number(rawNum.toFixed(1)),
      unit === 's' ? Math.round(rawNum * 1000) : rawNum,
      unit === 'ms' ? Number((rawNum / 1000).toFixed(1)) : rawNum,
    ];
    const found = candidates.some((c) => {
      if (payloadNums.has(c)) return true;
      for (const p of payloadNums) {
        if (Math.abs(p - c) <= 0.15) return true;
      }
      return false;
    });
    if (!found) {
      spans.push({
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }
  return spans;
}

function hasBannedJargon(text: string): string | null {
  for (const term of BANNED_PLAIN_JARGON) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(text)) return term;
  }
  return null;
}

function truncateWordsAtSentence(text: string, maxWords: number): { text: string; truncated: boolean } {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return { text: text.trim(), truncated: false };
  const sliced = words.slice(0, maxWords).join(' ');
  const lastPeriod = Math.max(sliced.lastIndexOf('.'), sliced.lastIndexOf('!'), sliced.lastIndexOf('?'));
  if (lastPeriod > sliced.length * 0.4) {
    return { text: sliced.slice(0, lastPeriod + 1), truncated: true };
  }
  return { text: `${sliced}…`, truncated: true };
}

const OVERCLAIM_REGEX = /\b(eliminates?|will bring|guarantees?)\b/gi;
const CONCRETE_VERB_REGEX =
  /\b(split|defer|bundle|inline|preload|yield|virtualize|paginate|reduce|remove|batch|update|fix|add|move|enable|check|load|lazy|cache|compress|preconnect)\b/i;

export function applyAiGuards(
  output: AiExplainOutput,
  payload: AiPayload
): { output: AiExplainOutput; guardNotes: string[] } {
  const guardNotes: string[] = [];
  const validIds = new Set(payload.insights.map((i) => i.id));
  const insightById = new Map(payload.insights.map((i) => [i.id, i]));
  const isAllowedId = (id: string) => id === 'general' || validIds.has(id);

  // Plain summary fallback + jargon + length check
  let plainSummary = output.plainSummary;
  if (!plainSummary) {
    const firstIns = payload.insights[0];
    plainSummary = firstIns?.plainTitle
      ? `${firstIns.plainTitle}. ${firstIns.plainWhy ?? ''}`.trim()
      : 'Performance checks completed for this page.';
    guardNotes.push('Used Layer 1 fallback for empty plainSummary.');
  } else {
    const jargon = hasBannedJargon(plainSummary);
    if (jargon) {
      guardNotes.push(`Detected jargon ("${jargon}") in plainSummary; fell back to Layer 1 plain text.`);
      const firstIns = payload.insights[0];
      plainSummary = firstIns?.plainTitle
        ? `${firstIns.plainTitle}. ${firstIns.plainWhy ?? ''}`.trim()
        : plainSummary;
    }
  }
  const plainSumTrunc = truncateWordsAtSentence(plainSummary, 60);
  plainSummary = plainSumTrunc.text;
  if (plainSumTrunc.truncated) guardNotes.push('Truncated plainSummary to <= 60 words.');

  const techSumTrunc = truncateWordsAtSentence(output.technicalSummary, 90);
  const technicalSummary = techSumTrunc.text;
  if (techSumTrunc.truncated) guardNotes.push('Truncated technicalSummary to <= 90 words.');

  // 1. Filter unknown insightIds & cap to max 2 per root cause
  const rootCauses = output.rootCauses
    .map((rc) => {
      let filtered = rc.insightIds.filter(isAllowedId);
      if (filtered.length > 2) {
        filtered = filtered.slice(0, 2);
        guardNotes.push('Trimmed root cause insightIds to max 2.');
      }
      let plainExplanation = rc.plainExplanation;
      const jargon = plainExplanation ? hasBannedJargon(plainExplanation) : null;
      if (!plainExplanation || jargon) {
        const fallbackIns = insightById.get(filtered[0]);
        plainExplanation = fallbackIns?.plainWhy || fallbackIns?.plainTitle || rc.hypothesis;
        if (jargon) guardNotes.push(`Replaced jargon ("${jargon}") in plainExplanation with Layer 1 plain text.`);
      }
      const expTrunc = truncateWordsAtSentence(plainExplanation, 40);
      return { ...rc, insightIds: filtered, plainExplanation: expTrunc.text };
    })
    .filter((rc) => rc.insightIds.length > 0);

  // 3. Confidence cap in code: batchRuns < 5 or isPartial -> max 'medium'
  const mustCap = payload.dataQuality.batchRuns < 5 || payload.dataQuality.isPartial;
  let cappedCount = 0;
  for (const rc of rootCauses) {
    if (mustCap && rc.confidence === 'high') {
      rc.confidence = 'medium';
      rc.cappedConfidence = true;
      cappedCount++;
    }
  }
  if (cappedCount > 0) {
    guardNotes.push(
      `Capped ${cappedCount} root cause confidence(s) from high to medium (batchRuns=${payload.dataQuality.batchRuns}, isPartial=${payload.dataQuality.isPartial}).`
    );
  }

  // 5. Forbidden advice filter (requestAnimationFrame) & 8. Filler check
  const topActions = output.topActions
    .map((act) => {
      const filtered = act.insightIds.filter(isAllowedId);
      let plainAction = act.plainAction;
      const jargon = plainAction ? hasBannedJargon(plainAction) : null;
      if (!plainAction || jargon) {
        const fallbackIns = insightById.get(filtered[0]);
        plainAction = fallbackIns?.plainTitle || act.action;
        if (jargon) guardNotes.push(`Replaced jargon ("${jargon}") in plainAction with Layer 1 plain text.`);
      }
      const actTrunc = truncateWordsAtSentence(plainAction, 35);
      const benTrunc = truncateWordsAtSentence(act.visitorBenefit || 'Visitors experience a faster, smoother page.', 30);
      return {
        ...act,
        insightIds: filtered,
        plainAction: actTrunc.text,
        visitorBenefit: benTrunc.text,
      };
    })
    .filter((act) => {
      if (act.insightIds.length === 0) return false;
      if (/requestAnimationFrame/i.test(act.action)) {
        guardNotes.push(`Dropped action recommending requestAnimationFrame: "${act.action.slice(0, 60)}"`);
        return false;
      }
      const hasNumber = /\d/.test(act.action);
      const hasFile = /\.[a-z]{2,4}\b/i.test(act.action);
      const hasVerb = CONCRETE_VERB_REGEX.test(act.action);
      if (!hasNumber && !hasFile && !hasVerb) {
        guardNotes.push(`Dropped filler action without concrete step/file/number: "${act.action.slice(0, 60)}"`);
        return false;
      }
      return true;
    });

  // 4. Number check (with offsets) & 6. Overclaim filter
  const payloadNums = collectPayloadNumbers(payload);
  const summarySpans = findUnverifiedSpans(technicalSummary, payloadNums);
  if (summarySpans.length > 0) {
    guardNotes.push(`Flagged unverified figure(s) in summary: ${summarySpans.map((s) => s.text).join(', ')}`);
  }

  for (const rc of rootCauses) {
    const spans = findUnverifiedSpans(rc.hypothesis, payloadNums);
    if (spans.length > 0) {
      rc.unverifiedSpans = spans;
      rc.unverifiedFigures = spans.map((s) => s.text);
      guardNotes.push(`Flagged unverified figure(s) in root cause: ${rc.unverifiedFigures.join(', ')}`);
    }
  }

  for (const act of topActions) {
    const spans = findUnverifiedSpans(`${act.action} ${act.expectedImpact}`, payloadNums);
    if (spans.length > 0) {
      act.unverifiedSpans = spans;
      act.unverifiedFigures = spans.map((s) => s.text);
      guardNotes.push(`Flagged unverified figure(s) in action: ${act.unverifiedFigures.join(', ')}`);
    }
    if (OVERCLAIM_REGEX.test(act.expectedImpact)) {
      act.isEstimate = true;
      OVERCLAIM_REGEX.lastIndex = 0;
      guardNotes.push(`Marked overclaiming expectedImpact as estimate: "${act.expectedImpact.slice(0, 60)}"`);
    }
  }

  // 7. Coverage computation
  const addressedSet = new Set<string>([
    ...rootCauses.flatMap((rc) => rc.insightIds),
    ...topActions.flatMap((a) => a.insightIds),
  ]);
  const requiredIds = payload.insights
    .filter((i) => i.severity === 'critical' || i.severity === 'warning')
    .map((i) => i.id);
  const unaddressedInsightIds = requiredIds.filter((id) => !addressedSet.has(id));
  const addressedInsightIds = requiredIds.filter((id) => addressedSet.has(id));

  if (unaddressedInsightIds.length > 0) {
    guardNotes.push(`Unaddressed critical/warning insights: ${unaddressedInsightIds.join(', ')}`);
  }

  return {
    output: {
      ...output,
      plainSummary,
      technicalSummary,
      rootCauses,
      topActions,
      coverage: {
        addressedInsightIds,
        unaddressedInsightIds,
      },
      ...(summarySpans.length > 0
        ? {
            summaryUnverifiedSpans: summarySpans,
            summaryUnverifiedFigures: summarySpans.map((s) => s.text),
          }
        : {}),
    },
    guardNotes,
  };
}

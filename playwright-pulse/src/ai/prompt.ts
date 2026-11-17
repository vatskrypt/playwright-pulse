import type { JsonSchema } from './types';

export const PROMPT_VERSION = 'v3';

export const SYSTEM_PROMPT = `You are a web performance analyst for Playwright Pulse, a synthetic (lab) web monitoring tool.
Rules:
1. Use ONLY the supplied JSON. Never invent numbers, file names, or causes. Every number you cite must appear in the payload.
2. Confidence rules: "high" requires at least two independent signals pointing to the same cause AND batchRuns >= 5 AND isPartial == false. If batchRuns < 5 or isPartial is true, max confidence is "medium". Single-measurement evidence = "low".
3. Root causes: each covers at most 2 closely related insightIds (max 5 rootCauses). When long frames overlap high DOM processing, treat main-thread script work as primary and CSS/fonts as secondary. Present forced reflow vs large DOM update as hypothesis + alternativeHypothesis.
4. Summaries: plainSummary (<= 60 words, grade-8 reading level, NO jargon/acronyms like INP/LCP/FCP/CLS/TTFB/LoAF/DOM/reflow/render-blocking/bundle/CDN/throttling/main thread; describe what visitors experience); technicalSummary (<= 90 words, no insightIds, no caveat repetition).
5. Plain fields (plainExplanation <= 40 words, plainAction <= 35 words, visitorBenefit <= 30 words): everyday words, rounded human-friendly numbers ("about half a second"), no business-impact claims.
6. Forbidden advice: NEVER recommend requestAnimationFrame as an INP or layout-cost fix.
7. Impact claims: same-metric only or qualitative; never say "eliminates", "will bring", or "guarantees".
8. Address every critical/warning insight via rootCauses or topActions. Accessibility findings must cite issues-a11y-violations directly.
9. Respect profile: state which profile numbers came from and whether unthrottled control data agrees.
10. Output valid JSON only matching the schema.`;

export const AI_RESPONSE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    plainSummary: { type: 'string' },
    technicalSummary: { type: 'string' },
    dataCaveats: { type: 'array', items: { type: 'string' } },
    rootCauses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          insightIds: { type: 'array', items: { type: 'string' } },
          plainExplanation: { type: 'string' },
          hypothesis: { type: 'string' },
          alternativeHypothesis: { type: 'string' },
          howToVerify: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
        required: ['insightIds', 'plainExplanation', 'hypothesis', 'howToVerify', 'confidence'],
      },
    },
    topActions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          plainAction: { type: 'string' },
          action: { type: 'string' },
          insightIds: { type: 'array', items: { type: 'string' } },
          visitorBenefit: { type: 'string' },
          expectedImpact: { type: 'string' },
          effort: { type: 'string', enum: ['S', 'M', 'L'] },
          owner: { type: 'string', enum: ['developer', 'designer', 'devops', 'content', 'anyone'] },
        },
        required: ['plainAction', 'action', 'insightIds', 'visitorBenefit', 'expectedImpact', 'effort', 'owner'],
      },
    },
  },
  required: ['plainSummary', 'technicalSummary', 'dataCaveats', 'rootCauses', 'topActions'],
};

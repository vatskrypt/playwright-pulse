import type { AiExplainMeta, AiExplainOutput } from '../ai/types';
import type { Insight, Severity } from './types';

const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  warning: 'Warning',
  info: 'Info',
};

function formatSectionInsights(insights: Insight[]): string {
  if (insights.length === 0) return '_No insights triggered for this page._\n';

  const groups: Severity[] = ['critical', 'warning', 'info'];
  const lines: string[] = [];

  for (const sev of groups) {
    const items = insights.filter((i) => i.severity === sev);
    if (items.length === 0) continue;

    lines.push(`### ${SEVERITY_LABELS[sev]} (${items.length})`, '');
    for (const item of items) {
      const impact = typeof item.impactMs === 'number' && item.impactMs > 0 ? ` _(est. impact ~${item.impactMs}ms)_` : '';
      const conf = item.confidence === 'low' ? ' `[low confidence]`' : '';
      lines.push(`- **${item.title}**${impact}${conf}`);
      lines.push(`  - **Evidence:** ${item.evidence}`);
      lines.push(`  - **Why it matters:** ${item.why}`);
      if (item.fix.length > 0) {
        lines.push('  - **How to fix:**');
        for (const step of item.fix) {
          lines.push(`    - [ ] ${step}`);
        }
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function formatPageInsightsMarkdown(
  pageName: string,
  browser: string,
  insights: Insight[],
  ai?: { data: AiExplainOutput; meta: AiExplainMeta } | null
): string {
  const header = [
    `# Playwright Pulse Insights — ${pageName} (${browser})`,
    `Generated: ${new Date().toISOString()}`,
    '',
  ].join('\n');

  let md = `${header}${formatSectionInsights(insights)}`;
  if (ai) {
    const hashShort = ai.meta.payloadHash ? ` · hash:${ai.meta.payloadHash.slice(0, 8)}` : '';
    md += `\n## Summary for non-technical readers · ${ai.meta.model} · ${ai.meta.generatedAt}${hashShort}\n\n`;
    md += `${ai.data.plainSummary}\n\n`;
    if (ai.data.dataCaveats?.length > 0) {
      md += `### Data Caveats\n\n`;
      for (const c of ai.data.dataCaveats) md += `- ${c}\n`;
      md += '\n';
    }
    if (ai.data.topActions.length > 0) {
      md += `### What to do\n\n`;
      ai.data.topActions.forEach((act, idx) => {
        md += `${idx + 1}. **[${act.owner} · ${act.effort}]** ${act.plainAction} — _${act.visitorBenefit}_\n`;
      });
      md += '\n';
    }

    md += `## Technical details (verify)\n\n`;
    md += `${ai.data.technicalSummary}\n\n`;
    if (ai.data.rootCauses.length > 0) {
      md += `### Root Cause Hypotheses\n\n`;
      for (const rc of ai.data.rootCauses) {
        const cap = rc.cappedConfidence ? ' *(capped: low sample)*' : '';
        md += `- **[${rc.insightIds.join(', ')}]** (${rc.confidence} confidence${cap}): ${rc.hypothesis}\n`;
        if (rc.alternativeHypothesis) md += `  - *Alternative hypothesis:* ${rc.alternativeHypothesis}\n`;
        md += `  - *How to verify:* ${rc.howToVerify}\n`;
      }
      md += '\n';
    }
    if (ai.data.topActions.length > 0) {
      md += `### Priority Actions (Technical)\n\n`;
      ai.data.topActions.forEach((act, idx) => {
        const est = act.isEstimate ? ' *(estimate)*' : '';
        md += `${idx + 1}. **[${act.effort}]** ${act.action} _(${act.insightIds.join(', ')} · ${act.expectedImpact}${est})_\n`;
      });
      md += '\n';
    }
  }
  return md;
}

export function formatAllPagesInsightsMarkdown(
  entries: Array<{ pageName: string; browser: string; insights: Insight[] }>
): string {
  const lines: string[] = [
    '# Playwright Pulse Insights — All Pages',
    `Generated: ${new Date().toISOString()}`,
    '',
  ];

  for (const entry of entries) {
    lines.push(`## ${entry.pageName} (${entry.browser})`, '');
    lines.push(formatSectionInsights(entry.insights));
  }

  return lines.join('\n');
}

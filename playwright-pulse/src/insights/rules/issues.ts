import type { MonitorBrowserPageReport } from '../../types/monitor';
import { THRESHOLDS } from '../thresholds';
import type { Insight } from '../types';

export function issuesRules(report: MonitorBrowserPageReport): Insight[] {
  const insights: Insight[] = [];
  const confidence = report.runCount < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';

  // Missing elements -> critical
  const missing = report.elements?.missing ?? [];
  if (missing.length > 0 && report.elements?.status !== 'skipped' && report.elements?.status !== 'auth_expired') {
    const sample = missing.slice(0, 3).join(', ');
    insights.push({
      id: 'issues-missing-elements',
      section: 'issues',
      severity: 'critical',
      title: `${missing.length} required baseline element${missing.length === 1 ? '' : 's'} missing`,
      evidence: `Missing (${missing.length}): ${sample}${missing.length > 3 ? '…' : ''}.`,
      why: 'Required UI elements failed to render or timed out, indicating a broken layout, failed data load, or selector drift.',
      fix: [
        'Inspect the element screenshot and verify the selectors in config/pages.json.',
        'Check for upstream API failures or auth/session issues preventing the component from mounting.',
      ],
      confidence,
    });
  }

  // Runtime errors -> critical
  const errors = report.runtime?.errors ?? [];
  if (errors.length > 0) {
    const totalCount = errors.reduce((sum, e) => sum + (e.count || 1), 0);
    const sample = errors
      .slice(0, 3)
      .map((e) => `${e.type}: ${e.message.slice(0, 80)}`)
      .join(' | ');
    insights.push({
      id: 'issues-runtime-errors',
      section: 'issues',
      severity: 'critical',
      title: `${totalCount} runtime error${totalCount === 1 ? '' : 's'} captured`,
      evidence: `${errors.length} unique error(s) (${totalCount} total): ${sample}.`,
      why: 'Uncaught exceptions or console errors can break interactivity and leave parts of the page unusable.',
      fix: [
        'Open the Contract Issues section to inspect full stack traces and failing requests.',
        'Fix the root exception or add defensive null/error boundaries.',
      ],
      confidence,
    });
  }

  // Accessibility violations -> warning for critical/serious, info for minor/moderate
  const violations = report.accessibility?.violations ?? [];
  if (violations.length > 0) {
    const hasHighImpact = violations.some((v) => v.impact === 'critical' || v.impact === 'serious');
    const first = violations[0];
    const firstSelector = first?.selectors?.[0] ? ` at ${first.selectors[0]}` : '';
    const sample = violations
      .slice(0, 3)
      .map((v) => `${v.id} (${v.impact})`)
      .join(', ');
    const hasContrast = violations.some((v) => v.id === 'color-contrast');
    const fix = hasContrast
      ? [
          'Check contrast ratios against WCAG AA (4.5:1 for normal text, 3:1 for large text).',
          'Update design tokens/theme variables rather than patching individual elements.',
        ]
      : ['Review the affected selectors in Contract Issues and apply the suggested WCAG fixes.'];

    insights.push({
      id: 'issues-a11y-violations',
      section: 'issues',
      severity: hasHighImpact ? 'warning' : 'info',
      title: `${violations.length} accessibility violation${violations.length === 1 ? '' : 's'}`,
      evidence: `Violations (${violations.length}): ${sample}${firstSelector}${violations.length > 3 ? '…' : ''}.`,
      why: 'Accessibility violations prevent screen reader and keyboard users from navigating or understanding the page.',
      fix,
      confidence,
    });
  }

  return insights;
}

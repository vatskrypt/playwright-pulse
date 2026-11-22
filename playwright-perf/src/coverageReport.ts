import type { CoverageMatrix } from './coverageMatrix.ts';

export interface CoverageReport {
  schemaVersion: 1;
  generatedFrom: string;
  totals: {
    theoretical: number;
    byScenario: Record<string, number>;
    byApplicability: Record<string, number>;
    byExecution: Record<string, number>;
    byAcceptance: Record<string, number>;
    accepted: number;
    configuredUnexecuted: number;
    blocked: number;
    unsupported: number;
  };
  cells: CoverageMatrix['cells'];
}

function counts(values: string[]): Record<string, number> {
  return values.reduce<Record<string, number>>((out, value) => { out[value] = (out[value] ?? 0) + 1; return out; }, {});
}

export function buildCoverageReport(matrix: CoverageMatrix): CoverageReport {
  const cells = matrix.cells.map((cell) => ({ ...cell }));
  return {
    schemaVersion: 1,
    generatedFrom: matrix.generatedFrom,
    totals: {
      theoretical: cells.length,
      byScenario: counts(cells.map(c => c.scenarioType)),
      byApplicability: counts(cells.map(c => c.applicability)),
      byExecution: counts(cells.map(c => c.executionState)),
      byAcceptance: counts(cells.map(c => c.acceptanceState)),
      accepted: cells.filter(c => c.acceptanceState === 'accepted').length,
      configuredUnexecuted: cells.filter(c => c.applicability === 'supported' && c.executionState === 'not-run').length,
      blocked: cells.filter(c => c.executionState === 'blocked' || c.applicability === 'unknown').length,
      unsupported: cells.filter(c => c.scenarioType === 'unsupported' || c.applicability === 'unsupported').length,
    },
    cells,
  };
}

export function renderCoverageText(report: CoverageReport): string {
  const lines = [
    `Coverage Matrix v${report.schemaVersion}`,
    `Theoretical combinations: ${report.totals.theoretical}`,
    `Accepted: ${report.totals.accepted} | Configured but unexecuted: ${report.totals.configuredUnexecuted} | Blocked: ${report.totals.blocked} | Unsupported: ${report.totals.unsupported}`,
    '',
    'ID | Scenario | Applicability | Execution | Acceptance | Profile | Batch',
  ];
  for (const cell of report.cells) lines.push(`${cell.id} | ${cell.scenarioType} | ${cell.applicability} | ${cell.executionState} | ${cell.acceptanceState} | ${cell.profileFingerprint ?? '-'} | ${cell.latestAccepted?.batchId ?? '-'}`);
  return lines.join('\n');
}

import { test, expect } from '@playwright/test';
import { enumerateCoverageMatrix, applyAcceptedCoverage, type AcceptedCoverageReference } from '../../src/coverageMatrix.ts';
import { buildCoverageReport, renderCoverageText } from '../../src/coverageReport.ts';

test('JSON and text reports derive from the same 48-cell matrix', () => {
  const report = buildCoverageReport(enumerateCoverageMatrix());
  expect(report.totals.theoretical).toBe(48);
  expect(report.cells).toHaveLength(48);
  expect(renderCoverageText(report)).toContain('vest-fire:public:chromium');
  expect(report.totals.byScenario).toBeTruthy();
});
test('accepted registry references map only to exact identities', () => {
  const ref: AcceptedCoverageReference = { pageId: 'vest-fire', mode: 'public', browserProject: 'chromium', profileFingerprint: 'fp', batchId: 'batch-1', measuredAt: '2026-01-01T00:00:00Z' };
  const report = buildCoverageReport(applyAcceptedCoverage(enumerateCoverageMatrix(), [ref]));
  expect(report.totals.accepted).toBe(1);
  expect(report.cells.find(c => c.id === 'vest-fire:public:chromium')?.latestAccepted?.batchId).toBe('batch-1');
  expect(report.cells.find(c => c.id === 'vest-fire:public:firefox')?.acceptanceState).toBe('not-accepted');
});

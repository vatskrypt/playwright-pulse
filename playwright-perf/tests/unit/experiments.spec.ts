import { test, expect } from '@playwright/test';
import { makeExperimentId, validateExperimentPair, type ExperimentDefinition, type ExperimentRunRecord } from '../../src/experiments.ts';

const definition: ExperimentDefinition = {
  experimentId: makeExperimentId('fix-css', 'https://fixture.test/app.css'), findingId: 'fix-css', pageId: 'fixture', variant: 'public', browser: 'chromium', profileFingerprint: 'fixture-profile',
  intervention: { type: 'stylesheet', target: 'https://fixture.test/app.css', hypothesis: 'defer non-critical stylesheet' }, metric: 'FCP',
  workload: { seed: 'seed-1', viewport: { width: 1280, height: 720 }, cacheMode: 'cold' }, iterations: 3, warmupRuns: 1, fixtureOnly: true,
};
const record = (phase: 'baseline' | 'intervention', overrides: Partial<ExperimentRunRecord> = {}): ExperimentRunRecord => ({ experimentId: definition.experimentId, phase, runId: `${phase}-1`, profileFingerprint: definition.profileFingerprint, intercepted: phase === 'intervention', responseChanged: phase === 'intervention', functionalValidation: 'passed', metricValue: 100, errors: [], ...overrides });

test('experiment IDs are deterministic and pairs require both phases', () => {
  expect(makeExperimentId('fix css', 'https://fixture.test/app.css')).toBe('exp-fix-css-https-fixture-test-app-css');
  expect(validateExperimentPair(definition, [record('baseline'), record('intervention')])).toEqual([]);
});

test('rejects profile mismatch, missing interception, and functional regressions', () => {
  const errors = validateExperimentPair(definition, [record('baseline'), record('intervention', { profileFingerprint: 'other', intercepted: false, functionalValidation: 'failed' })]);
  expect(errors.join(' ')).toContain('incompatible profile');
  expect(errors.join(' ')).toContain('did not confirm route interception');
  expect(errors.join(' ')).toContain('failed functional validation');
});

test('production experiments are rejected by the initial runner contract', () => {
  expect(validateExperimentPair({ ...definition, fixtureOnly: false }, [record('baseline'), record('intervention')])).toContain('production experiments are disabled in the initial runner');
});

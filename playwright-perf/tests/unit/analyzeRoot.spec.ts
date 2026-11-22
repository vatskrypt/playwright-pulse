import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveResultsRoot } from '../../scripts/analyze.ts';

test('explicit PLAYWRIGHT_RESULTS_ROOT takes precedence over PULSE_RESULTS_ROOT', () => {
  assert.equal(resolveResultsRoot({ PLAYWRIGHT_RESULTS_ROOT: 'C:/explicit', PULSE_RESULTS_ROOT: 'C:/other' }, 'C:/cwd'), 'C:\\explicit');
});

test('PULSE_RESULTS_ROOT is supported when the primary variable is absent', () => {
  assert.equal(resolveResultsRoot({ PULSE_RESULTS_ROOT: 'C:/fixture' }, 'C:/cwd'), 'C:\\fixture');
});

test('default results directory is retained when no root is configured', () => {
  assert.equal(resolveResultsRoot({}, 'C:/cwd'), 'C:\\cwd\\results');
});

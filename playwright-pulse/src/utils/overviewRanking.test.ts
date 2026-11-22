import assert from 'node:assert/strict';
import test from 'node:test';
import { formatOpportunityHeadline } from './overviewRanking';

test('does not present legacy heuristic savings as a numeric opportunity', () => {
  assert.equal(formatOpportunityHeadline(true, 1, null, 'Fast Chromium'), 'Potential improvement, not quantified.');
});

test('formats only explicitly attributed savings', () => {
  assert.equal(formatOpportunityHeadline(true, 1, 187.2, 'Fast Chromium'), 'Fixing the top 1 could make this page up to ~187 ms faster on Fast Chromium.');
});

test('does not show an opportunity without findings or a run', () => {
  assert.equal(formatOpportunityHeadline(false, 1, 187, 'Fast Chromium'), null);
  assert.equal(formatOpportunityHeadline(true, 0, null, 'Fast Chromium'), null);
});

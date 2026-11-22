import { test, expect } from '@playwright/test';
import { dedupeFindings, findingIdentity, markFinding, rankFindings } from '../../src/analysis/findingRules.ts';
import type { Fix } from '../../src/analysis/buildFixes.ts';

const fix = (id: string, status?: Fix['status']): Fix => ({ id, category: 'network', title: id, metric: 'LCP', culprit: { kind: 'request', label: 'https://example.test/app.js', url: 'https://example.test/app.js' }, frequency: { present: 3, total: 3 }, why: 'Observed request evidence.', how: 'Investigate the request.', saving: { ms: 0, low: 0, high: 0, method: 'estimate' }, effort: 'medium', status });
test('finding identity deduplicates same metric and culprit', () => { expect(findingIdentity(fix('a'))).toBe(findingIdentity(fix('b'))); expect(dedupeFindings([fix('a'), fix('b')])).toHaveLength(1); });
test('ranking prefers actionable and stronger attribution deterministically', () => { const low = markFinding(fix('z'), { confidence: 'low', basis: 'overlap only' }); const high = markFinding(fix('a'), { confidence: 'high', basis: 'direct observation' }); expect(rankFindings([low, high])[0].attribution?.confidence).toBe('high'); });
test('low-confidence findings require investigation status', () => { const f = markFinding(fix('a'), { confidence: 'low', basis: 'missing script source' }); expect(f.status).toBe('needs-investigation'); expect(f.saving.method).toBe('estimate'); });

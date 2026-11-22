import React from 'react';
import { createRoot } from 'react-dom/client';
import { EvidenceFindingsPanel } from './src/components/EvidenceFindingsPanel';
import type { NormalizedFinding } from './src/diagnostics/normalize';
const findings: NormalizedFinding[] = Array.from({ length: 6 }, (_, i) => ({ id: `fixture-${i}`, title: `Synthetic finding ${i}`, metric: 'LCP', culprit: `https://fixture.test/assets/script-${i}.js`, status: i < 5 ? 'actionable' : 'needs-investigation', confidence: i === 5 ? 'unknown' : 'medium', evidenceRefs: i === 2 ? [] : [`batch=b1;run=r${i};observation=o${i}`], nextAction: 'Verify with the same Playwright profile.', savings: i === 1 ? { value: 42, method: 'estimate', valid: true, status: 'simulated' } : { value: null, method: 'not-quantified', valid: false }, rank: i + 1 }));
createRoot(document.getElementById('root')!).render(<EvidenceFindingsPanel findings={findings} />);

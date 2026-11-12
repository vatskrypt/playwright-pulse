// Local component harness only; not imported by the application or production build.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DiscoveryViewer } from '../src/components/DiscoveryViewer';
import { BaselineElementsModal } from '../src/components/BaselineElementsModal';
import type { ProductItem } from '../src/types/playwright';
import '../src/index.css';
const baseline = new URLSearchParams(location.search).has('baseline');
const product = {
  id: 'fixture', name: 'Fixture', mode: 'public', baselineElements: [{ name: 'Child', selector: '#child', interaction: {
    interactionPath: [{ action: 'hover', target: '#missing-menu' }], expectedState: 'visible', initialVisibility: 'hidden',
  } }], monitorReport: { elements: { status: 'failed', missing: ['Child'], interactionResults: [{ name: 'Child', selector: '#child', status: 'blocked', actualState: 'hidden', expectedState: 'visible', durationMs: 25, matchCount: 1, url: 'http://fixture.local', error: 'Trigger missing', steps: [{ index: 0, action: 'hover', target: '#missing-menu', status: 'failed', error: 'Trigger missing', matchCount: 0 }], trace: 'local-artifact:test-results/fixture.zip', screenshot: 'interaction-artifacts/fixture.png' }] } },
} as unknown as ProductItem;
createRoot(document.getElementById('root')!).render(<div className="min-w-0 bg-slate-950 p-3">{baseline ? <BaselineElementsModal isOpen onClose={() => {}} product={product} /> : <DiscoveryViewer initialPageId="fixture" />}</div>);

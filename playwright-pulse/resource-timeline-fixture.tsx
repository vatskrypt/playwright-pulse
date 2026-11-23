import React from 'react';
import { createRoot } from 'react-dom/client';
import { ResourceTimeline } from './src/components/ResourceTimeline';
import './src/index.css';

document.documentElement.classList.add('dark');

const resources = [
  { url: 'https://fixture.test/', resourceType: 'document', status: 200, startOffsetMs: 0, durationMs: 120, transferSizeBytes: 4096, renderBlockingCandidate: false },
  { url: 'https://fixture.test/app.css', resourceType: 'stylesheet', status: 200, startOffsetMs: 80, durationMs: 220, transferSizeBytes: 12000, renderBlockingCandidate: true },
  { url: 'https://fixture.test/app.js', resourceType: 'script', status: 200, startOffsetMs: 180, durationMs: 420, transferSizeBytes: 32000, renderBlockingCandidate: true },
  { url: 'https://cdn.fixture.test/hero.webp', resourceType: 'image', status: 200, startOffsetMs: 350, durationMs: 850, transferSizeBytes: 64000, renderBlockingCandidate: false },
  { url: 'https://cdn.fixture.test/late-gallery.webp', resourceType: 'image', status: 200, startOffsetMs: 2100, durationMs: 220, transferSizeBytes: 28000, renderBlockingCandidate: false },
];

createRoot(document.getElementById('root')!).render(
  <ResourceTimeline resources={resources} loadMs={1300} ttfbMs={120} firstPaintMs={410} fcpMs={450} lcpMs={1200} domInteractiveMs={900} domContentLoadedMs={980} browserName="chromium" />,
);

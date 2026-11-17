export function humanizeMs(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < 150) return `${Math.round(abs)}ms`;
  if (abs < 400) return 'about a third of a second';
  if (abs < 650) return 'about half a second';
  if (abs < 900) return 'about three-quarters of a second';
  if (abs < 1250) return 'about 1 second';
  const secs = abs / 1000;
  return `about ${secs.toFixed(1)} seconds`;
}

export const GLOSSARY: Record<string, string> = {
  INP: 'Interaction to Next Paint — how long the page takes to respond after you tap or click.',
  LCP: 'Largest Contentful Paint — when the main content on screen finishes appearing.',
  FCP: 'First Contentful Paint — when the very first text or image appears on screen.',
  CLS: 'Cumulative Layout Shift — how much the page jumps around while loading.',
  TTFB: 'Time to First Byte — how long the server takes to send the first piece of the page.',
  'render-blocking': 'Files the browser must finish downloading before it can draw anything on screen.',
  LoAF: 'Long Animation Frame — a burst of work that freezes the page for more than 50ms.',
  'long frame': 'A burst of work that freezes the page for more than 50ms.',
  DOM: 'Document Object Model — the tree of elements that makes up the page.',
  reflow: 'When the browser has to recalculate where every element sits on the page.',
  'layout thrashing': 'Repeatedly reading and changing page layout in a way that forces extra recalculations.',
  CDN: 'Content Delivery Network — servers closer to visitors that deliver files faster.',
  bundle: 'A combined file made by merging several smaller scripts or stylesheets.',
  throttling: 'Artificially slowing down CPU or network to simulate a slower phone.',
  'WCAG contrast': 'Accessibility standard requiring text to stand out clearly from its background.',
};

export const BANNED_PLAIN_JARGON = [
  'INP',
  'LCP',
  'FCP',
  'CLS',
  'TTFB',
  'LoAF',
  'DOM',
  'reflow',
  'layout thrashing',
  'render-blocking',
  'critical path',
  'bundle',
  'minify',
  'CDN',
  'throttling',
  'main thread',
] as const;

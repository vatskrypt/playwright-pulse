import type { NetworkEvidence } from './network.ts';

export interface PerformanceGuidance {
  ruleId: string;
  category: 'compression' | 'caching' | 'fonts' | 'images' | 'rendering' | 'apis';
  title: string;
  description: string;
  evidence: string;
  recommendation: string;
  candidateUrls: string[];
}

export function generatePerformanceGuidance(
  network: NetworkEvidence[],
  opportunities: Record<string, any[]> = {}
): PerformanceGuidance[] {
  const guidance: PerformanceGuidance[] = [];

  // 1. Compression Guidance
  const uncompressed = opportunities.compression || [];
  if (uncompressed.length > 0) {
    const totalBytes = uncompressed.reduce((acc, cur) => acc + (cur.bytes || 0), 0);
    guidance.push({
      ruleId: 'enable-text-compression',
      category: 'compression',
      title: 'Enable text compression (Brotli / Gzip)',
      description: 'Compressible text resources were served without Content-Encoding headers.',
      evidence: `Observed ${uncompressed.length} uncompressed text asset${uncompressed.length === 1 ? '' : 's'} totalling ${(totalBytes / 1024).toFixed(1)} KB transferred.`,
      recommendation: 'Configure your origin server or CDN to serve Brotli (`br`) or Gzip compression for HTML, CSS, JavaScript, and SVG assets.',
      candidateUrls: uncompressed.map((c) => c.url).filter(Boolean)
    });
  }

  // 2. Caching Guidance
  const uncached = opportunities.caching || [];
  if (uncached.length > 0) {
    guidance.push({
      ruleId: 'configure-cache-headers',
      category: 'caching',
      title: 'Configure cache headers for static resources',
      description: 'Static assets lacked both Cache-Control and ETag response headers.',
      evidence: `Found ${uncached.length} static resource${uncached.length === 1 ? '' : 's'} with missing or unmeasured caching headers.`,
      recommendation: 'Specify `Cache-Control: public, max-age=31536000, immutable` for versioned/fingerprinted assets, or configure ETags and revalidation headers for dynamic assets.',
      candidateUrls: uncached.map((c) => c.url).filter(Boolean)
    });
  }

  // 3. Web Fonts Guidance
  const slowFonts = opportunities.fonts || [];
  if (slowFonts.length > 0) {
    guidance.push({
      ruleId: 'optimize-web-fonts',
      category: 'fonts',
      title: 'Optimize web font loading and delivery',
      description: 'Font files experienced slow transfer times (>= 100 ms).',
      evidence: `Captured ${slowFonts.length} font request${slowFonts.length === 1 ? '' : 's'} exceeding 100 ms duration.`,
      recommendation: 'Use `font-display: swap` or `optional` in @font-face rules, pre-connect to font domains, or preload critical font files with `<link rel="preload" as="font" type="font/woff2" crossorigin>.`',
      candidateUrls: slowFonts.map((c) => c.url).filter(Boolean)
    });
  }

  // 4. Image Optimization Guidance
  const largeImages = opportunities.images || [];
  if (largeImages.length > 0) {
    guidance.push({
      ruleId: 'optimize-heavy-images',
      category: 'images',
      title: 'Optimize modern image formats and dimensions',
      description: 'Image resources exceeded 100 KiB in transferred size.',
      evidence: `Detected ${largeImages.length} image${largeImages.length === 1 ? '' : 's'} transferring >= 100 KiB. Visual fidelity requires manual inspection.`,
      recommendation: 'Convert legacy JPEG/PNG images to modern WebP or AVIF formats, size images responsively with `srcset` / `<picture>`, and defer off-screen images with `loading="lazy"`.',
      candidateUrls: largeImages.map((c) => c.url).filter(Boolean)
    });
  }

  // 5. Post-load API Timing Guidance
  const postLoad = opportunities.postLoadApi || [];
  if (postLoad.length > 0) {
    guidance.push({
      ruleId: 'defer-or-batch-post-load-apis',
      category: 'apis',
      title: 'Review post-load API and telemetry timing',
      description: 'XHR/fetch network requests were dispatched at or after the window load event.',
      evidence: `Observed ${postLoad.length} asynchronous request${postLoad.length === 1 ? '' : 's'} beginning after loadEventEnd.`,
      recommendation: 'Review client telemetry, non-essential data queries, or analytics calls to ensure they do not compete with user input or primary content rendering.',
      candidateUrls: postLoad.map((c) => c.url).filter(Boolean)
    });
  }

  return guidance;
}

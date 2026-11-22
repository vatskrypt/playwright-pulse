/**
 * @file src/collectors/evidence/fonts.ts
 * Collects web font resource entries and @font-face font-display values.
 */
import type { Page } from '@playwright/test';
import type { ErrorSection, FontsEvidence } from './types.ts';
import { truncateUrl } from './types.ts';

export async function collectFontsEvidence(
  page: Page
): Promise<FontsEvidence | ErrorSection> {
  try {
    const fonts = await page.evaluate(() => {
      const fontDisplayMap = new Map<string, string>();
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          const rules = sheet.cssRules;
          if (!rules) continue;
          for (const rule of Array.from(rules)) {
            if (rule instanceof CSSFontFaceRule) {
              const src = rule.style.getPropertyValue('src') || '';
              const display = rule.style.getPropertyValue('font-display') || 'auto';
              const urlMatches = src.match(/url\(["']?([^"')]+)["']?\)/g) || [];
              for (const m of urlMatches) {
                const clean = m.replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
                try {
                  const resolved = new URL(clean, sheet.href || window.location.href).href;
                  fontDisplayMap.set(resolved, display);
                } catch {
                  fontDisplayMap.set(clean, display);
                }
              }
            }
          }
        } catch {
          // Cross-origin stylesheet: skip
        }
      }

      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const fontEntries = entries.filter((e) => {
        const lower = e.name.toLowerCase();
        return (
          /\.(woff2?|ttf|otf|eot)(\?|$)/.test(lower) ||
          (e.initiatorType === 'css' && lower.includes('font'))
        );
      });

      return fontEntries.slice(0, 10).map((e) => {
        const fontDisplay = fontDisplayMap.get(e.name) ?? 'unknown';
        const isBlocking = fontDisplay === 'auto' || fontDisplay === 'block';
        return {
          url: e.name,
          transferSize: typeof e.transferSize === 'number' && e.transferSize > 0 ? e.transferSize : null,
          duration: Math.round(e.duration),
          fontDisplay,
          isBlocking,
        };
      });
    });

    return {
      fonts: fonts.map((f) => ({
        ...f,
        url: truncateUrl(f.url),
      })),
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

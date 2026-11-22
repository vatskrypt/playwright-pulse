/**
 * @file src/collectors/evidence/selectorHelper.ts
 * Shared browser-side cssPath(node) helper injected via addInitScript.
 * Returns a stable, short selector (prefer #id, then tag.class1.class2, then nth-of-type, up to depth 4)
 * and outerHTML truncated to 120 chars.
 */
import type { Page } from '@playwright/test';

export async function injectSelectorHelper(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __pulseCssPath?: (node: Element | null | undefined) => string;
      __pulseOuterHtml?: (node: Element | null | undefined) => string;
    };

    if (w.__pulseCssPath) return;

    w.__pulseCssPath = (node: Element | null | undefined): string => {
      if (!node || node.nodeType !== 1) return '';
      const parts: string[] = [];
      let cur: Element | null = node;
      let depth = 0;

      while (cur && cur.nodeType === 1 && depth < 4) {
        if (cur.id) {
          parts.unshift(`#${cur.id}`);
          break;
        }
        const tag = cur.tagName.toLowerCase();
        const classes = Array.from(cur.classList || [])
          .filter((c) => c && !c.includes(':'))
          .slice(0, 2);

        if (classes.length > 0) {
          parts.unshift(`${tag}.${classes.join('.')}`);
        } else {
          let nth = 1;
          let sib = cur.previousElementSibling;
          while (sib) {
            if (sib.tagName === cur.tagName) nth += 1;
            sib = sib.previousElementSibling;
          }
          parts.unshift(`${tag}:nth-of-type(${nth})`);
        }
        cur = cur.parentElement;
        depth += 1;
      }

      const joined = parts.join(' > ');
      return joined.length > 200 ? joined.slice(0, 200) : joined;
    };

    w.__pulseOuterHtml = (node: Element | null | undefined): string => {
      if (!node || !node.outerHTML) return '';
      return node.outerHTML.slice(0, 120);
    };
  });
}

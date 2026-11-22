/**
 * @file src/collectors/evidence/domStats.ts
 * Collects DOM node count, max depth, max children, and top 3 largest subtrees.
 */
import type { Page } from '@playwright/test';
import type { DomStatsEvidence, ErrorSection } from './types.ts';
import { truncateSelector } from './types.ts';

export async function collectDomStats(
  page: Page
): Promise<DomStatsEvidence | ErrorSection> {
  try {
    const stats = await page.evaluate(() => {
      const w = window as unknown as {
        __pulseCssPath?: (node: Element | null | undefined) => string;
      };
      const cssPath = w.__pulseCssPath ?? ((el: Element | null | undefined) => el?.tagName.toLowerCase() ?? '');
      const root = document.body || document.documentElement;
      if (!root) {
        return { nodeCount: 0, maxDepth: 0, maxChildren: 0, largestSubtrees: [] };
      }

      let nodeCount = 0;
      let maxDepth = 0;
      let maxChildren = 0;
      const subtreeCounts: Array<{ selector: string; nodeCount: number }> = [];

      function walk(el: Element, depth: number): number {
        nodeCount += 1;
        if (depth > maxDepth) maxDepth = depth;
        const children = el.children;
        if (children.length > maxChildren) maxChildren = children.length;

        let subCount = 1;
        for (let i = 0; i < children.length; i += 1) {
          subCount += walk(children[i], depth + 1);
        }

        if (depth >= 1 && depth <= 4 && subCount > 20) {
          subtreeCounts.push({
            selector: cssPath(el),
            nodeCount: subCount,
          });
        }
        return subCount;
      }

      walk(root, 1);

      subtreeCounts.sort((a, b) => b.nodeCount - a.nodeCount);
      return {
        nodeCount,
        maxDepth,
        maxChildren,
        largestSubtrees: subtreeCounts.slice(0, 3),
      };
    });

    return {
      ...stats,
      largestSubtrees: stats.largestSubtrees.map((s) => ({
        selector: truncateSelector(s.selector),
        nodeCount: s.nodeCount,
      })),
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

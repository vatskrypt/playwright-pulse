/**
 * @file scripts/runInteractionReplay.ts
 * Replays approved and safe interactions against page variants.
 * Usage:
 *   npx tsx scripts/runInteractionReplay.ts --page vest-call --variant public
 *   npx tsx scripts/runInteractionReplay.ts --page vest-monitor --variant authenticated
 */

import { chromium } from '@playwright/test';
import { executeValidatedInteraction, type ExecutableInteraction } from '../src/interactionExecutor.ts';
import { loadDiscoveredCandidates } from '../src/variantInteractionStorage.ts';
import type { PageVariantType } from '../src/variantInteractionConfig.ts';

async function main() {
  const args = process.argv.slice(2);
  let pageId = 'vest-call';
  let variant: PageVariantType = 'public';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--page' && i + 1 < args.length) pageId = args[++i];
    if (args[i] === '--variant' && i + 1 < args.length) variant = args[++i] as PageVariantType;
  }

  const collection = loadDiscoveredCandidates(pageId, variant);
  if (!collection || collection.candidates.length === 0) {
    console.log(`[replay] No discovered candidates found for ${pageId} (${variant}). Run discovery first.`);
    return;
  }

  const safeCandidates = collection.candidates.filter((c) => c.safety === 'safe');
  console.log(`[replay] Found ${safeCandidates.length} safe candidates for ${pageId} (${variant}). Executing replay...`);

  const browser = await chromium.launch({ headless: true });
  try {
    for (const cand of safeCandidates.slice(0, 5)) {
      const interaction: ExecutableInteraction = {
        id: cand.id,
        pageId: cand.pageId,
        variant: cand.variant,
        action: cand.elementType === 'tab' ? 'tab-switch' : cand.elementType === 'search-field' ? 'fill' : 'click',
        locator: cand.candidateLocator,
        accessibleName: cand.accessibleName,
        inputPayload: cand.syntheticInput,
        expectedResult: {
          type: 'custom',
        },
      };

      console.log(`\nReplaying interaction: ${cand.accessibleName} [${cand.elementType}]`);
      const outcome = await executeValidatedInteraction(browser, interaction);
      console.log(`Result: ${outcome.status} (${outcome.durationMs}ms)`);
      if (outcome.status !== 'passed') {
        console.warn(`Failure Category: ${outcome.errorCategory}: ${outcome.errorMessage}`);
      }
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && process.argv[1].includes('runInteractionReplay')) {
  main().catch(console.error);
}

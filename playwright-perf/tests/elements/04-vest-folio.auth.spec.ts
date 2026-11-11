import { test } from '@playwright/test';
import { getPageById } from '../../src/config.ts';
import { runElementCheck } from '../../src/elementCheck.ts';

const PAGE_ID = 'vest-folio';
const MODE = 'auth';

test.describe(`${PAGE_ID} (${MODE}) baseline element verification`, () => {
  test('verify baseline elements are present and visible', async ({ page, browserName, context }) => {
    const pageConfig = getPageById(PAGE_ID, undefined, MODE);
    if (!pageConfig.enabled || pageConfig.elements.length === 0) {
      test.skip(true, `[${browserName}] ${PAGE_ID} auth variant is not yet configured with approved elements.`);
      return;
    }
    await runElementCheck({ page, browserName, pageConfig, context });
  });
});

import { test } from '@playwright/test';
import { getPageById } from '../../src/config.ts';
import { runElementCheck } from '../../src/elementCheck.ts';

const PAGE_ID = 'vest-folio';
const MODE = 'public';

test.describe(`${PAGE_ID} (${MODE}) baseline element verification`, () => {
  test('verify baseline elements are present and visible', async ({ page, browserName, context }) => {
    const pageConfig = getPageById(PAGE_ID, undefined, MODE);
    await runElementCheck({ page, browserName, pageConfig, context });
  });
});

import type { Page, Route } from '@playwright/test';

export interface RouteInterventionState {
  target: string;
  matched: boolean;
  responseChanged: boolean;
  originalBytes?: number;
  interventionBytes?: number;
}

/** Install a local-only response intervention and expose proof that it ran. */
export async function installResponseIntervention(
  page: Page,
  target: string,
  transform: (body: Buffer, route: Route) => Buffer | Promise<Buffer>,
): Promise<RouteInterventionState> {
  const state: RouteInterventionState = { target, matched: false, responseChanged: false };
  await page.route(target, async (route) => {
    state.matched = true;
    const response = await route.fetch();
    const original = await response.body();
    const replacement = await transform(original, route);
    state.originalBytes = original.byteLength;
    state.interventionBytes = replacement.byteLength;
    state.responseChanged = !original.equals(replacement);
    await route.fulfill({ response, body: replacement });
  });
  return state;
}

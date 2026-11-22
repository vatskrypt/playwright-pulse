import type { Page } from '@playwright/test';

export interface VestCallFixture { fixtureId: string; urlPattern: string; response: unknown; status?: number; }
export const VESTCALL_FIXTURE: VestCallFixture = { fixtureId: 'vest-call-synthetic-v1', urlPattern: '**/api/**', response: { data: [], source: 'playwright-pulse-offline-fixture' }, status: 200 };
export async function enableDeterministicVestCall(page: Page, fixture: VestCallFixture = VESTCALL_FIXTURE): Promise<void> {
  await page.route(fixture.urlPattern, async route => { const request = route.request(); if (request.resourceType() === 'xhr' || request.resourceType() === 'fetch') await route.fulfill({ status: fixture.status ?? 200, contentType: 'application/json', body: JSON.stringify(fixture.response), headers: { 'x-pulse-deterministic-fixture': fixture.fixtureId } }); else await route.continue(); });
}

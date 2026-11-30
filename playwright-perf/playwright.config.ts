import { defineConfig, devices } from '@playwright/test';
import { getSettings } from './src/config.ts';

const settings = getSettings();

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: process.env.CI ? 2 : (process.env.PLAYWRIGHT_WORKERS ? parseInt(process.env.PLAYWRIGHT_WORKERS, 10) : 3),
  timeout: settings.timeouts.testTimeoutMs || 60000,
  expect: {
    timeout: settings.timeouts.defaultElementMs || 10000,
  },
  reporter: [
    ['list'],
  ],
  use: {
    headless: process.env.HEADED === '1' ? false : undefined,
    viewport: settings.viewport,
    actionTimeout: 10000,
    navigationTimeout: settings.timeouts.navigationMs || 30000,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: [/.*replay\.spec\.ts/],
      use: {
        ...devices['Desktop Chrome'],
        viewport: settings.viewport,
      },
    },
    {
      name: 'replay',
      testMatch: [/.*replay\.spec\.ts/],
      use: {
        ...devices['Desktop Chrome'],
        viewport: settings.viewport,
      },
    },
    {
      name: 'firefox',
      testIgnore: [/.*replay\.spec\.ts/],
      use: {
        ...devices['Desktop Firefox'],
        viewport: settings.viewport,
      },
    },
    {
      name: 'webkit',
      testIgnore: [/.*replay\.spec\.ts/],
      use: {
        ...devices['Desktop Safari'],
        viewport: settings.viewport,
      },
    },
    {
      name: 'chromium-unthrottled',
      testIgnore: [/.*replay\.spec\.ts/],
      use: {
        ...devices['Desktop Chrome'],
        viewport: settings.viewport,
      },
    },
    // Mode-specific projects for direct invocation e.g. --project=public or --project=auth
    {
      name: 'public',
      use: {
        ...devices['Desktop Chrome'],
        viewport: settings.viewport,
      },
      // Runs without storageState
      metadata: { mode: 'public' },
    },
    {
      name: 'auth',
      use: {
        ...devices['Desktop Chrome'],
        viewport: settings.viewport,
        storageState: '.auth/vest.json',
      },
      metadata: { mode: 'auth' },
    },
  ],
});

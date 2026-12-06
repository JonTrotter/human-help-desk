import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end and accessibility suite (SPEC-002). Runs against the real app at BASE_URL,
 * which is the production container from `docker compose up` locally and in CI.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // CHG-032: the seeded user chooses User once, so specs that sign in keep landing on their returnTo.
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  // Traces and screenshots of failed tests land in the HTML report (AC-002-6).
  outputDir: 'test-results',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
})

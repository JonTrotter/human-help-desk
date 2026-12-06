import { defineConfig, devices } from '@playwright/test'

const MOBILE = { width: 390, height: 844 }
const DESKTOP = { width: 1440, height: 900 }
const NOTIFICATIONS = '**/notifications.spec.ts'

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
  // CHG-051: notifications.spec.ts counts the shared `user` account's unread notifications exactly
  // (AC-014-10), and other specs reply to and change the state of that account's tickets. So it runs
  // alone, after every other spec, and one viewport at a time.
  projects: [
    { name: 'mobile', testIgnore: NOTIFICATIONS, use: { ...devices['Desktop Chrome'], viewport: MOBILE } },
    { name: 'desktop', testIgnore: NOTIFICATIONS, use: { ...devices['Desktop Chrome'], viewport: DESKTOP } },
    {
      name: 'mobile-notifications',
      testMatch: NOTIFICATIONS,
      dependencies: ['mobile', 'desktop'],
      use: { ...devices['Desktop Chrome'], viewport: MOBILE },
    },
    {
      name: 'desktop-notifications',
      testMatch: NOTIFICATIONS,
      dependencies: ['mobile-notifications'],
      use: { ...devices['Desktop Chrome'], viewport: DESKTOP },
    },
  ],
})

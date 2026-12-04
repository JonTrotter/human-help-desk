import { chromium, type FullConfig } from '@playwright/test'

// CHG-032: the seeded `user` account is asked for its account type once (AC-003-31). Choose User here, once, so
// every other spec that signs in as it keeps landing on its returnTo.
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:8080'
  const browser = await chromium.launch()
  const page = await browser.newPage({ baseURL })
  try {
    await page.goto('/api/auth/login?returnTo=%2Fkb')
    await page.locator('#username').fill('user')
    await page.locator('#password').fill('user-password-local-only')
    await page.locator('#kc-login').click()
    await page.waitForURL((url) => url.pathname === '/kb' || url.pathname === '/account-type')
    if (new URL(page.url()).pathname === '/account-type') {
      await page.getByRole('radio', { name: /^User/ }).check()
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.waitForURL((url) => url.pathname === '/kb')
    }
  } finally {
    await browser.close()
  }
}

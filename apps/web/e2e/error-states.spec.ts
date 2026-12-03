import { expect, test } from '@playwright/test'
import { breakArticle } from './break-article'

// AC-002-20 (CHG-025). Runs in both the mobile and desktop projects.

test('AC-002-20: a page that throws shows Something went wrong inside the shell, and Back to Home recovers', async ({ page }) => {
  await breakArticle(page)
  await page.goto('/kb/KB0000001')
  await expect(page.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reload Page' })).toBeVisible()

  // The shell stays: the sidebar on desktop, the "Open menu" button on mobile.
  const menuButton = page.getByRole('button', { name: 'Open menu' })
  if (await menuButton.isVisible()) {
    await expect(menuButton).toBeVisible()
  } else {
    await expect(page.getByRole('complementary').getByRole('navigation', { name: 'Main' })).toBeVisible()
  }

  await page.getByRole('main').getByRole('link', { name: 'Back to Home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('region', { name: 'Trending articles' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toHaveCount(0)
})

test('AC-002-20: going offline shows the banner in a status region, and coming back says so', async ({ page, context }) => {
  await page.goto('/kb')
  await expect(page.getByRole('heading', { name: 'Popular articles' })).toBeVisible()
  const offline = "You're offline. Pages won't load and changes won't save until you're back."
  await context.setOffline(true)
  await expect(page.getByRole('status').filter({ hasText: offline })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('status').filter({ hasText: "You're back online." })).toBeVisible()
})

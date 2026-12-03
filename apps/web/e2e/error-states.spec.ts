import { expect, test } from '@playwright/test'
import { breakArticle, OFFLINE_TEXT } from './break-article'

// AC-002-20 (CHG-025). Runs in both the mobile and desktop projects.

test('AC-002-20: a page that throws shows Something went wrong inside the shell, and Back to Home recovers', async ({
  page,
}, testInfo) => {
  await breakArticle(page)
  await page.goto('/kb/KB0000001')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible()
  await expect(main.getByRole('button', { name: 'Reload Page' })).toBeVisible()

  // The shell stays: the sidebar on desktop, the "Open menu" button on mobile.
  if (testInfo.project.name === 'mobile') {
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible()
  } else {
    await expect(page.getByRole('complementary').getByRole('navigation', { name: 'Main' })).toBeVisible()
  }

  await main.getByRole('link', { name: 'Back to Home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'How can we help your human today?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toHaveCount(0)
})

test('AC-002-20: going offline shows the banner in a status region, and coming back says so', async ({
  page,
  context,
}) => {
  await page.goto('/kb')
  await expect(page.getByRole('heading', { name: 'Popular articles' })).toBeVisible()
  await context.setOffline(true)
  await expect(page.getByRole('status').filter({ hasText: OFFLINE_TEXT })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('status').filter({ hasText: "You're back online." })).toBeVisible()
})

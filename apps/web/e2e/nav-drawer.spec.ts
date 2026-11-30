import { expect, test } from '@playwright/test'

// The drawer exists only below 1280px (the desktop sidebar is always shown), so pin a
// mobile viewport. The test then runs, rather than being skipped, in every project.
test.use({ viewport: { width: 390, height: 844 } })

test('AC-002-5: the mobile nav drawer takes focus, traps it and closes on Escape', async ({ page }) => {
  await page.goto('/kb')
  const menuButton = page.getByRole('button', { name: 'Open menu' })
  await menuButton.click()

  const drawer = page.getByRole('dialog', { name: 'Menu' })
  await expect(drawer).toBeVisible()
  const focusInDrawer = () => drawer.evaluate((el) => el.contains(document.activeElement))
  // Focus moves in from an effect after the click, so poll for it.
  await expect.poll(focusInDrawer).toBe(true)

  // Tab past the last item and Shift+Tab past the first: focus stays inside.
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab')
  expect(await focusInDrawer()).toBe(true)
  for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+Tab')
  expect(await focusInDrawer()).toBe(true)

  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(menuButton).toBeFocused()
})

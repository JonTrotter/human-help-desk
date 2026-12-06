import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Opens the top bar's account menu (AC-003-66) and returns its panel. Every spec that reads the role or signs out
 * from the top bar goes through this (AC-003-68). Already open, it just returns the panel.
 */
export async function openAccountMenu(page: Page): Promise<Locator> {
  const avatar = page.getByRole('banner').getByRole('button', { name: /^Account menu: / })
  const panel = page.getByRole('banner').locator('[data-account-panel]')
  if ((await avatar.getAttribute('aria-expanded')) !== 'true') await avatar.click()
  await expect(avatar).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toBeVisible()
  return panel
}

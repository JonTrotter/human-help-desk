import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// SPEC-010 (CHG-084): the chat's message count, against `docker compose up` with Keycloak. Each test signs in as a
// fresh account and sends no chat message, so it uses none of the chat's limits (AC-010-9).
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function noViolations(page: Page) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(themeColor(theme, 'background'))
    await page.mouse.move(0, 0)
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    )
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
}

async function openPanel(page: Page, projectName: string) {
  if (projectName === 'desktop') {
    await page.getByRole('button', { name: 'Ask an Agent' }).click()
  } else {
    await page.goto('/')
    await page.getByRole('button', { name: 'Start Chat' }).click()
  }
  return page.getByRole('dialog', { name: 'Ask an Agent' })
}

async function signInAsNewUser(page: Page) {
  const account = await createFreshAccount()
  await signInFrom(page, '/tickets', account.username, account.password)
  await expect(page).toHaveURL(/\/account-type\?returnTo=/)
  await page.getByRole('radio', { name: /^User/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/tickets$/)
}

test('AC-010-62 the count follows the message and the limit', async ({ page }, info) => {
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/chat/messages') posts.push(r.url())
  })
  await signInAsNewUser(page)

  const dialog = await openPanel(page, info.project.name)
  const field = dialog.getByLabel('Message', { exact: true })
  await expect(field).toBeVisible()
  await expect(dialog.getByText('0 of 1,000 characters', { exact: true })).toBeVisible()

  await field.fill('x'.repeat(995) + '🙂'.repeat(5))
  await expect(dialog.getByText('1,000 of 1,000 characters', { exact: true })).toBeVisible()

  await field.press('End')
  await field.pressSequentially('y')
  const over = dialog.getByText('1,001 of 1,000 characters, 1 too many', { exact: true })
  await expect(over).toBeVisible()
  await expect(dialog.locator('[aria-live="polite"]')).toHaveText('Over the 1,000-character limit.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await noViolations(page)

  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText('Keep messages to 1,000 characters or fewer.')).toBeVisible()
  expect(posts).toEqual([])

  await field.press('End')
  await field.press('Backspace')
  const back = dialog.getByText('1,000 of 1,000 characters', { exact: true })
  await expect(back).toBeVisible()
  await expect(back).toHaveClass(/text-muted-foreground/)
  await expect(back).not.toHaveClass(/text-destructive/)
  expect(posts).toEqual([])
})

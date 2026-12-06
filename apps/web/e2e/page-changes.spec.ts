import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BOT_PERSONAS } from '../src/lib/bot-personas'
import { breakArticle } from './break-article'
import { themeColor } from './tokens'

// AC-002-37 (CHG-062): page titles, and focus, scroll and the announcement when the page changes. Runs in both the
// mobile and desktop projects. Axe runs here, not in a11y.spec.ts (Q451).

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const persona = BOT_PERSONAS[0]

const TITLES: [path: string, title: string][] = [
  ['/', 'Human Help Desk'],
  ['/kb', 'Knowledge Base · Human Help Desk'],
  ['/kb/KB0000001', 'Article KB0000001 · Human Help Desk'],
  ['/tickets', 'Ticket Queue · Human Help Desk'],
  ['/status', 'System Status · Human Help Desk'],
  ['/bots', 'Bot Directory · Human Help Desk'],
  [`/bots/${persona.handle}`, `${persona.name} · Human Help Desk`],
  ['/legal/privacy', 'Privacy Policy · Human Help Desk'],
  ['/no-such-page/at-all', 'Page Not Found · Human Help Desk'],
  ['/tickets/not-a-number', 'Ticket Not Found · Human Help Desk'],
  ['/bots/nobody-at-all', 'Bot Not Found · Human Help Desk'],
]

const announcement = (page: Page) => page.getByTestId('page-announcement')
const mainIsFocused = (page: Page) => page.evaluate(() => document.activeElement?.id === 'main')

test("AC-002-37 each route's title", async ({ page }) => {
  for (const [path, title] of TITLES) {
    await page.goto(path)
    await expect(page).toHaveTitle(title)
  }
  // No announcement on a full load.
  await expect(announcement(page)).toHaveText('')
})

test('AC-002-37 a footer link scrolls to the top, focuses main and announces', async ({ page }) => {
  // The footer is part of the shell and stays, so a footer link keeps its focus (AC-002-35): scroll and announce.
  await page.goto('/legal/terms')
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of Use' })).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  const footerLink = page.getByRole('contentinfo').getByRole('link', { name: 'Privacy Policy' })
  await footerLink.click()
  await expect(page).toHaveTitle('Privacy Policy · Human Help Desk')
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(announcement(page)).toHaveText('Privacy Policy')
  await expect(announcement(page)).toHaveAttribute('aria-live', 'polite')
  await expect(footerLink).toBeFocused()

  // A link inside the page leaves with it, so focus that would fall to <body> moves to main instead.
  await page.goto('/legal/terms')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.locator('main a[href="/legal/privacy"]').last().click()
  await expect(page).toHaveTitle('Privacy Policy · Human Help Desk')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(announcement(page)).toHaveText('Privacy Policy')
  await expect.poll(() => mainIsFocused(page)).toBe(true)

  await page.keyboard.press('Tab')
  const insideMain = await page.evaluate(() => {
    const el = document.activeElement
    return !!el && el.id !== 'main' && !!document.getElementById('main')?.contains(el)
  })
  expect(insideMain).toBe(true)
})

test('AC-002-37 Back announces the previous page', async ({ page }) => {
  await page.goto('/kb')
  const row = page.locator('main a[href="/kb/KB0000001"]').first()
  await row.click()
  await expect(page).toHaveTitle('Article KB0000001 · Human Help Desk')
  await expect(announcement(page)).toHaveText('Article KB0000001')
  await page.goBack()
  await expect(page).toHaveTitle('Knowledge Base · Human Help Desk')
  await expect(announcement(page)).toHaveText('Knowledge Base')
})

test('AC-002-37 a nav link keeps focus', async ({ page }, testInfo) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Human Help Desk')
  if (testInfo.project.name === 'mobile') {
    const menuButton = page.getByRole('button', { name: 'Open menu' })
    await menuButton.click()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Status' }).click()
    await expect(page).toHaveTitle('System Status · Human Help Desk')
    await expect(menuButton).toBeFocused()
  } else {
    const link = page.getByRole('complementary').getByRole('link', { name: 'Status' })
    await link.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveTitle('System Status · Human Help Desk')
    await expect(link).toBeFocused()
  }
  await expect(announcement(page)).toHaveText('System Status')
})

test('AC-002-37 a query change does nothing', async ({ page }) => {
  await page.goto('/tickets')
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeVisible()
  const resolved = page.getByRole('navigation', { name: 'Ticket tabs' }).getByRole('link', { name: /^Resolved/ })
  await resolved.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\?tab=resolved/)
  await expect(page).toHaveTitle('Ticket Queue · Human Help Desk')
  await expect(announcement(page)).toHaveText('')
  await expect(page.getByRole('navigation', { name: 'Ticket tabs' }).getByRole('link', { name: /^Resolved/ })).toBeFocused()
})

test("AC-002-37 the error page's title", async ({ page }) => {
  await breakArticle(page)
  await page.goto('/kb/KB0000001')
  await expect(page.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible()
  await expect(page).toHaveTitle('Something Went Wrong · Human Help Desk')
  await page.getByRole('main').getByRole('link', { name: 'Back to Home' }).click()
  await expect(page).toHaveTitle('Human Help Desk')
  await expect(announcement(page)).toHaveText('Home')
})

for (const theme of ['light', 'dark'] as const) {
  test(`AC-002-37 axe after a page change in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    // A page change: /kb → an article → Back to /kb.
    await page.goto('/kb')
    await page.locator('main a[href="/kb/KB0000001"]').first().click()
    await expect(page).toHaveTitle('Article KB0000001 · Human Help Desk')
    await page.goBack()
    await expect(page).toHaveTitle('Knowledge Base · Human Help Desk')
    await expect(page.getByRole('heading', { name: 'Popular articles' })).toBeVisible()
    await page.getByRole('main').focus()
    await expect.poll(() => mainIsFocused(page)).toBe(true)

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

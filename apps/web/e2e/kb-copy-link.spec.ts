import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// AC-001-81 (CHG-080): "Copy Link" on the article page, signed out, at both project widths, with the clipboard
// permissions granted so the test can read what was written. Axe runs here, not in a11y.spec.ts (Q451).
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ARTICLE = '/kb/KB0000001'

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

const copyButton = (page: Page) => page.getByRole('button', { name: 'Copy Link', exact: true })

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(themeColor(theme, 'background'))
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

test("AC-001-81 Copy Link copies the article's link", async ({ page }) => {
  await page.goto(ARTICLE)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Resolution' }).click()
  await expect(page).toHaveURL(/#resolution$/)

  await copyButton(page).click()
  await expect(page.getByTestId('kb-copy-status')).toHaveText('Link copied.')
  await expect(copyButton(page)).toBeFocused()

  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toBe(new URL(ARTICLE, page.url()).href)
  expect(copied).not.toContain('#')

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await axeBothThemes(page)
})

test('AC-001-81 a refused copy shows the link', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Refused', 'NotAllowedError'))
  })
  await page.goto(ARTICLE)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  await copyButton(page).click()
  const alert = page.getByRole('alert').filter({ hasText: 'Couldn’t copy the link.' })
  await expect(alert).toContainText('Couldn’t copy the link. Here it is to copy yourself:')
  await expect(alert).toContainText(new URL(ARTICLE, page.url()).href)
  await expect(page.getByTestId('kb-copy-status')).toHaveText('')
  await expect(copyButton(page)).toBeFocused()

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await axeBothThemes(page)
})

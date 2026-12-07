import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// AC-001-86 (CHG-082): article numbers in an article's text link to the article, signed out, at both project widths.
// It checks the address and the caption, not KB0000001's title, because kb-editor.spec.ts edits that article.
// Axe runs here, not in a11y.spec.ts (Q451).
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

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

const resolutionLink = (page: Page) =>
  page.getByRole('region', { name: 'Resolution' }).getByRole('link', { name: 'KB0000001', exact: true })

test('AC-001-86 a cited number opens its article', async ({ page }) => {
  await page.goto('/kb/KB0000003')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(resolutionLink(page)).toHaveAttribute('href', '/kb/KB0000001')

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await axeBothThemes(page)

  await resolutionLink(page).click()
  await expect(page).toHaveURL(/\/kb\/KB0000001$/)
  await expect(page.getByTestId('kb-article-meta')).toContainText('KB0000001')

  await page.goBack()
  await expect(page).toHaveURL(/\/kb\/KB0000003$/)
  await expect(page.getByTestId('kb-article-meta')).toContainText('KB0000003')
})

test('AC-001-86 KB0000014 links its citation', async ({ page }) => {
  await page.goto('/kb/KB0000014')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(resolutionLink(page)).toHaveAttribute('href', '/kb/KB0000001')
})

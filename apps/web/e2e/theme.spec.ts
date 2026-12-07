import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// AC-002-32 (CHG-055). Each test runs at both viewports, from the mobile and desktop projects.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 1280

/** The visible toggle: in the top bar from 1280px, in the drawer (opened from "Open menu") below. */
async function toggle(page: Page) {
  if (isMobile(page)) {
    const drawer = page.getByRole('dialog', { name: 'Menu' })
    if (!(await drawer.isVisible())) await page.getByRole('button', { name: 'Open menu' }).click()
    return drawer.getByRole('button', { name: 'Dark theme' })
  }
  return page.getByRole('banner').getByRole('button', { name: 'Dark theme' })
}

const dataTheme = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'))
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('hhd.theme'))

test('AC-002-32 switching to dark sticks after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const button = await toggle(page)
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  expect(await dataTheme(page)).toBe('dark')
  await expect.poll(() => background(page)).toBe(themeColor('dark', 'background'))

  await page.reload()
  expect(await dataTheme(page)).toBe('dark')
  await expect.poll(() => background(page)).toBe(themeColor('dark', 'background'))
  await expect(await toggle(page)).toHaveAttribute('aria-pressed', 'true')
})

test('AC-002-32 switching back to the system theme clears the choice', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const button = await toggle(page)
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  expect(await stored(page)).toBe('light')
  expect(await dataTheme(page)).toBe('light')
  await expect.poll(() => background(page)).toBe(themeColor('light', 'background'))

  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  expect(await stored(page)).toBeNull()
  expect(await dataTheme(page)).toBeNull()
  await expect.poll(() => background(page)).toBe(themeColor('dark', 'background'))
})

test('AC-002-32 the pre-paint script applies the choice before the app runs', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('hhd.theme', 'dark'))
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.resourceType() === 'script' && new URL(request.url()).pathname !== '/theme-init.js') return route.abort()
    return route.continue()
  })
  await page.reload()
  expect(await dataTheme(page)).toBe('dark')
  expect(await background(page)).toBe(themeColor('dark', 'background'))
  // The app never ran, so only the pre-paint script can have set it.
  await expect(page.locator('#root')).toBeEmpty()
})

for (const theme of ['light', 'dark'] as const) {
  test(`AC-002-32 axe with the toggle in both themes (${theme})`, async ({ page }) => {
    // Start from the other system theme so the toggle, not the system, sets this one.
    await page.emulateMedia({ colorScheme: theme === 'dark' ? 'light' : 'dark' })
    await page.goto('/')
    const button = await toggle(page)
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false')
    await expect(button).toBeVisible()
    expect(await dataTheme(page)).toBe(theme)
    await expect.poll(() => background(page)).toBe(themeColor(theme, 'background'))

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openAccountMenu } from './account-menu'
import { signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// AC-003-68 (CHG-057): the account menu and the Settings page, against `docker compose up` with Keycloak. Each test
// runs at both viewports, from the mobile and desktop projects. Axe runs here, not in a11y.spec.ts (Q451).
const USER = { username: 'user', password: 'user-password-local-only', name: 'Test User' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1280
const avatar = (page: Page) => page.getByRole('banner').getByRole('button', { name: `Account menu: ${USER.name}` })
const panel = (page: Page) => page.getByRole('banner').locator('[data-account-panel]')
const dataTheme = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'))
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('hhd.theme'))
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)

async function signIn(page: Page, from = '/') {
  await signInFrom(page, from, USER.username, USER.password)
  await expect(avatar(page)).toBeVisible()
}

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
    await expect.poll(() => background(page)).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
}

test('AC-003-68 the menu lists the account’s items and Escape closes it', async ({ page }) => {
  await signIn(page)
  await avatar(page).click()
  await expect(avatar(page)).toHaveAttribute('aria-expanded', 'true')
  const menu = panel(page)
  await expect(menu).toBeVisible()
  const items = [
    menu.getByText(USER.name, { exact: true }),
    menu.getByRole('link', { name: 'Account type: User. Change it.' }),
    menu.getByRole('link', { name: 'Your account' }),
    menu.getByRole('link', { name: 'Settings' }),
    menu.getByRole('button', { name: 'Sign out' }),
  ]
  let lastY = -Infinity
  for (const item of items) {
    await expect(item).toBeVisible()
    const box = await item.boundingBox()
    expect(box!.y).toBeGreaterThan(lastY)
    lastY = box!.y
  }
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(avatar(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(avatar(page)).toBeFocused()
})

test('AC-003-68 Settings changes the theme and it sticks', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await signIn(page)
  await (await openAccountMenu(page)).getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(panel(page)).toBeHidden()
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Match my device' })).toBeChecked()

  await page.getByRole('radio', { name: 'Dark' }).check()
  expect(await dataTheme(page)).toBe('dark')
  expect(await stored(page)).toBe('dark')
  await expect.poll(() => background(page)).toBe(themeColor('dark', 'background'))
  await expect(page.getByText('Theme set to Dark.')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked()
  if (isDesktop(page)) {
    await expect(page.getByRole('banner').getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true')
  }

  // Light is pinned even though the system is light too.
  await page.getByRole('radio', { name: 'Light' }).check()
  expect(await stored(page)).toBe('light')
  expect(await dataTheme(page)).toBe('light')

  await page.getByRole('radio', { name: 'Match my device' }).check()
  expect(await stored(page)).toBeNull()
  expect(await dataTheme(page)).toBeNull()
})

test('AC-003-68 Your account and Sign out from the menu', async ({ page }) => {
  await signIn(page)
  await (await openAccountMenu(page)).getByRole('link', { name: 'Your account' }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible()

  await (await openAccountMenu(page)).getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL((url) => url.port === '8080' && url.pathname === '/')
  expect((await page.request.get('/api/me')).status()).toBe(401)
})

test('AC-003-68 signed out /settings goes to sign-in', async ({ page }) => {
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fsettings$/)
})

test('AC-003-68 axe on the open menu and Settings in both themes', async ({ page }) => {
  await signIn(page)
  await openAccountMenu(page)
  await axeBothThemes(page)
  await page.goto('/settings')
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await axeBothThemes(page)
})

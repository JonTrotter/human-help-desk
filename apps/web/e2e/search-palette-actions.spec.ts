import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

// SPEC-002 (CHG-068): the search palette's "Actions" group, at both viewports, against `docker compose up` with
// Keycloak. Nothing is sent in the chat, so no test uses the chat's daily limit. Axe runs here, not in a11y.spec.ts (Q451).
const USER = { username: 'user', password: 'user-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const isDesktop = (info: TestInfo) => info.project.name === 'desktop'
const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' })
const field = (page: Page) => palette(page).getByRole('combobox')
const actions = (page: Page) => palette(page).getByRole('group', { name: 'Actions' })
const chat = (page: Page) => page.getByRole('dialog', { name: 'Ask an Agent' })

/** Ctrl+K with the "Search the help desk" trigger focused from 1280px, the icon button below. Returns the opener. */
async function openPalette(page: Page, info: TestInfo) {
  const opener = isDesktop(info)
    ? page.locator('[data-search-trigger]')
    : page.locator('[data-search-icon]')
  if (isDesktop(info)) {
    await opener.focus()
    await page.keyboard.press('Control+k')
  } else {
    await opener.click()
  }
  await expect(field(page)).toBeFocused()
  return opener
}

async function signIn(page: Page) {
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

test('AC-002-56 signed out, Ask an Agent from the palette on an article opens the chat', async ({ page }, info) => {
  await page.goto('/kb/KB0000001')
  const opener = await openPalette(page, info)
  await expect(actions(page).getByRole('option', { name: 'Ask an Agent' })).toBeVisible()
  await field(page).fill('chat')
  await page.keyboard.press('Enter')
  await expect(chat(page)).toBeVisible()
  await expect(palette(page)).toHaveCount(0)
  await expect.poll(() => chat(page).evaluate((d) => d.contains(document.activeElement))).toBe(true)
  await expect(page).toHaveURL(/\/kb\/KB0000001$/)
  await page.keyboard.press('Escape')
  await expect(chat(page)).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('AC-002-56 signed in, Ask an Agent from the palette opens the chat', async ({ page }, info) => {
  await signIn(page)
  await openPalette(page, info)
  await actions(page).getByRole('option', { name: 'Ask an Agent' }).click()
  await expect(chat(page)).toBeVisible()
  await expect.poll(() => chat(page).evaluate((d) => d.contains(document.activeElement))).toBe(true)
  await chat(page).getByRole('button', { name: 'Close chat' }).click()
  await expect(chat(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/tickets$/)
})

test('AC-002-56 switch the theme from the palette and it sticks after a reload', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  let opener = await openPalette(page, info)
  await field(page).fill('dark')
  await actions(page).getByRole('option', { name: 'Switch to dark theme' }).click()
  await expect(palette(page)).toHaveCount(0)
  await expect(opener).toBeFocused()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => localStorage.getItem('hhd.theme'))).toBe('dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => localStorage.getItem('hhd.theme'))).toBe('dark')
  opener = await openPalette(page, info)
  await expect(actions(page).getByRole('option', { name: 'Switch to light theme' })).toBeVisible()
  await expect(actions(page).getByRole('option', { name: 'Switch to dark theme' })).toHaveCount(0)
})

test('AC-002-56 axe with actions showing, in both themes', async ({ page }, info) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/')
    await openPalette(page, info)
    await expect(actions(page)).toBeVisible()
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, `${theme}: ${JSON.stringify(results.violations, null, 2)}`).toEqual([])
    await page.keyboard.press('Escape')
  }
})

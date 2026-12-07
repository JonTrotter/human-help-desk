import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

// SPEC-002 (CHG-072): the "/" shortcut for search and its off switch, at both viewports, against `docker compose up`
// with Keycloak. Nothing is sent in the chat, so no test uses the chat's daily limit. Axe runs here, not in
// a11y.spec.ts (Q451).
const USER = { username: 'user', password: 'user-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const KEY = 'hhd.shortcut.slash'

const isDesktop = (info: TestInfo) => info.project.name === 'desktop'
const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' })
const field = (page: Page) => palette(page).getByRole('combobox')
const actions = (page: Page) => palette(page).getByRole('group', { name: 'Actions' })
const chat = (page: Page) => page.getByRole('dialog', { name: 'Ask an Agent' })
const main = (page: Page) => page.locator('main')
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY)

/** Control+K with the trigger focused from 1280px, the icon button below. Returns the opener. */
async function openPalette(page: Page, info: TestInfo) {
  const opener = isDesktop(info) ? page.locator('[data-search-trigger]') : page.locator('[data-search-icon]')
  if (isDesktop(info)) {
    await opener.focus()
    await page.keyboard.press('Control+k')
  } else {
    await opener.click()
  }
  await expect(field(page)).toBeFocused()
  return opener
}

/** Presses "/" with focus on `main` and expects the palette to open, or not. */
async function slashFromMain(page: Page, opens: boolean) {
  await main(page).focus()
  await page.keyboard.press('/')
  if (opens) {
    await expect(field(page)).toBeFocused()
    await expect(field(page)).toHaveValue('')
  } else {
    // Give a wrongly opened palette time to show before checking it didn't.
    await page.waitForTimeout(200)
    await expect(palette(page)).toHaveCount(0)
  }
}

async function signIn(page: Page, returnTo: string) {
  await page.goto(`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(new RegExp(`${returnTo}$`))
}

test('AC-002-63 "/" opens the palette and Escape returns focus', async ({ page }) => {
  await page.goto('/kb')
  await slashFromMain(page, true)
  await expect(page).toHaveURL(/\/kb$/)
  await page.keyboard.press('Escape')
  await expect(palette(page)).toHaveCount(0)
  await expect(main(page)).toBeFocused()
})

test('AC-002-63 "/" in a text field or the chat is typed, not caught', async ({ page }, info) => {
  // The chat's message field shows only signed in (SPEC-010).
  await signIn(page, '/kb')
  const search = page.getByRole('searchbox', { name: 'Search the Knowledge Base' })
  await search.click()
  await page.keyboard.type('a/b')
  await expect(search).toHaveValue('a/b')
  await expect(palette(page)).toHaveCount(0)

  if (isDesktop(info)) {
    await page.getByRole('button', { name: 'Ask an Agent' }).click()
  } else {
    await openPalette(page, info)
    await actions(page).getByRole('option', { name: 'Ask an Agent' }).click()
  }
  await expect(chat(page)).toBeVisible()
  const message = chat(page).getByLabel('Message', { exact: true })
  await message.click()
  await page.keyboard.press('/')
  await expect(message).toHaveValue('/')
  await expect(palette(page)).toHaveCount(0)
  // Nor on one of the chat's buttons: the panel is a modal dialog.
  await chat(page).getByRole('button', { name: 'Close chat' }).focus()
  await page.keyboard.press('/')
  await page.waitForTimeout(200)
  await expect(palette(page)).toHaveCount(0)
  await expect(chat(page)).toBeVisible()
})

test('AC-002-63 turning it off from the palette survives a reload', async ({ page }, info) => {
  await page.goto('/kb')
  const opener = await openPalette(page, info)
  await actions(page).getByRole('option', { name: 'Turn off the / shortcut' }).click()
  await expect(palette(page)).toHaveCount(0)
  await expect(opener).toBeFocused()
  expect(await stored(page)).toBe('off')
  await slashFromMain(page, false)
  await page.reload()
  expect(await stored(page)).toBe('off')
  await slashFromMain(page, false)
  if (isDesktop(info)) {
    await expect(page.locator('[data-search-trigger]')).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K')
  }
})

test('AC-002-63 turning it back on from the palette', async ({ page }, info) => {
  await page.goto('/kb')
  await page.evaluate((key) => localStorage.setItem(key, 'off'), KEY)
  await page.reload()
  await openPalette(page, info)
  await actions(page).getByRole('option', { name: 'Turn on the / shortcut' }).click()
  await expect(palette(page)).toHaveCount(0)
  expect(await stored(page)).toBeNull()
  if (isDesktop(info)) {
    await expect(page.locator('[data-search-trigger]')).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K /')
  }
  await slashFromMain(page, true)
})

test('AC-002-63 Settings turns it off and on', async ({ page }) => {
  await signIn(page, '/settings')
  const box = page.getByRole('checkbox', { name: 'Open search with /' })
  await expect(box).toBeChecked()
  await box.uncheck()
  expect(await stored(page)).toBe('off')
  await page.goto('/tickets')
  await slashFromMain(page, false)
  await page.goto('/settings')
  await expect(box).not.toBeChecked()
  await box.check()
  expect(await stored(page)).toBeNull()
})

test('AC-002-63 axe on Settings and the palette with the shortcut action, in both themes', async ({ page }, info) => {
  await signIn(page, '/settings')
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/settings')
    await expect(page.getByRole('checkbox', { name: 'Open search with /' })).toBeVisible()
    let results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, `settings ${theme}: ${JSON.stringify(results.violations, null, 2)}`).toEqual([])

    await openPalette(page, info)
    await expect(actions(page).getByRole('option', { name: 'Turn off the / shortcut' })).toBeVisible()
    results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, `palette ${theme}: ${JSON.stringify(results.violations, null, 2)}`).toEqual([])
    await page.keyboard.press('Escape')
  }
})

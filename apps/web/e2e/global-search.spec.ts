import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-002 (CHG-049): the top bar's search palette, against `docker compose up`, at both viewports.
const USER = { username: 'user', password: 'user-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const isDesktop = (info: TestInfo) => info.project.name === 'desktop'
const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' })
const field = (page: Page) => palette(page).getByRole('combobox')

/** Control+K at desktop, the icon button at mobile (AC-002-27). Returns what should get focus back. */
async function openPalette(page: Page, info: TestInfo) {
  const opener = page.getByRole('button', { name: 'Search the help desk' })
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

test('AC-002-27 signed out, find an article from Home', async ({ page }, info) => {
  await page.goto('/')
  await openPalette(page, info)
  await field(page).fill('coffee')
  const kb = palette(page).getByRole('group', { name: 'Knowledge Base' })
  const option = kb.getByRole('option', { name: /Human will not boot before coffee/ })
  await expect(option).toBeVisible()
  await option.click()
  await expect(page).toHaveURL(/\/kb\/KB0000001$/)
  await expect(palette(page)).toHaveCount(0)

  await openPalette(page, info)
  await expect(field(page)).toHaveValue('')
})

test('AC-002-27 signed in, find your own ticket by keyboard', async ({ page }, info) => {
  await signIn(page)
  const word = `palette${Date.now().toString(36)}`
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(`Human ignores the ${word} alarm`)
  await page.getByLabel('Description').fill('The alarm rang three times and the human kept typing.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  const path = new URL(page.url()).pathname
  const number = path.split('/').pop()!

  await page.goto('/kb')
  await openPalette(page, info)
  await field(page).fill(word)
  const tickets = palette(page).getByRole('group', { name: 'Tickets' })
  const option = tickets.getByRole('option', { name: new RegExp(number) })
  await expect(option).toBeVisible()
  for (let i = 0; i < 20 && (await option.getAttribute('aria-selected')) !== 'true'; i++) {
    await page.keyboard.press('ArrowDown')
  }
  await expect(option).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`${path}$`))
})

test('AC-002-27 Escape returns focus', async ({ page }, info) => {
  await page.goto('/')
  const opener = await openPalette(page, info)
  await page.keyboard.press('Escape')
  await expect(palette(page)).toHaveCount(0)
  await expect(opener.filter({ visible: true })).toBeFocused()
  await expect(page).toHaveURL(/\/$/)
})

test('AC-002-27 axe passes with the palette open, in both themes', async ({ page }, info) => {
  await page.goto('/')
  await openPalette(page, info)
  await field(page).fill('coffee')
  await expect(palette(page).getByRole('status')).toHaveText(/\d+ results?/)
  for (const theme of ['light', 'dark'] as const) {
    // Reduced motion turns transitions off, so axe never sees colours halfway between themes.
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
})

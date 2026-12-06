import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-002 (CHG-065): the priority chip and the one badge on the palette's ticket options, at both viewports.
// The `fake` classifier holds a ticket whose description has `spicy-hold` (AC-009-19); the worker decides a few
// seconds after filing, so the palette is closed and reopened until it has. Axe runs here, not in a11y.spec.ts (Q451).
const USER = { username: 'user', password: 'user-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DEMO = 'Human will not boot before coffee, again'
const MODERATION = ['Checking', 'Pending review', 'Not approved']
const CHIP = /^P[1-4] (Critical|High|Moderate|Low)$/

const isDesktop = (info: TestInfo) => info.project.name === 'desktop'
const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' })
const field = (page: Page) => palette(page).getByRole('combobox')
const ticketOption = (page: Page, name: string | RegExp) =>
  palette(page).getByRole('group', { name: 'Tickets' }).getByRole('option', { name })
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function openPalette(page: Page, info: TestInfo) {
  const opener = page.getByRole('button', { name: 'Search the help desk' })
  if (isDesktop(info)) {
    await opener.focus()
    await page.keyboard.press('Control+k')
  } else {
    await opener.click()
  }
  await expect(field(page)).toBeFocused()
}

async function search(page: Page, info: TestInfo, text: string) {
  await openPalette(page, info)
  await field(page).fill(text)
  await expect(palette(page).getByRole('status')).toHaveText(/\d+ results?/)
}

async function signIn(page: Page) {
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

/** The chip is the pill whose text is a code and its label. */
const chipOf = (option: ReturnType<typeof ticketOption>) => option.locator('.rounded-full').filter({ hasText: CHIP })

async function expectNo(option: ReturnType<typeof ticketOption>, words: string[]) {
  for (const word of words) await expect(option.getByText(word, { exact: true })).toHaveCount(0)
}

/** Files an Incident held by the fake classifier and returns its number. */
async function fileHeld(page: Page, word: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(`Human hoards the ${word} stapler`)
  await page.getByLabel('Description').fill('Three staplers so far, none returned. spicy-hold')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname.split('/').pop()!
}

/** Closes and reopens the palette until the held ticket's option shows "Pending review" (at most 20 s). */
async function searchUntilHeld(page: Page, info: TestInfo, word: string, number: string) {
  await expect(async () => {
    if ((await palette(page).count()) > 0) await page.keyboard.press('Escape')
    await search(page, info, word)
    await expect(ticketOption(page, new RegExp(number)).getByText('Pending review', { exact: true })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
}

test('AC-002-49 signed out, a public ticket shows its priority and no badge', async ({ page }, info) => {
  await page.goto('/')
  await search(page, info, DEMO)
  const option = ticketOption(page, new RegExp(escape(DEMO))).first()
  await expect(option).toBeVisible()
  await expect(chipOf(option)).toHaveCount(1)
  await expect(chipOf(option)).toHaveText(CHIP)
  await expectNo(option, ['Public', ...MODERATION])
})

test('AC-002-49 signed in, a public ticket shows Public', async ({ page }, info) => {
  await signIn(page)
  await search(page, info, DEMO)
  const option = ticketOption(page, new RegExp(escape(DEMO))).first()
  await expect(option).toBeVisible()
  await expect(chipOf(option)).toHaveText(CHIP)
  await expect(option.getByText('Public', { exact: true })).toBeVisible()
  await expectNo(option, MODERATION)
  // AC-002-48: the second line wraps inside the option, so the palette never scrolls sideways (390px on mobile).
  const listbox = palette(page).getByRole('listbox')
  expect(await listbox.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})

test('AC-002-49 signed in, your held ticket shows Pending review', async ({ page }, info) => {
  test.setTimeout(60_000)
  await signIn(page)
  const word = `badge${Date.now().toString(36)}${info.project.name}`
  const number = await fileHeld(page, word)
  await page.goto('/kb')
  await searchUntilHeld(page, info, word, number)
  const option = ticketOption(page, new RegExp(number))
  await expect(chipOf(option)).toHaveText(CHIP)
  await expectNo(option, ['Public', 'Checking', 'Not approved'])
})

test('AC-002-49 axe with chips and badges showing, in both themes', async ({ page }, info) => {
  test.setTimeout(60_000)
  await signIn(page)
  const word = `badgeaxe${Date.now().toString(36)}${info.project.name}`
  const number = await fileHeld(page, word)
  await page.goto('/kb')
  // Reopen with a query that finds both the held ticket and the public demo ticket.
  await searchUntilHeld(page, info, word, number)
  await page.keyboard.press('Escape')
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(themeColor(theme, 'background'))
    for (const query of [word, DEMO]) {
      await search(page, info, query)
      const badge = query === word ? 'Pending review' : 'Public'
      await expect(palette(page).getByRole('group', { name: 'Tickets' }).getByText(badge, { exact: true }).first()).toBeVisible()
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations, `${theme} ${badge}`).toEqual([])
      await page.keyboard.press('Escape')
    }
  }
})

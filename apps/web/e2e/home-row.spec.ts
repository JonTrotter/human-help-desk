import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-004 (CHG-014): the Home desktop row, against `docker compose up` with Keycloak. Runs in the mobile (390) and
// desktop (1440) projects. Accounts come from deploy/keycloak/hhd-realm.json.
const USER = { username: 'user', password: 'user-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const RAIL_WIDTH = 352

async function signIn(page: Page) {
  await page.context().clearCookies()
  // Signed out, /tickets is the public queue (AC-006-43), so sign in through the login route back to it.
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

async function fileIncident(page: Page, summary: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Refuses to restart. Says it is "fine". It is not fine.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
}

const myTickets = (page: Page) => page.getByRole('region', { name: 'My open tickets' })
const humanStatus = (page: Page) => page.getByRole('region', { name: 'Human status' })
const trending = (page: Page) => page.getByRole('region', { name: 'Trending articles' })
const recentPublic = (page: Page) => page.getByRole('region', { name: 'Recent public tickets' })

/** Waits for every Home section to finish loading, so the geometry is the final layout. */
async function loaded(page: Page, signedIn: boolean) {
  if (signedIn) await expect(myTickets(page).getByRole('listitem').first()).toBeVisible()
  // Signed out, the tickets section is Recent public tickets (AC-004-20, AC-004-25); wait until it leaves loading.
  else {
    await expect(recentPublic(page)).toBeVisible()
    await expect(recentPublic(page).locator('[aria-busy="true"]')).toHaveCount(0)
  }
  await expect(humanStatus(page).getByRole('link', { name: 'Go to System Status' })).toBeVisible()
  await expect(trending(page).getByRole('listitem')).toHaveCount(5)
}

async function box(locator: Locator) {
  const b = await locator.boundingBox()
  expect(b).not.toBeNull()
  return b!
}

async function noHorizontalScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
}

test('AC-004-24 AC-004-20 AC-004-21 AC-004-23: signed in, My open tickets and Human status lay out as the viewport calls for', async ({
  page,
}, testInfo) => {
  await signIn(page)
  await fileIncident(page, `Home row ${testInfo.project.name} ${Date.now()}`)
  await page.goto('/')
  await loaded(page, true)

  await expectRow(page, myTickets(page), testInfo.project.name)
  await noHorizontalScroll(page)
})

/** The row geometry for the tickets section beside (1440) or above (390) Human status (AC-004-20, AC-004-21). */
async function expectRow(page: Page, tickets: Locator, project: string) {
  const mine = await box(tickets)
  const status = await box(humanStatus(page))
  const trend = await box(trending(page))
  if (project === 'desktop') {
    expect(status.x).toBeGreaterThanOrEqual(mine.x + mine.width - 1)
    expect(Math.abs(status.y - mine.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(status.width - RAIL_WIDTH)).toBeLessThanOrEqual(1)
    expect(trend.y).toBeGreaterThanOrEqual(Math.max(mine.y + mine.height, status.y + status.height) - 1)
  } else {
    expect(status.y).toBeGreaterThanOrEqual(mine.y + mine.height - 1)
    expect(Math.abs(status.x - mine.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(status.width - mine.width)).toBeLessThanOrEqual(1)
    expect(trend.y).toBeGreaterThanOrEqual(status.y + status.height - 1)
  }
}

// CHG-022 modified AC-004-20 and AC-004-22: signed out, Recent public tickets takes the tickets slot, so the row holds.
test('AC-004-24 AC-004-22 AC-004-23: signed out, Recent public tickets takes the tickets slot beside Human status, with no My open tickets', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await loaded(page, false)
  await expect(page.getByText('My open tickets')).toHaveCount(0)
  await expectRow(page, recentPublic(page), testInfo.project.name)
  await noHorizontalScroll(page)
})

for (const signedIn of [true, false]) {
  for (const theme of THEMES) {
    const state = signedIn ? 'signed in' : 'signed out'
    test(`AC-004-24: / ${state} with the row has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      if (signedIn) {
        await signIn(page)
        await fileIncident(page, `Home row axe check, ${theme} theme`)
      }
      await page.goto('/')
      await loaded(page, signedIn)
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background).toBe(themeColor(theme, 'background'))
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

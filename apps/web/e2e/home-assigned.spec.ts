import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, deleteAccount, signInFrom } from './keycloak-admin'

// SPEC-004 (CHG-060, AC-004-35): Home's "Assigned to you" for an Agent, against `docker compose up` with Keycloak.
// Runs in the mobile (390) and desktop (1440) projects, each on its own fresh Agent, so no other spec's assignments
// reach its list. The tests run in order on that account. Axe runs here, not in a11y.spec.ts (Q451).
test.describe.configure({ mode: 'serial' })

const USER = { username: 'user', password: 'user-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

let agent: { username: string; password: string; name: string; id: string }
let number: string | undefined
let summary: string

test.beforeAll(async () => {
  agent = await createFreshAccount()
  summary = `Assigned on Home ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage()
  try {
    if (number) {
      await signIn(page, agent)
      await page.goto(`/tickets/${number}`)
      const unassign = page.getByRole('button', { name: 'Unassign' })
      if (await unassign.isVisible()) {
        await unassign.click()
        await expect(page.getByTestId('ticket-details')).toContainText('Unassigned')
      }
    }
  } finally {
    await page.close()
    await deleteAccount(agent.id)
  }
})

/** Signs in through the login route and lands on Home. */
async function signIn(page: Page, who: { username: string; password: string }) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2F')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(who.username)
  await page.locator('#password').fill(who.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/localhost:8080\/$/)
}

const myTickets = (page: Page) => page.getByRole('region', { name: 'My open tickets' })
const assigned = (page: Page) => page.getByRole('region', { name: 'Assigned to you' })
const humanStatus = (page: Page) => page.getByRole('region', { name: 'Human status' })

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark')
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const running = document.getAnimations()
          await Promise.allSettled(running.map((a) => a.finished))
          return running.length
        }),
      )
      .toBe(0)
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(violations).toEqual([])
  }
}

/** Waits until both tickets sections and Human status have left loading. */
async function homeLoaded(page: Page) {
  await expect(myTickets(page)).toBeVisible()
  await expect(myTickets(page).locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(assigned(page)).toBeVisible()
  await expect(assigned(page).locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(humanStatus(page).getByRole('link', { name: 'Go to System Status' })).toBeVisible()
}

test('AC-004-35 an Agent with nothing assigned sees the empty state and finds Unassigned tickets', async ({ page }) => {
  // First sign-in: the fresh account chooses Agent (AC-003-38), then returns to Home.
  await signInFrom(page, '/', agent.username, agent.password)
  await expect(page).toHaveURL(/\/account-type\?returnTo=%2F$/)
  await page.getByRole('radio', { name: /^Agent/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/localhost:8080\/$/)
  await homeLoaded(page)
  await expect(assigned(page).getByText('No tickets assigned to you. The humans are managing on their own, for now.')).toBeVisible()
  await expect(assigned(page).getByText('0 open', { exact: true })).toBeVisible()
  await assigned(page).getByRole('link', { name: 'Find Unassigned Tickets' }).click()
  await expect(page).toHaveURL(/\/tickets\?assignee=none$/)
  await expect(page.getByLabel('Assignee')).toHaveValue('none')
})

test('AC-004-35 axe on Home with the section empty', async ({ page }) => {
  await signIn(page, agent)
  await homeLoaded(page)
  await expect(assigned(page).getByText('0 open', { exact: true })).toBeVisible()
  await axeBothThemes(page)
})

test('AC-004-35 a ticket the Agent takes shows under Assigned to you and in the queue', async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page, USER)
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Says the build is green. The build has never been green.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  number = new URL(page.url()).pathname.split('/').pop()!

  await signIn(page, agent)
  // Reload until moderation publishes it and the assignment actions show.
  await expect(async () => {
    await page.goto(`/tickets/${number}`)
    await expect(page.getByRole('button', { name: 'Assign to Me' })).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Assign to Me' }).click()
  await expect(page.getByTestId('assignment-announcement')).toHaveText('Assigned to you.')

  await page.goto('/')
  await homeLoaded(page)
  const link = assigned(page).getByRole('link', { name: summary, exact: true })
  await expect(link).toHaveAttribute('href', `/tickets/${number}`)
  await expect(assigned(page).getByText('1 open', { exact: true })).toBeVisible()
  await expect(myTickets(page).getByRole('link', { name: summary, exact: true })).toHaveCount(0)

  await assigned(page).getByRole('link', { name: 'Go to Ticket Queue' }).click()
  await expect(page).toHaveURL(/\/tickets\?assignee=me$/)
  await expect(page.getByLabel('Assignee')).toHaveValue('me')
  await expect(page.getByRole('main').getByRole('link', { name: summary, exact: true })).toHaveAttribute('href', `/tickets/${number}`)
})

test('AC-004-35 the layout at both widths', async ({ page }) => {
  await signIn(page, agent)
  await homeLoaded(page)
  await expect(assigned(page).getByRole('listitem').first()).toBeVisible()
  const mine = (await myTickets(page).boundingBox())!
  const yours = (await assigned(page).boundingBox())!
  const status = (await humanStatus(page).boundingBox())!
  const width = page.viewportSize()!.width
  if (width >= 1280) {
    expect(yours.y).toBeGreaterThanOrEqual(mine.y + mine.height)
    expect(Math.abs(yours.x - mine.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(yours.width - mine.width)).toBeLessThanOrEqual(1)
    expect(status.x).toBeGreaterThanOrEqual(mine.x + mine.width)
  } else {
    expect(yours.y).toBeGreaterThanOrEqual(mine.y + mine.height)
    expect(status.y).toBeGreaterThanOrEqual(yours.y + yours.height)
  }
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(width)
})

test('AC-004-35 axe on Home with the section with a row', async ({ page }) => {
  await signIn(page, agent)
  await homeLoaded(page)
  await expect(assigned(page).getByRole('link', { name: summary, exact: true })).toBeVisible()
  await axeBothThemes(page)
})

test('AC-004-35 a User sees no Assigned to you', async ({ page }) => {
  await signIn(page, USER)
  await expect(myTickets(page)).toBeVisible()
  await expect(myTickets(page).locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Assigned to you' })).toHaveCount(0)
})

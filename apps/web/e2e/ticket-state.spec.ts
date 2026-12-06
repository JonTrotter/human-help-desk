import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// SPEC-006 (CHG-050, AC-006-121): state actions on Ticket Detail, against `docker compose up` with Keycloak.
// The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function signIn(page: Page, who: { username: string; password: string }) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(who.username)
  await page.locator('#password').fill(who.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

async function fileIncident(page: Page, summary: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Stares at the monitor after 3pm. Coffee has no effect.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname.split('/').pop()!
}

/** Opens the ticket, reloading until moderation publishes it and the actions show. */
async function openActions(page: Page, number: string) {
  await expect(async () => {
    await page.goto(`/tickets/${number}`)
    await expect(page.getByRole('group', { name: 'State actions' })).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
}

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark')
    // Buttons animate their colors, so wait out every running transition (a reload would lose the conflict alert).
    // A cancelled transition rejects `finished`, so settle each one and check again until none is left.
    await expect
      .poll(() => page.evaluate(async () => {
        const running = document.getAnimations()
        await Promise.allSettled(running.map((a) => a.finished))
        return running.length
      }))
      .toBe(0)
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(violations).toEqual([])
  }
}

const badge = (page: Page) => page.getByTestId('ticket-state-badge')
const current = (page: Page) => page.getByRole('list', { name: 'Ticket progress' }).locator('[aria-current="step"]')

test('AC-006-121 an Agent works a ticket and the requester reopens it', async ({ page, browser }) => {
  test.setTimeout(120_000)
  await signIn(page, USER)
  const number = await fileIncident(page, `State actions ${Date.now()}`)

  await signIn(page, EMPLOYEE)
  await openActions(page, number)
  await axeBothThemes(page)
  const state = await badge(page).textContent()
  await page.getByLabel('New state').selectOption({ label: 'In Progress' })
  await page.getByRole('button', { name: 'Change State' }).click()
  await expect(badge(page)).toHaveText('In Progress')
  await expect(current(page)).toContainText('In Progress')
  const activity = page.getByRole('region', { name: 'Activity' })
  await expect(activity).toContainText(`State changed: ${state} → In Progress.`)
  await expect(activity).toContainText('Agent')

  // A stale `from`: change the state in a second page first, then press here.
  const second = await browser.newPage({ storageState: await page.context().storageState() })
  await second.goto(`/tickets/${number}`)
  await second.getByLabel('New state').selectOption({ label: 'Triaged' })
  await second.getByRole('button', { name: 'Change State' }).click()
  await expect(second.getByTestId('ticket-state-badge')).toHaveText('Triaged')
  await second.close()
  await page.getByLabel('New state').selectOption({ label: 'Resolved (Allegedly)' })
  await page.getByRole('button', { name: 'Change State' }).click()
  await expect(page.getByRole('alert')).toContainText("This ticket's state changed while you were looking.")
  await axeBothThemes(page)
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(badge(page)).toHaveText('Triaged')

  await page.getByLabel('New state').selectOption({ label: 'Resolved (Allegedly)' })
  await page.getByRole('button', { name: 'Change State' }).click()
  await expect(badge(page)).toHaveText('Resolved (Allegedly)')
  await expect(page.getByTestId('sla-caption')).toContainText('SLA stopped: ticket resolved.')
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible()
  await page.goto('/tickets?tab=resolved')
  await expect(page.getByText(number)).toBeVisible()

  await signIn(page, USER)
  await page.goto(`/tickets/${number}`)
  const entries = page.getByRole('region', { name: 'Activity' }).locator('[data-kind="state"]')
  await expect(entries).toHaveCount(3)
  await expect(entries.first()).toContainText('Agent')
  await expect(entries.first()).not.toContainText('Employee')
  await axeBothThemes(page)
  await page.getByRole('button', { name: 'Reopen' }).click()
  await expect(badge(page)).toHaveText('Reopened Anyway')
  await expect(current(page)).toContainText('Reopened Anyway')
  await expect(page.getByRole('button', { name: 'Mark Resolved' })).toBeVisible()
})

test("AC-006-126 an Agent closes a ticket as Won't Do and the requester reopens it", async ({ page }) => {
  test.setTimeout(120_000)
  const WONT_DO = "Won't Do · Lovingly"
  await signIn(page, USER)
  const number = await fileIncident(page, `Won't Do ${Date.now()}`)
  const other = await fileIncident(page, `Still open ${Date.now()}`)

  await signIn(page, EMPLOYEE)
  await openActions(page, number)
  const state = await badge(page).textContent()
  const options = page.getByLabel('New state').locator('option')
  await expect(options.last()).toHaveText(WONT_DO)
  await page.getByLabel('New state').selectOption({ label: WONT_DO })
  await page.getByRole('button', { name: 'Change State' }).click()
  await expect(badge(page)).toHaveText(WONT_DO)
  await expect(page.getByRole('list', { name: 'Ticket progress' })).toHaveCount(0)
  const activity = page.getByRole('region', { name: 'Activity' })
  await expect(activity).toContainText(`State changed: ${state} → ${WONT_DO}.`)
  await expect(activity.locator('[data-kind="state"]').last()).toContainText('Agent')
  await expect(page.getByTestId('sla-caption')).toContainText('SLA stopped: ticket closed.')
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible()
  await axeBothThemes(page)
  await page.goto('/tickets?tab=resolved')
  await expect(page.getByText(number)).toBeVisible()

  await signIn(page, USER)
  await openActions(page, other)
  await expect(page.getByRole('button', { name: 'Mark Resolved' })).toBeVisible()
  await expect(page.getByRole('option', { name: WONT_DO })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Won't Do/ })).toHaveCount(0)

  await page.goto(`/tickets/${number}`)
  await expect(badge(page)).toHaveText(WONT_DO)
  await expect(page.getByTestId('sla-caption')).toContainText('SLA stopped: ticket closed.')
  await axeBothThemes(page)
  await page.getByRole('button', { name: 'Reopen' }).click()
  await expect(badge(page)).toHaveText('Reopened Anyway')
  await expect(current(page)).toContainText('Reopened Anyway')
})

test('AC-006-121 demo tickets offer no state actions', async ({ page }) => {
  await signIn(page, EMPLOYEE)
  await page.goto('/tickets?tab=all&q=Human%20has%20been%20on%20mute')
  await page.getByRole('link', { name: /Human has been on mute for the whole stand-up/ }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Human has been on mute for the whole stand-up')
  await expect(page.getByRole('group', { name: 'State actions' })).toHaveCount(0)
})

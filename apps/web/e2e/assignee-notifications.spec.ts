import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, deleteAccount } from './keycloak-admin'

// SPEC-014 (CHG-058, AC-014-16): notifications for the assignee, against `docker compose up` with Keycloak.
// The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json (local only).
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

type Who = { username: string; password: string }

/** Signs in. A fresh account chooses `type` on its first sign-in (AC-003-31). */
async function signIn(page: Page, who: Who, type: 'User' | 'Agent' = 'User') {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(who.username)
  await page.locator('#password').fill(who.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/(tickets|account-type\?returnTo=%2Ftickets)$/)
  if (new URL(page.url()).pathname === '/account-type') {
    await page.getByRole('radio', { name: new RegExp(`^${type}`) }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
  }
  await expect(page).toHaveURL(/\/tickets$/)
}

async function fileIncident(page: Page, summary: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Answers every question with another meeting invite.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname.split('/').pop()!
}

/** Opens the ticket, reloading until moderation publishes it and the assignee actions show. */
async function openAssignee(page: Page, number: string) {
  await expect(async () => {
    await page.goto(`/tickets/${number}`)
    await expect(page.getByRole('group', { name: 'Assignee' })).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
}

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark')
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

const bell = (page: Page) => page.locator('header [data-notification-bell]')

test.describe.configure({ mode: 'serial' })

// Both accounts are fresh per project and run, so no other spec can add to either feed.
let requester: (Who & { id: string }) | undefined
let agent: (Who & { id: string }) | undefined
let number = ''

test.beforeAll(async () => {
  requester = await createFreshAccount()
  agent = await createFreshAccount()
})

// The fresh Keycloak accounts are removed however the tests end (issue #109).
test.afterAll(async () => {
  if (requester) await deleteAccount(requester.id)
  if (agent) await deleteAccount(agent.id)
})

test("AC-014-16 the assignee hears the requester's reply and state change", async ({ page }) => {
  test.setTimeout(240_000)
  await signIn(page, requester!)
  number = await fileIncident(page, `Assignee notifications ${Date.now()}`)
  await signIn(page, agent!, 'Agent')
  await openAssignee(page, number)
  await page.getByRole('button', { name: 'Assign to Me' }).click()
  await expect(page.getByTestId('assignment-announcement')).toHaveText('Assigned to you.')

  await signIn(page, requester!)
  await page.goto(`/tickets/${number}`)
  await page.getByRole('textbox', { name: 'Reply' }).fill('It happened again in the 4pm stand-up.')
  await page.getByRole('button', { name: 'Send' }).click()
  await page.getByRole('button', { name: 'Mark Resolved' }).click()
  await expect(page.getByTestId('ticket-state-badge')).toHaveText('Resolved')

  await signIn(page, agent!, 'Agent')
  // The reply counts once moderation publishes it.
  await expect(async () => {
    await page.goto('/tickets')
    await expect(bell(page)).toHaveAttribute('aria-label', 'Notifications, 2 unread', { timeout: 2000 })
  }).toPass({ timeout: 60_000 })
  await bell(page).click()
  await expect(page).toHaveURL(/\/notifications$/)
  const list = page.getByRole('list', { name: 'Notifications' })
  for (const sentence of [
    `The requester replied to ${number}. It’s assigned to you.`,
    `The requester changed ${number} to Resolved. It’s assigned to you.`,
  ]) {
    await expect(list.getByRole('listitem').filter({ hasText: sentence }).getByText('New')).toBeVisible()
  }
  await axeBothThemes(page)
})

test('AC-014-16 a take-over tells the previous holder and drops their items', async ({ page }) => {
  test.setTimeout(180_000)
  await signIn(page, EMPLOYEE)
  await openAssignee(page, number)
  await page.getByRole('button', { name: 'Assign to Me' }).click()
  await expect(page.getByTestId('assignment-announcement')).toHaveText('Assigned to you.')

  await signIn(page, agent!, 'Agent')
  await page.goto('/notifications')
  const list = page.getByRole('list', { name: 'Notifications' })
  const sentence = `Another Agent took over ${number} from you.`
  await expect(list.getByRole('listitem').filter({ hasText: sentence }).getByText('New')).toBeVisible()
  await expect(list.getByText('It’s assigned to you.')).toHaveCount(0)
  await axeBothThemes(page)
  await page.getByRole('link', { name: sentence }).click()
  await expect(page).toHaveURL(new RegExp(`/tickets/${number}$`))
  await expect(page.getByTestId('ticket-details')).toContainText('An Agent')
})

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// SPEC-006 (CHG-059, AC-006-143): the queue shows who holds a ticket, against `docker compose up` with Keycloak.
// The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }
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
    await expect(page.getByRole('group', { name: 'Assignee' })).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
}

/** The ticket's queue row (desktop) or card (mobile), found by number so parallel specs don't change it. */
async function assigneeOf(page: Page, number: string, summary: string) {
  await page.goto(`/tickets?tab=all&q=${number}`)
  await expect(page.getByRole('main').getByRole('link', { name: summary, exact: true })).toBeVisible()
  // `has` is matched inside each row or card, so this locator isn't rooted at `main`.
  const link = page.getByRole('link', { name: summary, exact: true })
  const wide = (page.viewportSize()?.width ?? 0) >= 1024
  if (wide) {
    const row = page.getByRole('table').getByRole('row').filter({ has: link })
    const headers = await page.getByRole('table').getByRole('columnheader').allTextContents()
    return { place: row.getByRole('cell').nth(headers.indexOf('Assignee')), prefix: '' }
  }
  return { place: page.getByRole('list', { name: 'Tickets' }).getByRole('listitem').filter({ has: link }), prefix: 'Assignee: ' }
}

async function expectAssignee(page: Page, number: string, summary: string, text: string) {
  const { place, prefix } = await assigneeOf(page, number, summary)
  if (prefix) await expect(place).toContainText(`${prefix}${text}`)
  else await expect(place).toHaveText(text)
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

/** Files an Incident as `user` and has `employee` take it. Returns its number and summary. */
async function assignedTicket(page: Page) {
  await signIn(page, USER)
  const summary = `Queue assignee check ${Date.now()}`
  const number = await fileIncident(page, summary)
  await signIn(page, EMPLOYEE)
  await openActions(page, number)
  await page.getByRole('button', { name: 'Assign to Me' }).click()
  await expect(page.getByTestId('assignment-announcement')).toHaveText('Assigned to you.')
  return { number, summary }
}

test('AC-006-143 the queue shows who holds a ticket to each reader', async ({ page }) => {
  test.setTimeout(120_000)
  const { number, summary } = await assignedTicket(page)
  await expectAssignee(page, number, summary, 'You')

  await signIn(page, MODERATOR)
  await expectAssignee(page, number, summary, 'Test Employee')

  await signIn(page, USER)
  await expectAssignee(page, number, summary, 'An Agent')

  await signIn(page, EMPLOYEE)
  await page.goto(`/tickets/${number}`)
  await page.getByRole('button', { name: 'Unassign' }).click()
  await expect(page.getByTestId('ticket-details')).toContainText('Unassigned')
  await expectAssignee(page, number, summary, 'Unassigned')
})

test('AC-006-143 axe on the queue with an assigned row in both themes', async ({ page }) => {
  test.setTimeout(120_000)
  const { number, summary } = await assignedTicket(page)
  await expectAssignee(page, number, summary, 'You')
  await page.goto('/tickets?tab=all')
  await expect(page.getByRole('main').getByText('You', { exact: true }).first()).toBeVisible()
  await axeBothThemes(page)
})

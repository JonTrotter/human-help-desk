import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// SPEC-006 (CHG-056, AC-006-140): self-assignment on Ticket Detail and the queue, against `docker compose up` with Keycloak.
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

test('AC-006-140 an Agent takes and releases a ticket and finds it in the queue', async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page, USER)
  const summary = `Assignment check ${Date.now()}`
  const number = await fileIncident(page, summary)
  await signIn(page, EMPLOYEE)
  await openActions(page, number)
  const details = page.getByTestId('ticket-details')
  await expect(details).toContainText('Unassigned')
  await axeBothThemes(page)
  await page.getByRole('button', { name: 'Assign to Me' }).click()
  await expect(page.getByTestId('assignment-announcement')).toHaveText('Assigned to you.')
  await expect(details).toContainText('You')
  const entry = page.locator('[data-kind="assignment"]').last()
  await expect(entry).toContainText('Assigned.')
  await expect(entry).toContainText('Agent')
  await axeBothThemes(page)

  // A stale `from`: assign in a second page first, then press Unassign on the first.
  const other = await page.context().newPage()
  await other.goto(`/tickets/${number}`)
  await other.getByRole('button', { name: 'Unassign' }).click()
  await expect(other.getByTestId('assignment-announcement')).toHaveText('Unassigned.')
  await other.getByRole('button', { name: 'Assign to Me' }).click()
  await expect(other.getByTestId('assignment-announcement')).toHaveText('Assigned to you.')
  await other.close()
  await page.getByRole('button', { name: 'Unassign' }).click()
  await expect(page.getByRole('alert')).toContainText("This ticket's assignee changed while you were looking.")
  await axeBothThemes(page)
  await page.getByRole('button', { name: 'Reload' }).click()

  await page.goto('/tickets?tab=all')
  await page.getByLabel('Assignee').selectOption('Assigned to me')
  await expect(page).toHaveURL(/assignee=me/)
  // A queue row links its summary, not its number, so find the row by its summary link to this ticket.
  const row = page.getByRole('main').getByRole('link', { name: summary, exact: true })
  await expect(row).toHaveAttribute('href', `/tickets/${number}`)
  await axeBothThemes(page)
  await page.getByLabel('Assignee').selectOption('Unassigned')
  await expect(page).toHaveURL(/assignee=none/)
  await expect(row).toHaveCount(0)

  await signIn(page, USER)
  await page.goto(`/tickets/${number}`)
  await expect(page.getByTestId('ticket-details')).toContainText('An Agent')
  await expect(page.locator('[data-kind="assignment"]').last()).toContainText('Agent')
  await expect(page.getByRole('button', { name: 'Assign to Me' })).toHaveCount(0)
  await page.goto('/tickets?tab=all')
  await expect(page.getByLabel('Type', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Assignee')).toHaveCount(0)

  await signIn(page, MODERATOR)
  await page.goto(`/tickets/${number}`)
  await expect(page.getByTestId('ticket-details')).not.toContainText('An Agent')
  await expect(page.getByTestId('ticket-details')).not.toContainText('Unassigned')

  await signIn(page, EMPLOYEE)
  await page.goto(`/tickets/${number}`)
  await page.getByRole('button', { name: 'Unassign' }).click()
  await expect(page.getByTestId('ticket-details')).toContainText('Unassigned')
  await expect(page.locator('[data-kind="assignment"]').last()).toContainText('Unassigned.')
})

test('AC-006-140 demo tickets offer no assignment', async ({ page }) => {
  await signIn(page, EMPLOYEE)
  await page.goto('/tickets?tab=all&q=Human%20has%20been%20on%20mute')
  await page.getByRole('link', { name: /Human has been on mute for the whole stand-up/ }).first().click()
  await expect(page.getByTestId('ticket-details')).toContainText('Unassigned')
  await expect(page.getByRole('button', { name: 'Assign to Me' })).toHaveCount(0)
})

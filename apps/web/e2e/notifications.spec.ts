import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, deleteAccount } from './keycloak-admin'

// SPEC-014 (CHG-051, AC-014-10): notifications, against `docker compose up` with Keycloak.
// The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
// moderator2 writes nothing anywhere in the suite, so its feed is empty.
const MODERATOR2 = { username: 'moderator2', password: 'moderator2-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function signIn(page: Page, who: { username: string; password: string }) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(who.username)
  await page.locator('#password').fill(who.password)
  await page.locator('#kc-login').click()
  // The fresh requester chooses its account type on its first sign-in (AC-003-31).
  await expect(page).toHaveURL(/\/(tickets|account-type\?returnTo=%2Ftickets)$/)
  if (new URL(page.url()).pathname === '/account-type') {
    await page.getByRole('radio', { name: /^User/ }).check()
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

const bell = (page: Page) => page.locator('header [data-notification-bell]')

test.describe.configure({ mode: 'serial' })

// The bell counts exactly the requester's unread items, so the requester is a fresh account per project and run:
// other specs file tickets as the seeded `user` in parallel workers and would add to its feed.
let requester: { username: string; password: string; id: string } | undefined
let number = ''

test.beforeAll(async () => {
  requester = await createFreshAccount()
})

// The fresh Keycloak account is removed however the tests end (issue #109), as home-my-tickets.spec.ts does.
test.afterAll(async () => {
  if (requester) await deleteAccount(requester.id)
})

test('AC-014-10 a requester hears about a reply and a state change', async ({ page }) => {
  test.setTimeout(180_000)
  await signIn(page, requester!)
  number = await fileIncident(page, `Notifications ${Date.now()}`)
  await signIn(page, EMPLOYEE)
  await openActions(page, number)
  await page.getByRole('textbox', { name: 'Reply' }).fill('Have you tried turning the human off and on again?')
  await page.getByRole('button', { name: 'Send' }).click()
  await page.getByLabel('New state').selectOption({ label: 'In Progress' })
  await page.getByRole('button', { name: 'Change State' }).click()
  await expect(page.getByTestId('ticket-state-badge')).toHaveText('In Progress')

  await signIn(page, requester!)
  // The reply shows once moderation publishes it.
  await expect(async () => {
    await page.goto('/tickets')
    await expect(bell(page)).toHaveAttribute('aria-label', 'Notifications, 2 unread', { timeout: 2000 })
  }).toPass({ timeout: 60_000 })
  await expect(bell(page).getByTestId('notification-badge')).toHaveText('2')
  await bell(page).click()
  await expect(page).toHaveURL(/\/notifications$/)
  const list = page.getByRole('list', { name: 'Notifications' })
  for (const sentence of [`An Agent changed ${number} to In Progress.`, `An Agent replied to ${number}.`]) {
    await expect(list.getByRole('listitem').filter({ hasText: sentence }).getByText('New')).toBeVisible()
  }
  await axeBothThemes(page)
})

test('AC-014-10 opening one and marking all read update the bell', async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page, requester!)
  await page.goto('/notifications')
  await page.getByRole('link', { name: `An Agent changed ${number} to In Progress.` }).click()
  await expect(page).toHaveURL(new RegExp(`/tickets/${number}$`))
  await expect(bell(page)).toHaveAttribute('aria-label', 'Notifications, 1 unread')
  await page.goto('/notifications')
  await page.getByRole('button', { name: 'Mark all as read' }).click()
  await expect(page.getByRole('list', { name: 'Notifications' }).getByText('New')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: 'Notifications' })).toBeFocused()
  await expect(bell(page)).toHaveAttribute('aria-label', 'Notifications')
  await axeBothThemes(page)
})

test('AC-014-10 the empty state has no axe violations', async ({ page }) => {
  await signIn(page, MODERATOR2)
  await page.goto('/notifications')
  await expect(page.getByText('No notifications from the last 30 days.')).toBeVisible()
  await axeBothThemes(page)
})

test("AC-014-10 signed out there's no bell and the page asks to sign in", async ({ page }) => {
  await page.context().clearCookies()
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible()
  await expect(bell(page)).toHaveCount(0)
  await page.goto('/notifications')
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fnotifications$/)
})

test('AC-014-10 the top bar fits at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, USER)
  await expect(bell(page)).toBeVisible()
  const header = page.locator('header').first()
  const { scroll, client } = await header.evaluate((h) => ({ scroll: h.scrollWidth, client: h.clientWidth }))
  expect(scroll).toBeLessThanOrEqual(client)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

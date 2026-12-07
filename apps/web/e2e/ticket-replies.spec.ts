import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'
import { openAccountMenu } from './account-menu'

// SPEC-006 (CHG-015): replies on Ticket Detail, against `docker compose up` with Keycloak.
// The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Signs in fresh as `account` through Keycloak from the signed-out Ticket Queue prompt. */
async function signIn(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  // Signed out, /tickets is the public queue (AC-006-43), so sign in through the login route back to it.
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(account.username)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeVisible()
}

/** Files an Incident as the signed-in account and returns the ticket's path. */
async function fileIncident(page: Page, summary: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Stares at the monitor after 3pm. Coffee has no effect.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  await expect(page.getByRole('heading', { level: 1, name: summary })).toBeVisible()
  return new URL(page.url()).pathname
}

async function sendReply(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Reply' }).fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Reply sent.' })).toBeAttached()
}

// Reply entries only: since CHG-017, Activity also holds scripted system entries.
const entries = (page: Page) => page.getByRole('region', { name: 'Activity' }).locator('article[data-kind="reply"]')

async function expectNoAxeViolations(page: Page, theme: (typeof THEMES)[number]) {
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(background).toBe(themeColor(theme, 'background'))
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations).toEqual([])
}

test('AC-006-29: the requester and an Employee reply, both see the conversation oldest first, and it stays hidden signed out', async ({
  page,
}) => {
  const stamp = Date.now()
  const fromUser = `Requester reply ${stamp}`
  const fromEmployee = `Thank you for your patience. Have you tried making the PR smaller? ${stamp}`

  await signIn(page, USER)
  const path = await fileIncident(page, `Replies check ${stamp}`)
  await expect(page.getByText('No replies yet.')).toBeVisible()
  await sendReply(page, fromUser)
  await expect(entries(page).last()).toContainText(fromUser)
  await expect(entries(page).last()).toContainText('Requester')

  await signIn(page, EMPLOYEE)
  await page.goto(path)
  await expect(entries(page).first()).toContainText(fromUser)
  await sendReply(page, fromEmployee)
  await expect(entries(page).last()).toContainText(fromEmployee)
  await expect(entries(page).last()).toContainText('Agent')

  await signIn(page, USER)
  await page.goto(path)
  await page.reload()
  await expect(entries(page)).toHaveCount(2)
  await expect(entries(page).nth(0)).toContainText(fromUser)
  await expect(entries(page).nth(1)).toContainText(fromEmployee)

  await (await openAccountMenu(page)).getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL((url) => url.port === '8080' && url.pathname === '/')
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket not found' })).toBeVisible()
  await expect(page.getByText(fromUser)).toHaveCount(0)
})

for (const theme of THEMES) {
  test(`AC-006-29: Ticket Detail with replies and a reply error has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await signIn(page, USER)
    await fileIncident(page, `Replies axe check, ${theme} theme`)
    await sendReply(page, `A reply to check, ${theme} theme.`)
    await expectNoAxeViolations(page, theme)

    // With the inline error showing, too.
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByRole('textbox', { name: 'Reply' })).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByText('Required. Replies cannot be left blank.')).toBeVisible()
    await expectNoAxeViolations(page, theme)
  })
}

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-009 (CHG-019): the Spicy box, against `docker compose up` with Keycloak.
// The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }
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

/** The nav that's on screen: the sidebar on desktop, the opened drawer on mobile. */
async function visibleNav(page: Page) {
  const menuButton = page.getByRole('button', { name: 'Open menu' })
  if (await menuButton.isVisible()) {
    await menuButton.click()
    return page.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Main' })
  }
  return page.getByRole('complementary').getByRole('navigation', { name: 'Main' })
}

const entries = (page: Page) => page.getByRole('region', { name: 'Activity' }).getByRole('article')

/** Switches the color scheme and reloads, so axe never sees a color mid-transition (the buttons animate colors). */
async function switchTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.emulateMedia({ colorScheme: theme })
  await page.reload()
  await page.waitForLoadState('load')
}

async function expectNoAxeViolations(page: Page, theme: (typeof THEMES)[number]) {
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(background).toBe(themeColor(theme, 'background'))
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations).toEqual([])
}


/** Reloads until `text` shows (the worker classifies within seconds). */
async function reloadUntil(page: Page, text: string) {
  await expect(async () => {
    await page.reload()
    await expect(page.getByText(text)).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
}

async function fileWith(page: Page, summary: string, marker: string) {
  const path = await fileIncident(page, summary)
  if (!marker) return path
  // A second ticket carries the marker in its description.
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill(`Stares at the monitor after 3pm. ${marker}`)
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname
}

test('AC-009-19: clean content publishes, spicy content waits for a moderator', async ({ page }) => {
  await signIn(page, USER)
  const clean = await fileWith(page, 'Human hums during standup', '')
  await reloadUntil(page, 'Visible to its author and help desk staff.')
  const held = await fileWith(page, 'Human yells at the printer', 'spicy-hold')
  await reloadUntil(page, 'Pending review')
  const rejected = await fileWith(page, 'Human threatens the coffee machine', 'spicy-reject')
  await reloadUntil(page, 'Not approved')

  await signIn(page, EMPLOYEE)
  await page.goto(clean)
  await expect(page.getByRole('heading', { level: 1, name: 'Human hums during standup' })).toBeVisible()
  await page.goto(held)
  await expect(page.getByRole('heading', { level: 1, name: 'Human yells at the printer' })).toHaveCount(0)
  const employeeNav = await visibleNav(page)
  await expect(employeeNav.getByRole('link', { name: 'Ticket Queue' })).toBeVisible()
  await expect(employeeNav.getByRole('link', { name: 'Moderation' })).toHaveCount(0)
  await page.goto('/moderation')
  await expect(page.getByText("You don't have access to this.")).toBeVisible()

  await signIn(page, MODERATOR)
  await (await visibleNav(page)).getByRole('link', { name: 'Moderation' }).click()
  const heldNumber = held.split('/').pop()!
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: heldNumber }) })
  await expect(card.getByText('Spiciness 3.0 of 4. Holds at 2.5.')).toBeVisible()
  await expect(page.getByRole('link', { name: rejected.split('/').pop()! })).toHaveCount(0)
  for (const theme of THEMES) {
    await switchTheme(page, theme)
    await expect(card.getByText('Spiciness 3.0 of 4. Holds at 2.5.')).toBeVisible()
    await expectNoAxeViolations(page, theme)
  }
  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(card).toHaveCount(0)
  await expect(page.getByText(`${heldNumber} approved.`)).toBeAttached()

  await signIn(page, USER)
  await page.goto(held)
  await sendReply(page, 'Still yelling. spicy-hold')
  await signIn(page, MODERATOR)
  await page.goto('/moderation')
  const replyCard = page.getByRole('article').filter({ hasText: 'Still yelling.' })
  await replyCard.getByLabel('Note (optional)').fill('Too spicy.')
  await replyCard.getByRole('button', { name: 'Reject' }).click()
  await expect(replyCard).toHaveCount(0)

  await signIn(page, USER)
  await page.goto(held)
  await expect(entries(page).filter({ hasText: 'Still yelling.' }).getByText('Not approved')).toBeVisible()
  await signIn(page, EMPLOYEE)
  await page.goto(held)
  await expect(page.getByRole('heading', { level: 1, name: 'Human yells at the printer' })).toBeVisible()
  await expect(entries(page).filter({ hasText: 'Still yelling.' })).toHaveCount(0)
})

test('AC-009-20: Moderation signed out passes axe in both themes', async ({ page }) => {
  await page.context().clearCookies()
  await page.goto('/moderation')
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible()
  for (const theme of THEMES) {
    await switchTheme(page, theme)
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible()
    await expectNoAxeViolations(page, theme)
  }
})

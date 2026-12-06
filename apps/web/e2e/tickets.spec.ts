import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'
import { openAccountMenu } from './account-menu'

// SPEC-006 (CHG-009): filing a ticket for real, against `docker compose up` with Keycloak.
// The seeded account and its password come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Signs in through Keycloak from the signed-out /tickets/new prompt, and comes back to the form. */
async function signInToForm(page: Page) {
  await page.goto('/tickets/new?type=incident')
  await page.getByRole('link', { name: 'Sign in to continue' }).click()
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets\/new\?type=incident$/)
  await expect(page.getByRole('button', { name: 'Submit Ticket' })).toBeVisible()
}

async function fileIncident(page: Page, summary: string) {
  await expect(page.getByRole('radio', { name: /^Incident/ })).toBeChecked()
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Stares at the monitor after 3pm. Coffee has no effect.')
  await page.getByLabel('Impact').selectOption('high')
  await page.getByLabel('Urgency').selectOption('high')
  await expect(page.getByTestId('calculated-priority')).toContainText('P1')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  await expect(page.getByRole('heading', { level: 1, name: summary })).toBeVisible()
  return new URL(page.url()).pathname
}

async function expectNoAxeViolations(page: Page, theme: (typeof THEMES)[number]) {
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(background).toBe(themeColor(theme, 'background'))
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations).toEqual([])
}

test('AC-006-10: a signed-in user files an Incident, sees its number, and it is not found once signed out', async ({ page }) => {
  await signInToForm(page)
  const path = await fileIncident(page, 'Human unresponsive after 3pm')
  const number = path.split('/').pop()!
  await expect(page.getByTestId('ticket-number')).toHaveText(number)
  await expect(page.getByTestId('ticket-priority-badge')).toContainText('P1')
  await expect(page.getByTestId('ticket-state-badge')).toHaveText('New')
  // AC-006-9 (modified by CHG-019): the ticket's moderation note or caption (AC-009-18). A plain ticket
  // is `pending` until the worker classifies it, then `published`, so either may show on this load.
  await expect(
    page.getByRole('note').filter({ hasText: 'Checking this ticket' }).or(page.getByText('Visible to its author and help desk staff.')),
  ).toBeVisible()

  await (await openAccountMenu(page)).getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL((url) => url.port === '8080' && url.pathname === '/')
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket not found' })).toBeVisible()
  expect((await page.request.get(`/api${path}`)).status()).toBe(404)
})

for (const theme of THEMES) {
  test(`AC-006-10: /tickets/new signed in and the Ticket Detail page have no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await signInToForm(page)
    await expectNoAxeViolations(page, theme)

    // With inline errors showing, too.
    await page.getByRole('button', { name: 'Submit Ticket' }).click()
    await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true')
    await expectNoAxeViolations(page, theme)

    await fileIncident(page, `Axe check, ${theme} theme`)
    await expectNoAxeViolations(page, theme)
  })
}

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-004 (CHG-012): "My open tickets" on Home, against `docker compose up` with Keycloak. Runs in the mobile
// and desktop projects. Accounts come from deploy/keycloak/hhd-realm.json.
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Signs in from the signed-out /tickets prompt. */
async function signIn(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  // Signed out, /tickets is the public queue (AC-006-43), so sign in through the login route back to it.
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(account.username)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

/** Files an incident and returns its number. */
async function fileIncident(page: Page, summary: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Refuses to restart. Says it is "fine". It is not fine.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname.split('/').pop() ?? ''
}

const myTickets = (page: Page) => page.getByRole('region', { name: 'My open tickets' })

test('AC-004-14: a user sees a ticket they filed under My open tickets and follows it to its page', async ({
  page,
}, testInfo) => {
  const summary = `Home ${testInfo.project.name} ${Date.now()} user`
  await signIn(page, USER)
  const number = await fileIncident(page, summary)

  await page.goto('/')
  const section = myTickets(page)
  await expect(section.getByText(/^\d+ open$/)).toBeVisible()
  // AC-004-10 (CHG-037): the link opens the queue on My tickets.
  await expect(section.getByRole('link', { name: 'Go to Ticket Queue' })).toHaveAttribute('href', '/tickets?show=mine')
  await expect(section.getByText(number)).toBeVisible()
  await section.getByRole('link', { name: 'Go to Ticket Queue' }).click()
  await expect(page).toHaveURL(/\/tickets\?show=mine$/)
  await expect(page.getByRole('combobox', { name: 'Show', exact: true })).toHaveValue('mine')
  await expect(page.getByRole('link', { name: summary })).toBeVisible()
  await page.goto('/')
  await myTickets(page).getByRole('link', { name: summary }).click()
  await expect(page).toHaveURL(new RegExp(`/tickets/${number}$`))
  await expect(page.getByRole('heading', { level: 1, name: summary })).toBeVisible()
})

test('AC-004-14: an employee sees their own ticket on Home, but not the user account’s ticket', async ({ page }, testInfo) => {
  const stamp = `${testInfo.project.name} ${Date.now()}`
  const usersTicket = `Home ${stamp} from user`
  const employeesTicket = `Home ${stamp} from employee`
  await signIn(page, USER)
  await fileIncident(page, usersTicket)

  await signIn(page, EMPLOYEE)
  await fileIncident(page, employeesTicket)
  await page.goto('/')
  const section = myTickets(page)
  await expect(section.getByRole('link', { name: employeesTicket })).toBeVisible()
  await expect(section.getByRole('link', { name: usersTicket })).toHaveCount(0)
})

test('AC-004-14: signed out, Home has no My open tickets section', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Trending articles' }).getByRole('listitem')).toHaveCount(5)
  await expect(page.getByText('My open tickets')).toHaveCount(0)
})

for (const theme of THEMES) {
  test(`AC-004-14: / signed in has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await signIn(page, USER)
    await fileIncident(page, `Home axe check, ${theme} theme`)
    await page.goto('/')
    await expect(myTickets(page).getByRole('listitem').first()).toBeVisible()
    await expect(page.getByRole('region', { name: 'Trending articles' }).getByRole('listitem')).toHaveCount(5)
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

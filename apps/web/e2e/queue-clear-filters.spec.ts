import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Request } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-006 (CHG-077, AC-006-146): "Clear filters" on the Ticket Queue, against `docker compose up` with Keycloak.
// Runs in the mobile and desktop projects. Accounts come from deploy/keycloak/hhd-realm.json (local only).
// It filters by a text no ticket has, or reads the menus and the URL, so parallel specs don't change what it sees.
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DEMO = 'Human will not boot before coffee, again'
const EMPTY_VIEW = '/tickets?tab=all&sort=oldest&type=change&priority=P1&q=no-ticket-has-this-summary'

async function signInToQueue(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(account.username)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

const menu = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true })
const rowButton = (page: Page) => page.getByTestId('queue-menus').getByRole('button', { name: 'Clear filters', exact: true })
const panelButton = (page: Page) =>
  page.getByRole('region', { name: 'Tickets' }).getByRole('button', { name: 'Clear filters', exact: true })
const isQueueRequest = (r: Request) => new URL(r.url()).pathname === '/api/tickets'

test('AC-006-146 AC-006-145 signed out, clear an empty filtered view', async ({ page }) => {
  await page.context().clearCookies()
  await page.goto(EMPTY_VIEW)
  await expect(page.getByText('No matching public tickets.')).toBeVisible()
  await expect(rowButton(page)).toBeVisible()
  await expect(panelButton(page)).toBeVisible()

  const cleared = page.waitForRequest(isQueueRequest)
  await panelButton(page).click()
  await expect(page).toHaveURL(/\/tickets\?tab=all&sort=oldest$/)
  const params = new URL((await cleared).url()).searchParams
  expect(params.has('q') || params.has('type') || params.has('priority')).toBe(false)
  await expect(menu(page, 'Type').locator('option:checked')).toHaveText('All types')
  await expect(menu(page, 'Priority').locator('option:checked')).toHaveText('All priorities')
  await expect(menu(page, 'Sort').locator('option:checked')).toHaveText('Oldest first')
  await expect(page.getByLabel('Filter tickets')).toHaveValue('')
  await expect(page.getByRole('main').getByRole('link', { name: DEMO, exact: true })).toBeVisible()
  await expect(menu(page, 'Type')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Clear filters', exact: true })).toHaveCount(0)

  await page.goBack()
  await expect(page).toHaveURL(/type=change/)
  await expect(menu(page, 'Type')).toHaveValue('change')
  await expect(menu(page, 'Priority')).toHaveValue('P1')
  await expect(page.getByLabel('Filter tickets')).toHaveValue('no-ticket-has-this-summary')
  await expect(page.getByText('No matching public tickets.')).toBeVisible()
})

test('AC-006-146 AC-006-144 an Agent clears every menu from the row', async ({ page }) => {
  await signInToQueue(page, EMPLOYEE)
  await page.goto('/tickets?tab=all&show=public&assignee=me&type=incident')
  await expect(menu(page, 'Assignee')).toHaveValue('me')
  await rowButton(page).click()
  await expect(page).toHaveURL(/\/tickets\?tab=all$/)
  await expect(menu(page, 'Show').locator('option:checked')).toHaveText('All tickets')
  await expect(menu(page, 'Assignee').locator('option:checked')).toHaveText('Anyone')
  await expect(menu(page, 'Type').locator('option:checked')).toHaveText('All types')
  await expect(menu(page, 'Show')).toBeFocused()
  await expect(rowButton(page)).toHaveCount(0)
})

test('AC-006-146 AC-006-144 no horizontal scroll at 390 px with the button', async ({ page }) => {
  await signInToQueue(page, EMPLOYEE)
  await page.goto('/tickets?tab=all&show=public&assignee=me&type=incident&priority=P1')
  await expect(menu(page, 'Assignee')).toBeVisible()
  await expect(rowButton(page)).toBeVisible()
  const box = await rowButton(page).boundingBox()
  expect(box!.width).toBeGreaterThanOrEqual(24)
  expect(box!.height).toBeGreaterThanOrEqual(24)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

for (const theme of THEMES) {
  test(`AC-006-146 the filtered empty state has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.context().clearCookies()
    await page.goto(EMPTY_VIEW)
    await expect(panelButton(page)).toBeVisible()
    await expect(rowButton(page)).toBeVisible()
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

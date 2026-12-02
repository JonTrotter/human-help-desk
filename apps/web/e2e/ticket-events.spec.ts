import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-006 (CHG-017): scripted events and the SLA meter on Ticket Detail, against `docker compose up` with Keycloak.
// Later steps need hours of wall-clock time; the API tests (backdated `created_at`) and component tests cover them.
// The seeded account and its password come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const POOL_A = [
  'Ticket received. Estimated response: 4 business hours, paused during lunch.',
  'Ticket received and added to the queue. The queue has been notified. The queue is not a person.',
  'Ticket received. The affected human has been sent an email. They have 1,412 unread.',
]

async function signIn(page: Page) {
  await page.context().clearCookies()
  // Signed out, /tickets is the public queue (AC-006-43), so sign in through the login route back to it.
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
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

const activity = (page: Page) => page.getByRole('region', { name: 'Activity' }).getByRole('article')
const meter = (page: Page) => page.getByRole('region', { name: 'Time to resolution' })

async function sendReply(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Reply' }).fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Reply sent.' })).toBeAttached()
}

test('AC-006-38: a new ticket shows the acknowledgement, New, and a running SLA meter; a reply follows; the queue agrees', async ({
  page,
}) => {
  const stamp = Date.now()
  await signIn(page)
  const number = await fileIncident(page, `Events check ${stamp}`)

  const first = activity(page).first()
  await expect(activity(page)).toHaveCount(1)
  await expect(first).toHaveAttribute('data-kind', 'system')
  await expect(first).toContainText('Automated')
  const text = (await first.textContent()) ?? ''
  expect(POOL_A.some((line) => text.includes(line)), text).toBe(true)
  await expect(page.getByTestId('ticket-state-badge')).toHaveText('New')

  await expect(meter(page).getByRole('heading', { name: 'Time to resolution' })).toBeVisible()
  const timer = meter(page).getByTestId('sla-timer')
  await expect(timer).toHaveText(/^\d{2}:\d{2}:\d{2}$/)
  await expect(meter(page).getByTestId('sla-caption')).toHaveText('0% elapsed · on track')
  const before = await timer.textContent()
  await expect(timer).not.toHaveText(before!, { timeout: 5000 })

  await sendReply(page, `A reply after the acknowledgement ${stamp}`)
  await expect(activity(page)).toHaveCount(2)
  await expect(activity(page).nth(0)).toHaveAttribute('data-kind', 'system')
  await expect(activity(page).nth(1)).toHaveAttribute('data-kind', 'reply')

  await page.goto('/tickets')
  // The table shows from md, the cards below it; whichever is visible.
  const row = page.locator('tr:visible, li:visible').filter({ hasText: number }).first()
  await expect(row).toContainText('New')
})

for (const theme of THEMES) {
  test(`AC-006-38: Ticket Detail with a system entry, the SLA meter and a reply has no axe violations in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await signIn(page)
    await fileIncident(page, `Events axe check, ${theme} theme`)
    await sendReply(page, `A reply to check, ${theme} theme.`)
    await expect(meter(page)).toBeVisible()
    await expect(activity(page)).toHaveCount(2)
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

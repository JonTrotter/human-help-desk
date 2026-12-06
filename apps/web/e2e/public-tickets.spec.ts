import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-006 and SPEC-004 (CHG-022): public tickets. Tests find their own tickets by number; other specs share the queue.
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.describe.configure({ mode: 'serial' })

async function signIn(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await page.locator('#username').fill(account.username)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

async function signOut(page: Page) {
  await page.context().clearCookies()
}

async function fileIncident(page: Page, summary: string, description: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill(description)
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname
}

async function waitForText(page: Page, path: string, text: string) {
  await expect(async () => {
    await page.goto(path)
    await expect(page.getByText(text)).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
}

async function queueRows(page: Page, number: string) {
  await page.goto(`/tickets?tab=all&q=${number}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeVisible()
  // Queue rows link their summary, not their number, so find the row by where it leads.
  return page.locator(`main a[href="/tickets/${number}"]`)
}

async function axe(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: theme })
      // Buttons animate their colors, so wait out every running transition (a reload would lose open forms).
      // A cancelled transition rejects `finished`, so settle each one and check again until none is left.
      await expect
        .poll(() => page.evaluate(async () => {
          const running = document.getAnimations()
          await Promise.allSettled(running.map((a) => a.finished))
          return running.length
        }))
        .toBe(0)
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background, `${theme} ${width}`).toBe(themeColor(theme, 'background'))
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations, `${theme} ${width}`).toEqual([])
    }
  }
}

let plain = ''

test('AC-006-47: an approved ticket is public signed out, with no name and no reply form', async ({ page }) => {
  await signIn(page, USER)
  const path = await fileIncident(page, 'Public e2e approved ticket', 'Stares at the monitor. spicy-hold')
  const number = path.split('/').pop() as string
  await signIn(page, MODERATOR)
  await expect(async () => {
    await page.goto('/moderation')
    await page.getByRole('article').filter({ hasText: number }).getByRole('button', { name: 'Approve' }).click({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  await expect(page.getByText(`${number} approved`, { exact: false })).toBeVisible()
  await signOut(page)
  await expect(await queueRows(page, number)).toBeVisible()
  await axe(page)
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1, name: 'Public e2e approved ticket' })).toBeVisible()
  await expect(page.getByText('Filed by')).toHaveCount(0)
  await expect(page.getByLabel('Reply')).toHaveCount(0)
  await axe(page)
})

test('AC-006-47: AC-004-28: a staff-only ticket is hidden, then Make Public shows it and Home lists it', async ({ page }) => {
  await signIn(page, USER)
  plain = await fileIncident(page, 'Public e2e plain ticket', 'Stares at the monitor. Coffee has no effect.')
  const number = plain.split('/').pop() as string
  await waitForText(page, plain, 'Visible to its author and help desk staff.')
  await signOut(page)
  await page.goto(plain)
  await expect(page.getByRole('heading', { name: 'Ticket not found' })).toBeVisible()
  await expect(await queueRows(page, number)).toHaveCount(0)
  await expect(page.getByText('No public tickets yet.')).toBeVisible()
  await axe(page)

  await signIn(page, MODERATOR)
  await page.goto(plain)
  const panel = page.getByRole('region', { name: 'Moderation' })
  await expect(panel.getByText('Staff only')).toBeVisible()
  await panel.getByRole('button', { name: 'Make Public' }).click()
  await expect(panel.getByRole('status')).toHaveText(`${number} is public.`)
  await signOut(page)
  await page.goto(plain)
  await expect(page.getByText('Public. Anyone can see this ticket.')).toBeVisible()

  await page.goto('/')
  const recent = page.getByRole('region', { name: 'Recent public tickets' })
  await expect(recent.getByText(number)).toBeVisible()
  const links = recent.getByRole('link', { name: /.+/ }).filter({ hasNot: page.getByText('Go to Ticket Queue') })
  expect(await links.count()).toBeLessThanOrEqual(6)
  const headings = await page.getByRole('heading', { level: 2 }).allTextContents()
  expect(headings.indexOf('Recent public tickets')).toBeLessThan(headings.indexOf('Human status'))
  await axe(page)
  await recent.getByRole('link', { name: 'Go to Ticket Queue' }).click()
  await expect(page).toHaveURL(/\/tickets$/)
})

test('AC-006-47: a reply shows signed out only once a Moderator makes it public', async ({ page }) => {
  await signIn(page, USER)
  await page.goto(plain)
  await page.getByLabel('Reply').fill('Public e2e reply text')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  // Let the POST land before navigating; a goto straight after the click aborts it.
  await expect(page.getByRole('status').filter({ hasText: 'Reply sent.' })).toBeVisible()
  await waitForText(page, plain, 'Not public')
  await signOut(page)
  await page.goto(plain)
  await expect(page.getByText('Public e2e reply text')).toHaveCount(0)
  await signIn(page, MODERATOR)
  await page.goto(plain)
  const entry = page.getByTestId('activity-entry').filter({ hasText: 'Public e2e reply text' })
  await entry.getByRole('button', { name: 'Make Public' }).click()
  await expect(entry.getByRole('status')).toHaveText('Reply is public.')
  await signOut(page)
  await page.goto(plain)
  const out = page.getByTestId('activity-entry').filter({ hasText: 'Public e2e reply text' })
  await expect(out).toContainText('Requester')
  await expect(out).not.toContainText('Ada')
})

test('AC-006-47: Take Down hides the ticket from everyone but its author and moderators', async ({ page }) => {
  await signIn(page, MODERATOR)
  await page.goto(plain)
  const panel = page.getByRole('region', { name: 'Moderation' })
  await panel.getByRole('button', { name: 'Take Down' }).click()
  await panel.getByLabel('Note (optional)').fill('x'.repeat(281))
  await panel.getByRole('button', { name: 'Take Down' }).click()
  await expect(panel.getByText('Keep notes to 280 characters or fewer.')).toBeVisible()
  await axe(page)
  await panel.getByLabel('Note (optional)').fill('Taken down in e2e.')
  await panel.getByRole('button', { name: 'Take Down' }).click()
  await expect(panel.getByRole('status')).toContainText('was taken down.')
  await signOut(page)
  await page.goto(plain)
  await expect(page.getByRole('heading', { name: 'Ticket not found' })).toBeVisible()
  await signIn(page, USER)
  await page.goto(plain)
  await expect(page.getByText('Not approved').first()).toBeVisible()
  await signIn(page, EMPLOYEE)
  await page.goto(plain)
  await expect(page.getByRole('heading', { name: 'Ticket not found' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Moderation' })).toHaveCount(0)
})

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-006 (CHG-044): internal notes. The test finds its own ticket by number; other specs share the queue.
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

test('AC-006-104 internal notes reach staff and never the requester', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const summary = `Notes e2e ticket ${stamp}`
  const noteText = `Internal e2e note ${stamp}: the printer is fine, the human is not.`
  const replyText = `Reply e2e ${stamp}: have you tried turning it off and on again?`

  await signIn(page, USER)
  const path = await fileIncident(page, summary, 'Stares at the monitor. Coffee has no effect.')
  await waitForText(page, path, 'Visible to its author and help desk staff.')
  await expect(page.getByRole('group', { name: 'Send as' })).toHaveCount(0)

  // As an Agent who didn't file it: add a note, then a reply.
  await signIn(page, EMPLOYEE)
  await waitForText(page, path, summary)
  await page.getByRole('radio', { name: 'Internal note' }).check()
  await page.getByRole('textbox', { name: 'Internal note' }).fill(noteText)
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Internal note added.' })).toBeAttached()
  const noteEntry = page.getByRole('article').filter({ hasText: noteText })
  await expect(noteEntry.getByText('Internal note', { exact: true })).toBeVisible()
  await page.getByRole('radio', { name: 'Reply' }).check()
  await page.getByRole('textbox', { name: 'Reply' }).fill(replyText)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('article').filter({ hasText: replyText })).toBeVisible()
  await waitForText(page, path, replyText)
  await page.getByRole('radio', { name: 'Internal note' }).check()
  await axe(page)

  // The requester sees the reply once it's published, and never the note.
  await signIn(page, USER)
  await waitForText(page, path, replyText)
  await expect(page.getByText(noteText)).toHaveCount(0)
  await expect(page.getByText('Internal note', { exact: true })).toHaveCount(0)

  // A Moderator reads the note, with no Make Public on it, and makes the ticket and the reply public.
  await signIn(page, MODERATOR)
  await waitForText(page, path, noteText)
  const modNote = page.getByRole('article').filter({ hasText: noteText })
  await expect(modNote.getByText('Internal note', { exact: true })).toBeVisible()
  await expect(modNote.getByRole('button', { name: 'Make Public' })).toHaveCount(0)
  const panel = page.getByRole('region', { name: 'Moderation' })
  await panel.getByRole('button', { name: 'Make Public' }).click()
  await expect(panel.getByRole('status')).toContainText('is public.')
  const modReply = page.getByRole('article').filter({ hasText: replyText })
  await modReply.getByRole('button', { name: 'Make Public' }).click()
  await expect(modReply.getByRole('status')).toContainText('public')

  // Signed out: the reply, never the note.
  await signOut(page)
  await waitForText(page, path, replyText)
  await expect(page.getByText(noteText)).toHaveCount(0)
  await expect(page.getByText('Internal note', { exact: true })).toHaveCount(0)
})

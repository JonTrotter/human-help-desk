import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-010 (CHG-020): Ask an Agent, against `docker compose up` with LLM_BACKEND=fake and Keycloak.
// Accounts come from deploy/keycloak/hhd-realm.json (local only). desktop runs as user, mobile as employee.
const ACCOUNTS = {
  user: { username: 'user', password: 'user-password-local-only' },
  employee: { username: 'employee', password: 'employee-password-local-only' },
  moderator: { username: 'moderator', password: 'moderator-password-local-only' },
}
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.describe.configure({ mode: 'serial' })

async function signIn(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  // Signed out, /tickets is the public queue (AC-006-43), so sign in through the login route back to it.
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await page.locator('#username').fill(account.username)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
  // Each run starts with an empty chat.
  await page.request.delete('/api/chat', { headers: { Origin: 'http://localhost:8080' } })
}

const desktop = (name: string) => name === 'desktop'

async function openPanel(page: Page, projectName: string) {
  if (desktop(projectName)) {
    await page.goto('/tickets')
    await page.getByRole('button', { name: 'Ask an Agent' }).click()
  } else {
    await page.goto('/')
    await page.getByRole('button', { name: 'Start Chat' }).click()
  }
  return page.getByRole('dialog', { name: 'Ask an Agent' })
}

async function noViolations(page: Page) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    // The theme must have applied before axe runs, or the contrast check proves nothing.
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(themeColor(theme, 'background'))
    // Switching theme on a live page starts color transitions (and the sheet may still be sliding in).
    // Let every finite animation settle so axe checks the colors at rest, not a mid-transition blend.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    )
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
}

test('AC-010-23 AC-010-24: signed out, Start Chat asks the bot to sign in', async ({ page }) => {
  await page.context().clearCookies()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Chat with a human-support agent' })).toBeVisible()
  await noViolations(page)
  await page.getByRole('button', { name: 'Start Chat' }).click()
  await expect(page.getByRole('dialog').getByText('Sign in to chat with an agent.')).toBeVisible()
  await noViolations(page)
})

test('AC-010-23 AC-010-24 AC-010-40: send, reload, stop, interrupted, Esc and clear', async ({ page }, info) => {
  await signIn(page, desktop(info.project.name) ? ACCOUNTS.user : ACCOUNTS.employee)
  let dialog = await openPanel(page, info.project.name)
  await dialog.getByLabel('Message', { exact: true }).fill('My human keeps closing every tab I open.')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText('AI-generated').first()).toBeVisible()
  await expect(dialog.getByRole('link', { name: /.+/ }).first()).toBeVisible()
  await page.reload()
  dialog = await openPanel(page, info.project.name)
  await expect(dialog.getByText('My human keeps closing every tab I open.')).toBeVisible()
  if (desktop(info.project.name)) {
    await dialog.getByLabel('Message', { exact: true }).fill('Please be slow llm-slow')
    await dialog.getByRole('button', { name: 'Send' }).click()
    await dialog.getByRole('button', { name: 'Stop' }).click()
    await expect(dialog.getByText('Stopped.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Send' })).toBeVisible()
    await dialog.getByRole('button', { name: 'Send' }).click()
    await expect(dialog.getByText('Type a message first.')).toBeVisible()
    await noViolations(page)
    await dialog.getByLabel('Message', { exact: true }).fill('Backend is llm-down')
    await dialog.getByRole('button', { name: 'Send' }).click()
    await expect(dialog.getByText('Reply interrupted.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Retry' })).toBeVisible()
    // AC-010-40: the fake screen withholds this reply; the canned body and caption replace it.
    await dialog.getByLabel('Message', { exact: true }).fill('Check the reply llm-flag-out')
    await dialog.getByRole('button', { name: 'Send' }).click()
    await expect(dialog.getByText('This reply was recalled by Compliance before it could be filed.')).toBeVisible()
    // AC-010-38: the caption shows under the reply, and the live region announces the caption too.
    const withheld = 'The agent’s reply was removed because it may break the Content Policy.'
    await expect(dialog.getByRole('list', { name: 'Messages' }).getByText(withheld, { exact: false })).toBeVisible()
    await expect(dialog.getByText(`replied: ${withheld}`, { exact: false })).toHaveCount(1)
    await expect(dialog.getByText('screen-flag', { exact: false })).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: desktop(info.project.name) ? 'Ask an Agent' : 'Start Chat' })).toBeFocused()
  dialog = await openPanel(page, info.project.name)
  await dialog.getByRole('button', { name: 'Clear chat' }).click()
  await dialog.getByRole('button', { name: 'Clear chat' }).click()
  await expect(dialog.getByText('No messages yet.')).toBeVisible()
})

test('AC-010-23 AC-010-24: a moderator sees the permission state', async ({ page }, info) => {
  // Runs in both projects: AC-010-24 needs the permission state checked at both viewports.
  await signIn(page, ACCOUNTS.moderator)
  const dialog = await openPanel(page, info.project.name)
  await expect(dialog.getByText("You don't have access to this.")).toBeVisible()
  await noViolations(page)
})

import { expect, test, type Dialog, type Page } from '@playwright/test'

// SPEC-006 (CHG-079): the browser's own "Leave site?" dialog before a reload with unsent ticket or reply text,
// against `docker compose up` with Keycloak. The seeded account and its password come from
// deploy/keycloak/hhd-realm.json (local only). Desktop only: the behavior doesn't depend on the width.
const USER = { username: 'user', password: 'user-password-local-only' }

async function signIn(page: Page) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeVisible()
}

/** Records every dialog's type and dismisses it, so a `beforeunload` dialog keeps the page. */
function recordDialogs(page: Page) {
  const types: string[] = []
  page.on('dialog', (dialog: Dialog) => {
    types.push(dialog.type())
    void dialog.dismiss()
  })
  return types
}

/** Reloads; a dismissed `beforeunload` dialog cancels it, which rejects `page.reload()`. */
async function reload(page: Page) {
  let reloaded = true
  await page.reload({ timeout: 5000 }).catch(() => (reloaded = false))
  return reloaded
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'The warning does not depend on the width.')
  await signIn(page)
})

test('AC-006-149 Submit a Ticket asks before a reload only with text', async ({ page }) => {
  const dialogs = recordDialogs(page)
  await page.goto('/tickets/new?type=incident')
  const summary = page.getByLabel('Summary')
  await summary.click()
  await summary.pressSequentially('Unsent summary')
  expect(await reload(page)).toBe(false)
  expect(dialogs).toEqual(['beforeunload'])
  await expect(page).toHaveURL(/\/tickets\/new\?type=incident$/)
  await expect(summary).toHaveValue('Unsent summary')

  await summary.selectText()
  await summary.press('Delete')
  await expect(summary).toHaveValue('')
  expect(await reload(page)).toBe(true)
  expect(dialogs).toEqual(['beforeunload'])
  await expect(page.getByRole('heading', { level: 1, name: 'Submit a Ticket' })).toBeVisible()
})

test('AC-006-149 the reply form asks before a reload only with text', async ({ page }) => {
  const dialogs = recordDialogs(page)
  const stamp = `Unsent warning ${Date.now()}`
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(stamp)
  await page.getByLabel('Description').fill('Stares at the monitor after 3pm. Coffee has no effect.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  await expect(page.getByRole('heading', { level: 1, name: stamp })).toBeVisible()
  expect(await reload(page)).toBe(true)
  expect(dialogs).toEqual([])

  const reply = page.getByRole('textbox', { name: 'Reply' })
  const text = `Reply ${stamp}`
  await reply.click()
  await reply.pressSequentially(text)
  expect(await reload(page)).toBe(false)
  expect(dialogs).toEqual(['beforeunload'])
  await expect(reply).toHaveValue(text)

  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Reply sent.' })).toBeAttached()
  await expect(page.getByRole('region', { name: 'Activity' }).locator('article[data-kind="reply"]').filter({ hasText: text })).toBeVisible()
  await expect(reply).toHaveValue('')
  expect(await reload(page)).toBe(true)
  expect(dialogs).toEqual(['beforeunload'])
  await expect(page.getByRole('heading', { level: 1, name: stamp })).toBeVisible()
})

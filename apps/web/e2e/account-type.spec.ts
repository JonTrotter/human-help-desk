import { expect, test } from '@playwright/test'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { openAccountMenu } from './account-menu'

// AC-003-38 (CHG-032): a fresh account chooses its type at first sign-in, against `docker compose up`. The tests
// run in order on one fresh account per project.
test.describe.configure({ mode: 'serial' })

let account: { username: string; password: string; name: string }
test.beforeAll(async () => {
  account = await createFreshAccount()
})

test('AC-003-38: a new account chooses Agent at first sign-in and returns to the page', async ({ page }) => {
  await signInFrom(page, '/kb', account.username, account.password)
  await expect(page).toHaveURL(/\/account-type\?returnTo=%2Fkb$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Choose your account type' })).toBeVisible()
  await page.getByRole('radio', { name: /^Agent/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/kb$/)
  await expect((await openAccountMenu(page)).getByRole('link', { name: 'Account type: Agent. Change it.' })).toBeVisible()
  expect((await (await page.request.get('/api/me')).json()).roles).toContain('employee')
})

test('AC-003-38: changing back to User drops employee without signing in again', async ({ page }) => {
  await signInFrom(page, '/kb', account.username, account.password)
  await expect(page).toHaveURL(/\/kb$/)
  // CHG-057: from the account menu's account type (AC-003-38 as modified).
  await (await openAccountMenu(page)).getByRole('link', { name: 'Account type: Agent. Change it.' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Change your account type' })).toBeVisible()
  await page.getByRole('radio', { name: /^User/ }).check()
  await page.getByRole('button', { name: 'Save account type' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Account type changed to User.' })).toBeVisible()
  await expect((await openAccountMenu(page)).getByRole('link', { name: 'Account type: User. Change it.' })).toBeVisible()
  const me = await (await page.request.get('/api/me')).json()
  expect(me.roles).not.toContain('employee')
  expect(me.accountType).toBe('user')
})

test("AC-003-38: the next sign-in doesn't ask again", async ({ page }) => {
  await signInFrom(page, '/kb', account.username, account.password)
  await expect(page).toHaveURL(/\/kb$/)
  await expect((await openAccountMenu(page)).getByRole('link', { name: 'Account type: User. Change it.' })).toBeVisible()
})

test('AC-003-38: an admin-made Employee sees the locked message', async ({ page }) => {
  await signInFrom(page, '/kb', 'employee', 'employee-password-local-only')
  await expect(page).toHaveURL(/\/kb$/)
  await (await openAccountMenu(page)).getByRole('link', { name: 'Account type: Agent. Change it.' }).click()
  await expect(page.getByText("An administrator made you an Agent, so you can't change your account type here.")).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
})

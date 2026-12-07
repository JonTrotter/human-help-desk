import { expect, test } from '@playwright/test'
import { openAccountMenu } from './account-menu'

// AC-003-12 (CHG-006): the real sign-in, through Keycloak's own login form, against `docker compose up`.
// The seeded account and its password come from deploy/keycloak/hhd-realm.json (local only).
const USER = { username: 'user', password: 'user-password-local-only', name: 'Test User' }

test('AC-003-12: signs in as the seeded user through Keycloak, then signs out', async ({ page }) => {
  await page.goto('/kb')
  const banner = page.getByRole('banner')
  await banner.getByRole('link', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fkb$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Human Help Desk' })).toBeVisible()

  await page.getByRole('link', { name: 'Continue to sign in' }).click()
  // Keycloak's login form (keycloak.v2 theme), on the public issuer URL.
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()

  // Back where the visitor started, signed in.
  await expect(page).toHaveURL(/\/kb$/)
  // CHG-057: the name and role are in the account menu (AC-003-12 as modified).
  const menu = await openAccountMenu(page)
  await expect(menu.getByText(USER.name)).toBeVisible()
  await expect(menu.getByRole('link', { name: 'Account type: User. Change it.' })).toBeVisible()
  await expect(banner.getByRole('link', { name: 'Sign in' })).toHaveCount(0)

  const me = await page.request.get('/api/me')
  expect(me.status()).toBe(200)
  expect(me.headers()['cache-control']).toBe('no-store')
  // CHG-032: the global setup chose User for this account (AC-003-7 as modified). CHG-033: a sign-in just now
  // is recent (AC-003-43). CHG-047: an account Agent was never turned off for has agentRevoked false (AC-003-7 as modified).
  expect(await me.json()).toEqual({
    name: USER.name,
    email: 'user@hhd.local',
    roles: ['user'],
    accountType: 'user',
    accountTypeLocked: false,
    agentRevoked: false,
    signedInRecently: true,
  })
  const cookies = await page.context().cookies()
  const session = cookies.find((c) => c.name === 'hhd_session')
  expect(session?.httpOnly).toBe(true)
  expect(session?.sameSite).toBe('Lax')

  await (await openAccountMenu(page)).getByRole('button', { name: 'Sign out' }).click()
  // Keycloak ends its session without a prompt and sends the visitor Home.
  await page.waitForURL((url) => url.port === '8080' && url.pathname === '/')
  await expect(banner.getByRole('link', { name: 'Sign in' })).toBeVisible()
  expect((await page.request.get('/api/me')).status()).toBe(401)
})

test('AC-003-11: a failed sign-in lands on the error state', async ({ page }) => {
  // A callback with no login attempt behind it is rejected (AC-003-5).
  await page.goto('/api/auth/callback?code=x&state=y')
  await expect(page).toHaveURL(/\/sign-in\?error=1$/)
  await expect(page.getByRole('alert')).toContainText("We couldn't sign you in")
})

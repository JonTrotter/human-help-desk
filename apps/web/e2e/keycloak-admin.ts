import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'

// AC-003-38 (CHG-032): test-only helpers. The local Keycloak's bootstrap admin exists only in `docker compose up`
// (compose.yaml); the app itself never calls Keycloak's admin API (AC-003-29).
const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8081'
const ADMIN = { username: 'admin', password: 'admin-local-only' }

async function adminToken(): Promise<string> {
  const res = await fetch(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', ...ADMIN }),
  })
  if (!res.ok) throw new Error(`admin token: ${res.status}`)
  return ((await res.json()) as { access_token: string }).access_token
}

/** Creates a fresh account in the `hhd` realm with only the `user` role and no required actions. */
export async function createFreshAccount(): Promise<{ username: string; password: string; name: string; id: string }> {
  const token = await adminToken()
  const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
  const id = randomUUID().slice(0, 8)
  const account = { username: `fresh-${id}`, password: `fresh-${id}-local-only`, name: `Fresh ${id}` }
  const created = await fetch(`${KEYCLOAK}/admin/realms/hhd/users`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      username: account.username,
      email: `${account.username}@hhd.local`,
      emailVerified: true,
      firstName: 'Fresh',
      lastName: id,
      enabled: true,
      requiredActions: [],
      credentials: [{ type: 'password', value: account.password, temporary: false }],
    }),
  })
  if (created.status !== 201) throw new Error(`create user: ${created.status}`)
  const userId = created.headers.get('location')!.split('/').pop()!
  const role = await (await fetch(`${KEYCLOAK}/admin/realms/hhd/roles/user`, { headers: auth })).json()
  const mapped = await fetch(`${KEYCLOAK}/admin/realms/hhd/users/${userId}/role-mappings/realm`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify([role]),
  })
  if (!mapped.ok) throw new Error(`map role: ${mapped.status}`)
  return { ...account, id: userId }
}

/** Deletes a user in the `hhd` realm, as the Admin does before completing a deletion (AC-003-54). */
export async function deleteAccount(id: string) {
  const token = await adminToken()
  const res = await fetch(`${KEYCLOAK}/admin/realms/hhd/users/${id}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
  })
  if (res.status !== 204) throw new Error(`delete user: ${res.status}`)
}

/** Signs in through Keycloak's own form, starting from `from`. */
export async function signInFrom(page: Page, from: string, username: string, password: string) {
  await page.goto(from)
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click()
  await page.getByRole('link', { name: 'Continue to sign in' }).click()
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.locator('#kc-login').click()
}

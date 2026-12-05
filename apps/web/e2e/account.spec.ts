import AxeBuilder from '@axe-core/playwright'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, deleteAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// SPEC-003 (CHG-033): account export and deletion end to end, against `docker compose up` with Keycloak
// (AC-003-54), with axe on every account page in both themes (AC-003-53). One fresh account per project; the
// tests run in order on it.
test.describe.configure({ mode: 'serial' })

const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }
const SEEDED = [
  ['Test User', 'user@hhd.local'],
  ['Test Employee', 'employee@hhd.local'],
  ['Test Moderator', 'moderator@hhd.local'],
  ['Second Moderator', 'moderator2@hhd.local'],
  ['Test Admin', 'admin@hhd.local'],
]
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ORIGIN = { Origin: 'http://localhost:8080' }
const REPO = fileURLToPath(new URL('../../..', import.meta.url))

let account: { username: string; password: string; name: string; id: string }
let ticketPath = ''
let summary = ''
let chatMessage = ''

test.beforeAll(async () => {
  account = await createFreshAccount()
})

/** AC-003-53: axe passes on the current page in both themes (the projects give both viewports). */
async function expectAccessibleInBothThemes(page: Page) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    // Scan the settled page: move the pointer off the control the test just clicked (no hover state), then wait
    // for the theme switch's colour transitions to finish, so axe never measures a colour mid-fade.
    await page.mouse.move(0, 0)
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  }
}

async function keycloakForm(page: Page, username: string, password: string) {
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.locator('#kc-login').click()
}

/** Signs in through the login route, which returns to `path`. */
async function signInTo(page: Page, path: string, username: string, password: string) {
  await page.goto(`/api/auth/login?returnTo=${encodeURIComponent(path)}`)
  await keycloakForm(page, username, password)
  await expect(page).toHaveURL(new RegExp(`${path}$`))
}

/** Makes the account's sign-ins older than the 10-minute recent window (AC-003-43), so deletion asks again. */
function ageSignIns(subject: string) {
  const sql = `UPDATE auth_session SET authenticated_at = now() - interval '1 hour' WHERE subject = '${subject}'`
  execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'hhd', '-d', 'hhd', '-c', sql], { cwd: REPO })
}

function accountDeletions(...args: string[]) {
  return execFileSync('docker', ['compose', 'exec', '-T', 'app', '/app/hhd-api', 'account-deletions', ...args], {
    cwd: REPO,
    encoding: 'utf8',
  })
}

test('AC-003-54: a fresh account chooses User, files a ticket and sends a chat message', async ({ page }, info) => {
  await signInFrom(page, '/tickets/new?type=incident', account.username, account.password)
  await expect(page).toHaveURL(/\/account-type\?returnTo=/)
  await page.getByRole('radio', { name: /^User/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('button', { name: 'Submit Ticket' })).toBeVisible()

  const nonce = `${Date.now()} ${info.project.name}`
  summary = `Account export check ${nonce}`
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Stares at the monitor after 3pm. Coffee has no effect.')
  await page.getByLabel('Impact').selectOption('low')
  await page.getByLabel('Urgency').selectOption('low')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  ticketPath = new URL(page.url()).pathname

  chatMessage = `My human renamed every folder to final ${nonce}.`
  if (info.project.name === 'desktop') {
    await page.goto('/tickets')
    await page.getByRole('button', { name: 'Ask an Agent' }).click()
  } else {
    await page.goto('/')
    await page.getByRole('button', { name: 'Start Chat' }).click()
  }
  const dialog = page.getByRole('dialog', { name: 'Ask an Agent' })
  await dialog.getByLabel('Message', { exact: true }).fill(chatMessage)
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText('AI-generated').first()).toBeVisible()
})

test('AC-003-53 AC-003-54: /account downloads the account’s data and nobody else’s', async ({ page }) => {
  await signInTo(page, '/account', account.username, account.password)
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible()
  await expect(page.getByText(`${account.username}@hhd.local`)).toBeVisible()
  await expectAccessibleInBothThemes(page)

  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download your data' }).click()
  const download = await downloading
  await expect(page.getByRole('status').filter({ hasText: 'Your data is downloading.' })).toBeVisible()
  const text = readFileSync(await download.path(), 'utf8')
  JSON.parse(text)
  expect(text).toContain(summary)
  expect(text).toContain(chatMessage)
  expect(text).toContain(`${account.username}@hhd.local`)
  for (const [name, email] of SEEDED) {
    expect(text).not.toContain(name)
    expect(text).not.toContain(email)
  }
})

test('AC-003-53 AC-003-54: deleting asks for a fresh sign-in, then deletes and signs out', async ({ page }) => {
  await signInTo(page, '/account', account.username, account.password)
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible()
  ageSignIns(account.id)
  await page.getByRole('link', { name: 'Delete your account' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Delete your account' })).toBeVisible()
  const again = page.getByRole('link', { name: 'Sign in again' })
  await expect(again).toBeVisible()
  await expectAccessibleInBothThemes(page)

  // prompt=login shows Keycloak's form even though its session is live.
  // With a live session Keycloak already knows the user, so its re-authentication form asks only for the password.
  await again.click()
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/account\/delete$/)
  const field = page.getByLabel('To confirm, type delete my account')
  await expect(field).toBeVisible()
  await expectAccessibleInBothThemes(page)

  await field.fill('delete my account')
  await page.getByRole('button', { name: 'Delete account' }).click()
  await expect(page).toHaveURL(/\/account\/deleted$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Your account is deleted' })).toBeVisible()
  await expectAccessibleInBothThemes(page)

  await page.getByRole('link', { name: 'Finish signing out' }).click()
  await expect(page).toHaveURL(/^http:\/\/localhost:8080\/$/)
  expect((await page.request.get('/api/me')).status()).toBe(401)
})

test('AC-003-53 AC-003-54: the deleted account cannot sign in, and its ticket has no author name', async ({ page }) => {
  await signInFrom(page, '/', account.username, account.password)
  await expect(page).toHaveURL(/\/sign-in\?error=deleted$/)
  await expect(page.getByRole('alert')).toContainText('This account is being deleted')
  await expectAccessibleInBothThemes(page)

  await page.context().clearCookies()
  await signInTo(page, ticketPath, MODERATOR.username, MODERATOR.password)
  await expect(page.getByRole('heading', { level: 1, name: summary })).toBeVisible()
  await expect(page.getByText(account.name)).toHaveCount(0)
  await expect(page.getByText(account.username)).toHaveCount(0)
})

test('AC-003-54: the Admin deletes the Keycloak user, then completes the request', async () => {
  const line = () => accountDeletions('list').split('\n').find((l) => l.endsWith(`\t${account.id}`))
  const open = line()
  expect(open).toBeDefined()
  await deleteAccount(account.id)
  const id = open!.split('\t')[0]
  expect(accountDeletions('complete', id)).toContain(`completed ${id}`)
  expect(line()).toBeUndefined()
})

test('AC-003-54: a moderator sees the staff message and cannot delete themselves', async ({ page }) => {
  await signInTo(page, '/account', MODERATOR.username, MODERATOR.password)
  await expect(page.getByText('Moderator and Admin accounts are removed by an administrator.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Delete your account' })).toHaveCount(0)
  const res = await page.request.post('/api/me/deletion', { headers: ORIGIN, data: { confirm: 'delete my account' } })
  expect(res.status()).toBe(409)
})

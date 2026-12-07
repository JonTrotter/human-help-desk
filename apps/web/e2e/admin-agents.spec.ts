import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { themeColor } from './tokens'
import { createFreshAccount, deleteAccount, signInFrom } from './keycloak-admin'
import { openAccountMenu } from './account-menu'

// AC-003-63 (CHG-047): an Admin turns Agent off for a fresh account and back on, against `docker compose up`.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ADMIN = { username: 'admin', password: 'admin-password-local-only' }
const USER = { username: 'user', password: 'user-password-local-only' }

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    // The theme must have applied before axe runs, or the contrast check proves nothing.
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(themeColor(theme, 'background'))
    // Switching theme on a live page starts color transitions. Let every finite animation settle so axe checks the
    // colors at rest, not a mid-transition blend (the open dialog is client state, so a reload would lose it).
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    )
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  }
}

/** The nav that's on screen: the sidebar on desktop, the opened drawer on mobile. */
async function visibleNav(page: Page) {
  const menuButton = page.getByRole('button', { name: 'Open menu' })
  if (await menuButton.isVisible()) {
    await menuButton.click()
    return page.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Main' })
  }
  return page.getByRole('complementary').getByRole('navigation', { name: 'Main' })
}

async function signedIn(browser: Browser, who: { username: string; password: string }) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await signInFrom(page, '/kb', who.username, who.password)
  await expect(page).toHaveURL(/\/kb$/)
  return { context, page }
}

test('AC-003-63 an Admin turns Agent off and back on', async ({ browser }) => {
  const fresh = await createFreshAccount()
  try {
    // The fresh account chooses Agent and files a ticket, so its name is on record.
    const target = await (await browser.newContext()).newPage()
    await signInFrom(target, '/kb', fresh.username, fresh.password)
    await target.getByRole('radio', { name: /^Agent/ }).check()
    await target.getByRole('button', { name: 'Continue' }).click()
    await expect(target).toHaveURL(/\/kb$/)
    await target.goto('/tickets/new?type=incident')
    await target.getByLabel('Name').fill('Dave')
    await target.getByLabel('Role').fill('Senior Engineer')
    await target.getByLabel('Tenure (years)').fill('14')
    await target.getByLabel('Summary').fill(`Agent access ${Date.now()}`)
    await target.getByLabel('Description').fill('Refuses to restart. Says it is "fine". It is not fine.')
    await target.getByRole('button', { name: 'Submit Ticket' }).click()
    await expect(target).toHaveURL(/\/tickets\/INC\d{7}$/)
    expect((await (await target.request.get('/api/me')).json()).roles).toContain('employee')

    // The Admin turns Agent off.
    const { page: admin } = await signedIn(browser, ADMIN)
    await (await visibleNav(admin)).getByRole('link', { name: 'Agent access' }).click()
    await expect(admin.getByRole('heading', { level: 1, name: 'Agent access' })).toBeVisible()
    await admin.getByRole('searchbox', { name: 'Filter by name' }).fill(fresh.name)
    await admin.getByRole('button', { name: 'Filter' }).click()
    const off = admin.getByRole('button', { name: `Turn off Agent: ${fresh.name}` })
    // AC-003-64: the row and the confirm form name the account by its opaque ID too.
    await expect(off).toBeVisible()
    await expect(admin.getByText(/^Account #\d+$/)).toHaveCount(1)
    await off.click()
    await expect(admin.getByText(/^You're turning off Agent for Account #\d+: /)).toBeVisible()
    await admin.getByRole('button', { name: `Turn off Agent for ${fresh.name}` }).click()
    await expect(admin.getByText('Give a reason.')).toBeVisible()
    await axeBothThemes(admin)
    await admin.getByRole('textbox', { name: 'Reason (only Admins see this)' }).fill('Spam notes in E2E')
    await admin.getByRole('button', { name: `Turn off Agent for ${fresh.name}` }).click()
    await expect(admin.getByText(`Agent turned off for ${fresh.name}.`)).toBeVisible()
    await expect(off).toHaveCount(0)
    await axeBothThemes(admin)
    await admin.getByRole('link', { name: 'Agent turned off' }).click()
    // Wait for the tab to land: the box resets to the URL's empty q, which would wipe a filter typed too early.
    await expect(admin).toHaveURL(/\/admin\/agents\?status=revoked$/)
    await expect(admin.getByRole('searchbox', { name: 'Filter by name' })).toHaveValue('')
    await admin.getByRole('searchbox', { name: 'Filter by name' }).fill(fresh.name)
    await admin.getByRole('button', { name: 'Filter' }).click()
    await expect(admin).toHaveURL(/[?&]q=/)
    await expect(admin.getByText('Spam notes in E2E')).toBeVisible()
    await expect(admin.getByText(/Turned off \d{4}-\d{2}-\d{2} by /)).toBeVisible()
    await axeBothThemes(admin)

    // The fresh account loses employee on its next request, without signing in again.
    const me = await (await target.request.get('/api/me')).json()
    expect(me.roles).not.toContain('employee')
    expect(me.agentRevoked).toBe(true)
    await target.goto('/account-type')
    // CHG-057: the top bar's role is in the account menu (AC-003-63 as modified).
    await expect((await openAccountMenu(target)).getByRole('link', { name: 'Account type: User. Change it.' })).toBeVisible()
    await target.keyboard.press('Escape')
    await expect(target.getByText("An administrator turned off Agent for your account, so you're a User.")).toBeVisible()
    await axeBothThemes(target)
    const origin = new URL(target.url()).origin
    const res = await target.request.post('/api/me/account-type', { headers: { origin }, data: { accountType: 'employee' } })
    expect(res.status()).toBe(409)

    // A User sees no nav item, the non-Admin message, and a 403 from the API.
    const { page: user } = await signedIn(browser, USER)
    const userNav = await visibleNav(user)
    await expect(userNav.getByRole('link', { name: 'Moderation' })).toHaveCount(0)
    await expect(userNav.getByRole('link', { name: 'Ticket Queue' })).toBeVisible()
    await expect(userNav.getByRole('link', { name: 'Agent access' })).toHaveCount(0)
    await user.goto('/admin/agents')
    await expect(user.getByText('Only Admins can see this page.')).toBeVisible()
    await axeBothThemes(user)
    expect((await user.request.get('/api/admin/agents')).status()).toBe(403)

    // The Admin turns it back on, and the account chooses Agent again itself.
    await admin.getByRole('button', { name: `Turn Agent back on: ${fresh.name}` }).click()
    await expect(admin.getByText(`${fresh.name} can choose Agent again.`)).toBeVisible()
    await target.goto('/account-type')
    await target.getByRole('radio', { name: /^Agent/ }).check()
    await target.getByRole('button', { name: 'Save account type' }).click()
    await expect(target.getByRole('status').filter({ hasText: 'Account type changed to Agent.' })).toBeVisible()
    expect((await (await target.request.get('/api/me')).json()).roles).toContain('employee')
  } finally {
    await deleteAccount(fresh.id)
  }
})

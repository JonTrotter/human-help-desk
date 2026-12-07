import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openAccountMenu } from './account-menu'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// AC-003-72 (CHG-074): who's signed in, at the foot of the desktop sidebar, against `docker compose up` with
// Keycloak. Each group pins its own viewport (the project widths), so nothing is skipped in either project. Axe
// runs here, not in a11y.spec.ts (Q451). Nothing is sent in the chat, and the seeded accounts' types aren't changed.
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only', name: 'Test Moderator' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ANY_IDENTITY = { name: /^Your account:/ }

const DESKTOP = { width: 1440, height: 900 }
const MOBILE = { width: 390, height: 844 }
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)

async function signIn(page: Page, username: string, password: string, from = '/') {
  await signInFrom(page, from, username, password)
  await expect(page.getByRole('banner').getByRole('button', { name: /^Account menu: / })).toBeVisible()
}

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
    await expect.poll(() => background(page)).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
}

test.describe('desktop sidebar', () => {
  test.use({ viewport: DESKTOP })

  test("AC-003-72 signed out there's no identity", async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('link', ANY_IDENTITY)).toHaveCount(0)
  })

  test('AC-003-72 the identity links to your account', async ({ page }) => {
    await signIn(page, MODERATOR.username, MODERATOR.password)
    const sidebar = page.getByRole('complementary')
    const identity = sidebar.getByRole('link', { name: 'Your account: Test Moderator, Moderator', exact: true })
    await expect(identity).toBeVisible()
    await expect(identity).toContainText('TM')
    await expect(identity).toContainText('Test Moderator')
    await expect(identity).toContainText('Moderator')
    await expect(identity).not.toContainText('@')
    // After the Main nav, outside it.
    const nav = sidebar.getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('link', ANY_IDENTITY)).toHaveCount(0)
    const navBox = (await nav.boundingBox())!
    const identityBox = (await identity.boundingBox())!
    expect(identityBox.y).toBeGreaterThanOrEqual(navBox.y + navBox.height)
    expect(identityBox.height).toBeGreaterThanOrEqual(44)

    await identity.click()
    await expect(page).toHaveURL(/\/account$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible()
    await expect(identity).toHaveAttribute('aria-current', 'page')
    await axeBothThemes(page)
  })

  test('AC-003-72 the label follows an account type change', async ({ page }) => {
    const account = await createFreshAccount()
    await signInFrom(page, '/tickets', account.username, account.password)
    await expect(page).toHaveURL(/\/account-type\?returnTo=/)
    await page.getByRole('radio', { name: /^User/ }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL(/\/tickets$/)
    const sidebar = page.getByRole('complementary')
    await expect(sidebar.getByRole('link', { name: `Your account: ${account.name}, User`, exact: true })).toBeVisible()

    // A marker that a reload would drop.
    await page.evaluate(() => ((window as unknown as { hhdNoReload: boolean }).hhdNoReload = true))
    await (await openAccountMenu(page)).getByRole('link', { name: 'Account type: User. Change it.' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Change your account type' })).toBeVisible()
    await page.getByRole('radio', { name: /^Agent/ }).check()
    await page.getByRole('button', { name: 'Save account type' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Account type changed to Agent.' })).toBeVisible()
    await expect(sidebar.getByRole('link', { name: `Your account: ${account.name}, Agent`, exact: true })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { hhdNoReload?: boolean }).hhdNoReload)).toBe(true)
  })
})

test.describe('mobile', () => {
  test.use({ viewport: MOBILE })

  test('AC-003-72 no identity at mobile width', async ({ page }) => {
    await signIn(page, MODERATOR.username, MODERATOR.password)
    await expect(page.getByRole('link', ANY_IDENTITY)).toHaveCount(0)
    await page.getByRole('button', { name: 'Open menu' }).click()
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible()
    await expect(page.getByRole('link', ANY_IDENTITY)).toHaveCount(0)
  })
})

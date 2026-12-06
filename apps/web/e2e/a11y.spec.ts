import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BOT_PERSONAS } from '../src/lib/bot-personas'
import { breakArticle, OFFLINE_TEXT } from './break-article'
import { themeColor } from './tokens'

const ROUTES = [
  { path: '/', heading: undefined },
  { path: '/kb', heading: 'Knowledge Base' },
] as const
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// 2 routes x 2 themes here, x 2 viewports from the mobile and desktop projects: 8 tests.
for (const route of ROUTES) {
  for (const theme of THEMES) {
    test(`AC-002-2: ${route.path} has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(route.path)
      if (route.heading) await expect(page.getByRole('heading', { level: 1, name: route.heading })).toBeVisible()
      // Wait for data so axe checks the loaded page, not the skeleton.
      if (route.path === '/kb') await expect(page.getByRole('heading', { name: 'Popular articles' })).toBeVisible()

      // The theme must have applied before axe runs, or the contrast check proves nothing.
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background).toBe(themeColor(theme, 'background'))

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

// AC-002-7 (CHG-004): the KB article page, 2 themes here x 2 viewports from the projects: 4 tests.
for (const theme of THEMES) {
  test(`AC-002-7: /kb/KB0000001 has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/kb/KB0000001')
    await expect(page.getByRole('heading', { level: 1, name: 'Human will not boot before coffee' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Was this helpful?' })).toBeVisible()

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-005-8 (CHG-008): /status, 2 themes here x 2 viewports from the projects: 4 tests.
for (const theme of THEMES) {
  test(`AC-005-8: /status has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/status')
    await expect(page.getByRole('heading', { level: 1, name: 'System Status' })).toBeVisible()
    await expect(page.getByTestId('status-banner')).toBeVisible()

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-004-8 (CHG-007): Home with its loaded panels, and AC-006-10 (CHG-009): /tickets/new signed out, showing the
// sign-in prompt. 2 themes x 2 viewports each. Signed-in /tickets/new and Ticket Detail are in tickets.spec.ts.
const HOME_ROUTES = [
  { path: '/', ready: { role: 'region', name: 'Trending articles' } },
  { path: '/tickets/new?type=incident', ready: { role: 'link', name: 'Sign in to continue' } },
] as const
for (const route of HOME_ROUTES) {
  for (const theme of THEMES) {
    test(`AC-004-8 AC-004-19 AC-006-10: ${route.path} has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(route.path)
      await expect(page.getByRole(route.ready.role, { name: route.ready.name })).toBeVisible()
      if (route.path === '/') {
        await expect(page.getByRole('region', { name: 'Trending articles' }).getByRole('listitem')).toHaveCount(5)
        // AC-004-19 (CHG-013): the Human status section, loaded.
        await expect(page.getByRole('region', { name: 'Human status' }).getByRole('link', { name: 'Go to System Status' })).toBeVisible()
      }

      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background).toBe(themeColor(theme, 'background'))

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

// AC-003-12 (CHG-006): /sign-in, plain and in its error state, 2 themes x 2 viewports.
for (const path of ['/sign-in', '/sign-in?error=1']) {
  for (const theme of THEMES) {
    test(`AC-003-12: ${path} has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Human Help Desk' })).toBeVisible()
      // Wait for the account check, so axe sees the top bar's final state.
      await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()

      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background).toBe(themeColor(theme, 'background'))

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

// AC-002-12 (CHG-016): the Not Found page, 2 themes here x 2 viewports from the projects: 4 tests.
for (const theme of THEMES) {
  test(`AC-002-12: /no-such-page/at-all has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/no-such-page/at-all')
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    // Wait for the account check, so axe sees the top bar's final state.
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-008-15 (CHG-018): the Bot Directory, its empty state and a profile, 2 themes here x 2 viewports: 12 tests.
const NO_MATCH = 'zzz-no-such-bot-zzz'
const BOT_PAGES = [
  { name: '/bots', path: '/bots', ready: { level: 1, text: 'Bot Directory' } },
  { name: 'the /bots empty state', path: `/bots?q=${NO_MATCH}`, ready: { text: 'No bots match your search.' } },
  { name: `/bots/${BOT_PERSONAS[0].handle}`, path: `/bots/${BOT_PERSONAS[0].handle}`, ready: { level: 1, text: BOT_PERSONAS[0].name } },
] as const
for (const target of BOT_PAGES) {
  for (const theme of THEMES) {
    test(`AC-008-15: ${target.name} has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
      expect(BOT_PERSONAS.some((p) => `${p.name} ${p.model}`.toLowerCase().includes(NO_MATCH))).toBe(false)
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(target.path)
      if ('level' in target.ready) {
        await expect(page.getByRole('heading', { level: target.ready.level, name: target.ready.text })).toBeVisible()
      } else {
        await expect(page.getByText(target.ready.text)).toBeVisible()
      }

      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background).toBe(themeColor(theme, 'background'))

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

// AC-001-58 (CHG-021): the KB editor signed out, showing its sign-in prompt, 2 themes x 2 viewports: 8 tests.
// The signed-in editor views (field error, draft, preview, revision, permission state, KB edit card) are in kb-editor.spec.ts.
for (const path of ['/kb/new', '/kb/KB0000001/edit']) {
  for (const theme of THEMES) {
    test(`AC-001-58: ${path} signed out has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(path)
      await expect(page.getByText('Sign in to edit the Knowledge Base.')).toBeVisible()
      await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()

      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background).toBe(themeColor(theme, 'background'))

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

// AC-011-14 (CHG-023): the three legal pages, 2 themes here x 2 viewports from the projects: 12 tests.
for (const { path, heading } of [
  { path: '/legal/privacy', heading: 'Privacy Policy' },
  { path: '/legal/terms', heading: 'Terms of Use' },
  { path: '/legal/content-policy', heading: 'Content Policy' },
]) {
  for (const theme of THEMES) {
    test(`AC-011-14: ${path} has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(path)
      await expect(page.getByRole('main').getByRole('heading', { level: 1, name: heading })).toBeVisible()
      await expect(page.getByRole('contentinfo')).toBeVisible()

      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(background).toBe(themeColor(theme, 'background'))

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

// AC-006-56 (CHG-024): a demo Ticket Detail, signed out, 2 themes here x 2 viewports from the projects: 4 tests.
const DEMO_SUMMARY = 'Human will not boot before coffee, again'
for (const theme of THEMES) {
  test(`AC-006-56: a demo Ticket Detail signed out has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto(`/tickets?tab=all&q=${encodeURIComponent(DEMO_SUMMARY)}`)
    await page.getByRole('main').getByRole('link', { name: DEMO_SUMMARY, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: DEMO_SUMMARY })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Activity' }).locator('article[data-kind="reply"]')).toHaveCount(2)
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-002-21 (CHG-025): the Something went wrong page and /kb with the offline banner showing. 2 states × 2 themes
// here × the 2 viewport projects: 8 tests.
for (const theme of THEMES) {
  test(`AC-002-21: the Something went wrong page has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await breakArticle(page)
    await page.goto('/kb/KB0000001')
    await expect(page.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible()

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })

  test(`AC-002-21: /kb with the offline banner has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/kb')
    await expect(page.getByRole('heading', { name: 'Popular articles' })).toBeVisible()
    await context.setOffline(true)
    await expect(page.getByRole('status').filter({ hasText: OFFLINE_TEXT })).toBeVisible()

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-003-37 (CHG-032): /account-type, first choice and change, 2 themes x 2 viewports. `/api/me` is stubbed so the
// page renders without a Keycloak sign-in; the real flow is in account-type.spec.ts.
for (const [label, accountType] of [['first choice', null], ['change', 'user']] as const) {
  for (const theme of THEMES) {
    test(`AC-003-37: /account-type has no WCAG 2.2 AA axe violations (${label}) in the ${theme} theme`, async ({ page }) => {
      await page.route('**/api/me', (route) =>
        route.fulfill({ json: { name: 'Test User', email: 'user@hhd.local', roles: ['user'], accountType, accountTypeLocked: false } }),
      )
      await page.emulateMedia({ colorScheme: theme })
      await page.goto('/account-type?returnTo=%2Fkb')
      await expect(page.getByRole('group', { name: 'Account type' })).toBeVisible()
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(results.violations).toEqual([])
    })
  }
}

// AC-006-83 (CHG-036): signed-in /tickets/new with the `fake` suggestions shown, 2 themes x 2 viewports. Signs in as
// the seeded `user` through Keycloak; other specs share that account and may make a request `busy` (AC-006-72), so the
// summary is retyped until suggestions arrive, as in ticket-suggestions.spec.ts.
async function signInToTicketForm(page: Page) {
  await page.goto('/tickets/new?type=incident')
  await page.getByRole('link', { name: 'Sign in to continue' }).click()
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill('user')
  await page.locator('#password').fill('user-password-local-only')
  await page.locator('#kc-login').click()
  await expect(page.getByRole('button', { name: 'Submit Ticket' })).toBeVisible()
}

for (const theme of THEMES) {
  test(`AC-006-83: /tickets/new signed in with suggestions shown has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await signInToTicketForm(page)
    const panel = page.getByRole('region', { name: 'Suggested fixes' })
    let n = 0
    await expect(async () => {
      n += 1
      await page.getByLabel('Summary').fill(`Axe check for suggestions in the ${theme} theme ${n}`)
      await expect(panel.getByText('LLM-generated').first()).toBeVisible({ timeout: 4_000 })
    }).toPass({ timeout: 45_000, intervals: [5_000] })
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-006-92 (CHG-037): signed-in /tickets?tab=all&show=public, with the Show menu and Public badges, 2 themes x 2
// viewports. The demo tickets are public in every stack (CHG-024), so the page always has badges.
for (const theme of THEMES) {
  test(`AC-006-92 signed-in queue with Public badges has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/api/auth/login?returnTo=%2Ftickets%3Ftab%3Dall%26show%3Dpublic')
    await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
    await page.locator('#username').fill('user')
    await page.locator('#password').fill('user-password-local-only')
    await page.locator('#kc-login').click()
    await expect(page).toHaveURL(/\/tickets\?tab=all&show=public$/)
    await expect(page.getByRole('combobox', { name: 'Show', exact: true })).toHaveValue('public')
    await expect(page.getByRole('region', { name: 'Tickets' }).getByText('Public', { exact: true }).first()).toBeVisible()
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-001-62 (CHG-039): signed-in /tickets/new with "From the Knowledge Base" showing, 2 themes x 2 viewports.
for (const theme of THEMES) {
  test(`AC-001-62 Submit a Ticket with matching articles has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await signInToTicketForm(page)
    await page.getByLabel('Summary').fill('My human will not boot before coffee')
    await expect(page.getByRole('region', { name: 'From the Knowledge Base' }).getByRole('link').first()).toBeVisible()
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-006-96 (CHG-038): signed-in /tickets?tab=all&show=mine with the "Pending review" and "Not approved" badges
// showing, 2 themes x 2 viewports. Files a `spicy-hold` and a `spicy-reject` ticket as the seeded `user`, filtered to
// this run so other specs' tickets can't push them off page 1, and reloads until the worker has decided both.
for (const theme of THEMES) {
  test(`AC-006-96 signed-in queue with moderation badges has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
  }, testInfo) => {
    const run = `Axe badges ${theme} ${testInfo.project.name} ${Date.now()}`
    await page.emulateMedia({ colorScheme: theme })
    await signInToTicketForm(page)
    for (const marker of ['spicy-hold', 'spicy-reject']) {
      await page.goto('/tickets/new?type=incident')
      await page.getByLabel('Name').fill('Dave')
      await page.getByLabel('Role').fill('Senior Engineer')
      await page.getByLabel('Tenure (years)').fill('14')
      await page.getByLabel('Summary').fill(`${run} ${marker}`)
      await page.getByLabel('Description').fill(`Yells at the printer every morning. ${marker}`)
      await page.getByRole('button', { name: 'Submit Ticket' }).click()
      await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
    }
    await page.goto(`/tickets?tab=all&show=mine&q=${encodeURIComponent(run)}`)
    const list = page.getByRole('region', { name: 'Tickets' })
    await expect(async () => {
      await page.reload()
      await expect(list.getByText('Pending review', { exact: true })).toBeVisible({ timeout: 1000 })
      await expect(list.getByText('Not approved', { exact: true })).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 20_000 })
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

// AC-014-9 (CHG-051): /notifications signed out lands on Sign in, which stays axe-clean. The signed-in states
// (unread, read and empty) are checked in notifications.spec.ts.
for (const theme of THEMES) {
  test(`AC-014-9: /notifications signed out has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/notifications')
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fnotifications$/)
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  })
}

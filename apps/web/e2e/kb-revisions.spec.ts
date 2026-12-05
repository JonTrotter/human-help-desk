import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// SPEC-001 (CHG-042): compare two KB revisions and restore one as a draft, against `docker compose up` with
// Keycloak. A fresh Agent owns its drafts, so no other spec's draft or new-article limit gets in the way.
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function signIn(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  await signInFrom(page, '/kb', account.username, account.password)
}

async function axeBothThemes(page: Page, ready: () => Promise<void>) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    await page.reload()
    await page.waitForLoadState('load')
    await ready()
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

const card = (page: Page, number: string) => page.getByRole('article').filter({ has: page.getByRole('link', { name: number }) })

/** As the moderator, approves the card for `number` that shows `text`. */
async function approve(page: Page, number: string, text: string) {
  await signIn(page, MODERATOR)
  await expect(page).toHaveURL(/\/kb$/)
  await page.goto('/moderation')
  await expect(async () => {
    await page.reload()
    await expect(card(page, number).filter({ hasText: text }).first()).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  const c = card(page, number).filter({ hasText: text }).first()
  await c.getByRole('button', { name: 'Approve' }).click()
  await expect(c).toHaveCount(0)
}

const V1_CAUSE = 'Only one coffee so far.'
const V2_CAUSE = 'The kettle is unplugged.'

test('AC-001-68 compare two revisions and restore one as a draft', async ({ page }) => {
  test.setTimeout(180_000)
  const agent = await createFreshAccount()
  const title = `Human needs a second coffee ${Date.now()}-${Math.floor(Math.random() * 1e6)}`

  // The fresh account chooses Agent at first sign-in.
  await page.context().clearCookies()
  await signInFrom(page, '/kb', agent.username, agent.password)
  await expect(page).toHaveURL(/\/account-type\?returnTo=%2Fkb$/)
  await page.getByRole('radio', { name: /^Agent/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/kb$/)

  // v1: create and submit; the moderator approves it.
  await page.goto('/kb/new')
  await page.getByLabel('Title').fill(title)
  await page.getByLabel('Category').selectOption('power-and-caffeine')
  await page.getByLabel('Summary').fill('Human needs a second coffee before standup.')
  await page.getByLabel('Applies to').fill('All humans on the morning shift.')
  await page.getByLabel('Symptoms').fill('Stares at the kettle.')
  await page.getByLabel('Cause').fill(V1_CAUSE)
  await page.getByLabel('Resolution').fill('Apply a second coffee.')
  await page.getByRole('button', { name: 'Submit for Review' }).click()
  await expect(page).toHaveURL(/\/kb\/KB\d{7}\/revisions\/1$/)
  const number = new URL(page.url()).pathname.split('/')[2]
  await approve(page, number, 'Knowledge Base changes always need a moderator.')

  // v2: the Agent changes Cause and Resolution; the moderator approves it.
  await signIn(page, agent)
  await page.goto(`/kb/${number}/edit`)
  await expect(page.getByLabel('Cause')).toHaveValue(V1_CAUSE)
  await page.getByLabel('Cause').fill(V2_CAUSE)
  await page.getByLabel('Resolution').fill('Plug the kettle in.')
  await page.getByRole('button', { name: 'Submit for Review' }).click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/revisions/2$`))
  await approve(page, number, V2_CAUSE)

  // v2 is live: no restore; compare it with its base.
  await signIn(page, agent)
  await page.goto(`/kb/${number}/revisions/2`)
  await expect(page.getByText('Live', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Restore as draft' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Compare versions' }).click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/compare\\?from=1&to=2$`))
  await expect(page.getByText('2 fields changed: Cause, Resolution.')).toBeVisible()
  await expect(page.locator('del').filter({ hasText: V1_CAUSE })).toBeVisible()
  await expect(page.locator('ins').filter({ hasText: V2_CAUSE })).toBeVisible()
  await expect(page.getByText('Unchanged: Title, Category, Summary, Applies to, Symptoms, Note.')).toBeVisible()
  await axeBothThemes(page, () => expect(page.getByText('2 fields changed: Cause, Resolution.')).toBeVisible())

  // Restore v1 with no draft.
  await page.goto(`/kb/${number}/revisions/1`)
  const restore = page.getByRole('button', { name: 'Restore as draft' })
  await axeBothThemes(page, () => expect(restore).toBeVisible())
  await restore.click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/edit$`))
  await expect(page.getByLabel('Cause')).toHaveValue(V1_CAUSE)
  await expect(page.getByLabel('Resolution')).toHaveValue('Apply a second coffee.')
  await expect(page.getByRole('region', { name: 'Publishing' })).toContainText('Draft')

  // With a draft: ask, Cancel, then Replace my draft.
  await page.getByLabel('Title').fill(`${title} (mine)`)
  await page.getByRole('button', { name: 'Save Draft' }).click()
  await expect(page.getByText(/Draft saved/).first()).toBeVisible()
  await page.goto(`/kb/${number}/revisions/1`)
  await restore.click()
  await expect(page.getByText('You already have a draft of this article. Restoring v1 replaces it.')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(restore).toBeFocused()
  await restore.click()
  await page.getByRole('button', { name: 'Replace my draft' }).click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/edit$`))
  await expect(page.getByLabel('Title')).toHaveValue(title)

  // Nothing went live.
  await page.goto(`/kb/${number}`)
  await expect(page.getByText(V2_CAUSE)).toBeVisible()
})

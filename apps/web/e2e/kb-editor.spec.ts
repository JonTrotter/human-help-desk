import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-001 (CHG-021): the KB Editor end to end, against `docker compose up` with Keycloak.
// The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json (local only).
// Tests create their own article and find their own cards by number; they never edit seed articles.
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Signs in fresh as `account` through Keycloak from the signed-out Ticket Queue prompt. */
async function signIn(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  // Signed out, /tickets is the public queue (AC-006-43), so sign in through the login route back to it.
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(account.username)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeVisible()
}

async function signOut(page: Page) {
  await page.context().clearCookies()
}

/** Switches the color scheme and reloads, so axe never sees a color mid-transition. */
async function switchTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.emulateMedia({ colorScheme: theme })
  await page.reload()
  await page.waitForLoadState('load')
}

async function expectNoAxeViolations(page: Page, theme: (typeof THEMES)[number]) {
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(background).toBe(themeColor(theme, 'background'))
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations).toEqual([])
}

/** Runs axe in both themes once `ready` is visible again after each reload. */
async function axeBothThemes(page: Page, ready: () => Promise<void>) {
  for (const theme of THEMES) {
    await switchTheme(page, theme)
    await ready()
    await expectNoAxeViolations(page, theme)
  }
}

const unique = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`

/** Fills every editor field. */
async function fillArticle(page: Page, title: string) {
  await page.getByLabel('Title').fill(title)
  await page.getByLabel('Category').selectOption('power-and-caffeine')
  await page.getByLabel('Summary').fill('Human needs a second coffee before standup.')
  await page.getByLabel('Applies to').fill('All humans on the morning shift.')
  await page.getByLabel('Symptoms').fill('Stares at the kettle.\n\nAnswers questions with a sigh.')
  await page.getByLabel('Cause').fill('Only one coffee so far.')
  await page.getByLabel('Resolution').fill('1. Apply a second coffee.\n\n2. Wait five minutes.')
}

/** Creates a draft as the signed-in employee and returns its article number. */
async function createDraft(page: Page, title: string) {
  await page.goto('/kb')
  await page.getByRole('link', { name: 'New Article' }).click()
  await expect(page).toHaveURL(/\/kb\/new$/)
  await fillArticle(page, title)
  await page.getByRole('button', { name: 'Save Draft' }).click()
  await expect(page).toHaveURL(/\/kb\/KB\d{7}\/edit$/)
  await expect(page.getByText(/Draft saved/).first()).toBeVisible()
  return new URL(page.url()).pathname.split('/')[2]
}

const card = (page: Page, number: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: number }) })

/** Reloads /moderation until the card for `number` shows `text`. */
async function findCard(page: Page, number: string, text: string) {
  await page.goto('/moderation')
  await expect(async () => {
    await page.reload()
    await expect(card(page, number).filter({ hasText: text }).first()).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  return card(page, number).filter({ hasText: text }).first()
}

test('AC-001-57: create, moderate, edit, reject and self-review a KB article', async ({ page }) => {
  test.setTimeout(120_000)

  // A user sees no edit entry point and the permission state.
  await signIn(page, USER)
  await page.goto('/kb/KB0000001')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Edit Article' })).toHaveCount(0)
  await page.goto('/kb/KB0000001/edit')
  await expect(page.getByText("You don't have access to this.")).toBeVisible()

  // An employee writes and submits a new article.
  const title = unique('Human needs a second coffee')
  await signIn(page, EMPLOYEE)
  const number = await createDraft(page, title)
  await page.getByRole('button', { name: 'Submit for Review' }).click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/revisions/\\d+$`))
  await expect(page.getByText(/Checking|Pending review/).first()).toBeVisible()

  // Not published yet.
  await signOut(page)
  await page.goto(`/kb/${number}`)
  await expect(page.getByRole('heading', { name: 'Article not found' })).toBeVisible()

  // A moderator approves it.
  await signIn(page, MODERATOR)
  const newCard = await findCard(page, number, 'Knowledge Base changes always need a moderator.')
  await newCard.getByRole('button', { name: 'Approve' }).click()
  await expect(newCard).toHaveCount(0)
  await signOut(page)
  await page.goto(`/kb/${number}`)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()

  // The employee edits it with a spicy Cause; the moderator rejects it.
  const newTitle = `${title} (revised)`
  await signIn(page, EMPLOYEE)
  await page.goto(`/kb/${number}/edit`)
  await page.getByLabel('Title').fill(newTitle)
  await page.getByLabel('Cause').fill('Only one coffee so far. spicy-hold')
  await page.getByRole('button', { name: 'Submit for Review' }).click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/revisions/\\d+$`))
  const editedRevision = new URL(page.url()).pathname.split('/').pop()!
  await signOut(page)
  await page.goto(`/kb/${number}`)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()

  await signIn(page, MODERATOR)
  const editCard = await findCard(page, number, newTitle)
  await editCard.getByRole('button', { name: 'Reject' }).click()
  await expect(editCard).toHaveCount(0)

  await signIn(page, EMPLOYEE)
  await page.goto(`/kb/${number}/edit`)
  const history = page.getByRole('region', { name: 'Revision history' })
  await expect(history.getByRole('listitem').filter({ hasText: `v${editedRevision}` })).toContainText('Not approved')
  await expect(history.getByRole('listitem').filter({ hasText: 'Live' })).toContainText('v1')

  // A moderator's own edit needs another moderator.
  await signIn(page, MODERATOR)
  await page.goto(`/kb/${number}/edit`)
  await page.getByLabel('Summary').fill('Human needs a second coffee, says a moderator.')
  await page.getByRole('button', { name: 'Submit for Review' }).click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/revisions/\\d+$`))
  const ownCard = await findCard(page, number, 'You wrote this. Another moderator needs to review it.')
  await expect(ownCard.getByRole('button', { name: 'Approve' })).toHaveCount(0)
})

test('AC-001-58: the editor, preview, revision, permission and moderation views pass axe in both themes', async ({ page }) => {
  test.setTimeout(120_000)

  // /kb/new with a field error showing.
  await signIn(page, EMPLOYEE)
  await page.goto('/kb/new')
  await page.getByRole('button', { name: 'Submit for Review' }).click()
  await expect(page.getByLabel('Title')).toBeFocused()
  for (const theme of THEMES) {
    await switchTheme(page, theme)
    await page.getByRole('button', { name: 'Submit for Review' }).click()
    await expect(page.getByLabel('Title')).toHaveAttribute('aria-invalid', 'true')
    await expectNoAxeViolations(page, theme)
  }

  // /kb/:number/edit with a draft, the Publishing panel and Revision history.
  const title = unique('Human forgets the standup link')
  const number = await createDraft(page, title)
  await axeBothThemes(page, async () => {
    await expect(page.getByRole('region', { name: 'Publishing' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Revision history' })).toBeVisible()
  })

  // The preview.
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(page.getByRole('button', { name: 'Back to Editing' })).toBeVisible()
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    // Preview is client state, so wait out the theme transition instead of reloading.
    await page.waitForTimeout(500)
    await expectNoAxeViolations(page, theme)
  }

  // /kb/:number/revisions/:rev.
  await page.goto(`/kb/${number}/edit`)
  await page.getByRole('button', { name: 'Submit for Review' }).click()
  await expect(page).toHaveURL(new RegExp(`/kb/${number}/revisions/\\d+$`))
  await axeBothThemes(page, async () => {
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  })

  // /moderation with a KB edit card.
  await signIn(page, MODERATOR)
  await findCard(page, number, title)
  await axeBothThemes(page, async () => {
    await expect(card(page, number).first()).toBeVisible()
  })

  // /kb/:number/edit as user: the permission state.
  await signIn(page, USER)
  await page.goto('/kb/KB0000001/edit')
  await axeBothThemes(page, async () => {
    await expect(page.getByText("You don't have access to this.")).toBeVisible()
  })
})

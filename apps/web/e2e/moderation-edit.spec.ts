import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { createFreshAccount, deleteAccount } from './keycloak-admin'

// SPEC-009 (CHG-061, AC-009-82): Moderation edits end to end, against `docker compose up` with Keycloak, with the
// axe runs in this file (Q451). The seeded accounts and their passwords come from deploy/keycloak/hhd-realm.json
// (local only). The author is a fresh account per project and run, and every item is found by its ticket number or
// its own text, so parallel specs can't interfere.
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }
const MODERATOR2 = { username: 'moderator2', password: 'moderator2-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const OWN_DECISION = 'You made this decision. Another moderator or an admin needs to review the appeal.'
const NOT_REDACTION = 'You can only remove text. Replace each part you remove with [removed].'
const BASE = 'Stares at the monitor after 3pm. spicy-hold'
const PHONE = '555-0100'

type Account = { username: string; password: string }

async function signIn(page: Page, who: Account) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(who.username)
  await page.locator('#password').fill(who.password)
  await page.locator('#kc-login').click()
  // The fresh author chooses its account type on its first sign-in (AC-003-31).
  await expect(page).toHaveURL(/\/(tickets|account-type\?returnTo=%2Ftickets)$/)
  if (new URL(page.url()).pathname === '/account-type') {
    await page.getByRole('radio', { name: /^User/ }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
  }
  await expect(page).toHaveURL(/\/tickets$/)
}

async function signOut(page: Page) {
  await page.context().clearCookies()
}

/** Files an Incident as the signed-in account and returns its number. */
async function fileIncident(page: Page, summary: string, description: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill(description)
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname.split('/').pop()!
}

/** Reloads `path` until `text` shows (the worker classifies within seconds). */
async function reloadUntil(page: Page, path: string, text: string | RegExp) {
  await expect(async () => {
    await page.goto(path)
    await expect(page.getByText(text).first()).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 60_000 })
}

/** Finds a held card on the Moderation page, walking the pages since other specs hold items too. */
async function heldCard(page: Page, filter: { number?: string; text?: string }): Promise<Locator> {
  const card = page
    .getByTestId('moderation-item')
    .filter(filter.number ? { has: page.getByRole('link', { name: filter.number }) } : { hasText: filter.text! })
  await expect(async () => {
    for (let p = 1; p <= 10; p++) {
      await page.goto(`/moderation?page=${p}`)
      await expect(page.getByText(/items? waiting$/)).toBeVisible()
      if ((await card.count()) > 0) return
      if ((await page.getByTestId('moderation-item').count()) < 20) break
    }
    throw new Error('held card not found yet')
  }).toPass({ timeout: 60_000 })
  return card
}

/** Finds an open appeal's card on the Appeals view. */
async function appealCard(page: Page, number: string): Promise<Locator> {
  const card = page.getByTestId('appeal-item').filter({ has: page.getByRole('link', { name: number }) })
  await expect(async () => {
    for (let p = 1; p <= 10; p++) {
      await page.goto(`/moderation?view=appeals&page=${p}`)
      await expect(page.getByText(/appeals? waiting$/)).toBeVisible()
      if ((await card.count()) > 0) return
      if ((await page.getByTestId('appeal-item').count()) < 20) break
    }
    throw new Error('appeal card not found yet')
  }).toPass({ timeout: 30_000 })
  return card
}

/** Runs axe in both themes without a reload, so open forms and errors stay on the page. */
async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark')
    // Buttons animate their colors, so wait out every running transition, as notifications.spec.ts does.
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const running = document.getAnimations()
          await Promise.allSettled(running.map((a) => a.finished))
          return running.length
        }),
      )
      .toBe(0)
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(violations).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
}

/** As the signed-in Moderator: opens the edit form on `card`, redacts `field` to `edited` and publishes. */
async function publishEdit(card: Locator, field: string, edited: string, reason: string) {
  await card.getByRole('button', { name: 'Edit', exact: true }).click()
  await card.getByLabel(field, { exact: true }).fill(edited)
  await card.getByLabel(reason).check()
  await card.getByRole('button', { name: 'Publish Edit' }).click()
  await expect(card).toHaveCount(0)
}

test.describe.configure({ mode: 'serial' })

let author: (Account & { id: string }) | undefined
let number = ''
let second = ''

test.beforeAll(async () => {
  author = await createFreshAccount()
})

// The fresh Keycloak account is removed however the tests end (issue #109), as notifications.spec.ts does.
test.afterAll(async () => {
  if (author) await deleteAccount(author.id)
})

test('AC-009-82 a moderator redacts and publishes a ticket', async ({ page }) => {
  test.setTimeout(180_000)
  await signIn(page, author!)
  number = await fileIncident(page, `Edit me ${Date.now()}`, `${BASE} Call me on ${PHONE}`)
  await reloadUntil(page, `/tickets/${number}`, 'Pending review')

  await signIn(page, MODERATOR)
  const card = await heldCard(page, { number })
  await card.getByRole('button', { name: 'Edit', exact: true }).click()
  const description = card.getByLabel('Description', { exact: true })
  await expect(card.getByLabel('Summary', { exact: true })).toBeFocused()
  // Removing the number without a marker isn't a redaction.
  await description.fill(`${BASE} Call me on `)
  await card.getByRole('button', { name: 'Publish Edit' }).click()
  await expect(card.getByText(NOT_REDACTION, { exact: true })).toBeVisible()
  await expect(description).toHaveAttribute('aria-invalid', 'true')
  await expect(description).toBeFocused()
  await description.fill(`${BASE} Call me on [removed]`)
  await card.getByLabel('To remove personal details').check()
  await card.getByRole('button', { name: 'Publish Edit' }).click()
  await expect(card).toHaveCount(0)
  await expect(page.getByText(`${number} edited and published.`)).toBeAttached()
})

test('AC-009-82 signed out sees the redacted text only', async ({ page }) => {
  await signOut(page)
  await page.goto(`/tickets/${number}`)
  await expect(page.getByText('Edited by a moderator')).toBeVisible()
  await expect(page.getByText(`${BASE} Call me on [removed]`)).toBeVisible()
  await expect(page.locator('body')).not.toContainText(PHONE)
  await expect(page.getByText('Show the original text')).toHaveCount(0)
  await expect(page.getByText(/A moderator removed/)).toHaveCount(0)
})

test('AC-009-82 the author sees the original and appeals', async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page, author!)
  await page.goto(`/tickets/${number}`)
  await expect(page.getByText('A moderator removed personal details before publishing this.')).toBeVisible()
  await page.getByText('Show your original text').click()
  await expect(page.getByText(`${BASE} Call me on ${PHONE}`)).toBeVisible()
  await page.getByRole('button', { name: 'Appeal This Edit' }).click()
  await page.getByLabel('Why should a moderator restore your original text?').fill('That is my work number, fine to share.')
  await page.getByRole('button', { name: 'Send Appeal' }).click()
  await expect(
    page.getByText("Appeal sent. A different moderator will review the edit. Your original text won't be deleted while the appeal is open."),
  ).toBeVisible()
})

test('AC-009-82 a second moderator restores the original', async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page, MODERATOR)
  const own = await appealCard(page, number)
  await expect(own.getByText(OWN_DECISION)).toBeVisible()
  await expect(own.getByRole('button')).toHaveCount(0)

  await signIn(page, MODERATOR2)
  const card = await appealCard(page, number)
  await expect(card.getByText(/^Edited by /)).toBeVisible()
  await expect(card.getByRole('heading', { name: 'Edited text' })).toBeVisible()
  await expect(card.getByText(`${BASE} Call me on [removed]`)).toBeVisible()
  await expect(card.getByRole('heading', { name: 'Original text' })).toBeVisible()
  await expect(card.getByText(`${BASE} Call me on ${PHONE}`)).toBeVisible()
  await card.getByRole('button', { name: 'Restore Original' }).click()
  await expect(card).toHaveCount(0)
  await expect(page.getByText(`${number} restored on appeal.`)).toBeAttached()

  await signOut(page)
  await page.goto(`/tickets/${number}`)
  await expect(page.getByText(`${BASE} Call me on ${PHONE}`)).toBeVisible()
  await expect(page.getByText('Edited by a moderator')).toHaveCount(0)
})

test('AC-009-82 an edited reply for other readers', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now()
  await signIn(page, author!)
  second = await fileIncident(page, `Reply host ${stamp}`, 'Stares at the monitor after 3pm. Coffee has no effect.')
  await reloadUntil(page, `/tickets/${second}`, 'Visible to its author and help desk staff.')
  const body = `Still yelling ${stamp}. spicy-hold`
  await page.getByRole('textbox', { name: 'Reply' }).fill(`${body} He is the worst human alive.`)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Reply sent.' })).toBeAttached()

  await signIn(page, MODERATOR)
  const card = await heldCard(page, { text: `Still yelling ${stamp}.` })
  await publishEdit(card, 'Reply', `${body} [removed]`, 'To remove content that breaks the Content Policy')
  await expect(page.getByText(`Reply on ${second} edited and published.`)).toBeAttached()

  await signIn(page, EMPLOYEE)
  await page.goto(`/tickets/${second}`)
  const entry = page.getByTestId('activity-entry').filter({ hasText: `Still yelling ${stamp}.` })
  await expect(entry.getByText('Edited by a moderator')).toBeVisible()
  await expect(entry.getByText(`${body} [removed]`)).toBeVisible()
  await expect(entry).not.toContainText('worst human')
  await expect(page.getByText('Show the original text')).toHaveCount(0)
})

test('AC-009-82 axe on the edit form, the note and the appeal card', async ({ page }) => {
  test.setTimeout(240_000)
  await signIn(page, author!)
  const third = await fileIncident(page, `Axe edit ${Date.now()}`, `${BASE} My desk is 4B.`)
  await reloadUntil(page, `/tickets/${third}`, 'Pending review')

  // The edit form, open with an error showing.
  await signIn(page, MODERATOR)
  const card = await heldCard(page, { number: third })
  await card.getByRole('button', { name: 'Edit', exact: true }).click()
  await card.getByRole('button', { name: 'Publish Edit' }).click()
  await expect(card.getByText('Remove something, or approve it as it is.')).toBeVisible()
  await axeBothThemes(page)
  await card.getByRole('button', { name: 'Cancel' }).click()
  await publishEdit(card, 'Description', `${BASE} My desk is [removed]`, 'To remove personal details')

  // Ticket Detail as the author, with the original shown.
  await signIn(page, author!)
  await page.goto(`/tickets/${third}`)
  await page.getByText('Show your original text').click()
  await expect(page.getByText(`${BASE} My desk is 4B.`)).toBeVisible()
  await axeBothThemes(page)
  await page.getByRole('button', { name: 'Appeal This Edit' }).click()
  await page.getByLabel('Why should a moderator restore your original text?').fill('It is only a desk.')
  await page.getByRole('button', { name: 'Send Appeal' }).click()
  await expect(page.getByText(/A different moderator will review the edit\./)).toBeVisible()

  // The Appeals card for an edit; keeping the edit closes the appeal.
  await signIn(page, MODERATOR2)
  const appeal = await appealCard(page, third)
  await expect(appeal.getByRole('button', { name: 'Restore Original' })).toBeVisible()
  await axeBothThemes(page)
  await appeal.getByRole('button', { name: 'Keep Edit' }).click()
  await expect(appeal).toHaveCount(0)
  await expect(page.getByText(`Edit on ${third} kept.`)).toBeAttached()
})

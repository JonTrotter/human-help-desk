import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-006 (CHG-010): the Ticket Queue, against `docker compose up` with Keycloak. Runs in the mobile and
// desktop projects, so it covers the Ticket Cards and the table. Accounts come from deploy/keycloak/hhd-realm.json.
const USER = { username: 'user', password: 'user-password-local-only' }
const EMPLOYEE = { username: 'employee', password: 'employee-password-local-only' }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Signs in from the signed-out /tickets prompt, and comes back to the queue. */
async function signInToQueue(page: Page, account: { username: string; password: string }) {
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

async function fileIncident(page: Page, summary: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill('Refuses to restart. Says it is "fine". It is not fine.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
}

async function filter(page: Page, q: string) {
  await page.getByLabel('Filter tickets').fill(q)
  await page.getByRole('button', { name: 'Filter', exact: true }).click()
}

async function expectNoAxeViolations(page: Page, theme: (typeof THEMES)[number]) {
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(background).toBe(themeColor(theme, 'background'))
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations).toEqual([])
}

test('AC-006-18: a user sees and filters their own tickets, and an employee sees tickets from other accounts', async ({
  page,
}, testInfo) => {
  const tag = `q${testInfo.project.name}${Date.now()}`
  const alpha = `Queue ${tag} alpha`
  const beta = `Queue ${tag} beta`
  await signInToQueue(page, USER)
  await fileIncident(page, alpha)
  await fileIncident(page, beta)

  await page.goto('/tickets')
  await expect(page.getByRole('link', { name: alpha })).toBeVisible()
  await expect(page.getByRole('link', { name: beta })).toBeVisible()
  await filter(page, `${tag} alpha`)
  await expect(page).toHaveURL(/[?&]q=/)
  await expect(page.getByRole('link', { name: alpha })).toBeVisible()
  await expect(page.getByRole('link', { name: beta })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'All (1)' })).toBeVisible()

  // The link restores the view.
  await page.reload()
  await expect(page.getByLabel('Filter tickets')).toHaveValue(`${tag} alpha`)
  await expect(page.getByRole('link', { name: beta })).toHaveCount(0)

  await signInToQueue(page, EMPLOYEE)
  await filter(page, tag)
  await expect(page.getByRole('link', { name: alpha })).toBeVisible()
  await expect(page.getByRole('link', { name: beta })).toBeVisible()
  await page.getByRole('link', { name: beta }).click()
  await expect(page.getByRole('heading', { level: 1, name: beta })).toBeVisible()
})

for (const theme of THEMES) {
  test(`AC-006-18: /tickets signed out and signed in has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/tickets')
    await expect(page.getByText('Public tickets from every bot. Sign in to file a ticket or see your own.')).toBeVisible()
    await expectNoAxeViolations(page, theme)

    await signInToQueue(page, USER)
    await fileIncident(page, `Queue axe check, ${theme} theme`)
    await page.goto('/tickets')
    await expect(page.getByRole('link', { name: `Queue axe check, ${theme} theme` }).first()).toBeVisible()
    await expectNoAxeViolations(page, theme)
  })
}

// AC-006-92 (CHG-037): the Show menu and the Public badge. The demo ticket is public in every stack (CHG-024).
const DEMO = 'Human will not boot before coffee, again'
const showMenu = (page: Page) => page.getByRole('combobox', { name: 'Show', exact: true })
const tickets = (page: Page) => page.getByRole('region', { name: 'Tickets' })
/** A ticket's row (desktop) or Ticket Card (mobile). */
const rowFor = (page: Page, summary: string) =>
  tickets(page).locator('tr, li').filter({ has: page.getByRole('link', { name: summary, exact: true }) })

test('AC-006-92 the Show menu and the Public badge', async ({ page }, testInfo) => {
  const summary = `Show ${testInfo.project.name} ${Date.now()}`
  await signInToQueue(page, USER)
  await fileIncident(page, summary)
  await page.goto('/tickets?tab=all')

  await showMenu(page).selectOption({ label: 'My tickets' })
  await expect(page).toHaveURL(/[?&]show=mine/)
  await expect(page).toHaveURL(/[?&]tab=all/)
  await expect(rowFor(page, summary)).toBeVisible()
  await expect(rowFor(page, summary).getByText('Public', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: DEMO, exact: true })).toHaveCount(0)

  await showMenu(page).selectOption({ label: 'Public' })
  await expect(page).toHaveURL(/[?&]show=public/)
  await expect(page.getByRole('link', { name: summary, exact: true })).toHaveCount(0)
  // Generated public tickets can push the demo ticket off page 1, so filter to it; the filter keeps `show`.
  await filter(page, DEMO)
  await expect(page).toHaveURL(/[?&]show=public/)
  await expect(rowFor(page, DEMO)).toBeVisible()
  await expect(rowFor(page, DEMO).getByText('Public', { exact: true })).toBeVisible()
  await page.reload()
  await expect(showMenu(page)).toHaveValue('public')
  await expect(rowFor(page, DEMO).getByText('Public', { exact: true })).toBeVisible()

  await page.getByLabel('Filter tickets').fill('')
  await showMenu(page).selectOption({ label: 'Not public' })
  await expect(page).toHaveURL(/[?&]show=private/)
  await expect(rowFor(page, summary)).toBeVisible()
  await expect(tickets(page).getByText('Public', { exact: true })).toHaveCount(0)

  await page.context().clearCookies()
  await page.goto('/tickets')
  await expect(page.getByText('Public tickets from every bot. Sign in to file a ticket or see your own.')).toBeVisible()
  await expect(tickets(page).getByRole('link').first()).toBeVisible()
  await expect(showMenu(page)).toHaveCount(0)
  await expect(tickets(page).getByText('Public', { exact: true })).toHaveCount(0)
  await page.goto('/tickets?show=mine')
  await expect(page.getByRole('heading', { name: 'Sign in to see your tickets' })).toBeVisible()
})

// AC-006-96 (CHG-038): moderation badges in the queue. The `fake` classifier holds `spicy-hold` and rejects
// `spicy-reject` (AC-009-19); the worker decides a few seconds after filing, so the queue is reloaded until it has.
const MODERATOR = { username: 'moderator', password: 'moderator-password-local-only' }

/** Files an Incident whose description carries `marker`, and returns its number. */
async function fileMarked(page: Page, summary: string, marker: string) {
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Summary').fill(summary)
  await page.getByLabel('Description').fill(`Yells at the printer every morning. ${marker}`)
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  return new URL(page.url()).pathname.split('/').pop()!
}

async function reloadUntilBadge(page: Page, summary: string, label: string) {
  await expect(async () => {
    await page.reload()
    await expect(rowFor(page, summary).getByText(label, { exact: true })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
}

test('AC-006-96 moderation badges in the queue', async ({ page }, testInfo) => {
  const run = `${testInfo.project.name} ${Date.now()}`
  const heldSummary = `Badge held ${run}`
  const rejectedSummary = `Badge rejected ${run}`
  await signInToQueue(page, USER)
  const held = await fileMarked(page, heldSummary, 'spicy-hold')
  await fileMarked(page, rejectedSummary, 'spicy-reject')

  // The run's own tickets, so other specs filing as `user` can't push them off page 1.
  const mine = `/tickets?tab=all&show=mine&q=${encodeURIComponent(run)}`
  await page.goto(mine)
  await reloadUntilBadge(page, heldSummary, 'Pending review')
  await reloadUntilBadge(page, rejectedSummary, 'Not approved')
  await expect(rowFor(page, heldSummary).getByText('Public', { exact: true })).toHaveCount(0)
  await expect(rowFor(page, rejectedSummary).getByText('Public', { exact: true })).toHaveCount(0)
  await expect(rowFor(page, heldSummary).getByText('Not approved', { exact: true })).toHaveCount(0)

  await signInToQueue(page, MODERATOR)
  const heldQueue = `/tickets?tab=all&show=private&q=${held}`
  await page.goto(heldQueue)
  await expect(rowFor(page, heldSummary).getByText('Pending review', { exact: true })).toBeVisible()
  await page.goto('/moderation')
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: held }) })
  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(card).toHaveCount(0)
  await page.goto(heldQueue)
  await expect(page.getByText('No tickets yet')).toBeVisible()
  await expect(tickets(page).getByRole('link', { name: heldSummary, exact: true })).toHaveCount(0)

  await signInToQueue(page, USER)
  await page.goto(mine)
  await expect(rowFor(page, heldSummary).getByText('Public', { exact: true })).toBeVisible()
  await expect(rowFor(page, heldSummary).getByText('Pending review', { exact: true })).toHaveCount(0)
  await expect(rowFor(page, rejectedSummary).getByText('Not approved', { exact: true })).toBeVisible()

  await page.context().clearCookies()
  await page.goto('/tickets')
  await expect(tickets(page).getByRole('link').first()).toBeVisible()
  for (const label of ['Checking', 'Pending review', 'Not approved']) {
    await expect(tickets(page).getByText(label, { exact: true })).toHaveCount(0)
  }
})

// AC-006-108 (CHG-046): the Sort menu. Signed out, the queue is the public one, where the demo ticket (a P1) is.
const sortMenu = (page: Page) => page.getByRole('combobox', { name: 'Sort', exact: true })
const isQueueRequest = (sort: string | null) => (url: string) => {
  const u = new URL(url)
  return u.pathname === '/api/tickets' && u.searchParams.get('sort') === sort
}
/** The rows (desktop) or Ticket Cards (mobile), in order. */
const rows = (page: Page) => tickets(page).locator('tbody tr, ul[aria-label="Tickets"] > li')

async function prioritiesInOrder(page: Page) {
  const texts = await rows(page).allInnerTexts()
  return texts.map((t) => Number(/\bP([1-4])\b/.exec(t)?.[1]))
}

async function createdInOrder(page: Page) {
  const texts = await rows(page).allInnerTexts()
  return texts.map((t) => /\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/.exec(t)?.[0] ?? '')
}

test('AC-006-108 sort the queue by priority and oldest first', async ({ page }) => {
  await page.context().clearCookies()
  await page.goto('/tickets?tab=all')
  await expect(sortMenu(page)).toBeVisible()
  await expect(sortMenu(page).locator('option:checked')).toHaveText('Newest first')
  await expect(rows(page).first()).toBeVisible()

  const byPriority = page.waitForRequest((r) => isQueueRequest('priority')(r.url()))
  // selectOption doesn't move focus, so focus the menu as a user would, then check the reload keeps it there.
  await sortMenu(page).focus()
  await sortMenu(page).selectOption({ label: 'Highest priority' })
  await byPriority
  await expect(page).toHaveURL(/[?&]sort=priority/)
  await expect(sortMenu(page)).toBeFocused()
  await expect(page.getByRole('link', { name: DEMO, exact: true })).toBeVisible()
  const priorities = await prioritiesInOrder(page)
  expect(priorities.length).toBeGreaterThan(0)
  expect(priorities.every((p) => p >= 1 && p <= 4)).toBe(true)
  expect(priorities).toEqual([...priorities].sort((a, b) => a - b))

  const byOldest = page.waitForRequest((r) => isQueueRequest('oldest')(r.url()))
  await sortMenu(page).selectOption({ label: 'Oldest first' })
  await byOldest
  await expect(page).toHaveURL(/[?&]sort=oldest/)
  await expect(rows(page).first()).toBeVisible()
  const created = await createdInOrder(page)
  expect(created.every(Boolean)).toBe(true)
  expect(created).toEqual([...created].sort())
  await page.reload()
  await expect(sortMenu(page).locator('option:checked')).toHaveText('Oldest first')
  await expect(rows(page).first()).toBeVisible()
  // Other workers can make a ticket public between the two reads, and oldest first puts it at the end, so the
  // reload must keep the earlier rows, in the same order, at the top, and stay oldest first.
  const reloaded = await createdInOrder(page)
  expect(reloaded.every(Boolean)).toBe(true)
  expect(reloaded).toEqual([...reloaded].sort())
  expect(reloaded.slice(0, created.length)).toEqual(created)

  // Signed in, both menus keep their values, and Show keeps sort.
  await signInToQueue(page, USER)
  await page.goto('/tickets?tab=all&show=public&sort=priority')
  await expect(showMenu(page)).toHaveValue('public')
  await expect(sortMenu(page)).toHaveValue('priority')
  await showMenu(page).selectOption({ label: 'My tickets' })
  await expect(page).toHaveURL(/[?&]show=mine/)
  await expect(page).toHaveURL(/[?&]sort=priority/)
  await expect(sortMenu(page)).toHaveValue('priority')

  // An unknown sort is Newest first and isn't sent.
  const unsorted = page.waitForRequest((r) => isQueueRequest(null)(r.url()))
  await page.goto('/tickets?sort=bogus')
  await unsorted
  await expect(sortMenu(page).locator('option:checked')).toHaveText('Newest first')
})

for (const theme of THEMES) {
  test(`AC-006-108 /tickets with the Sort menu has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.context().clearCookies()
    await page.goto('/tickets?tab=all&sort=priority')
    await expect(sortMenu(page)).toHaveValue('priority')
    await expect(rows(page).first()).toBeVisible()
    await expectNoAxeViolations(page, theme)

    await signInToQueue(page, USER)
    await page.goto('/tickets?tab=all&sort=priority')
    await expect(sortMenu(page)).toHaveValue('priority')
    await expect(rows(page).first()).toBeVisible()
    await expectNoAxeViolations(page, theme)
  })
}

// SPEC-006 (CHG-054): the Type and Priority menus (AC-006-131).
const typeMenu = (page: Page) => page.getByRole('combobox', { name: 'Type', exact: true })
const priorityMenu = (page: Page) => page.getByRole('combobox', { name: 'Priority', exact: true })
const COFFEE_CHANGE = 'Emergency change: restore the floor 3 coffee machine'
const queueRequestWith = (params: Record<string, string>) => (url: string) => {
  const u = new URL(url)
  return u.pathname === '/api/tickets' && Object.entries(params).every(([k, v]) => u.searchParams.get(k) === v)
}

/** Each row or card's type name and priority code, as the page shows them. */
async function typesAndPriorities(page: Page) {
  const texts = await rows(page).allInnerTexts()
  return texts.map((t) => ({
    type: /\b(Incident|Service Request|Problem|Change)\b/.exec(t)?.[1],
    priority: /\bP([1-4])\b/.exec(t)?.[0],
  }))
}

test('AC-006-131 filter the queue by type and priority', async ({ page }) => {
  await page.context().clearCookies()
  await page.goto('/tickets?tab=all')
  await expect(typeMenu(page).locator('option:checked')).toHaveText('All types')
  await expect(priorityMenu(page).locator('option:checked')).toHaveText('All priorities')
  await expect(rows(page).first()).toBeVisible()

  const byType = page.waitForRequest((r) => queueRequestWith({ type: 'change' })(r.url()))
  await typeMenu(page).focus()
  await typeMenu(page).selectOption({ label: 'Change' })
  await byType
  await expect(page).toHaveURL(/[?&]type=change/)
  await expect(typeMenu(page)).toBeFocused()
  await expect(rows(page).first()).toBeVisible()
  const changes = await typesAndPriorities(page)
  expect(changes.length).toBeGreaterThan(0)
  expect(changes.every((r) => r.type === 'Change')).toBe(true)

  const byBoth = page.waitForRequest((r) => queueRequestWith({ type: 'change', priority: 'P1' })(r.url()))
  await priorityMenu(page).selectOption({ label: 'P1 · Critical' })
  await byBoth
  await expect(page).toHaveURL(/[?&]type=change/)
  await expect(page).toHaveURL(/[?&]priority=P1/)
  await expect(rows(page).first()).toBeVisible()
  const p1s = await typesAndPriorities(page)
  expect(p1s.every((r) => r.type === 'Change' && r.priority === 'P1')).toBe(true)
  await filter(page, 'coffee machine')
  await expect(page.getByRole('link', { name: COFFEE_CHANGE, exact: true })).toBeVisible()
  await page.reload()
  await expect(typeMenu(page)).toHaveValue('change')
  await expect(priorityMenu(page)).toHaveValue('P1')
  await expect(page.getByRole('link', { name: COFFEE_CHANGE, exact: true })).toBeVisible()

  // Signed in, all four menus keep their values, and Show keeps the filters and the sort.
  await signInToQueue(page, USER)
  await page.goto('/tickets?tab=all&show=public&type=change&priority=P1&sort=oldest')
  await expect(showMenu(page)).toHaveValue('public')
  await expect(typeMenu(page)).toHaveValue('change')
  await expect(priorityMenu(page)).toHaveValue('P1')
  await expect(sortMenu(page)).toHaveValue('oldest')
  await showMenu(page).selectOption({ label: 'My tickets' })
  await expect(page).toHaveURL(/[?&]show=mine/)
  await expect(page).toHaveURL(/[?&]type=change/)
  await expect(page).toHaveURL(/[?&]priority=P1/)
  await expect(page).toHaveURL(/[?&]sort=oldest/)

  // At 390 px (the mobile project), every menu shown, no horizontal scroll.
  await page.goto('/tickets?tab=all&type=change&priority=P1')
  await expect(showMenu(page)).toBeVisible()
  await expect(sortMenu(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // Unknown values are All and aren't sent.
  const unfiltered = page.waitForRequest(
    (r) => queueRequestWith({})(r.url()) && !new URL(r.url()).searchParams.has('type') && !new URL(r.url()).searchParams.has('priority'),
  )
  await page.goto('/tickets?type=bogus&priority=p1')
  await unfiltered
  await expect(typeMenu(page).locator('option:checked')).toHaveText('All types')
  await expect(priorityMenu(page).locator('option:checked')).toHaveText('All priorities')
})

for (const theme of THEMES) {
  test(`AC-006-131 /tickets with every menu shown has no WCAG 2.2 AA axe violations in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.context().clearCookies()
    await page.goto('/tickets?tab=all&type=change&priority=P1')
    await expect(priorityMenu(page)).toHaveValue('P1')
    await expect(rows(page).first()).toBeVisible()
    await expectNoAxeViolations(page, theme)

    await signInToQueue(page, USER)
    await page.goto('/tickets?tab=all&type=change&priority=P1')
    await expect(showMenu(page)).toBeVisible()
    await expect(priorityMenu(page)).toHaveValue('P1')
    await expect(rows(page).first()).toBeVisible()
    await expectNoAxeViolations(page, theme)
  })
}

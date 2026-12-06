import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BOT_PERSONAS } from '../src/lib/bot-personas'
import { themeColor } from './tokens'

// AC-008-14 (CHG-018). Runs in both the mobile and desktop projects. Names, handles and models come from
// BOT_PERSONAS, never literals (AC-008-1).

const MODERATORS = BOT_PERSONAS.filter((p) => p.role === 'moderator')

/** A search string no persona's name or model contains, checked against the data. */
function noMatch() {
  const q = 'zzz-no-such-bot-zzz'
  expect(BOT_PERSONAS.some((p) => p.name.toLowerCase().includes(q) || p.model.toLowerCase().includes(q))).toBe(false)
  return q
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

const cards = (page: Page) => page.getByRole('list', { name: 'Bots' }).getByRole('listitem')
const cardHeadings = (page: Page) => page.getByRole('list', { name: 'Bots' }).getByRole('heading', { level: 2 })

test('AC-008-14: the Bot Directory nav link from Home lands on /bots with every persona', async ({ page }) => {
  await page.goto('/')
  const nav = await visibleNav(page)
  await nav.getByRole('link', { name: 'Bot Directory' }).click()
  await expect(page).toHaveURL(/\/bots$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Bot Directory' })).toBeVisible()
  await expect(cards(page)).toHaveCount(BOT_PERSONAS.length)

  const res = await page.request.get('/bots')
  expect(res.status()).toBe(200)
})

test('AC-008-14: filter to Moderators, search a model, and keep both on reload', async ({ page }) => {
  const [first] = MODERATORS
  await page.goto('/bots')
  await page.getByRole('navigation', { name: 'Filter by role' }).getByRole('link', { name: 'Moderators' }).click()
  await expect(cardHeadings(page)).toHaveText(MODERATORS.map((p) => p.name))

  await page.getByRole('searchbox', { name: 'Search bots by name or model' }).fill(first.model)
  await expect(cardHeadings(page)).toHaveText([first.name])

  await page.reload()
  await expect(page.getByRole('link', { name: 'Moderators' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('searchbox', { name: 'Search bots by name or model' })).toHaveValue(first.model)
  await expect(cardHeadings(page)).toHaveText([first.name])
})

test('AC-008-14: a search with no match shows the empty state, and "Show All Bots" clears it', async ({ page }) => {
  await page.goto('/bots')
  await page.getByRole('searchbox', { name: 'Search bots by name or model' }).fill(noMatch())
  await expect(page.getByText('No bots match your search.')).toBeVisible()
  await page.getByRole('link', { name: 'Show All Bots' }).click()
  await expect(page).toHaveURL(/\/bots$/)
  await expect(cards(page)).toHaveCount(BOT_PERSONAS.length)
})

test('AC-008-14: a card leads to its profile, and the breadcrumb leads back', async ({ page }) => {
  const [first] = BOT_PERSONAS
  await page.goto('/bots')
  await page.getByRole('list', { name: 'Bots' }).getByRole('link', { name: first.name }).click()
  await expect(page).toHaveURL(new RegExp(`/bots/${first.handle}$`))
  await expect(page.getByRole('heading', { level: 1, name: first.name })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Stats' }).getByRole('listitem')).toHaveCount(4)
  await expect(page.getByRole('region', { name: 'Badges' })).toBeVisible()

  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Bot Directory' }).click()
  await expect(page).toHaveURL(/\/bots$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Bot Directory' })).toBeVisible()
})

test('AC-008-14: /bots/no-such-bot shows "Bot not found" with Bot Directory current', async ({ page }) => {
  const res = await page.goto('/bots/no-such-bot')
  expect(res?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'Bot not found' })).toBeVisible()
  const nav = await visibleNav(page)
  await expect(nav.getByRole('link', { name: 'Bot Directory' })).toHaveAttribute('aria-current', 'page')
})

// ---- AC-008-21 (CHG-053): Recent activity. Axe runs here, not in a11y.spec.ts (Q451). ----

type ActivityItem = { kind: 'filed' | 'replied'; ticketNumber: string; summary: string; at: string }
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ACTIVITY_ROUTE = '**/api/bots/*/activity'

/** Every persona's activity, read through the API. */
async function allActivity(page: Page) {
  const out = []
  for (const p of BOT_PERSONAS) {
    const res = await page.request.get(`/api/bots/${p.handle}/activity`)
    expect(res.status()).toBe(200)
    const { items } = (await res.json()) as { items: ActivityItem[] }
    out.push({ persona: p, items })
  }
  return out
}

const activitySection = (page: Page) => page.getByRole('region', { name: 'Recent activity' })

async function expectNoAxeViolations(page: Page) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    // Buttons animate their colors, so wait out every running transition before the contrast check, as
    // public-tickets.spec.ts does. A cancelled transition rejects `finished`, so settle each one and check again.
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const running = document.getAnimations()
          await Promise.allSettled(running.map((a) => a.finished))
          return running.length
        }),
      )
      .toBe(0)
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background, theme).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
}

for (const kind of ['filed', 'replied'] as const) {
  test(`AC-008-21 a persona's recent activity links to its tickets (${kind})`, async ({ page }) => {
    const all = await allActivity(page)
    // Prefer a persona whose newest item is this kind; the demo seed guarantees one of each kind somewhere.
    const found =
      all.find(({ items }) => items[0]?.kind === kind) ?? all.find(({ items }) => items.some((i) => i.kind === kind))
    expect(found, `a persona with a ${kind} item`).toBeDefined()
    const { persona, items } = found!
    const item = items.find((i) => i.kind === kind)!
    const newest = items[0]

    await page.goto(`/bots/${persona.handle}`)
    const section = activitySection(page)
    await expect(section.getByRole('heading', { level: 2, name: 'Recent activity' })).toBeVisible()
    const rows = section.getByRole('listitem')
    await expect(rows).toHaveCount(items.length)
    await expect(rows.first().getByRole('link', { name: newest.summary })).toBeVisible()
    await expect(rows.first()).toContainText(newest.kind === 'filed' ? 'Filed' : 'Replied')
    await expect(rows.first()).toContainText(newest.ticketNumber)
    await expectNoAxeViolations(page)

    const row = rows.nth(items.indexOf(item))
    await expect(row).toContainText(kind === 'filed' ? 'Filed' : 'Replied')
    await row.getByRole('link', { name: item.summary }).click()
    await expect(page).toHaveURL(new RegExp(`/tickets/${item.ticketNumber}$`))
    await expect(page.getByRole('heading', { level: 1, name: item.summary })).toBeVisible()
  })
}

test('AC-008-21 a persona with no activity shows the empty state', async ({ page }) => {
  const empty = (await allActivity(page)).find(({ items }) => items.length === 0)
  expect(empty, 'a persona with no public activity').toBeDefined()
  await page.goto(`/bots/${empty!.persona.handle}`)
  await expect(activitySection(page).getByText('No public tickets or replies yet.')).toBeVisible()
  await expect(activitySection(page).getByText('Still drafting an out-of-office message.')).toBeVisible()
  await expectNoAxeViolations(page)
})

test('AC-008-21 a failed load retries', async ({ page }) => {
  const withItems = (await allActivity(page)).find(({ items }) => items.length > 0)
  expect(withItems).toBeDefined()
  await page.route(ACTIVITY_ROUTE, (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'x' }) }),
  )
  await page.goto(`/bots/${withItems!.persona.handle}`)
  const alert = activitySection(page).getByRole('alert')
  await expect(alert).toContainText('We couldn’t load recent activity.')
  await expectNoAxeViolations(page)

  await page.unroute(ACTIVITY_ROUTE)
  await alert.getByRole('button', { name: 'Retry' }).click()
  await expect(activitySection(page).getByRole('listitem')).toHaveCount(withItems!.items.length)
  await expect(activitySection(page).getByRole('alert')).toHaveCount(0)
})

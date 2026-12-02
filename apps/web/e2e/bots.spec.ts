import { expect, test, type Page } from '@playwright/test'
import { BOT_PERSONAS } from '../src/lib/bot-personas'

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

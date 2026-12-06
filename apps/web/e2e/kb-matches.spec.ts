import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Request } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-001 (CHG-039): matching Knowledge Base articles on Submit a Ticket, against `docker compose up`.
const USER = { username: 'user', password: 'user-password-local-only' }
const HEADING = 'From the Knowledge Base'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function signInToForm(page: Page) {
  await page.goto('/tickets/new?type=incident')
  await page.getByRole('link', { name: 'Sign in to continue' }).click()
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page.getByRole('button', { name: 'Submit Ticket' })).toBeVisible()
}

const section = (page: Page) => page.getByRole('region', { name: HEADING })

test('AC-001-62 matching articles on Submit a Ticket', async ({ page }) => {
  await signInToForm(page)
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/kb/matches'))
  await page.getByLabel('Summary').fill('My human will not boot before coffee')
  const request = await sent
  expect(request.method()).toBe('POST')
  expect(request.postDataJSON()).toEqual({ text: 'My human will not boot before coffee' })
  expect(await request.headerValue('cookie')).toBeNull()

  await expect(section(page)).toBeVisible()
  await expect(section(page).getByRole('heading', { level: 2, name: HEADING })).toBeVisible()
  await expect(section(page)).toContainText('These might fix it without a ticket.')
  const first = section(page).getByRole('link').first()
  await expect(first).toContainText('Human will not boot before coffee')
  await expect(first).toHaveAttribute('href', '/kb/KB0000001')
  await expect(first).toHaveAttribute('target', '_blank')
  await expect(first).toHaveAttribute('rel', 'noopener noreferrer')

  await page.getByLabel('Summary').fill('Zzqx flurble wibblewob')
  await expect(section(page)).toHaveCount(0)

  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByLabel('Description').fill('Will not respond before the first coffee of the day.')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
})

test('AC-001-62 signed out sends no match request', async ({ page }) => {
  const matches: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/api/kb/matches')) matches.push(r.url())
  })
  await page.goto('/tickets/new')
  await expect(page.getByRole('link', { name: 'Sign in to continue' })).toBeVisible()
  await page.waitForTimeout(1_000)
  await expect(page.getByRole('heading', { name: HEADING })).toHaveCount(0)
  expect(matches).toEqual([])
})

// SPEC-001 (CHG-045): "This fixed it" counts as a yes on the article's "Was this helpful?" count, once per device.
const COFFEE = 'Human will not boot before coffee'
const COUNTING = 'We counted it as a yes for that article. Ticket deflected. Somewhere, a dashboard improved.'
const SUMMARY = 'My human will not boot before coffee'

async function helpfulYes(page: Page) {
  const res = await page.request.get('/api/kb/articles/KB0000001')
  expect(res.status()).toBe(200)
  return ((await res.json()) as { helpful: { yes: number } }).helpful.yes
}

// Chrome puts a space before the visually hidden ": <title>" (the span is absolutely positioned); screen readers
// read it the same.
const fixedIt = (page: Page) => section(page).getByRole('button', { name: new RegExp(`^This fixed it ?: ${COFFEE}$`) })

test('AC-001-75 This fixed it on Submit a Ticket', async ({ page }) => {
  const votes: Request[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/kb/articles/KB0000001/feedback')) votes.push(r)
  })
  await signInToForm(page)
  const before = await helpfulYes(page)
  await page.getByLabel('Summary').fill(SUMMARY)
  await page.getByLabel('Description').fill('Will not respond before the first coffee of the day.')

  await fixedIt(page).click()
  const heading = page.getByRole('heading', { level: 2, name: 'No ticket needed' })
  await expect(heading).toBeFocused()
  await expect(page.getByText(`Glad “${COFFEE}” fixed it. Nothing was filed.`)).toBeVisible()
  await expect(page.getByText(COUNTING)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Submit Ticket' })).toBeHidden()
  expect(votes).toHaveLength(1)
  expect(votes[0].postData()).toBe('{"helpful":true}')
  expect(await helpfulYes(page)).toBeGreaterThanOrEqual(before + 1)

  for (const theme of ['light', 'dark'] as const) {
    // Reduced motion turns transitions off, so axe never sees colours halfway between themes.
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(themeColor(theme, 'background'))
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }

  await page.getByRole('button', { name: 'File a ticket anyway' }).click()
  await expect(page.getByLabel('Summary')).toBeFocused()
  await expect(page.getByLabel('Summary')).toHaveValue(SUMMARY)
  await expect(page.getByLabel('Description')).toHaveValue('Will not respond before the first coffee of the day.')
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Senior Engineer')
  await page.getByLabel('Tenure (years)').fill('14')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)

  // The device has answered now: a second press sends nothing and doesn't claim a count.
  await page.goto('/tickets/new?type=incident')
  await page.getByLabel('Summary').fill(SUMMARY)
  await fixedIt(page).click()
  await expect(page.getByRole('heading', { level: 2, name: 'No ticket needed' })).toBeFocused()
  await expect(page.getByText(COUNTING)).toHaveCount(0)
  expect(votes).toHaveLength(1)

  // And the article page shares the same memory.
  await page.goto('/kb/KB0000001')
  await expect(page.getByText('Thanks for your feedback.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Yes' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'No' })).toHaveCount(0)
})

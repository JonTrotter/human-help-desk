import { expect, test, type Page } from '@playwright/test'

// SPEC-001 (CHG-039): matching Knowledge Base articles on Submit a Ticket, against `docker compose up`.
const USER = { username: 'user', password: 'user-password-local-only' }
const HEADING = 'From the Knowledge Base'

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

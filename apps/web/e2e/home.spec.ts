import { expect, test } from '@playwright/test'

test('AC-004-8: the hero search goes through to Knowledge Base results', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('searchbox', { name: 'Search the Knowledge Base' }).fill('coffee')
  await page.getByRole('button', { name: 'Search', exact: true }).click()

  await expect(page).toHaveURL(/\/kb\?q=coffee$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('coffee')
  await expect(page.getByRole('heading', { level: 2, name: /for “coffee”/ })).toBeVisible()
  await expect(page.getByText('KB0000001')).toBeVisible()
})

test('AC-004-8 AC-006-7: an Action Card goes through to Submit a Ticket, which asks a signed-out visitor to sign in', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /^Service Request/ }).click()

  await expect(page).toHaveURL(/\/tickets\/new\?type=request$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Submit a Ticket' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in to continue' })).toHaveAttribute(
    'href',
    `/api/auth/login?returnTo=${encodeURIComponent('/tickets/new?type=request')}`,
  )
})

test('AC-004-8: a trending article goes through to its page', async ({ page }) => {
  await page.goto('/')
  const trending = page.getByRole('region', { name: 'Trending articles' })
  await expect(trending.getByRole('listitem')).toHaveCount(5)
  const first = trending.getByRole('listitem').first().getByRole('link')
  const title = (await first.textContent()) ?? ''
  expect(title).not.toBe('')
  await first.click()

  await expect(page).toHaveURL(/\/kb\/KB\d{7}$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
})

test('AC-001-9: /kb?q= is shareable: a direct load shows the results for q', async ({ page }) => {
  const response = await page.goto('/kb?q=coffee')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('coffee')
  await expect(page.getByRole('heading', { level: 2, name: /for “coffee”/ })).toBeVisible()
})

// CHG-013: Human status on Home, against the running stack. The configured services (config/status-services.json).
const SERVICES = ['Core Consciousness', 'Knowledge Retrieval', 'Article Recall', 'Visual Cortex']

test('AC-004-19: signed out, Home shows Human status with every configured service and links to /status', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Human status' })
  // The checker probes on start, but a fresh stack can still answer "No checks have run yet." for up to the
  // API's 30 s cache window, so reload until the rows show.
  await expect(async () => {
    await page.goto('/')
    await expect(section.getByTestId('home-status-row')).toHaveCount(SERVICES.length, { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  await expect(section.getByTestId('home-status-name')).toHaveText(SERVICES)
  await section.getByRole('link', { name: 'Go to System Status' }).click()
  await expect(page).toHaveURL(/\/status$/)
  await expect(page.getByRole('heading', { level: 1, name: 'System Status' })).toBeVisible()
})

test('AC-004-19: signed in as user, Home shows Human status before Trending articles', async ({ page }) => {
  // Signed out, /tickets is the public queue (AC-006-43), so sign in through the login route back to it.
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill('user')
  await page.locator('#password').fill('user-password-local-only')
  await page.locator('#kc-login').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeVisible()

  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Human status' })).toBeVisible()
  const headings = await page.getByRole('heading', { level: 2 }).allTextContents()
  // Until CHG-012 merges, Human status sits directly before Trending articles; after it, it follows My open tickets.
  const at = headings.indexOf('Human status')
  expect(at).toBeGreaterThan(-1)
  expect(headings[at + 1]).toBe('Trending articles')
  if (headings.includes('My open tickets')) expect(headings[at - 1]).toBe('My open tickets')
})

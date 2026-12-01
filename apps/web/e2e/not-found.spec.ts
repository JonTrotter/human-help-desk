import { expect, test, type Page } from '@playwright/test'

// AC-002-11 (CHG-016). Runs in both the mobile and desktop projects.

const UNKNOWN = ['/bots', '/built-by-bots', '/no-such-page/at-all']

/** The nav that's on screen: the sidebar on desktop, the opened drawer on mobile. */
async function visibleNav(page: Page) {
  const menuButton = page.getByRole('button', { name: 'Open menu' })
  if (await menuButton.isVisible()) {
    await menuButton.click()
    return page.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Main' })
  }
  return page.getByRole('complementary').getByRole('navigation', { name: 'Main' })
}

for (const path of UNKNOWN) {
  test(`AC-002-11: ${path} loads with 200 and shows the Not Found page with no nav item current`, async ({ page }) => {
    const res = await page.goto(path)
    expect(res?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    await expect(page.locator('[aria-current]')).toHaveCount(0)
  })
}

test('AC-002-11: "Back to Home" from the Not Found page lands on Home', async ({ page }) => {
  await page.goto('/no-such-page/at-all')
  await page.getByRole('link', { name: 'Back to Home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Trending articles' })).toBeVisible()
})

test('AC-002-11: the nav has no Bot Directory or Built by Bots link', async ({ page }) => {
  await page.goto('/')
  const nav = await visibleNav(page)
  await expect(nav.getByRole('link', { name: 'Home' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Bot Directory' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Built by Bots' })).toHaveCount(0)
})

test('AC-002-11: GET /api/no-such-route is a JSON 404 with an error string', async ({ request }) => {
  const res = await request.get('/api/no-such-route')
  expect(res.status()).toBe(404)
  expect(res.headers()['content-type']).toContain('application/json')
  const body = await res.json()
  expect(typeof body.error).toBe('string')
})

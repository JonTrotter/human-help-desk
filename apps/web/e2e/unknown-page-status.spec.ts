import { expect, test, type Page } from '@playwright/test'

// AC-002-46 (CHG-064). Runs in both the mobile and desktop projects. The server answers 404 for a page path that
// matches no route in config/spa-routes.json, with the same index.html, so the SPA still shows "Page not found".

const PAGES: [string, string | RegExp][] = [
  ['/', 'How can we help your human today?'],
  ['/kb', /.+/],
  ['/kb/KB0000001', /.+/],
  ['/status', 'System Status'],
  ['/tickets', 'Ticket Queue'],
  ['/bots', /.+/],
  ['/bots/no-such-bot', 'Bot not found'],
  ['/kb/not-a-number', 'Article not found'],
  ['/legal/privacy', /.+/],
  ['/sign-in', 'Sign in to Human Help Desk'],
  ['/KB', /.+/],
  ['/kb/', /.+/],
]

const UNKNOWN = ['/no-such-page/at-all', '/kb/KB0000001/history', '/ticket', '/kb//edit']

const notFound = (page: Page) => page.getByRole('heading', { level: 1, name: 'Page not found' })

test('AC-002-46 pages and their own not-found cards answer 200', async ({ page }) => {
  for (const [path, heading] of PAGES) {
    const res = await page.goto(path)
    expect(res?.status(), path).toBe(200)
    await expect(page.getByRole('heading', { level: 1, name: heading }).first(), path).toBeVisible()
    await expect(notFound(page), path).toHaveCount(0)
  }
})

test('AC-002-46 unknown paths answer 404 and show Page not found', async ({ page }) => {
  for (const path of UNKNOWN) {
    const res = await page.goto(path)
    expect(res?.status(), path).toBe(404)
    await expect(notFound(page), path).toBeVisible()
  }
})

test('AC-002-46 the 404 is no-store and has the same body as Home', async ({ request }) => {
  const missing = await request.get('/no-such-page')
  expect(missing.status()).toBe(404)
  expect(missing.headers()['cache-control']).toBe('no-store')
  expect(missing.headers()['content-type']).toContain('text/html')
  expect(missing.headers()['etag']).toBeUndefined()
  const home = await request.get('/')
  expect(home.status()).toBe(200)
  expect(await missing.text()).toBe(await home.text())
})

test('AC-002-46 HEAD, a missing asset and an unknown API path', async ({ request }) => {
  expect((await request.head('/no-such-page')).status()).toBe(404)
  expect((await request.head('/kb')).status()).toBe(200)
  expect((await request.get('/assets/no-such-file.js')).status()).toBe(404)
  const api = await request.get('/api/no-such-route')
  expect(api.status()).toBe(404)
  expect(api.headers()['content-type']).toContain('application/json')
  expect(api.headers()['cache-control']).toBe('no-store')
  expect(await api.json()).toEqual({ error: 'No API route matches this path. Check the path.' })
})

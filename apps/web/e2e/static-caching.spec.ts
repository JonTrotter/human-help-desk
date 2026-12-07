import { expect, test } from '@playwright/test'

// AC-002-71 (CHG-076): what each static answer says about caching (AC-002-69), against the production container.
// Headers don't depend on the viewport, so this runs in the desktop project only. No page changes, so no axe run.

const IMMUTABLE = 'public, max-age=31536000, immutable'
const HASHED = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(js|css)$/

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'headers are the same at every width')
})

test('AC-002-71 hashed files are immutable', async ({ request }) => {
  const html = await (await request.get('/')).text()
  const script = /<script[^>]*type="module"[^>]*src="([^"]+)"/.exec(html)?.[1]
  const style = /<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/.exec(html)?.[1]
  for (const file of [script, style]) {
    expect(file, 'index.html names a module script and a stylesheet').toBeTruthy()
    expect(file!).toMatch(HASHED)
    const res = await request.get(file!)
    expect(res.status(), file).toBe(200)
    expect(res.headers()['cache-control'], file).toBe(IMMUTABLE)
  }
})

test('AC-002-71 the page and unhashed files revalidate', async ({ request }) => {
  for (const path of ['/', '/kb', '/kb/KB0000001', '/status', '/theme-init.js']) {
    const res = await request.get(path)
    expect(res.status(), path).toBe(200)
    expect(res.headers()['cache-control'], path).toBe('no-cache')
    expect(res.headers()['last-modified'], path).toBeTruthy()
  }
})

test('AC-002-71 a conditional GET is a 304 with no-cache', async ({ request }) => {
  const first = await request.get('/kb')
  const lastModified = first.headers()['last-modified']
  expect(lastModified).toBeTruthy()
  const again = await request.get('/kb', { headers: { 'If-Modified-Since': lastModified } })
  expect(again.status()).toBe(304)
  expect(again.headers()['cache-control']).toBe('no-cache')
})

test('AC-002-71 404s and the API are unchanged', async ({ request }) => {
  for (const path of ['/no-such-page', '/assets/no-such-file.js']) {
    const res = await request.get(path)
    expect(res.status(), path).toBe(404)
    expect(res.headers()['cache-control'], path).toBe('no-store')
  }
  const health = await request.get('/api/health')
  expect(health.status()).toBe(200)
  const value = health.headers()['cache-control'] ?? ''
  expect(value).not.toContain('immutable')
  expect(value).not.toContain('no-cache')
})

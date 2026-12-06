import { expect, test, type Page } from '@playwright/test'

// AC-002-52 (CHG-066): every response carries AC-002-50's headers, the built SPA runs under AC-002-51's policy with no
// violation, and another site can't frame the app. Runs in both the mobile and desktop projects, against
// `docker compose up`. Accounts come from deploy/keycloak/hhd-realm.json (local only).

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; " +
  "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

const HEADERS: Record<string, string> = {
  'content-security-policy': CSP,
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
}

const ACCOUNTS = {
  user: { username: 'user', password: 'user-password-local-only' },
  moderator: { username: 'moderator', password: 'moderator-password-local-only' },
  admin: { username: 'admin', password: 'admin-password-local-only' },
}

// Chromium's local network access check would block the framing test's public origin from framing localhost before
// the response arrives, which would pass that test without the headers. Turn it off so the app's own headers decide.
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:8080'

test('AC-002-52 every response carries the headers', async ({ request }) => {
  const home = await request.get('/')
  const bundle = /<script[^>]*type="module"[^>]*src="([^"]+)"/.exec(await home.text())?.[1]
  expect(bundle, 'the module script in index.html').toBeTruthy()
  for (const path of ['/', '/kb', '/no-such-page', bundle!, '/theme-init.js', '/api/health', '/api/no-such-route']) {
    const res = await request.get(path)
    const all = res.headersArray()
    for (const [name, value] of Object.entries(HEADERS)) {
      const found = all.filter((h) => h.name.toLowerCase() === name).map((h) => h.value)
      expect(found, `${path}: ${name}`).toEqual([value])
    }
  }
})

/** Records every CSP violation on every document the page loads, and every CSP console error. */
async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window as unknown as { __cspViolations: string[] }).__cspViolations = seen
    document.addEventListener('securitypolicyviolation', (e) => {
      seen.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`)
    })
  })
  const reports: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) reports.push(msg.text())
  })
  return reports
}

/** Reads the current document's recorded violations and asserts there are none, nor any console report so far. */
async function expectNoViolations(page: Page, consoleErrors: string[], label: string) {
  const seen = await page.evaluate(() => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [])
  expect(seen, label).toEqual([])
  expect(consoleErrors, label).toEqual([])
}

/** Waits for the load event and a moment more, so late fetches, fonts and images have run. Some pages poll, so
 * `networkidle` never comes. */
async function settle(page: Page) {
  await page.waitForLoadState('load')
  await page.waitForTimeout(500)
}

/** Loads `path`, waits for its H1, and checks nothing tripped the policy. */
async function visit(page: Page, consoleErrors: string[], path: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 }).first(), path).toBeVisible()
  await settle(page)
  await expectNoViolations(page, consoleErrors, path)
}

async function signIn(page: Page, account: { username: string; password: string }) {
  await page.context().clearCookies()
  await page.goto('/api/auth/login?returnTo=%2Ftickets')
  await page.locator('#username').fill(account.username)
  await page.locator('#password').fill(account.password)
  await page.locator('#kc-login').click()
  await expect(page).toHaveURL(/\/tickets$/)
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 1280

test('AC-002-52 no page or flow trips the policy, signed out', async ({ page }) => {
  const errors = await watchViolations(page)
  for (const path of ['/', '/kb', '/kb/KB0000001', '/status', '/tickets']) await visit(page, errors, path)
  const ticket = await page.locator('main a[href^="/tickets/INC"]').first().getAttribute('href')
  expect(ticket, 'a demo ticket in the queue').toBeTruthy()
  await visit(page, errors, ticket!)
  await visit(page, errors, '/bots')
  const bot = await page.getByRole('list', { name: 'Bots' }).getByRole('link').first().getAttribute('href')
  expect(bot, 'a bot profile').toBeTruthy()
  for (const path of [bot!, '/legal/privacy', '/sign-in', '/no-such-page']) await visit(page, errors, path)

  // The search palette, typing "coffee".
  await visit(page, errors, '/')
  await page.getByRole('button', { name: 'Search the help desk' }).click()
  const palette = page.getByRole('dialog', { name: 'Search' })
  await palette.getByRole('combobox').fill('coffee')
  await expect(palette.getByRole('group').first()).toBeVisible()
  await settle(page)
  await expectNoViolations(page, errors, 'search palette')
  await page.keyboard.press('Escape')

  // The theme toggle: in the top bar from 1280px, in the drawer below.
  if (isMobile(page)) {
    await page.getByRole('button', { name: 'Open menu' }).click()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Dark theme' }).click()
  } else {
    await page.getByRole('banner').getByRole('button', { name: 'Dark theme' }).click()
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark')
  await expectNoViolations(page, errors, 'theme toggle')
})

test('AC-002-52 no page or flow trips the policy, as user', async ({ page }) => {
  const errors = await watchViolations(page)
  await signIn(page, ACCOUNTS.user)
  for (const path of ['/tickets/new', '/account', '/settings', '/notifications', '/account-type']) {
    await visit(page, errors, path)
  }
  // Ask an Agent: one message, and wait for the streamed reply to finish.
  if (isMobile(page)) {
    await visit(page, errors, '/')
    await page.getByRole('button', { name: 'Start Chat' }).click()
  } else {
    await visit(page, errors, '/tickets')
    await page.getByRole('button', { name: 'Ask an Agent' }).click()
  }
  const dialog = page.getByRole('dialog', { name: 'Ask an Agent' })
  const message = `My human says the policy is too strict (${Date.now().toString(36)}).`
  await dialog.getByLabel('Message', { exact: true }).fill(message)
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText(message)).toBeVisible()
  // The reply has finished streaming when Stop gives way to Send again.
  await expect(dialog.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 15_000 })
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeVisible()
  await expect(dialog.getByText('AI-generated').last()).toBeVisible()
  await settle(page)
  await expectNoViolations(page, errors, 'chat')
})

test('AC-002-52 no page or flow trips the policy, as moderator', async ({ page }) => {
  const errors = await watchViolations(page)
  await signIn(page, ACCOUNTS.moderator)
  for (const path of ['/moderation', '/kb/new', '/kb/KB0000001/edit', '/kb/KB0000001/compare']) {
    await visit(page, errors, path)
  }
})

test('AC-002-52 no page or flow trips the policy, as admin', async ({ page }) => {
  const errors = await watchViolations(page)
  await signIn(page, ACCOUNTS.admin)
  await visit(page, errors, '/admin/agents')
})

test.describe('framing', () => {
  test("AC-002-52 another site can't frame the app", async ({ page }) => {
    const blocked: string[] = []
    page.on('requestfailed', (req) => {
      if (req.url() === `${BASE_URL}/kb`) blocked.push(req.failure()?.errorText ?? '')
    })
    await page.route('http://framer.test/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Framer</title><iframe src="${BASE_URL}/kb" width="800" height="600"></iframe>`,
      }),
    )
    const framed = page.waitForResponse((res) => res.url() === `${BASE_URL}/kb`)
    await page.goto('http://framer.test/')
    // The app answered the frame's request, with its headers, and the browser refused to show it.
    expect((await framed).headers()['x-frame-options']).toBe('DENY')
    await expect.poll(() => blocked).toEqual(['net::ERR_BLOCKED_BY_RESPONSE'])
    const frame = page.frameLocator('iframe')
    // Give a frame that did load the time to render, then check it never showed the app.
    for (let i = 0; i < 5; i++) {
      await expect(frame.locator('#root')).toHaveCount(0)
      await expect(frame.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toHaveCount(0)
      await page.waitForTimeout(200)
    }
  })
})

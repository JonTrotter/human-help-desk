import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Request } from '@playwright/test'
import { themeColor } from './tokens'

// SPEC-002 (CHG-075): each page's code loads when it's first opened (AC-002-68), at both viewports from the mobile and
// desktop projects, against the production container and its CSP. The Status page's file, StatusPage-<hash>.js, is
// the one held, aborted or counted.
const STATUS_FILE = /\/assets\/StatusPage-[\w-]+\.js$/
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const T0 = new Date('2026-12-01T09:00:00Z').getTime()
const FIRST = 'Contacting the human…'

/** Counts requests for the Status page's file. */
function countStatusFile(page: Page) {
  const seen: string[] = []
  page.on('request', (request: Request) => {
    if (STATUS_FILE.test(new URL(request.url()).pathname)) seen.push(request.url())
  })
  return seen
}

/** Holds every request for the Status page's file until the returned function is called. */
async function holdStatusFile(page: Page) {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  await page.route(STATUS_FILE, async (route) => {
    await gate
    await route.continue().catch(() => {})
  })
  return release
}

/** Records CSP violations on every document the page loads, and every CSP console error. */
async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window as unknown as { __cspViolations: string[] }).__cspViolations = seen
    document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
  const reports: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) reports.push(msg.text())
  })
  return async () => {
    const seen = await page.evaluate(() => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [])
    expect(seen).toEqual([])
    expect(reports).toEqual([])
  }
}

/** Follows the Status nav link: the drawer's at mobile, the sidebar's at desktop. */
async function followStatusLink(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByRole('button', { name: 'Open menu' }).click()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Status' }).click()
  } else {
    await page.getByRole('complementary').getByRole('link', { name: 'Status' }).click()
  }
}

const h1 = (page: Page) => page.getByRole('heading', { level: 1 })

test("AC-002-68 a page's file loads only when it's opened, once", async ({ page }, testInfo) => {
  const noViolations = await watchViolations(page)
  const requests = countStatusFile(page)
  await page.goto('/')
  await expect(page).toHaveTitle('Human Help Desk')
  await expect(h1(page)).toBeVisible()
  await page.waitForLoadState('load')
  expect(requests).toEqual([])

  const mobile = testInfo.project.name === 'mobile'
  await followStatusLink(page, mobile)
  await expect(h1(page)).toHaveText('System Status')
  expect(requests).toHaveLength(1)

  await page.goBack()
  await expect(page).toHaveTitle('Human Help Desk')
  await followStatusLink(page, mobile)
  await expect(h1(page)).toHaveText('System Status')
  expect(requests).toHaveLength(1)
  await noViolations()
})

for (const theme of ['light', 'dark'] as const) {
  test(`AC-002-68 the first page waits with the page-loading state (${theme})`, async ({ page }) => {
    const noViolations = await watchViolations(page)
    await page.emulateMedia({ colorScheme: theme })
    await page.clock.install({ time: T0 })
    await page.clock.pauseAt(T0 + 1)
    const release = await holdStatusFile(page)
    await page.goto('/status')

    const main = page.getByRole('main')
    await expect(main.getByRole('status').filter({ hasText: 'Loading the page…' })).toHaveCount(1)
    await expect(page).toHaveTitle('System Status · Human Help Desk')
    await expect(main.getByRole('heading', { level: 1 })).toHaveCount(0)
    await page.clock.runFor(999)
    await expect(page.getByText(FIRST)).toHaveCount(0)
    await page.clock.runFor(1)
    await expect(page.getByText(FIRST)).toBeVisible()

    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(themeColor(theme, 'background'))
    // axe-core schedules its own timers, so the clock runs again (the line stays: it only changes, never goes, at 5 s).
    await page.clock.resume()
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])

    release()
    await expect(h1(page)).toHaveText('System Status')
    await expect(page.getByTestId('status-row').first()).toBeVisible()
    await expect(page.getByTestId('loading-line')).toHaveCount(0)
    await expect(page.getByTestId('page-loading')).toHaveCount(0)
    await noViolations()
  })
}

test('AC-002-68 a page change keeps the current page', async ({ page }, testInfo) => {
  const noViolations = await watchViolations(page)
  await page.goto('/')
  await expect(page).toHaveTitle('Human Help Desk')
  const homeHeading = await h1(page).textContent()
  await page.waitForLoadState('load')
  const release = await holdStatusFile(page)

  const mobile = testInfo.project.name === 'mobile'
  const menuButton = page.getByRole('button', { name: 'Open menu' })
  const sidebarLink = page.getByRole('complementary').getByRole('link', { name: 'Status' })
  if (mobile) {
    await followStatusLink(page, true)
  } else {
    await sidebarLink.focus()
    await page.keyboard.press('Enter')
  }
  // Home stays, with its title and no page-loading state, while the Status page's file is held.
  await page.waitForTimeout(300)
  await expect(h1(page)).toHaveText(homeHeading!)
  await expect(page).toHaveTitle('Human Help Desk')
  await expect(page.getByTestId('page-loading')).toHaveCount(0)

  release()
  await expect(h1(page)).toHaveText('System Status')
  await expect(page).toHaveTitle('System Status · Human Help Desk')
  // AC-002-35: a nav link keeps focus (the menu button, once the drawer has closed, at mobile).
  await expect(mobile ? menuButton : sidebarLink).toBeFocused()
  await noViolations()
})

test('AC-002-68 a page file that fails shows Something went wrong', async ({ page }) => {
  const noViolations = await watchViolations(page)
  await page.route(STATUS_FILE, (route) => route.abort())
  await page.goto('/status')
  await expect(h1(page)).toHaveText('Something went wrong')
  const reload = page.getByRole('button', { name: 'Reload Page' })
  await expect(reload).toBeVisible()

  await page.unroute(STATUS_FILE)
  await reload.click()
  await expect(h1(page)).toHaveText('System Status')
  await noViolations()
})

test('AC-002-68 no CSP violation', async ({ page }) => {
  const noViolations = await watchViolations(page)
  const requests = countStatusFile(page)
  await page.goto('/status')
  await expect(h1(page)).toHaveText('System Status')
  for (const path of ['/kb', '/bots', '/tickets', '/legal/privacy']) {
    await page.goto(path)
    await expect(h1(page)).toBeVisible()
  }
  expect(requests).toHaveLength(1)
  await noViolations()
})

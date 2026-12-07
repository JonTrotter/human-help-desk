import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// SPEC-005 (CHG-083): the Status page refreshes itself, at both viewports from the mobile and desktop projects, signed
// out. The page's clock is installed before it opens, so its 60 s refresh runs on the fake clock only. Each
// `GET /api/status` is the running stack's answer, fetched through the route with `overall` set by the test, so the
// test doesn't depend on the stack's real state.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const REFRESH_MS = 60_000
const CAPTION = 'Updates every minute while this page is open.'

type Answer = { overall: 'operational' | 'degraded' | 'outage' } | 503

async function routeStatus(page: Page) {
  const state = { next: { overall: 'operational' } as Answer, calls: 0 }
  await page.route('**/api/status', async (route) => {
    state.calls += 1
    if (state.next === 503) {
      await route.fulfill({ status: 503, json: { error: 'The status page can’t reach its records right now.' } })
      return
    }
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({ response, json: { ...body, overall: state.next.overall } })
  })
  return state
}

async function axeClean(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

test('AC-005-10 the page follows a change and says when a refresh fails', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-01T12:00:00Z') })
  const status = await routeStatus(page)
  await page.goto('/status')

  const banner = page.getByTestId('status-banner')
  const live = page.getByTestId('status-live')
  await expect(banner).toHaveText('All systems operational')
  await expect(page.getByText(CAPTION)).toBeVisible()
  expect(status.calls).toBe(1)

  // A change is shown in place and announced (AC-005-9).
  status.next = { overall: 'outage' }
  await page.clock.runFor(REFRESH_MS)
  await expect(banner).toHaveText('Major outage in progress')
  expect(status.calls).toBe(2)
  await expect(live).toHaveText('Status changed: Major outage in progress.')
  await expect(live).toHaveAttribute('role', 'status')

  // A failed refresh keeps the status and says when it's from.
  status.next = 503
  await page.clock.runFor(REFRESH_MS)
  await expect(page.getByText(/^Couldn’t refresh\. Showing the status from/)).toBeVisible()
  expect(status.calls).toBe(3)
  await expect(banner).toHaveText('Major outage in progress')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText(CAPTION)).toHaveCount(0)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(overflow).toBe(false)
  await axeClean(page)

  // A success brings the caption back and announces the change.
  status.next = { overall: 'operational' }
  await page.clock.runFor(REFRESH_MS)
  await expect(banner).toHaveText('All systems operational')
  await expect(page.getByText(CAPTION)).toBeVisible()
  await expect(live).toHaveText('Status changed: All systems operational.')
  await axeClean(page)
})

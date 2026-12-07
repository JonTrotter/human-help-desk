import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// SPEC-002 (CHG-063): the "Contacting the human…" loading line, at both viewports from the mobile and desktop
// projects. The page's clock is installed and paused before the page loads, so the line's 1 s and 5 s are counted on
// the fake clock only, and the page's request is held by `page.route` until the test releases it.
const FIRST = 'Contacting the human…'
const SECOND = 'Waiting for the human to finish their thought…'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const T0 = new Date('2026-12-01T09:00:00Z').getTime()

/** Holds every request matching `url` until the returned function is called. */
async function hold(page: Page, url: string | RegExp) {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  await page.route(url, async (route) => {
    await gate
    await route.continue().catch(() => {})
  })
  return release
}

/** Installs the page's clock and pauses it, so no time passes on it unless a test runs it. */
async function pauseClock(page: Page) {
  await page.clock.install({ time: T0 })
  await page.clock.pauseAt(T0 + 1)
}

test('AC-002-42 the line at 1 s and the second line at 5 s', async ({ page }) => {
  await pauseClock(page)
  const release = await hold(page, '**/api/status')
  await page.goto('/status')
  await expect(page.getByTestId('status-skeleton-row').first()).toBeVisible()
  await page.clock.runFor(999)
  await expect(page.getByText(FIRST)).toHaveCount(0)
  await page.clock.runFor(1)
  const line = page.getByTestId('loading-line')
  await expect(line).toHaveText(FIRST)
  // Directly above the skeleton.
  const lineBox = (await line.boundingBox())!
  const skeletonBox = (await page.getByTestId('status-skeleton-row').first().boundingBox())!
  expect(lineBox.y + lineBox.height).toBeLessThanOrEqual(skeletonBox.y)
  await page.clock.runFor(4000)
  await expect(line).toHaveText(SECOND)
  await expect(page.getByText(FIRST)).toHaveCount(0)
  release()
  await expect(page.getByTestId('status-row').first()).toBeVisible()
  await expect(page.getByTestId('loading-line')).toHaveCount(0)
  await expect(page.getByText(SECOND)).toHaveCount(0)
})

test('AC-002-42 a fast load never shows the line', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __sawLine: boolean }
    w.__sawLine = false
    new MutationObserver(() => {
      if (document.body?.textContent?.includes('Contacting the human')) w.__sawLine = true
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
  await pauseClock(page)
  const release = await hold(page, '**/api/kb/articles/KB0000001')
  await page.goto('/kb/KB0000001')
  await expect(page.getByTestId('kb-article-skeleton')).toBeVisible()
  await page.clock.runFor(500)
  release()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByTestId('kb-article-skeleton')).toHaveCount(0)
  await page.clock.runFor(5000)
  await expect(page.getByTestId('loading-line')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __sawLine: boolean }).__sawLine)).toBe(false)
})

test('AC-002-42 Ticket Detail shows the line below its status', async ({ page }) => {
  await page.context().clearCookies()
  await pauseClock(page)
  await page.goto('/tickets?tab=all')
  const link = page.getByRole('main').locator('a[href^="/tickets/INC"], a[href^="/tickets/REQ"]').first()
  await expect(link).toBeVisible()
  const number = (await link.getAttribute('href'))!.split('/').pop()!
  const release = await hold(page, new RegExp(`/api/tickets/${number}$`))
  await link.click()
  const status = page.getByRole('status').filter({ hasText: 'Loading the ticket…' })
  await expect(status).toBeVisible()
  await page.clock.runFor(1000)
  const line = page.getByTestId('loading-line')
  await expect(line).toHaveText(FIRST)
  const statusBox = (await status.boundingBox())!
  const lineBox = (await line.boundingBox())!
  expect(lineBox.y).toBeGreaterThanOrEqual(statusBox.y + statusBox.height)
  release()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByTestId('loading-line')).toHaveCount(0)
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('AC-002-42 reduced motion: no animation', async ({ page }) => {
    await pauseClock(page)
    const release = await hold(page, /\/api\/kb\/articles(\?.*)?$/)
    await page.goto('/kb')
    await expect(page.getByTestId('kb-skeleton-row').first()).toBeVisible()
    await page.clock.runFor(1000)
    const line = page.getByTestId('loading-line')
    await expect(line).toHaveText(FIRST)
    for (const el of [line, page.getByTestId('loading-line-mascot')]) {
      const style = await el.evaluate((node) => {
        const s = getComputedStyle(node)
        return { animation: s.animationName, transition: s.transitionDuration }
      })
      expect(style).toEqual({ animation: 'none', transition: '0s' })
    }
    for (const row of await page.getByTestId('kb-skeleton-row').all()) {
      expect(await row.evaluate((node) => getComputedStyle(node).animationName)).toBe('none')
    }
    release()
  })
})

for (const theme of ['light', 'dark'] as const) {
  test(`AC-002-42 axe with the line showing in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await pauseClock(page)
    const release = await hold(page, '**/api/status')
    await page.goto('/status')
    await expect(page.getByTestId('status-skeleton-row').first()).toBeVisible()
    await page.clock.runFor(1000)
    await expect(page.getByTestId('loading-line')).toHaveText(FIRST)
    // axe-core schedules its own timers, so the clock runs again (the line stays: it only changes, never goes, at 5 s).
    await page.clock.resume()
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations).toEqual([])
    await expect(page.getByTestId('loading-line')).toBeVisible()
    release()
  })
}

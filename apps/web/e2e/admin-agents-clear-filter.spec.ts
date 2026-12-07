import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// AC-003-74 (CHG-078): "Clear filter" on Agent access, against `docker compose up` with Keycloak, at both project
// widths. Axe runs here, not in a11y.spec.ts (Q451). The spec filters by a name no account has and changes nothing,
// so specs running in parallel as the seeded `admin` (AC-003-63) don't change what it sees.
const ADMIN = { username: 'admin', password: 'admin-password-local-only' }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const NOBODY = 'no-account-has-this-name'
const MOBILE = { width: 390, height: 844 }

const field = (page: Page) => page.getByRole('searchbox', { name: 'Filter by name', exact: true })
const clear = (page: Page) => page.getByRole('button', { name: 'Clear filter', exact: true })
const isListRequest = (url: string) => new URL(url).pathname === '/api/admin/agents'

/** Signs in as the seeded Admin, then opens `url`. */
async function openAsAdmin(page: Page, url: string) {
  await signInFrom(page, '/kb', ADMIN.username, ADMIN.password)
  await expect(page).toHaveURL(/\/kb$/)
  await page.goto(url)
}

async function axeBothThemes(page: Page) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(themeColor(theme, 'background'))
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    )
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
}

test('AC-003-74 clear a filtered empty list', async ({ page }) => {
  await openAsAdmin(page, `/admin/agents?q=${NOBODY}`)
  await expect(page).toHaveURL(new RegExp(`/admin/agents\\?q=${NOBODY}$`))
  await expect(page.getByText(`No names match “${NOBODY}”.`)).toBeVisible()
  await expect(clear(page)).toBeVisible()
  await axeBothThemes(page)

  const requests: string[] = []
  page.on('request', (r) => {
    if (isListRequest(r.url())) requests.push(r.url())
  })
  const listed = page.waitForResponse((r) => isListRequest(r.url()))
  await clear(page).click()
  await expect(page).toHaveURL(/\/admin\/agents$/)
  await listed
  await expect(field(page)).toHaveValue('')
  await expect(field(page)).toBeFocused()
  expect(requests.length).toBeGreaterThan(0)
  expect(new URL(requests.at(-1)!).searchParams.has('q')).toBe(false)
  await expect(page.getByText(/^No names match/)).toHaveCount(0)
  await expect(clear(page)).toHaveCount(0)

  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/admin/agents\\?q=${NOBODY}$`))
  await expect(field(page)).toHaveValue(NOBODY)
  await expect(page.getByText(`No names match “${NOBODY}”.`)).toBeVisible()
})

test('AC-003-74 clearing keeps the turned-off list', async ({ page }) => {
  await openAsAdmin(page, `/admin/agents?status=revoked&q=${NOBODY}&page=2`)
  await expect(page).toHaveURL(/\/admin\/agents\?status=revoked&q=/)
  await clear(page).click()
  await expect(page).toHaveURL(/\/admin\/agents\?status=revoked$/)
  await expect(page.getByRole('link', { name: 'Agent turned off', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(clear(page)).toHaveCount(0)
})

test.describe('390 px', () => {
  test.use({ viewport: MOBILE })

  test('AC-003-74 no horizontal scroll at 390 px with the button', async ({ page }) => {
    await openAsAdmin(page, `/admin/agents?q=${NOBODY}`)
    await expect(page.getByText(`No names match “${NOBODY}”.`)).toBeVisible()
    await expect(clear(page)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
})

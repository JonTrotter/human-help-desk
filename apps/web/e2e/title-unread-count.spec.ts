import { expect, test, type Page } from '@playwright/test'
import { openAccountMenu } from './account-menu'
import { signInFrom } from './keycloak-admin'

// AC-002-59 (CHG-071): the unread count in the browser tab's title, against `docker compose up` with Keycloak. Runs
// in both the mobile and desktop projects. The count route is answered by `page.route`, so the number doesn't depend
// on other specs' tickets. The hidden-tab interval is a fake-timer unit test (AC-002-58). No axe run: nothing on the
// page changes but the title.
const USER = { username: 'user', password: 'user-password-local-only', name: 'Test User' }
const COUNT = '**/api/notifications/count'

const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1280
const bell = (page: Page) => page.locator('header [data-notification-bell]')
const announcement = (page: Page) => page.getByTestId('page-announcement')

/** Answers the count route with whatever `count.unread` holds when the request arrives. */
async function routeCount(page: Page, count: { unread: number }) {
  await page.route(COUNT, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ unread: count.unread }) }),
  )
}

async function signIn(page: Page, from: string) {
  await signInFrom(page, from, USER.username, USER.password)
  await expect(page.getByRole('banner').getByRole('button', { name: `Account menu: ${USER.name}` })).toBeVisible()
}

/** Follows the "Home" nav item: the sidebar from 1280px, the drawer below that. */
async function followHome(page: Page) {
  if (!isDesktop(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  const nav = isDesktop(page) ? page.locator('aside nav') : page.getByRole('dialog', { name: 'Menu' })
  await nav.getByRole('link', { name: 'Home', exact: true }).click()
}

test('AC-002-59 the count leads the title and follows it to Home', async ({ page }) => {
  await routeCount(page, { unread: 3 })
  await signIn(page, '/tickets')
  await page.goto('/tickets')
  await expect(page).toHaveTitle('(3) Ticket Queue · Human Help Desk')
  await expect(bell(page)).toHaveAccessibleName('Notifications, 3 unread')
  await followHome(page)
  await expect(page).toHaveURL(/:8080\/$/)
  await expect(page).toHaveTitle('(3) Human Help Desk')
  await expect(announcement(page)).toHaveText('Home')
})

test('AC-002-59 a count of 0 removes the prefix without a page change', async ({ page }) => {
  const count = { unread: 3 }
  await routeCount(page, count)
  await signIn(page, '/')
  await page.goto('/')
  await expect(page).toHaveTitle('(3) Human Help Desk')
  const url = page.url()
  count.unread = 0
  await page.evaluate(() => window.dispatchEvent(new Event('hhd:notifications-changed')))
  await expect(page).toHaveTitle('Human Help Desk')
  await expect(bell(page)).toHaveAccessibleName('Notifications')
  expect(page.url()).toBe(url)
})

test('AC-002-59 100 or more reads (99+)', async ({ page }) => {
  const count = { unread: 3 }
  await routeCount(page, count)
  await signIn(page, '/notifications')
  await page.goto('/notifications')
  await expect(page).toHaveTitle('(3) Notifications · Human Help Desk')
  count.unread = 100
  await page.reload()
  await expect(page).toHaveTitle(/^\(99\+\) /)
  await expect(page).toHaveTitle('(99+) Notifications · Human Help Desk')
})

test('AC-002-59 signing out drops the count from the title', async ({ page }) => {
  await routeCount(page, { unread: 3 })
  await signIn(page, '/')
  await page.goto('/')
  await expect(page).toHaveTitle('(3) Human Help Desk')
  await (await openAccountMenu(page)).getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL((url) => url.port === '8080' && url.pathname === '/')
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page).toHaveTitle('Human Help Desk')
})

test("AC-002-59 signed out there's no prefix and no count request", async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/notifications/count') requests.push(r.url())
  })
  await routeCount(page, { unread: 3 })
  await page.context().clearCookies()
  await page.goto('/kb')
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page).toHaveTitle('Knowledge Base · Human Help Desk')
  expect(requests).toEqual([])
})

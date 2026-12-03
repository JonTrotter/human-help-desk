import { expect, test } from '@playwright/test'

// AC-011-13 (CHG-023). Runs in both the mobile and desktop projects. The footer repeats the three link names on
// every page, so every link this suite follows is located inside a landmark.
const USER = { username: 'user', password: 'user-password-local-only' }
const PAGES = [
  { link: 'Privacy Policy', path: '/legal/privacy' },
  { link: 'Terms of Use', path: '/legal/terms' },
  { link: 'Content Policy', path: '/legal/content-policy' },
] as const

test('AC-011-13: each footer link opens its page with the H1, Last updated date and On this page list', async ({ page }) => {
  for (const { link, path } of PAGES) {
    await page.goto('/')
    await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: link }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { level: 1, name: link })).toBeVisible()
    await expect(main.getByText('Last updated')).toBeVisible()
    await expect(main.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/)
    await expect(main.getByRole('navigation', { name: 'On this page' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: link })).toHaveAttribute(
      'aria-current',
      'page',
    )
  }
})

test('AC-011-13: a direct load of /legal/privacy#retention shows that section in the viewport', async ({ page }) => {
  const res = await page.goto('/legal/privacy#retention')
  expect(res?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 2, name: 'How long we keep things' })).toBeInViewport()
})

for (const path of ['/legal', '/legal/cookies']) {
  test(`AC-011-13: ${path} shows the Not Found page`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  })
}

test('AC-011-13: "Terms of Use" on the Sign in page opens the Terms of Use', async ({ page }) => {
  await page.goto('/sign-in')
  await page.getByRole('main').getByRole('link', { name: 'Terms of Use' }).click()
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Terms of Use' })).toBeVisible()
})

test('AC-011-13: signed in, "Content Policy" on Submit a Ticket opens the Content Policy', async ({ page }) => {
  await page.goto('/tickets/new')
  await page.getByRole('link', { name: 'Sign in to continue' }).click()
  await expect(page).toHaveURL(/^http:\/\/localhost:8081\/realms\/hhd\//)
  await page.locator('#username').fill(USER.username)
  await page.locator('#password').fill(USER.password)
  await page.locator('#kc-login').click()
  await expect(page.getByRole('button', { name: 'Submit Ticket' })).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Content Policy' }).click()
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Content Policy' })).toBeVisible()
})

test('AC-011-13: signed out, visiting all three pages leaves cookies and localStorage unchanged', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'Legal' })).toBeVisible()
  const before = await page.evaluate(() => ({ cookie: document.cookie, storage: JSON.stringify({ ...localStorage }) }))
  const cookiesBefore = await page.context().cookies()
  for (const { link } of PAGES) {
    await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: link }).click()
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name: link })).toBeVisible()
  }
  const after = await page.evaluate(() => ({ cookie: document.cookie, storage: JSON.stringify({ ...localStorage }) }))
  expect(after).toEqual(before)
  expect(await page.context().cookies()).toEqual(cookiesBefore)
})

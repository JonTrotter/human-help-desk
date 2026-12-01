import { expect, test } from '@playwright/test'

test('AC-004-8: the hero search goes through to Knowledge Base results', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('searchbox', { name: 'Search the Knowledge Base' }).fill('coffee')
  await page.getByRole('button', { name: 'Search', exact: true }).click()

  await expect(page).toHaveURL(/\/kb\?q=coffee$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('coffee')
  await expect(page.getByRole('heading', { level: 2, name: /for “coffee”/ })).toBeVisible()
  await expect(page.getByText('KB0000001')).toBeVisible()
})

test('AC-004-8 AC-006-7: an Action Card goes through to Submit a Ticket, which asks a signed-out visitor to sign in', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /^Service Request/ }).click()

  await expect(page).toHaveURL(/\/tickets\/new\?type=request$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Submit a Ticket' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in to continue' })).toHaveAttribute(
    'href',
    `/api/auth/login?returnTo=${encodeURIComponent('/tickets/new?type=request')}`,
  )
})

test('AC-004-8: a trending article goes through to its page', async ({ page }) => {
  await page.goto('/')
  const trending = page.getByRole('region', { name: 'Trending articles' })
  await expect(trending.getByRole('listitem')).toHaveCount(5)
  const first = trending.getByRole('listitem').first().getByRole('link')
  const title = (await first.textContent()) ?? ''
  expect(title).not.toBe('')
  await first.click()

  await expect(page).toHaveURL(/\/kb\/KB\d{7}$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
})

test('AC-001-9: /kb?q= is shareable: a direct load shows the results for q', async ({ page }) => {
  const response = await page.goto('/kb?q=coffee')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('coffee')
  await expect(page.getByRole('heading', { level: 2, name: /for “coffee”/ })).toBeVisible()
})

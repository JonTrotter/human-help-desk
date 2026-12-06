import { expect, test } from '@playwright/test'

test('AC-002-3: search, category selection and clearing work on /kb', async ({ page }) => {
  await page.goto('/kb')
  const list = page.getByRole('region', { name: /Popular articles/ })
  await expect(list).toBeVisible()

  const search = page.getByRole('searchbox', { name: 'Search the Knowledge Base' })
  await search.fill('coffee')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('heading', { level: 2, name: /for “coffee”/ })).toBeVisible()
  await expect(page.getByText('KB0000001')).toBeVisible()

  await search.fill('')
  await expect(page.getByRole('heading', { level: 2, name: 'Popular articles' })).toBeVisible()

  const card = page.getByRole('button', { name: /Power & Caffeine/ })
  await expect(card).toHaveAttribute('aria-pressed', 'false')
  await card.click()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { level: 2, name: /Power & Caffeine/ })).toBeVisible()
})

test('AC-002-4: loading /kb directly returns 200 and renders the Knowledge Base', async ({ page }) => {
  const response = await page.goto('/kb')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeVisible()

  const reloaded = await page.reload()
  expect(reloaded?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeVisible()
})

test("AC-001-71 a word from an article's body finds it on /kb", async ({ page }) => {
  // "caffeine" is in KB0000001's Cause and in no title or summary.
  await page.goto('/kb')
  const search = page.getByRole('searchbox', { name: 'Search the Knowledge Base' })
  await search.fill('caffeine')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('heading', { level: 2, name: /for “caffeine”/ })).toBeVisible()
  await expect(page.getByText('KB0000001')).toBeVisible()

  // Words in a different order from the title. Ranking is checked in the API tests: other specs add articles.
  await page.goto('/kb?q=coffee%20human')
  await expect(page.getByRole('heading', { level: 2, name: /for “coffee human”/ })).toBeVisible()
  await expect(page.getByText('KB0000001')).toBeVisible()
})

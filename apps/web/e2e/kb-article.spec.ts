import { expect, test } from '@playwright/test'

const TITLE = 'Human will not boot before coffee'

test('AC-002-7: feedback on /kb/KB0000001 goes through to the thank-you line and survives a reload', async ({ page }) => {
  await page.goto('/kb/KB0000001')
  const group = page.getByRole('group', { name: 'Was this helpful?' })
  const feedback = page.waitForResponse((r) => r.url().endsWith('/api/kb/articles/KB0000001/feedback'))
  await group.getByRole('button', { name: 'Yes' }).click()
  expect((await feedback).status()).toBe(204)
  await expect(group.getByText('Thanks for your feedback.')).toBeVisible()
  await expect(group.getByRole('button')).toHaveCount(0)

  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Was this helpful?' }).getByText('Thanks for your feedback.')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Was this helpful?' }).getByRole('button')).toHaveCount(0)
})

test('AC-001-30: a /kb row opens its article, and a deep link or reload renders it', async ({ page }) => {
  await page.goto('/kb')
  await page.getByRole('link', { name: TITLE }).click()
  await expect(page).toHaveURL(/\/kb\/KB0000001$/)
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible()

  const reloaded = await page.reload()
  expect(reloaded?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible()

  await page.getByRole('region', { name: 'Related' }).getByRole('link').first().click()
  await expect(page).toHaveURL(/\/kb\/KB00000(02|14)$/)
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Power & Caffeine')
})

test('AC-001-27: the right rail sits beside the article from 1280px and stacks below it under 1280px', async ({ page }, testInfo) => {
  await page.goto('/kb/KB0000001')
  const article = page.getByRole('article')
  const rail = page.getByRole('complementary', { name: 'Article information' })
  await expect(rail).toBeVisible()
  const a = (await article.boundingBox())!
  const r = (await rail.boundingBox())!
  const width = page.viewportSize()!.width
  if (width >= 1280) {
    expect(r.x, testInfo.project.name).toBeGreaterThanOrEqual(a.x + a.width)
    expect(Math.abs(r.y - a.y)).toBeLessThan(1)
  } else {
    expect(r.y, testInfo.project.name).toBeGreaterThanOrEqual(a.y + a.height)
  }
})

test('AC-001-29: an unknown article shows the not-found state with a way back', async ({ page }) => {
  await page.goto('/kb/KB0009999')
  await expect(page.getByRole('heading', { level: 1, name: 'Article not found' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Knowledge Base' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeVisible()
})

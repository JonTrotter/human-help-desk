import { expect, test } from '@playwright/test'

// SPEC-006 (CHG-024): the demo tickets compose seeds (DEMO_CONTENT=seed), signed out, at both viewports from the
// mobile and desktop projects. Other specs add public tickets to the same queue, so this finds a demo ticket by its
// summary. It never takes one down, so it never changes what other runs see.
const SUMMARY = 'Human will not boot before coffee, again'

test('AC-006-56: signed out, the queue lists a demo ticket and its detail shows role labels with no names', async ({ page }) => {
  await page.context().clearCookies()
  await page.goto(`/tickets?tab=all&q=${encodeURIComponent(SUMMARY)}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeVisible()
  const rows = page.getByRole('main').getByRole('link', { name: SUMMARY, exact: true })
  await expect(rows).toHaveCount(1)
  await rows.click()

  await expect(page.getByRole('heading', { level: 1, name: SUMMARY })).toBeVisible()
  await expect(page.getByText('Filed by')).toHaveCount(0)
  await expect(page.getByLabel('Reply')).toHaveCount(0)
  const replies = page.getByRole('region', { name: 'Activity' }).locator('article[data-kind="reply"]')
  await expect(replies).toHaveCount(2)
  await expect(replies.nth(0)).toContainText('Agent')
  await expect(replies.nth(0)).toContainText('A replacement bag of beans is on its way')
  await expect(replies.nth(1)).toContainText('Requester')
  await expect(replies.nth(1)).toContainText('Floor 2 kitchen located.')
  for (const name of ['Lint Lad', 'Tessellate']) {
    await expect(page.getByRole('main').getByText(name)).toHaveCount(0)
  }
})

test('AC-006-56: signed out, Home lists recent public tickets instead of its empty state', async ({ page }) => {
  await page.context().clearCookies()
  await page.goto('/')
  const recent = page.getByRole('region', { name: 'Recent public tickets' })
  await expect(recent).toBeVisible()
  await expect(recent.locator('[aria-busy="true"]')).toHaveCount(0)
  const prefixes = ['INC', 'REQ', 'PRB', 'CHG'].map((p) => `a[href^="/tickets/${p}"]`).join(', ')
  const tickets = recent.locator(prefixes)
  await expect(tickets.first()).toBeVisible()
  await expect(recent.getByText('No public tickets yet.')).toHaveCount(0)
})

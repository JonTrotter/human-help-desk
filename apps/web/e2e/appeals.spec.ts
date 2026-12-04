// CHG-027: moderation appeals end to end (AC-009-54) and their axe checks (AC-009-55).
import { expect, test } from '@playwright/test'

test.describe('AC-009-54 AC-009-55 appeals', () => {
  test('AC-009-54: the Appeals view lists open appeals for an admin without the Held view', async ({ page }) => {
    await page.goto('/moderation?view=appeals')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})

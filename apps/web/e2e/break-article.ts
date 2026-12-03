import type { Page } from '@playwright/test'

/**
 * The AC-002-20 setup: the article API answers `200` with the JSON body `null`, which the article page doesn't
 * expect, so it throws while rendering and the "Something went wrong" page shows.
 */
export async function breakArticle(page: Page) {
  await page.route('**/api/kb/articles/KB0000001', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  )
}

export const OFFLINE_TEXT = "You're offline. Pages won't load and changes won't save until you're back."

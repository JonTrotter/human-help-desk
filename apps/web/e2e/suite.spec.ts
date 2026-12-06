import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import config from '../playwright.config'

const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as {
  scripts: Record<string, string>
}

test('AC-002-1: npm run e2e runs Playwright once, in Chromium only, against BASE_URL', async ({ page, baseURL, browserName }) => {
  expect(pkg.scripts.e2e).toBe('playwright test')
  expect(browserName).toBe('chromium')
  // Both viewports, plus the same two for notifications.spec.ts, which runs after the rest (CHG-051).
  expect(config.projects?.map((p) => p.use?.defaultBrowserType)).toEqual(['chromium', 'chromium', 'chromium', 'chromium'])
  expect(baseURL).toBe(process.env.BASE_URL ?? 'http://localhost:8080')

  const response = await page.goto('/api/health')
  expect(response?.ok()).toBe(true)
})

test('AC-002-6: a failing test keeps its trace and screenshot in playwright-report/', () => {
  expect(config.use?.trace).toBe('retain-on-failure')
  expect(config.use?.screenshot).toBe('only-on-failure')
  const html = (config.reporter as [string, { outputFolder?: string; open?: string }][]).find(([name]) => name === 'html')
  expect(html?.[1]).toEqual({ outputFolder: 'playwright-report', open: 'never' })
})

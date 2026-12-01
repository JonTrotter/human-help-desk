import { expect, test } from '@playwright/test'

// The configured services (config/status-services.json), in order.
const SERVICES = ['Core Consciousness', 'Knowledge Retrieval', 'Article Recall', 'Visual Cortex']

test('AC-005-8: /status lists every configured service against the running stack', async ({ page }) => {
  const response = await page.goto('/status')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'System Status' })).toBeVisible()
  await expect(page.getByTestId('status-banner')).toBeVisible()
  const rows = page.getByTestId('status-row')
  await expect(rows).toHaveCount(SERVICES.length)
  await expect(rows.getByRole('heading', { level: 3 })).toHaveText(SERVICES)
  for (const row of await rows.all()) {
    await expect(row.getByText(/^(Operational|Degraded|Outage)$/)).toBeVisible()
    await expect(row.getByRole('img', { name: /uptime/ })).toBeVisible()
  }
  await expect(page.getByRole('heading', { level: 2, name: 'Past incidents' })).toBeVisible()
})

test('AC-005-8: GET /api/status answers with every configured service and no-store', async ({ request }) => {
  const res = await request.get('/api/status')
  expect(res.status()).toBe(200)
  expect(res.headers()['cache-control']).toBe('no-store')
  const body = await res.json()
  expect(body.services.map((s: { name: string }) => s.name)).toEqual(SERVICES)
})

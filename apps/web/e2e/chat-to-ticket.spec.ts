import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// SPEC-010 (CHG-041): turn a chat into a ticket, against `docker compose up` with LLM_BACKEND=fake and Keycloak.
// Each test signs in as a fresh account, so no other spec's chat can change its transcript (AC-010-48). It sends
// 2 chat messages per project, under the 6-a-minute limit (AC-010-9).
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const SCREENED = 'This message wasn’t sent to the agent because it may break the Content Policy.'
const NOTE =
  "We copied your messages from the chat into Summary and Description. The agent's replies weren't copied. Check them before you submit."

async function noViolations(page: Page) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(themeColor(theme, 'background'))
    await page.mouse.move(0, 0)
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    )
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations, theme).toEqual([])
  }
}

async function openPanel(page: Page, projectName: string) {
  if (projectName === 'desktop') {
    await page.getByRole('button', { name: 'Ask an Agent' }).click()
  } else {
    await page.goto('/')
    await page.getByRole('button', { name: 'Start Chat' }).click()
  }
  return page.getByRole('dialog', { name: 'Ask an Agent' })
}

test('AC-010-48 turn a chat into a ticket', async ({ page }, info) => {
  const account = await createFreshAccount()
  await signInFrom(page, '/tickets', account.username, account.password)
  await expect(page).toHaveURL(/\/account-type\?returnTo=/)
  await page.getByRole('radio', { name: /^User/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/tickets$/)

  const first = `My human prints every email before reading it (${info.project.name} ${Date.now()}).`
  const flagged = 'Please file this screen-flag message too.'
  let dialog = await openPanel(page, info.project.name)
  const field = dialog.getByLabel('Message', { exact: true })
  await field.fill(first)
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText('AI-generated').first()).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeVisible()
  await field.fill(flagged)
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByRole('list', { name: 'Messages' }).getByText(SCREENED, { exact: false })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeVisible()

  const turn = dialog.getByRole('button', { name: 'Turn into a ticket' })
  await expect(turn).toBeVisible()
  await noViolations(page)
  const reply = (await dialog.getByRole('listitem').nth(1).locator('div').first().innerText()).trim()

  await turn.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/tickets\/new$/)
  expect(new URL(page.url()).search).toBe('')
  await expect(page.getByLabel('Summary')).toHaveValue(first)
  await expect(page.getByLabel('Description')).toHaveValue(first)
  const description = await page.getByLabel('Description').inputValue()
  expect(description).not.toContain('screen-flag')
  if (reply) expect(description).not.toContain(reply)
  await expect(page.getByRole('status').filter({ hasText: NOTE })).toBeVisible()
  await noViolations(page)

  await page.getByRole('radio', { name: /^Incident/ }).check()
  await page.getByLabel('Name').fill('Dave')
  await page.getByLabel('Role').fill('Office Manager')
  await page.getByLabel('Tenure (years)').fill('9')
  await page.getByRole('button', { name: 'Submit Ticket' }).click()
  await expect(page).toHaveURL(/\/tickets\/INC\d{7}$/)
  await expect(page.getByText(first).last()).toBeVisible()

  // Copying isn't moving: the chat is as it was.
  if (info.project.name === 'desktop') await page.goto('/tickets')
  dialog = await openPanel(page, info.project.name)
  await expect(dialog.getByText(first)).toBeVisible()
  await expect(dialog.getByText(flagged)).toBeVisible()
})

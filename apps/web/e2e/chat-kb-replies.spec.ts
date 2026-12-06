import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// SPEC-010 (CHG-070): chat replies that use the Knowledge Base, against `docker compose up` with LLM_BACKEND=fake
// and Keycloak. The fake names the first article the server put in its prompt (AC-010-2), so the reply and the
// card agree. Each test signs in as a fresh account. Each project sends 2 chat messages, under the 6-a-minute
// limit (AC-010-9).
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const COFFEE = 'My human will not boot before coffee'
const NO_MATCH = 'Zqxv wbbk'
const HEADING = 'From the Knowledge Base'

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

async function signInAsNewUser(page: Page) {
  const account = await createFreshAccount()
  await signInFrom(page, '/tickets', account.username, account.password)
  await expect(page).toHaveURL(/\/account-type\?returnTo=/)
  await page.getByRole('radio', { name: /^User/ }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/tickets$/)
}

async function send(page: Page, text: string, replies: number) {
  const dialog = page.getByRole('dialog', { name: 'Ask an Agent' })
  await dialog.getByLabel('Message', { exact: true }).fill(text)
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText('AI-generated')).toHaveCount(replies)
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeVisible()
  return dialog
}

function replyItem(page: Page) {
  return page.getByRole('dialog', { name: 'Ask an Agent' }).getByRole('listitem').filter({ hasText: 'AI-generated' }).last()
}

test('AC-010-56 a matching reply names the article the card lists', async ({ page }, info) => {
  await signInAsNewUser(page)
  await openPanel(page, info.project.name)
  const dialog = await send(page, COFFEE, 1)
  const reply = replyItem(page)
  await expect(reply.getByText(/ KB0000001 has the full fix\.$/)).toBeVisible()
  const card = dialog.getByRole('region', { name: HEADING })
  await expect(card).toBeVisible()
  await expect(card.getByRole('link').first()).toHaveAttribute('href', '/kb/KB0000001')
  await noViolations(page)
})

test('AC-010-56 a reply with no match names no article', async ({ page }, info) => {
  await signInAsNewUser(page)
  await openPanel(page, info.project.name)
  const dialog = await send(page, NO_MATCH, 1)
  await expect(replyItem(page)).not.toContainText('KB0')
  await expect(dialog.getByText(HEADING)).toHaveCount(0)
})

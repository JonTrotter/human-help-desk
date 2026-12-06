import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// SPEC-010 (CHG-067): Knowledge Base matches in the chat, against `docker compose up` with LLM_BACKEND=fake and
// Keycloak. Each test signs in as a fresh account, so no other spec's chat changes its transcript. It sends 3 chat
// messages per project, under the 6-a-minute limit (AC-010-9).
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

async function coffeeTitle(page: Page) {
  const res = await page.request.get('/api/kb/articles/KB0000001')
  expect(res.ok()).toBe(true)
  return ((await res.json()) as { title: string }).title
}

test('AC-010-52 a reply shows matching articles, and they come back after a reload', async ({ page }, info) => {
  await signInAsNewUser(page)
  const title = await coffeeTitle(page)

  await openPanel(page, info.project.name)
  let dialog = await send(page, COFFEE, 1)
  let card = dialog.getByRole('region', { name: HEADING })
  await expect(card).toBeVisible()
  const links = card.getByRole('link')
  expect(await links.count()).toBeGreaterThan(0)
  expect(await links.count()).toBeLessThanOrEqual(3)
  await expect(links.first()).toHaveText(title)
  await expect(links.first()).toHaveAttribute('href', '/kb/KB0000001')
  // The card sits under the reply, inside its list item.
  await expect(dialog.getByRole('listitem').filter({ has: page.getByRole('region', { name: HEADING }) }).getByText('AI-generated')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await noViolations(page)

  await page.reload()
  dialog = await openPanel(page, info.project.name)
  card = dialog.getByRole('region', { name: HEADING })
  await expect(card).toBeVisible()
  await expect(card.getByRole('link').first()).toHaveText(title)
  await expect(dialog.getByRole('listitem').filter({ has: page.getByRole('region', { name: HEADING }) }).getByText('AI-generated')).toBeVisible()

  dialog = await send(page, NO_MATCH, 2)
  await expect(dialog.getByText(HEADING)).toHaveCount(0)
})

test('AC-010-52 choosing an article closes the panel and opens it', async ({ page }, info) => {
  await signInAsNewUser(page)
  const title = await coffeeTitle(page)
  await openPanel(page, info.project.name)
  const dialog = await send(page, COFFEE, 1)
  await dialog.getByRole('region', { name: HEADING }).getByRole('link', { name: title }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/kb\/KB0000001$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
})

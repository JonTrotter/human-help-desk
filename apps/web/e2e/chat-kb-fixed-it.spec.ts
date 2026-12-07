import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Request } from '@playwright/test'
import { createFreshAccount, signInFrom } from './keycloak-admin'
import { themeColor } from './tokens'

// SPEC-010 (CHG-073): "This fixed it" in the chat's Knowledge Base card, against `docker compose up` with
// LLM_BACKEND=fake and Keycloak. Each test signs in as a fresh account and sends 1 chat message, under the
// 6-a-minute limit (AC-010-9). Vote counts are read as "at least": other runs may vote too.
const THEMES = ['light', 'dark'] as const
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const COFFEE = 'My human will not boot before coffee'
const HEADING = 'From the Knowledge Base'
const COUNTING = 'We counted it as a yes for that article. Ticket deflected. Somewhere, a dashboard improved.'
const FEEDBACK = '/api/kb/articles/KB0000001/feedback'

async function noViolations(page: Page) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(themeColor(theme, 'background'))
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

async function article(page: Page) {
  const res = await page.request.get('/api/kb/articles/KB0000001')
  expect(res.status()).toBe(200)
  return (await res.json()) as { title: string; helpful: { yes: number } }
}

/** Opens the panel, sends the coffee message and waits for the reply and its card. */
async function askAboutCoffee(page: Page, projectName: string) {
  const dialog = await openPanel(page, projectName)
  await dialog.getByLabel('Message', { exact: true }).fill(COFFEE)
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText('AI-generated')).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeVisible()
  return dialog.getByRole('region', { name: HEADING })
}

// Chrome puts a space before the visually hidden ": <title>"; screen readers read it the same.
const fixedIt = (card: ReturnType<Page['getByRole']>, title: string) => card.getByRole('button', { name: new RegExp(`^This fixed it ?: ${title}$`) })

function recordVotes(page: Page) {
  const votes: Request[] = []
  page.on('request', (r) => {
    if (r.url().endsWith(FEEDBACK)) votes.push(r)
  })
  return votes
}

test('AC-010-60 This fixed it in the chat counts once', async ({ page }, info) => {
  const votes = recordVotes(page)
  await signInAsNewUser(page)
  const { title, helpful } = await article(page)

  const card = await askAboutCoffee(page, info.project.name)
  await expect(fixedIt(card, title)).toBeVisible()
  await noViolations(page)

  await fixedIt(card, title).click()
  const line = card.getByText(`Glad “${title}” fixed it. ${COUNTING}`)
  await expect(line).toBeFocused()
  await expect(card.getByRole('button')).toHaveCount(0)
  await expect(card.getByRole('link', { name: title })).toBeVisible()
  expect(votes).toHaveLength(1)
  expect(votes[0].postData()).toBe('{"helpful":true}')
  expect(Object.keys(await votes[0].allHeaders()).map((h) => h.toLowerCase())).not.toContain('cookie')
  expect(await page.evaluate(() => localStorage.getItem('hhd.kb.feedback.KB0000001'))).toBe('yes')
  expect((await article(page)).helpful.yes).toBeGreaterThanOrEqual(helpful.yes + 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await noViolations(page)
})

test('AC-010-60 a second press after a reload sends nothing', async ({ page }, info) => {
  const votes = recordVotes(page)
  await signInAsNewUser(page)
  const { title } = await article(page)

  let card = await askAboutCoffee(page, info.project.name)
  await fixedIt(card, title).click()
  await expect(card.getByText(`Glad “${title}” fixed it. ${COUNTING}`)).toBeFocused()
  expect(votes).toHaveLength(1)

  await page.reload()
  card = (await openPanel(page, info.project.name)).getByRole('region', { name: HEADING })
  await expect(fixedIt(card, title)).toBeVisible()
  await fixedIt(card, title).click()
  await expect(card.getByText(`Glad “${title}” fixed it.`, { exact: true })).toBeFocused()
  await expect(card.getByText(COUNTING, { exact: false })).toHaveCount(0)
  expect(votes).toHaveLength(1)
})

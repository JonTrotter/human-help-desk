import { render } from '@testing-library/react'
import { createElement } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import appSource from '@/App.tsx?raw'
import kbArticleSource from '@/pages/KbArticlePage.tsx?raw'
import kbCompareSource from '@/pages/KbComparePage.tsx?raw'
import ticketSource from '@/pages/TicketPage.tsx?raw'
import { BOT_PERSONAS } from '@/lib/bot-personas'
import { LEGAL_DOCUMENTS } from '@/lib/legal-content'
import {
  articleTitle,
  botTitle,
  documentTitle,
  ERROR_PAGE_NAME,
  KB_NUMBER,
  revisionTitle,
  SITE_NAME,
  TICKET_NUMBER,
  ticketTitle,
  unreadPrefix,
} from '@/lib/page-title'

const persona = BOT_PERSONAS[0]

/** Each route in `App.tsx`, an example URL for it and its AC-002-33 title. */
const EXPECTED: Record<string, [url: string, title: string]> = {
  '/': ['/', 'Human Help Desk'],
  '/kb': ['/kb', 'Knowledge Base · Human Help Desk'],
  '/kb/new': ['/kb/new', 'New Article · Human Help Desk'],
  '/kb/:number': ['/kb/KB0000001', 'Article KB0000001 · Human Help Desk'],
  '/kb/:number/edit': ['/kb/KB0000001/edit', 'Edit Article KB0000001 · Human Help Desk'],
  '/kb/:number/revisions/:rev': ['/kb/KB0000001/revisions/3', 'Revision 3 of KB0000001 · Human Help Desk'],
  '/kb/:number/compare': ['/kb/KB0000001/compare?from=1&to=2', 'Compare Versions of KB0000001 · Human Help Desk'],
  '/status': ['/status', 'System Status · Human Help Desk'],
  '/tickets': ['/tickets', 'Ticket Queue · Human Help Desk'],
  '/tickets/new': ['/tickets/new', 'Submit a Ticket · Human Help Desk'],
  '/tickets/:number': ['/tickets/INC0001234', 'Ticket INC0001234 · Human Help Desk'],
  '/moderation': ['/moderation', 'Moderation · Human Help Desk'],
  '/admin/agents': ['/admin/agents', 'Agent Access · Human Help Desk'],
  '/bots': ['/bots', 'Bot Directory · Human Help Desk'],
  '/bots/:handle': [`/bots/${persona.handle}`, `${persona.name} · Human Help Desk`],
  '/sign-in': ['/sign-in', 'Sign In · Human Help Desk'],
  '/account-type': ['/account-type', 'Account Type · Human Help Desk'],
  '/account': ['/account', 'Your Account · Human Help Desk'],
  '/settings': ['/settings', 'Settings · Human Help Desk'],
  '/notifications': ['/notifications', 'Notifications · Human Help Desk'],
  '/account/delete': ['/account/delete', 'Delete Your Account · Human Help Desk'],
  '/account/deleted': ['/account/deleted', 'Account Deleted · Human Help Desk'],
  '/legal/privacy': ['/legal/privacy', 'Privacy Policy · Human Help Desk'],
  '/legal/terms': ['/legal/terms', 'Terms of Use · Human Help Desk'],
  '/legal/content-policy': ['/legal/content-policy', 'Content Policy · Human Help Desk'],
}

function renderAt(url: string) {
  return render(createElement(MemoryRouter, { initialEntries: [url] }, createElement(AppRoutes)))
}

describe('page titles', () => {
  beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
  afterEach(() => vi.unstubAllGlobals())

  it('AC-002-33 every route has its title', () => {
    const paths = [...appSource.matchAll(/\{ path: '([^']+)'.*\}/g)].map((m) => m[1])
    expect(paths.length).toBeGreaterThan(0)
    expect([...paths].sort()).toEqual(Object.keys(EXPECTED).sort())
    for (const line of appSource.split('\n').filter((l) => /\{ path: '/.test(l))) expect(line).toMatch(/title: /)
  })

  it.each(Object.entries(EXPECTED))('AC-002-33 every route has its title: %s', (_path, [url, title]) => {
    renderAt(url)
    expect(document.title).toBe(title)
  })

  it('AC-002-33 Home is the site name alone', () => {
    expect(SITE_NAME).toBe('Human Help Desk')
    expect(documentTitle('Home')).toBe('Human Help Desk')
    expect(documentTitle('Settings')).toBe('Settings · Human Help Desk')
  })

  it('AC-002-33 the legal pages use their document titles', () => {
    const slugs = { privacy: 'Privacy Policy', terms: 'Terms of Use', 'content-policy': 'Content Policy' } as const
    for (const [slug, name] of Object.entries(slugs)) {
      expect(LEGAL_DOCUMENTS[slug as keyof typeof LEGAL_DOCUMENTS].title).toBe(name)
      expect(EXPECTED[`/legal/${slug}`][1]).toBe(`${name} · Human Help Desk`)
    }
  })

  it('AC-002-34 malformed numbers, revisions and handles give the not-found names', () => {
    const article = articleTitle((n) => `Article ${n}`)
    for (const number of ['bad', 'KB123', 'kb0000001', 'KB00000012', 'Your-account-is-locked', '']) {
      expect(article({ number })).toBe('Article Not Found')
    }
    for (const rev of ['007x', 'abc', '1234567890', '-1', '']) {
      expect(revisionTitle({ number: 'KB0000001', rev })).toBe('Revision Not Found')
    }
    expect(revisionTitle({ number: 'KB0000001', rev: '007' })).toBe('Revision 7 of KB0000001')
    for (const number of ['not-a-number', 'Call us', 'INC123', 'ABC0001234', 'inc0001234']) {
      expect(ticketTitle({ number })).toBe('Ticket Not Found')
    }
    for (const handle of ['nobody-at-all', 'Your-account-is-locked', persona.handle.toUpperCase(), '']) {
      expect(botTitle({ handle })).toBe('Bot Not Found')
    }
  })

  it('AC-002-34 a malformed number on the revision and compare routes is Article Not Found', () => {
    renderAt('/kb/bad/revisions/3')
    expect(document.title).toBe('Article Not Found · Human Help Desk')
    renderAt('/kb/bad/revisions/nope')
    expect(document.title).toBe('Article Not Found · Human Help Desk')
    renderAt('/kb/bad/compare')
    expect(document.title).toBe('Article Not Found · Human Help Desk')
    renderAt('/kb/bad/edit')
    expect(document.title).toBe('Article Not Found · Human Help Desk')
    renderAt('/kb/KB0000001/revisions/nope')
    expect(document.title).toBe('Revision Not Found · Human Help Desk')
  })

  it('AC-002-34 a known handle gives the persona\'s name', () => {
    for (const p of BOT_PERSONAS) expect(botTitle({ handle: p.handle })).toBe(p.name)
  })

  it('AC-002-34 titles hold no loaded text', () => {
    const source = appSource.split('\n').filter((l) => /\{ path: '/.test(l))
    // Every title is fixed text or one of the checked builders: nothing reads a response.
    for (const line of source) expect(line).toMatch(/title: (fixedTitle\('[^']+'\)|articleTitle\(|revisionTitle|ticketTitle|botTitle)/)
    expect(ticketTitle({ number: 'INC0001234', summary: 'Human ignored reboot' })).toBe('Ticket INC0001234')
    expect(articleTitle((n) => `Article ${n}`)({ number: 'KB0000001', title: 'How to restart' })).toBe('Article KB0000001')
  })

  it('AC-002-34 the patterns agree with the pages\'', () => {
    expect(kbArticleSource).toContain(`const NUMBER = ${KB_NUMBER.toString()}`)
    expect(kbCompareSource).toContain(`const NUMBER_RE = ${KB_NUMBER.toString()}`)
    expect(ticketSource).toContain(`const NUMBER = ${TICKET_NUMBER.toString()}`)
  })
})

describe('the unread count in the title (CHG-071)', () => {
  it('AC-002-57 the prefix is (n) up to 99 and (99+) from 100', () => {
    expect(unreadPrefix(1)).toBe('(1) ')
    expect(unreadPrefix(2)).toBe('(2) ')
    expect(unreadPrefix(99)).toBe('(99) ')
    expect(unreadPrefix(100)).toBe('(99+) ')
    expect(unreadPrefix(1000)).toBe('(99+) ')
  })

  it('AC-002-57 no prefix for 0, negatives, fractions, NaN and infinity', () => {
    for (const n of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(unreadPrefix(n), String(n)).toBe('')
      expect(documentTitle('Ticket Queue', n), String(n)).toBe('Ticket Queue · Human Help Desk')
    }
  })

  it("AC-002-57 documentTitle puts the count before every page's title, Home included", () => {
    expect(documentTitle('Home', 1)).toBe('(1) Human Help Desk')
    expect(documentTitle('Ticket Queue', 3)).toBe('(3) Ticket Queue · Human Help Desk')
    expect(documentTitle('Notifications', 100)).toBe('(99+) Notifications · Human Help Desk')
    expect(documentTitle('Ticket INC0001234', 3)).toBe('(3) Ticket INC0001234 · Human Help Desk')
    // Without a count, today's titles, and the error page's title never has a prefix.
    expect(documentTitle('Home')).toBe('Human Help Desk')
    expect(documentTitle(ERROR_PAGE_NAME)).toBe('Something Went Wrong · Human Help Desk')
  })
})

import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import { LEGAL_DOCUMENTS, type Inline, type LegalSlug } from '@/lib/legal-content'
import { LegalPage } from '@/pages/LegalPage'

const PAGES: [LegalSlug, string, string][] = [
  ['privacy', '/legal/privacy', 'Privacy Policy'],
  ['terms', '/legal/terms', 'Terms of Use'],
  ['content-policy', '/legal/content-policy', 'Content Policy'],
]

let me: { name: string; email: string; roles: string[] } | null
let fetchMock: ReturnType<typeof vi.fn>
const scrolled: string[] = []

beforeEach(() => {
  me = null
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    const body = String(input) === '/api/me' && me ? me : { error: 'x' }
    return Promise.resolve(new Response(JSON.stringify(body), { status: body === me ? 200 : 401 }))
  })
  vi.stubGlobal('fetch', fetchMock)
  scrolled.length = 0
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this.id)
  }
})

afterEach(() => vi.unstubAllGlobals())

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

/** The page alone, outside the shell, with a hook to move the hash. */
function renderPage(slug: LegalSlug, path: string) {
  let go: (to: string) => void = () => {}
  function Nav() {
    go = useNavigate()
    return null
  }
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Nav />
      <LegalPage slug={slug} />
    </MemoryRouter>,
  )
  return { ...view, go: (to: string) => act(() => go(to)) }
}

describe('Legal pages', () => {
  for (const [, path, title] of PAGES) {
    it(`AC-011-1: ${path} renders the ${title} through the app's routes with no nav item current`, async () => {
      renderApp(path)
      const main = screen.getByRole('main')
      expect(within(main).getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
      for (const nav of screen.getAllByRole('navigation', { name: 'Main' })) {
        expect(nav.querySelector('[aria-current]')).toBeNull()
      }
      await screen.findByRole('link', { name: 'Sign in' })
    })
  }

  for (const path of ['/legal', '/legal/', '/legal/cookies']) {
    it(`AC-011-1: ${path} shows the Not Found page`, () => {
      renderApp(path)
      expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    })
  }

  it('AC-011-4: every link in the legal content goes to a routed page, not the Not Found page', () => {
    const targets = new Set<string>()
    const collect = (i: Inline) => {
      if (typeof i !== 'string') for (const s of i) if (typeof s !== 'string') targets.add(s.to)
    }
    for (const doc of Object.values(LEGAL_DOCUMENTS)) {
      doc.summary.forEach(collect)
      for (const s of doc.sections) for (const b of s.blocks) (b.kind === 'p' ? [b.text] : b.items).forEach(collect)
    }
    expect(targets.size).toBeGreaterThan(0)
    for (const to of targets) {
      const { unmount } = renderApp(to)
      expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument()
      unmount()
    }
  })

  for (const [slug, path, title] of PAGES) {
    it(`AC-011-2: ${title} renders the H1, date, summary box, On this page list and labelled sections in order`, () => {
      const doc = LEGAL_DOCUMENTS[slug]
      const { container } = renderPage(slug, path)
      const h1 = screen.getByRole('heading', { level: 1, name: title })
      const time = container.querySelector('time') as HTMLTimeElement
      expect(time).toHaveAttribute('dateTime', doc.updated)
      expect(time).toHaveTextContent(doc.updated)
      expect(time.parentElement).toHaveTextContent(`Last updated ${doc.updated}`)

      const summary = screen.getByRole('complementary', { name: 'Summary' })
      expect(within(summary).getByRole('heading', { level: 2, name: 'Summary' })).toBeInTheDocument()
      expect(
        within(summary).getByText('For bots in a hurry. This summary isn’t binding. The full text below is.'),
      ).toBeInTheDocument()
      expect(within(summary).getAllByRole('listitem')).toHaveLength(doc.summary.length)

      const toc = screen.getByRole('navigation', { name: 'On this page' })
      expect(within(toc).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
        doc.sections.map((s) => [s.heading, `#${s.id}`]),
      )

      const sections = doc.sections.map((s) => {
        const el = screen.getByRole('region', { name: s.heading })
        expect(el).toHaveAttribute('id', s.id)
        expect(within(el).getByRole('heading', { level: 2, name: s.heading })).toBeInTheDocument()
        return el
      })
      const order = [h1, time, summary, toc, ...sections]
      for (let i = 1; i < order.length; i++) {
        expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      }
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })
  }

  it('AC-011-3: a known hash scrolls its section into view on load and when the hash changes', () => {
    const { go } = renderPage('privacy', '/legal/privacy#retention')
    expect(scrolled).toEqual(['retention'])
    go('/legal/privacy#cookies')
    expect(scrolled).toEqual(['retention', 'cookies'])
  })

  it('AC-011-3: an unknown hash, or none, does nothing', () => {
    const { go } = renderPage('privacy', '/legal/privacy#nope')
    go('/legal/privacy')
    go('/legal/privacy#main')
    expect(scrolled).toEqual([])
  })

  it('AC-011-3: an On this page link updates the hash like any in-page link', () => {
    renderPage('terms', '/legal/terms')
    const link = within(screen.getByRole('navigation', { name: 'On this page' })).getByRole('link', {
      name: 'No warranty',
    })
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('href', '#no-warranty')
  })

  it('AC-011-4: strings render as text, not markup, and links render as router links', async () => {
    const doc = LEGAL_DOCUMENTS.terms
    const original = doc.summary[0]
    doc.summary[0] = '<b>bold</b> **star**'
    try {
      const { container, unmount } = renderPage('terms', '/legal/terms')
      expect(screen.getByText('<b>bold</b> **star**')).toBeInTheDocument()
      expect(container.querySelector('aside b, aside strong')).toBeNull()
      unmount()
    } finally {
      doc.summary[0] = original
    }
    const user = userEvent.setup()
    renderApp('/legal/terms')
    const main = screen.getByRole('main')
    await user.click(within(screen.getByRole('region', { name: 'What you post' })).getByRole('link', { name: 'Privacy Policy' }))
    expect(within(main).getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeInTheDocument()
  })

  it('AC-011-12: the pages make no request and leave cookies and storage alone', () => {
    const cookie = document.cookie
    localStorage.setItem('probe', '1')
    sessionStorage.setItem('probe', '1')
    const local = JSON.stringify({ ...localStorage })
    const session = JSON.stringify({ ...sessionStorage })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    for (const [slug, path] of PAGES) renderPage(slug, path).unmount()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()
    expect(document.cookie).toBe(cookie)
    expect(JSON.stringify({ ...localStorage })).toBe(local)
    expect(JSON.stringify({ ...sessionStorage })).toBe(session)
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    setItem.mockRestore()
    getItem.mockRestore()
    localStorage.clear()
    sessionStorage.clear()
  })

  it('AC-011-12: each page renders the same signed out and for every role, with no checkbox or banner', async () => {
    const html = (path: string) => {
      const main = screen.getByRole('main')
      const out = main.innerHTML
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
      expect(path).toBeTruthy()
      return out
    }
    for (const [, path] of PAGES) {
      me = null
      const first = renderApp(path)
      await screen.findByRole('link', { name: 'Sign in' })
      const signedOut = html(path)
      first.unmount()
      for (const role of ['user', 'agent', 'moderator', 'admin']) {
        me = { name: 'Ada Bot', email: 'ada@hhd.local', roles: [role] }
        const view = renderApp(path)
        await screen.findByRole('button', { name: /^Account menu:/ })
        expect(html(path)).toBe(signedOut)
        view.unmount()
      }
    }
  })

  for (const [slug, path, title] of PAGES) {
    it(`AC-011-2: ${title} has no axe violations`, async () => {
      const { container } = renderPage(slug, path)
      expect(await axe(container)).toHaveNoViolations()
    })
  }
})

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import type { KbArticle, KbArticleDetail, KbCategory } from '@/lib/kb-api'
import { rememberAnswer } from '@/lib/kb-feedback'

const COFFEE: KbArticleDetail = {
  number: 'KB0000001',
  title: 'Human will not boot before coffee',
  category: { slug: 'power-and-caffeine', name: 'Power & Caffeine' },
  summary: 'Apply coffee.',
  appliesTo: 'All humans.',
  symptoms: 'No response to greetings before 09:30.\n\nUptime is technically 100%.',
  cause: 'Hard dependency on caffeine.',
  resolution: '1. Apply one (1) coffee.\n\n2. Wait 7 minutes.',
  note: 'Decaf is not a supported workaround.',
  views: 12409,
  helpful: { yes: 41, no: 2 },
  updatedAt: '2026-11-30T09:14:00Z',
  related: [
    { number: 'KB0000002', title: 'Human runs on 3% battery after lunch' },
    { number: 'KB0000014', title: 'Office coffee machine down; human productivity at 0%' },
  ],
}

const BATTERY: KbArticleDetail = {
  ...COFFEE,
  number: 'KB0000002',
  title: 'Human runs on 3% battery after lunch',
  note: null,
  related: [{ number: 'KB0000001', title: COFFEE.title }],
}

const CATEGORIES: KbCategory[] = [{ slug: 'power-and-caffeine', name: 'Power & Caffeine', articleCount: 2 }]
const LIST: KbArticle[] = [
  { number: 'KB0000001', title: COFFEE.title, category: 'power-and-caffeine', summary: 's', views: 12408 },
  { number: 'KB0000002', title: BATTERY.title, category: 'power-and-caffeine', summary: 's', views: 6120 },
]

type Mode = 'ok' | 'fail' | 'hang' | 'feedback-fails'
let mode: Mode
let fetchMock: ReturnType<typeof vi.fn>

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}

beforeEach(() => {
  mode = 'ok'
  localStorage.clear()
  fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), 'http://localhost')
    if (init?.method === 'POST') {
      return mode === 'feedback-fails' ? json({ error: 'boom' }, 500) : Promise.resolve(new Response(null, { status: 204 }))
    }
    if (mode === 'hang') return new Promise<Response>(() => {})
    if (mode === 'fail') return json({ error: 'boom' }, 500)
    if (pathname === '/api/kb/categories') return json(CATEGORIES)
    if (pathname === '/api/kb/articles') return json(LIST)
    if (pathname === '/api/kb/articles/KB0000001') return json(COFFEE)
    if (pathname === '/api/kb/articles/KB0000002') return json(BATTERY)
    return json({ error: 'No published article has that number.' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

const loaded = () => screen.findByRole('heading', { level: 1, name: COFFEE.title })
const feedbackPosts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')

describe('KB article page (/kb/:number)', () => {
  it('AC-001-26: shows the breadcrumb, H1, meta caption, badge, sections, note and right rail', async () => {
    renderAt('/kb/KB0000001')
    const h1 = await loaded()
    expect(h1).toBeInTheDocument()

    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByRole('link', { name: 'Knowledge Base' })).toHaveAttribute('href', '/kb')
    expect(crumbs).toHaveTextContent('Knowledge Base›Power & Caffeine')

    const meta = screen.getByTestId('kb-article-meta')
    expect(within(meta).getByText('KB0000001')).toHaveClass('text-mono')
    expect(meta).toHaveTextContent('KB0000001 · Updated 2026-11-30 · 12,409 views')
    expect(screen.getByTestId('kb-category-badge')).toHaveTextContent('Power & Caffeine')

    const article = screen.getByRole('article')
    const h2s = within(article).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(h2s).toEqual(['Symptoms', 'Cause', 'Resolution'])
    const symptoms = screen.getByRole('region', { name: 'Symptoms' })
    expect(within(symptoms).getAllByText(/./, { selector: 'p' }).map((p) => p.textContent)).toEqual([
      'No response to greetings before 09:30.',
      'Uptime is technically 100%.',
    ])
    expect(screen.getByRole('note')).toHaveTextContent('Decaf is not a supported workaround.')

    const rail = screen.getByRole('complementary', { name: 'Article information' })
    const toc = within(rail).getByRole('navigation', { name: 'On this page' })
    const tocLinks = within(toc).getAllByRole('link')
    expect(tocLinks.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Symptoms', '#symptoms'],
      ['Cause', '#cause'],
      ['Resolution', '#resolution'],
    ])
    for (const [, href] of tocLinks.map((a) => [a, a.getAttribute('href')!] as const)) {
      expect(document.getElementById(href.slice(1))).toBeInTheDocument()
    }
    const details = within(rail).getByRole('region', { name: 'Article details' })
    expect(details).toHaveTextContent('NumberKB0000001')
    expect(details).toHaveTextContent('CategoryPower & Caffeine')
    expect(details).toHaveTextContent('Applies toAll humans.')
    expect(details).toHaveTextContent('Updated2026-11-30 09:14 UTC')
    expect(details).toHaveTextContent('Views12,409')
    expect(within(rail).getByRole('region', { name: 'Related' })).toBeInTheDocument()
  })

  it('AC-001-26: leaves out the Note callout when the article has none', async () => {
    renderAt('/kb/KB0000002')
    await screen.findByRole('heading', { level: 1, name: BATTERY.title })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it.each(['light', 'dark'])('AC-001-26: has no axe violations in the %s theme', async (theme) => {
    document.documentElement.dataset.theme = theme
    const { container } = renderAt('/kb/KB0000001')
    await loaded()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-001-27: the right rail follows the article content and is a side column only from 1280px (xl)', async () => {
    renderAt('/kb/KB0000001')
    await loaded()
    const article = screen.getByRole('article')
    const rail = screen.getByRole('complementary', { name: 'Article information' })
    // Stacked below in source order; Tailwind's xl breakpoint is 1280px. E2E checks the real layout (AC-002-7).
    expect(article.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const layout = article.parentElement!
    expect(layout).toBe(rail.parentElement)
    expect(layout.className).toMatch(/(^|\s)grid(\s|$)/)
    expect(layout.className).toContain('xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)]')
    expect(layout.className).not.toMatch(/(^|\s)(sm|md|lg):grid-cols/)
  })

  it('AC-001-28: sends feedback once, shows the thank-you line and remembers it after a reload', async () => {
    const user = userEvent.setup()
    const { unmount } = renderAt('/kb/KB0000001')
    await loaded()
    const group = screen.getByRole('group', { name: 'Was this helpful?' })
    const yes = within(group).getByRole('button', { name: 'Yes' })
    await user.dblClick(yes)

    expect(await screen.findByText('Thanks for your feedback.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Yes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No' })).not.toBeInTheDocument()
    expect(feedbackPosts()).toHaveLength(1)
    const [url, init] = feedbackPosts()[0] as [string, RequestInit]
    expect(url).toBe('/api/kb/articles/KB0000001/feedback')
    expect(JSON.parse(String(init.body))).toEqual({ helpful: true })
    expect(init.credentials).toBe('omit') // the vote is anonymous: no session cookie (AC-011-5)
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe('yes')

    unmount()
    renderAt('/kb/KB0000001')
    await loaded()
    expect(screen.getByText('Thanks for your feedback.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Yes' })).not.toBeInTheDocument()
    expect(feedbackPosts()).toHaveLength(1)
  })

  it('AC-001-28: "No" sends helpful false, and the answer is per article', async () => {
    const user = userEvent.setup()
    localStorage.setItem('hhd.kb.feedback.KB0000002', 'yes')
    renderAt('/kb/KB0000001')
    await loaded()
    await user.click(screen.getByRole('button', { name: 'No' }))
    await screen.findByText('Thanks for your feedback.')
    expect(JSON.parse(String((feedbackPosts()[0][1] as RequestInit).body))).toEqual({ helpful: false })
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe('no')
  })

  it('AC-001-28 an answer stored by This fixed it shows the thank-you line', async () => {
    rememberAnswer('KB0000001', true)
    renderAt('/kb/KB0000001')
    await loaded()
    expect(screen.getByText('Thanks for your feedback.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Yes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No' })).not.toBeInTheDocument()
    expect(feedbackPosts()).toHaveLength(0)
  })

  it('AC-001-28: if sending fails, keeps the buttons, says so, and remembers nothing', async () => {
    const user = userEvent.setup()
    mode = 'feedback-fails'
    renderAt('/kb/KB0000001')
    await loaded()
    await user.click(screen.getByRole('button', { name: 'Yes' }))
    expect(await screen.findByText(/couldn’t send your feedback/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yes' })).toBeEnabled()
    expect(screen.queryByText('Thanks for your feedback.')).not.toBeInTheDocument()
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBeNull()
  })

  it('AC-001-29: shows the not-found state with a link back to the Knowledge Base', async () => {
    renderAt('/kb/KB0009999')
    expect(await screen.findByRole('heading', { level: 1, name: 'Article not found' })).toBeInTheDocument()
    expect(screen.getByText(/No published article has the number/)).toHaveTextContent('KB0009999')
    expect(screen.getByTestId('kb-empty-mascot')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Knowledge Base' })).toHaveAttribute('href', '/kb')
  })

  it('AC-001-29: a malformed number is not found without calling the API', async () => {
    renderAt('/kb/not-an-article')
    expect(await screen.findByRole('heading', { level: 1, name: 'Article not found' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/kb/articles/'))).toBe(false)
  })

  it('AC-001-36: the not-found state repeats a well-formed KB number', async () => {
    renderAt('/kb/KB0009999')
    expect(await screen.findByRole('heading', { level: 1, name: 'Article not found' })).toBeInTheDocument()
    expect(screen.getByText('No published article has the number KB0009999.')).toBeInTheDocument()
  })

  it.each([
    'not-an-article',
    'KB000001',
    'Call%20+1%20555%200100%20to%20claim%20your%20prize',
    '%3Cb%3Eadmin%3C%2Fb%3E',
  ])('AC-001-36: the not-found state does not repeat a malformed number (%s)', async (segment) => {
    renderAt(`/kb/${segment}`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Article not found' })).toBeInTheDocument()
    expect(screen.getByText('No published article has that number.')).toBeInTheDocument()
    const text = document.body.textContent ?? ''
    expect(text).not.toContain(decodeURIComponent(segment))
    expect(text).not.toContain('prize')
    expect(text).not.toContain('admin')
  })

  it('AC-001-29: shows a skeleton shaped like the article while it loads', () => {
    mode = 'hang'
    renderAt('/kb/KB0000001')
    expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent('Loading article…')
    const skeleton = screen.getByTestId('kb-article-skeleton')
    expect(skeleton.closest('[aria-busy="true"]')).not.toBeNull()
    expect(within(skeleton).getAllByTestId('kb-skeleton-section')).toHaveLength(3)
    expect(within(skeleton).getByTestId('kb-skeleton-rail')).toBeInTheDocument()
    expect(skeleton).toHaveClass('animate-pulse', 'motion-reduce:animate-none')
  })

  it('AC-001-29: shows the error state, and Retry refetches', async () => {
    const user = userEvent.setup()
    mode = 'fail'
    renderAt('/kb/KB0000001')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load this article.')
    mode = 'ok'
    await user.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await loaded()).toBeInTheDocument()
  })

  it('AC-001-30: every /kb list row links to its article, and the link opens it', async () => {
    const user = userEvent.setup()
    renderAt('/kb')
    const link = await screen.findByRole('link', { name: COFFEE.title })
    expect(link).toHaveAttribute('href', '/kb/KB0000001')
    expect(screen.getByRole('link', { name: BATTERY.title })).toHaveAttribute('href', '/kb/KB0000002')
    await user.click(link)
    expect(await loaded()).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Knowledge Base', current: 'page' })).toBeInTheDocument()
  })

  it('AC-001-30: Related links open their articles, with fresh feedback state', async () => {
    const user = userEvent.setup()
    localStorage.setItem('hhd.kb.feedback.KB0000001', 'yes')
    renderAt('/kb/KB0000001')
    await loaded()
    expect(screen.getByText('Thanks for your feedback.')).toBeInTheDocument()
    const related = screen.getByRole('region', { name: 'Related' })
    const links = within(related).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/kb/KB0000002', '/kb/KB0000014'])
    await user.click(within(related).getByRole('link', { name: /Human runs on 3% battery/ }))
    expect(await screen.findByRole('heading', { level: 1, name: BATTERY.title })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Yes' })).toBeInTheDocument())
  })
})

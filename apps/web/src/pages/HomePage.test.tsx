import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import type { KbArticle, KbCategory } from '@/lib/kb-api'

const CATEGORIES: KbCategory[] = [
  { slug: 'power-and-caffeine', name: 'Power & Caffeine', articleCount: 2 },
  { slug: 'sleep-and-firmware', name: 'Sleep & Firmware', articleCount: 1 },
  { slug: 'meetings-and-connectivity', name: 'Meetings & Connectivity', articleCount: 2 },
  { slug: 'access-and-badges', name: 'Access & Badges', articleCount: 1 },
  { slug: 'peripherals', name: 'Peripherals', articleCount: 1 },
]

const ARTICLES: KbArticle[] = [
  { number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 'Apply coffee.', views: 12408 },
  { number: 'KB0000005', title: 'Human is on mute and does not know it', category: 'meetings-and-connectivity', summary: 'Lips moving.', views: 11032 },
  { number: 'KB0000003', title: 'Human stuck in one more episode loop', category: 'sleep-and-firmware', summary: 'It will not sleep.', views: 9877 },
  { number: 'KB0000006', title: 'Meeting about the previous meeting', category: 'meetings-and-connectivity', summary: 'Known issue.', views: 7455 },
  { number: 'KB0000002', title: 'Human runs on 3% battery after lunch', category: 'power-and-caffeine', summary: 'Snacks help.', views: 6120 },
  { number: 'KB0000008', title: 'Locked out after password rotation', category: 'access-and-badges', summary: 'Reset access.', views: 5588 },
  { number: 'KB0000012', title: 'Cannot find the HDMI adapter', category: 'peripherals', summary: 'Another meeting room.', views: 4876 },
]

type Mode = 'ok' | 'fail' | 'hang' | 'empty'
let mode: Mode
let fetchMock: ReturnType<typeof vi.fn>

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}

beforeEach(() => {
  mode = 'ok'
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    if (mode === 'hang') return new Promise<Response>(() => {})
    if (mode === 'fail') return json({ error: 'boom' }, 500)
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/kb/categories') return json(CATEGORIES)
    if (url.pathname === '/api/health') return json({ status: 'ok' })
    if (url.pathname === '/api/status') return json({ overall: 'operational', services: [], activeIncidents: [], pastIncidents: [] })
    if (mode === 'empty') return json([])
    const q = url.searchParams.get('q')?.trim().toLowerCase()
    return json(ARTICLES.filter((a) => !q || a.title.toLowerCase().includes(q) || a.summary.toLowerCase().includes(q)))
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

const trending = () => screen.getByRole('region', { name: 'Trending articles' })

describe('Home portal (/)', () => {
  it('AC-004-1: shows the overline, the H1 (Display at desktop), a supporting line and a labelled hero search', () => {
    renderAt('/')
    expect(screen.getByText('Self-service portal')).toHaveClass('text-overline')
    const h1 = screen.getByRole('heading', { level: 1, name: 'How can we help your human today?' })
    expect(h1).toHaveClass('xl:text-display')
    expect(screen.getByTestId('home-supporting-line')).toHaveTextContent(/\S/)

    const search = screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })
    const label = document.querySelector(`label[for="${search.id}"]`)
    expect(label).not.toBeNull()
    expect(label).not.toHaveClass('sr-only')
    const form = screen.getByRole('search')
    expect(within(form).getByRole('button', { name: 'Search' })).toHaveAttribute('type', 'submit')
  })

  it('AC-004-2: submitting the hero search goes to /kb?q=<text> and the KB shows the matching results', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.type(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' }), '  human {Enter}')

    expect(await screen.findByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('human')
    expect(await screen.findByRole('heading', { level: 2, name: '4 results for “human”' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('q=human'), expect.anything())
  })

  it('AC-004-2: encodes the query in the URL', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.type(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' }), 'coffee & tea{Enter}')
    expect(await screen.findByRole('heading', { level: 2, name: /for “coffee & tea”/ })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('q=coffee+%26+tea'), expect.anything())
  })

  it('AC-001-37: the hero search field accepts at most 100 characters', () => {
    renderAt('/')
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveAttribute('maxLength', '100')
  })

  it('AC-004-2: submitting the hero search empty goes to /kb with Popular articles', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.type(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' }), '   ')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the Knowledge Base' })).toHaveValue('')
    expect(await screen.findByRole('heading', { level: 2, name: 'Popular articles' })).toBeInTheDocument()
  })

  it('AC-004-4: shows 4 Action Cards in order, each one link to /tickets/new?type=<slug> with a name, description and icon', () => {
    renderAt('/')
    const section = screen.getByRole('region', { name: 'What do you need?' })
    const cards = within(section).getAllByRole('link')
    expect(cards).toHaveLength(4)
    const expected = [
      ['Incident', 'incident'],
      ['Service Request', 'request'],
      ['Problem', 'problem'],
      ['Change', 'change'],
    ]
    cards.forEach((card, i) => {
      const [name, slug] = expected[i]
      expect(card).toHaveAttribute('href', `/tickets/new?type=${slug}`)
      expect(within(card).getByText(name, { selector: '[data-slot="action-card-name"]' })).toBeInTheDocument()
      expect(card.querySelector('[data-slot="action-card-description"]')).toHaveTextContent(/\S/)
      expect(card.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
      expect(card).toHaveAccessibleName(new RegExp(`^${name}`))
    })
  })

  it('AC-004-4: following an Action Card opens /tickets/new for that type', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByRole('link', { name: /^Problem/ }))
    // Signed out here, so /tickets/new shows the sign-in prompt, which returns to this type (AC-006-7).
    const signIn = await screen.findByRole('link', { name: 'Sign in to continue' })
    expect(screen.getByRole('heading', { level: 1, name: 'Submit a Ticket' })).toBeInTheDocument()
    expect(signIn).toHaveAttribute('href', `/api/auth/login?returnTo=${encodeURIComponent('/tickets/new?type=problem')}`)
  })

  it('AC-004-6: Trending articles lists the 5 most-viewed, with Mono numbers, titles, categories and links', async () => {
    renderAt('/')
    const rows = await within(trending()).findAllByRole('listitem')
    expect(rows).toHaveLength(5)
    expect(within(rows[0]).getByText('KB0000001')).toHaveClass('text-mono')
    expect(within(rows[0]).getByRole('link', { name: 'Human will not boot before coffee' })).toHaveAttribute('href', '/kb/KB0000001')
    expect(rows[0]).toHaveTextContent('Power & Caffeine')
    expect(rows[4]).toHaveTextContent('KB0000002')
    expect(rows[4]).toHaveTextContent('Human runs on 3% battery after lunch')
    expect(fetchMock).toHaveBeenCalledWith('/api/kb/articles', expect.anything())
  })

  it('AC-004-6: shows list-shaped skeleton rows while trending loads', () => {
    mode = 'hang'
    renderAt('/')
    expect(within(trending()).getAllByTestId('trending-skeleton-row')).toHaveLength(5)
    expect(within(trending()).getByRole('status')).toHaveTextContent('Loading trending articles…')
  })

  it('AC-004-6: shows the empty state when there are no published articles', async () => {
    mode = 'empty'
    renderAt('/')
    expect(await within(trending()).findByText('No trending articles yet.')).toBeInTheDocument()
    expect(within(trending()).getByTestId('trending-empty-mascot')).toBeInTheDocument()
    expect(within(trending()).getByRole('link', { name: 'Browse the Knowledge Base' })).toHaveAttribute('href', '/kb')
    expect(within(trending()).getByTestId('trending-empty-dry-line')).toHaveTextContent(/\S/)
  })

  it('AC-004-6: shows the error state, and Retry refetches only the trending panel', async () => {
    const user = userEvent.setup()
    mode = 'fail'
    renderAt('/')
    const alert = await within(trending()).findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load trending articles.')

    mode = 'ok'
    fetchMock.mockClear()
    await user.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await within(trending()).findAllByRole('listitem')).toHaveLength(5)
    const urls = fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://localhost').pathname)
    expect(urls.every((u) => u.startsWith('/api/kb/'))).toBe(true)
    expect(screen.getByRole('heading', { level: 1, name: 'How can we help your human today?' })).toBeInTheDocument()
  })

  it('AC-004-7: no longer shows the API health line or calls /api/health', async () => {
    renderAt('/')
    await within(trending()).findAllByRole('listitem')
    expect(screen.queryByText(/API:/)).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/health', expect.anything())
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/health'))).toBe(false)
  })

  it('AC-004-1: has no axe violations once loaded', async () => {
    const { container } = renderAt('/')
    await within(trending()).findAllByRole('listitem')
    await waitFor(async () => expect((await axe(container)).violations).toEqual([]))
  })
})

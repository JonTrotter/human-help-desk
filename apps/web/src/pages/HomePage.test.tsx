import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import { HomeTicketRow } from '@/pages/home/HomeTicketRow'
import type { Me } from '@/lib/auth-api'
import type { KbArticle, KbCategory } from '@/lib/kb-api'
import type { QueueItem } from '@/lib/tickets-api'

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
/** The signed-in account for `/api/me`: `null` is signed out (401), `'hang'` never answers. */
let me: Me | null | 'hang'
type TicketsMode = 'ok' | 'fail' | 'hang' | 'empty' | 'signed-out'
let ticketsMode: TicketsMode
/** `GET /api/tickets?assignee=me` (CHG-060), answered apart from My open tickets' request. */
let assignedMode: TicketsMode

const ADA: Me = { name: 'Ada Bot', email: 'ada@hhd.local', roles: ['user'], accountType: null, accountTypeLocked: false, agentRevoked: false, signedInRecently: false }
/** An Agent (AC-003-30): holds `employee`. */
const AGENT: Me = { ...ADA, name: 'Grace Bot', email: 'grace@hhd.local', roles: ['user', 'employee'], accountType: 'employee' }
/** A Moderator without `employee`. */
const MODERATOR: Me = { ...ADA, name: 'Mo Bot', email: 'mo@hhd.local', roles: ['user', 'moderator'] }
/** The Agent's assigned tickets, kept apart from MY_TICKETS so each section's rows are told apart. */
const ASSIGNED: QueueItem[] = [item(21, { summary: 'Assigned human 21' }), item(20, { summary: 'Assigned human 20' })]

function item(n: number, overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    number: `INC${String(n).padStart(7, '0')}`,
    type: 'incident',
    summary: `Human ${n} will not reboot`,
    priority: 'P2',
    state: 'new',
    createdAt: `2026-12-01T09:${String(10 + n).padStart(2, '0')}:00Z`,
    affectedHuman: 'Dave (Senior Engineer, 14 yrs)',
    ...overrides,
  }
}

/** Newest first, as the API orders them. Seven open tickets, so the section must cap at 5. */
const MY_TICKETS: QueueItem[] = [
  item(7, { priority: 'P1', state: 'in_progress', summary: '<b>Human</b> & the <script>coffee</script>' }),
  item(6, { priority: 'P3' }),
  item(5, { priority: 'P4', state: 'waiting_on_human' }),
  item(4),
  item(3),
  item(2),
  item(1),
]
let fetchMock: ReturnType<typeof vi.fn>

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}

beforeEach(() => {
  mode = 'ok'
  me = null
  ticketsMode = 'ok'
  assignedMode = 'ok'
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/me') {
      if (me === 'hang') return new Promise<Response>(() => {})
      return me ? json(me) : json({ error: 'Not signed in.' }, 401)
    }
    if (path === '/api/tickets' && new URL(String(input), 'http://localhost').searchParams.get('assignee') === 'me') {
      if (assignedMode === 'hang') return new Promise<Response>(() => {})
      if (assignedMode === 'fail') return json({ error: 'boom' }, 500)
      if (assignedMode === 'signed-out') return json({ error: 'Not signed in.' }, 401)
      const tickets = assignedMode === 'empty' ? [] : ASSIGNED
      return json({ tickets, total: tickets.length, page: 1, pageSize: 20, counts: { open: tickets.length, resolved: 0, all: tickets.length } })
    }
    if (path === '/api/tickets') {
      if (ticketsMode === 'hang') return new Promise<Response>(() => {})
      if (ticketsMode === 'fail') return json({ error: 'boom' }, 500)
      if (ticketsMode === 'signed-out') return json({ error: 'Not signed in.' }, 401)
      const tickets = ticketsMode === 'empty' ? [] : MY_TICKETS
      return json({ tickets, total: tickets.length, page: 1, pageSize: 20, counts: { open: tickets.length, resolved: 0, all: tickets.length } })
    }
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
    // Signed out, Recent public tickets loads too (AC-004-25); let it finish first.
    await waitFor(() => expect(ticketCalls()).toHaveLength(1))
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

const ticketCalls = () =>
  fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://localhost')).filter((u) => u.pathname === '/api/tickets')

describe('Home: My open tickets (SPEC-004, CHG-012)', () => {
  const section = () => screen.getByRole('region', { name: 'My open tickets' })

  it('AC-004-10 Go to Ticket Queue opens My tickets', async () => {
    me = ADA
    renderAt('/')
    const link = await waitFor(() => within(section()).getByRole('link', { name: 'Go to Ticket Queue' }))
    expect(link).toHaveAttribute('href', '/tickets?show=mine')
  })

  it('AC-004-10: signed in, shows the section between What do you need? and Trending articles, with the open count and a queue link', async () => {
    me = ADA
    renderAt('/')
    const rows = await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
    expect(rows).toHaveLength(5)
    const count = within(section()).getByText('7 open')
    expect(count).toHaveClass('text-caption', 'tabular-nums')
    expect(within(section()).getByRole('link', { name: 'Go to Ticket Queue' })).toHaveAttribute('href', '/tickets?show=mine')
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    // AC-004-15 (CHG-013): Human status sits between My open tickets and Trending articles.
    expect(headings).toEqual(['What do you need?', 'My open tickets', 'Human status', 'Trending articles', 'Chat with a human-support agent'])
    const calls = ticketCalls()
    expect(calls).toHaveLength(1)
    expect(Object.fromEntries(calls[0].searchParams)).toEqual({ tab: 'open', mine: 'true', page: '1' })
  })

  it('AC-004-11: each row shows a Mono number, a text priority chip, a summary link, the state label and the created time, newest first', async () => {
    me = ADA
    renderAt('/')
    const rows = await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
    expect(within(rows[0]).getByText('INC0000007')).toHaveClass('text-mono')
    expect(rows[0]).toHaveTextContent('P1')
    expect(rows[0]).toHaveTextContent('In Progress')
    expect(rows[0]).toHaveTextContent('2026-12-01 09:17 UTC')
    expect(rows[1]).toHaveTextContent('P3')
    expect(rows[2]).toHaveTextContent('P4')
    expect(rows[2]).toHaveTextContent('Awaiting Human Feelings')
    expect(rows[3]).toHaveTextContent('New')
    expect(within(rows[1]).getByRole('link', { name: 'Human 6 will not reboot' })).toHaveAttribute('href', '/tickets/INC0000006')
    expect(rows.map((r) => within(r).getByText(/^INC/).textContent)).toEqual([
      'INC0000007',
      'INC0000006',
      'INC0000005',
      'INC0000004',
      'INC0000003',
    ])
  })

  it('AC-004-11: a summary with markup renders as text, never as HTML', async () => {
    me = ADA
    renderAt('/')
    const rows = await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
    const link = within(rows[0]).getByRole('link', { name: '<b>Human</b> & the <script>coffee</script>' })
    expect(link).toHaveAttribute('href', '/tickets/INC0000007')
    expect(link.querySelector('b, script')).toBeNull()
  })

  it('AC-004-12: shows 3 skeleton rows while loading, with no shimmer under reduced motion', async () => {
    me = ADA
    ticketsMode = 'hang'
    renderAt('/')
    const rows = await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByTestId('my-tickets-skeleton-row')
    expect(rows).toHaveLength(3)
    rows.forEach((r) => expect(r).toHaveClass('motion-reduce:animate-none'))
    expect(within(section()).getByRole('status')).toHaveTextContent('Loading your open tickets…')
  })

  it('AC-004-12: shows the empty state with a Submit a Ticket button', async () => {
    me = ADA
    ticketsMode = 'empty'
    renderAt('/')
    expect(await screen.findByText('No open tickets. Your humans are behaving. This is unusual.')).toBeInTheDocument()
    expect(within(section()).getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
    expect(within(section()).getByText('0 open')).toBeInTheDocument()
  })

  it('AC-004-12: shows the error state, and Retry refetches only this section', async () => {
    const user = userEvent.setup()
    me = ADA
    ticketsMode = 'fail'
    renderAt('/')
    const alert = await within(await screen.findByRole('region', { name: 'My open tickets' })).findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load your open tickets.')
    expect(alert).toHaveTextContent('Check your connection and try again.')

    ticketsMode = 'ok'
    fetchMock.mockClear()
    await user.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await within(section()).findAllByRole('listitem')).toHaveLength(5)
    const paths = fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://localhost').pathname)
    expect(paths).toEqual(['/api/tickets'])
  })

  it('AC-004-13: signed out, renders no My open tickets section and never asks for the visitor\'s own tickets', async () => {
    renderAt('/')
    await within(screen.getByRole('region', { name: 'Trending articles' })).findAllByRole('listitem')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/me', expect.anything()))
    expect(screen.queryByRole('region', { name: 'My open tickets' })).not.toBeInTheDocument()
    expect(screen.queryByText('My open tickets')).not.toBeInTheDocument()
    expect(screen.queryByTestId('my-tickets-skeleton-row')).not.toBeInTheDocument()
    // Only the public list (AC-004-25), never mine=true.
    await waitFor(() => expect(ticketCalls()).toHaveLength(1))
    expect(ticketCalls()[0].searchParams.get('mine')).toBeNull()
  })

  it('AC-004-13: while sign-in status is loading, renders nothing for the section', () => {
    me = 'hang'
    renderAt('/')
    expect(screen.queryByText('My open tickets')).not.toBeInTheDocument()
    expect(screen.queryByTestId('my-tickets-skeleton-row')).not.toBeInTheDocument()
    expect(ticketCalls()).toHaveLength(0)
  })

  it('AC-004-13: if the list returns 401, the section disappears with no error', async () => {
    me = ADA
    ticketsMode = 'signed-out'
    renderAt('/')
    await waitFor(() => expect(ticketCalls()).toHaveLength(1))
    await within(screen.getByRole('region', { name: 'Trending articles' })).findAllByRole('listitem')
    await waitFor(() => expect(screen.queryByText('My open tickets')).not.toBeInTheDocument())
    expect(screen.queryByText('We couldn’t load your open tickets.')).not.toBeInTheDocument()
  })

  it('AC-004-10: has no axe violations signed in', async () => {
    me = ADA
    const { container } = renderAt('/')
    await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
    await within(screen.getByRole('region', { name: 'Trending articles' })).findAllByRole('listitem')
    await waitFor(async () => expect((await axe(container)).violations).toEqual([]))
  })
})

describe('Home: desktop row (SPEC-004, CHG-014)', () => {
  // Layout can't be measured in jsdom: these check the row's classes and DOM order. e2e/home-row.spec.ts (AC-004-24)
  // checks the geometry against the running stack.
  const row = () => screen.getByTestId('home-row')
  const region = (name: string) => screen.getByRole('region', { name })
  const tickets = () => screen.getByTestId('home-tickets')
  const ROW_CLASSES = [
    'mt-10',
    'grid',
    'grid-cols-1',
    'gap-10',
    'xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)]',
    'xl:gap-5',
    'xl:items-start',
  ]
  /** CSS that would move a section out of DOM order (AC-004-23). `col-span-full` only widens a lone child. */
  const REORDER = /(^|:)(order-|flex-row-reverse|flex-col-reverse|col-start-|col-end-|row-start-|row-end-|row-span-|grid-flow-)/

  async function signedInLoaded() {
    me = ADA
    renderAt('/')
    await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
  }

  it('AC-004-20: signed in, My open tickets and Human status share one row, main column then the 352px rail, 20px gap, top-aligned', async () => {
    await signedInLoaded()
    expect(row()).toHaveClass(...ROW_CLASSES)
    // AC-004-34 (CHG-060): the main column is the tickets-sections wrapper.
    expect(Array.from(row().children)).toEqual([tickets(), region('Human status')])
    expect(Array.from(tickets().children)).toEqual([region('My open tickets')])
    // The main column is minmax(0,1fr), so long summaries wrap rather than overflow.
    expect(row().className).toContain('minmax(0,1fr)')
  })

  it('AC-004-20: Trending articles sits full width below the row, outside it', async () => {
    await signedInLoaded()
    expect(row()).not.toContainElement(region('Trending articles'))
    expect(row().nextElementSibling).toBe(region('Trending articles'))
    expect(region('Trending articles')).toHaveClass('mt-10')
  })

  it('AC-004-21: below 1280px the row is one column with the current 40px spacing, and the sections carry no margin of their own', async () => {
    await signedInLoaded()
    const base = row().className.split(/\s+/).filter((c) => !c.includes(':'))
    expect(base).toEqual(expect.arrayContaining(['grid', 'grid-cols-1', 'gap-10', 'mt-10']))
    expect(base.some((c) => c.startsWith('grid-cols-') && c !== 'grid-cols-1')).toBe(false)
    expect(region('My open tickets')).not.toHaveClass('mt-10')
    expect(region('Human status')).not.toHaveClass('mt-10')
  })

  it('AC-004-22: AC-004-23: signed out, Recent public tickets comes first and the two-column row holds', async () => {
    renderAt('/')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/me', expect.anything()))
    await within(region('Trending articles')).findAllByRole('listitem')
    await within(region('Recent public tickets')).findAllByRole('listitem')
    expect(Array.from(row().children)).toEqual([region('Recent public tickets'), region('Human status')])
  })

  it('AC-004-25: AC-004-20: signed out, Recent public tickets shows before Human status; signed in it does not', async () => {
    renderAt('/')
    const section = await screen.findByRole('region', { name: 'Recent public tickets' })
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings.indexOf('Recent public tickets')).toBeLessThan(headings.indexOf('Human status'))
    expect(headings.indexOf('Recent public tickets')).toBeGreaterThan(headings.indexOf('What do you need?'))
    expect(section).toBeInTheDocument()
  })

  it('AC-004-25: signed in or while sign-in loads, there is no Recent public tickets section', async () => {
    me = 'hang'
    const { unmount } = renderAt('/')
    expect(screen.queryByText('Recent public tickets')).not.toBeInTheDocument()
    unmount()
    me = ADA
    renderAt('/')
    await screen.findByRole('region', { name: 'My open tickets' })
    expect(screen.queryByText('Recent public tickets')).not.toBeInTheDocument()
  })

  it('AC-004-22: while sign-in status is loading, Human status is the row’s only child', () => {
    me = 'hang'
    renderAt('/')
    expect(Array.from(row().children)).toEqual([region('Human status')])
    expect(region('Human status')).toHaveClass('xl:only:col-span-full')
  })

  it('AC-004-22: when the list returns 401, the row is left with Human status alone and no empty column', async () => {
    me = ADA
    ticketsMode = 'signed-out'
    renderAt('/')
    // Wait for the list request first: before /api/me answers, the section is absent for another reason.
    await waitFor(() => expect(ticketCalls()).toHaveLength(1))
    await within(region('Trending articles')).findAllByRole('listitem')
    await waitFor(() => expect(screen.queryByText('My open tickets')).not.toBeInTheDocument())
    // AC-004-34 (CHG-060): the wrapper is left empty and hidden, and Human status spans the row.
    expect(Array.from(row().children)).toEqual([tickets(), region('Human status')])
    expect(tickets()).toBeEmptyDOMElement()
    expect(tickets().childNodes).toHaveLength(0)
    expect(tickets()).toHaveClass('empty:hidden')
    expect(region('Human status')).toHaveClass('xl:[:empty+&]:col-span-full')
  })

  it('AC-004-23: DOM order is the visual order, and no section is moved with order, reverse or grid placement', async () => {
    await signedInLoaded()
    const sections = [region('My open tickets'), region('Human status'), region('Trending articles')]
    for (let i = 1; i < sections.length; i++) {
      expect(sections[i - 1].compareDocumentPosition(sections[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    for (const el of [row(), tickets(), ...sections]) {
      for (const c of el.className.split(/\s+/)) expect(c).not.toMatch(REORDER)
    }
  })

  it('AC-004-23: has no axe violations with the row, signed in and signed out', async () => {
    me = ADA
    const { container, unmount } = renderAt('/')
    await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
    await within(region('Trending articles')).findAllByRole('listitem')
    await waitFor(async () => expect((await axe(container)).violations).toEqual([]))
    unmount()

    me = null
    const signedOut = renderAt('/')
    await within(region('Trending articles')).findAllByRole('listitem')
    await waitFor(async () => expect((await axe(signedOut.container)).violations).toEqual([]))
  })
})

describe('Home ticket rows with deleted text (CHG-026)', () => {
  const row: QueueItem = {
    number: 'INC0000009',
    type: 'incident',
    summary: '',
    priority: 'P3',
    state: 'new',
    createdAt: '2026-12-01T09:14:05Z',
    affectedHuman: '',
    contentDeleted: true,
  }

  it('AC-009-38: a deleted row in My open tickets reads Ticket text deleted', async () => {
    const { container } = render(
      <MemoryRouter>
        <ul aria-label="My open tickets">
          <HomeTicketRow ticket={row} />
        </ul>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Ticket text deleted' })
    expect(link).toHaveAttribute('href', '/tickets/INC0000009')
    expect(within(link).getByText('Ticket text deleted')).toHaveClass('text-muted-foreground')
    expect((await axe(container)).violations).toEqual([])
  })
})

describe('Home: badges in My open tickets (SPEC-004, CHG-040)', () => {
  const section = () => screen.getByRole('region', { name: 'My open tickets' })
  const BADGES = ['Checking', 'Pending review', 'Not approved', 'Public']
  let saved: QueueItem[]

  beforeEach(() => {
    saved = MY_TICKETS.splice(0, MY_TICKETS.length)
    MY_TICKETS.push(
      item(7, { state: 'in_progress', moderation: 'pending' }),
      item(6, { moderation: 'held', isPublic: true }),
      item(5, { moderation: 'rejected' }),
      item(4, { moderation: 'published', isPublic: true }),
      item(3, { moderation: 'published', isPublic: false }),
    )
  })

  afterEach(() => {
    MY_TICKETS.splice(0, MY_TICKETS.length, ...saved)
  })

  async function loadedRows() {
    me = ADA
    const result = renderAt('/')
    const rows = await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
    return { ...result, rows }
  }

  it('AC-004-29 AC-004-11 My open tickets shows each row\'s badge after its state label', async () => {
    const { rows } = await loadedRows()
    const expected: [string, string | null][] = [
      ['In Progress', 'Checking'],
      ['New', 'Pending review'],
      ['New', 'Not approved'],
      ['New', 'Public'],
      ['New', null],
    ]
    expected.forEach(([state, badge], i) => {
      const stateEl = within(rows[i]).getByText(state)
      const slot = stateEl.parentElement!
      expect(slot.textContent).toBe(state + (badge ?? ''))
      for (const w of BADGES.filter((b) => b !== badge)) expect(rows[i]).not.toHaveTextContent(w)
      if (badge) {
        const el = within(rows[i]).getByText(badge)
        expect(el.previousElementSibling).toBe(stateEl)
        expect(el).toHaveClass('rounded-full', 'text-caption')
      }
    })
  })

  it('AC-004-29 Home asks for the same page and nothing more', async () => {
    await loadedRows()
    const calls = ticketCalls()
    expect(calls).toHaveLength(1)
    expect(Object.fromEntries(calls[0].searchParams)).toEqual({ tab: 'open', mine: 'true', page: '1' })
  })

  it('AC-004-30 no badge while sign-in status is loading', () => {
    me = 'hang'
    renderAt('/')
    for (const w of BADGES) expect(screen.queryByText(w)).not.toBeInTheDocument()
    expect(ticketCalls()).toHaveLength(0)
  })

  it('AC-004-30 the badge sits with the state label at 390px', async () => {
    const { rows } = await loadedRows()
    const slot = within(rows[1]).getByText('Pending review').parentElement!
    // One inline group that wraps as a unit, on its own line in the stacked mobile row.
    expect(slot).toHaveClass('inline-flex', 'flex-wrap', 'items-center', 'gap-2')
    expect(slot.parentElement).toHaveClass('text-small', 'md:shrink-0')
    expect(slot.parentElement!.parentElement).toBe(rows[1])
    expect(rows[1]).toHaveClass('flex-col', 'md:flex-row')
    expect(within(section()).getAllByRole('listitem')).toHaveLength(5)
  })

  it.each([true, false])('AC-004-29 has no axe violations with badges, in both themes (desktop %s)', async (wide) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: wide && /min-width/.test(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { container } = await loadedRows()
    await within(screen.getByRole('region', { name: 'Trending articles' })).findAllByRole('listitem')
    await waitFor(async () => expect((await axe(container)).violations).toEqual([]))
    document.documentElement.classList.add('dark')
    try {
      expect((await axe(container)).violations).toEqual([])
    } finally {
      document.documentElement.classList.remove('dark')
    }
  })
})

describe('Home: Assigned to you (SPEC-004, CHG-060)', () => {
  const row = () => screen.getByTestId('home-row')
  const tickets = () => screen.getByTestId('home-tickets')
  const region = (name: string) => screen.getByRole('region', { name })
  const assignedCalls = () => ticketCalls().filter((u) => u.searchParams.has('assignee'))
  const REORDER = /(^|:)(order-|flex-row-reverse|flex-col-reverse|col-start-|col-end-|row-start-|row-end-|row-span-|grid-flow-)/

  async function agentLoaded() {
    me = AGENT
    const r = renderAt('/')
    await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
    await within(await screen.findByRole('region', { name: 'Assigned to you' })).findAllByRole('listitem')
    return r
  }

  it('AC-004-32 an Agent sees Assigned to you after My open tickets', async () => {
    await agentLoaded()
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    // AC-004-15: Human status comes after the tickets sections.
    expect(headings).toEqual([
      'What do you need?',
      'My open tickets',
      'Assigned to you',
      'Human status',
      'Trending articles',
      'Chat with a human-support agent',
    ])
    expect(within(region('Assigned to you')).getByText('2 open')).toBeInTheDocument()
    expect(within(region('Assigned to you')).getByRole('link', { name: 'Assigned human 21' })).toBeInTheDocument()
    expect(within(region('My open tickets')).queryByText('Assigned human 21')).not.toBeInTheDocument()
    expect(assignedCalls()).toHaveLength(1)
    expect(Object.fromEntries(assignedCalls()[0].searchParams)).toEqual({ tab: 'open', page: '1', assignee: 'me' })
  })

  it('AC-004-32 a User, a Moderator without employee and a signed-out visitor send no assignee request', async () => {
    for (const who of [ADA, MODERATOR, null]) {
      me = who
      const { unmount } = renderAt('/')
      await within(region('Trending articles')).findAllByRole('listitem')
      if (who) await within(await screen.findByRole('region', { name: 'My open tickets' })).findAllByRole('listitem')
      else await within(await screen.findByRole('region', { name: 'Recent public tickets' })).findAllByRole('listitem')
      expect(screen.queryByText('Assigned to you')).not.toBeInTheDocument()
      expect(assignedCalls()).toHaveLength(0)
      unmount()
    }
  })

  it('AC-004-32 nothing while sign-in status is loading', () => {
    me = 'hang'
    renderAt('/')
    expect(screen.queryByText('Assigned to you')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-tickets')).not.toBeInTheDocument()
    expect(assignedCalls()).toHaveLength(0)
  })

  it('AC-004-34 the main column holds My open tickets then Assigned to you', async () => {
    await agentLoaded()
    expect(Array.from(row().children)).toEqual([tickets(), region('Human status')])
    expect(Array.from(tickets().children)).toEqual([region('My open tickets'), region('Assigned to you')])
    expect(tickets()).toHaveClass('flex', 'flex-col', 'gap-10', 'min-w-0', 'empty:hidden')
    // The same gap at every width: no responsive gap override on the wrapper.
    expect(tickets().className.split(/\s+/).filter((c) => c.includes('gap-'))).toEqual(['gap-10'])
    expect(region('Assigned to you')).not.toHaveClass('mt-10')
  })

  it('AC-004-34 Human status spans the row when both sections are hidden', async () => {
    me = AGENT
    ticketsMode = 'signed-out'
    assignedMode = 'signed-out'
    renderAt('/')
    await waitFor(() => expect(ticketCalls()).toHaveLength(2))
    await within(region('Trending articles')).findAllByRole('listitem')
    await waitFor(() => expect(screen.queryByText('My open tickets')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.queryByText('Assigned to you')).not.toBeInTheDocument())
    expect(tickets().childNodes).toHaveLength(0)
    expect(tickets()).toHaveClass('empty:hidden')
    expect(region('Human status')).toHaveClass('xl:[:empty+&]:col-span-full')
    expect(tickets().nextElementSibling).toBe(region('Human status'))
  })

  it('AC-004-34 Human status stays in the rail when only Assigned to you shows', async () => {
    me = AGENT
    ticketsMode = 'signed-out'
    renderAt('/')
    await within(await screen.findByRole('region', { name: 'Assigned to you' })).findAllByRole('listitem')
    await waitFor(() => expect(screen.queryByText('My open tickets')).not.toBeInTheDocument())
    expect(Array.from(row().children)).toEqual([tickets(), region('Human status')])
    expect(Array.from(tickets().children)).toEqual([region('Assigned to you')])
    expect(tickets()).not.toBeEmptyDOMElement()
  })

  it('AC-004-34 nothing reorders with CSS', async () => {
    await agentLoaded()
    const sections = [region('My open tickets'), region('Assigned to you'), region('Human status'), region('Trending articles')]
    for (let i = 1; i < sections.length; i++) {
      expect(sections[i - 1].compareDocumentPosition(sections[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    for (const el of [row(), tickets(), ...sections]) {
      for (const c of el.className.split(/\s+/)) expect(c).not.toMatch(REORDER)
    }
  })

  it('AC-004-33 has no axe violations on an Agent’s Home', async () => {
    const { container } = await agentLoaded()
    await within(region('Trending articles')).findAllByRole('listitem')
    await waitFor(async () => expect((await axe(container)).violations).toEqual([]))
  })
})

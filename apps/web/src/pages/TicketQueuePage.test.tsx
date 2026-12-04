import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import type { QueueItem } from '@/lib/tickets-api'

const ME = { name: 'Ada Bot', email: 'user@hhd.local', roles: ['user'] }

const item = (n: number): QueueItem => ({
  number: `INC${String(n).padStart(7, '0')}`,
  type: 'incident',
  summary: `Human issue number ${n}`,
  priority: (['P1', 'P2', 'P3', 'P4'] as const)[n % 4],
  state: n % 2 ? 'waiting_on_human' : 'new',
  createdAt: '2026-12-01T09:14:05Z',
  affectedHuman: 'Dave (Senior Engineer, 14 yrs)',
})

let me: typeof ME | null
let total: number
let failList: boolean
let list401: boolean
let fetchMock: ReturnType<typeof vi.fn>
let desktop: boolean
let deletedFirst = false

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

function listResponse(url: URL) {
  const page = Number(url.searchParams.get('page'))
  const tickets = Array.from({ length: total }, (_, i) => item(i + 1))
    .map((t, i) => (deletedFirst && i === 0 ? { ...t, summary: '', affectedHuman: '', contentDeleted: true } : t))
    .slice((page - 1) * 20, page * 20)
  return { tickets, total, page, pageSize: 20, counts: { open: total, resolved: 1, all: total + 1 } }
}

beforeEach(() => {
  me = ME
  total = 2
  failList = false
  list401 = false
  desktop = true
  deletedFirst = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('1024px') ? desktop : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/me') return me ? json(200, me) : json(401, { error: 'x' })
    if (url.pathname === '/api/tickets') {
      if (list401 || (!me && url.searchParams.has('mine'))) return json(401, { error: 'x' })
      if (failList) return json(500, { error: 'x' })
      return json(200, listResponse(url))
    }
    return json(404, { error: 'not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

let location = ''
function Where() {
  const l = useLocation()
  location = l.pathname + l.search
  return null
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Where />
    </MemoryRouter>,
  )
}

const listCalls = () =>
  fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://localhost')).filter((u) => u.pathname === '/api/tickets')

describe('Ticket Queue (/tickets)', () => {
  it('AC-006-15: shows the H1, tabs with counts, a labelled filter and a table on desktop', async () => {
    renderAt('/tickets')
    expect(screen.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeInTheDocument()
    const table = await screen.findByRole('table')
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: 'Open (2)' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabs).getByRole('link', { name: 'Resolved (1)' })).toHaveAttribute('href', '/tickets?tab=resolved')
    expect(within(tabs).getByRole('link', { name: 'All (3)' })).toBeInTheDocument()
    expect(screen.getByLabelText('Filter tickets')).toBeInTheDocument()
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Number', 'Priority', 'Type', 'Summary', 'State', 'Created'])
    const row = within(table).getAllByRole('row')[1]
    const cells = within(row).getAllByRole('cell')
    expect(cells[0]).toHaveTextContent('INC0000001')
    expect(within(cells[0]).getByText('INC0000001')).toHaveClass('text-mono')
    expect(cells[1]).toHaveTextContent('P2 High')
    expect(cells[2]).toHaveTextContent('Incident')
    expect(cells[3]).toHaveTextContent('Human issue number 1')
    expect(cells[4]).toHaveTextContent('Awaiting Human Feelings')
    expect(cells[5]).toHaveTextContent('2026-12-01 09:14 UTC')
    expect(within(row).getByRole('link', { name: /Human issue number 1/ })).toHaveAttribute('href', '/tickets/INC0000001')
    expect(listCalls()[0].search).toBe('?tab=open&page=1')
  })

  it('AC-006-15: uses Ticket Cards with the same data below 1024px', async () => {
    desktop = false
    renderAt('/tickets')
    const list = await screen.findByRole('list', { name: 'Tickets' })
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    const card = within(list).getAllByRole('listitem')[0]
    expect(card.textContent).toMatch(/INC0000001.*P2.*High.*Incident.*Human issue number 1.*Awaiting Human Feelings.*2026-12-01 09:14 UTC/)
    expect(within(card).getByRole('link', { name: /Human issue number 1/ })).toHaveAttribute('href', '/tickets/INC0000001')
  })

  it('AC-006-15 AC-006-16: tab and filter live in the URL and reset the page', async () => {
    const user = userEvent.setup()
    renderAt('/tickets?page=2')
    await user.click(await screen.findByRole('link', { name: 'Resolved (1)' }))
    await waitFor(() => expect(location).toBe('/tickets?tab=resolved'))
    await user.type(screen.getByLabelText('Filter tickets'), '  coffee ')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await waitFor(() => expect(location).toBe('/tickets?tab=resolved&q=coffee'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=resolved&page=1&q=coffee'))
  })

  it('AC-006-16: desktop shows numbered pages, and ?page=N shows only page N', async () => {
    const user = userEvent.setup()
    total = 45
    renderAt('/tickets?page=2')
    await screen.findByRole('table')
    expect(screen.getByText('INC0000021')).toBeInTheDocument()
    expect(screen.queryByText('INC0000001')).not.toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Pagination' })
    expect(within(nav).getByRole('link', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Page 3' })).toBeInTheDocument()
    await user.click(within(nav).getByRole('link', { name: 'Page 3' }))
    await waitFor(() => expect(location).toBe('/tickets?page=3'))
    expect(await screen.findByText('INC0000041')).toBeInTheDocument()
    expect(screen.queryByText('INC0000021')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('AC-006-16: mobile "Load more" appends the next page and sets page=N; ?page=N loads 1 to N in order', async () => {
    const user = userEvent.setup()
    desktop = false
    total = 45
    renderAt('/tickets?page=2')
    const list = await screen.findByRole('list', { name: 'Tickets' })
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(40))
    expect(listCalls().map((u) => u.searchParams.get('page'))).toEqual(['1', '2'])
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(45))
    expect(location).toBe('/tickets?page=3')
    expect(listCalls().map((u) => u.searchParams.get('page'))).toEqual(['1', '2', '3'])
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('INC0000001')
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('AC-006-17: empty state links to Submit a Ticket', async () => {
    total = 0
    renderAt('/tickets')
    expect(await screen.findByText('No tickets yet')).toBeInTheDocument()
    const main = screen.getByRole('main')
    expect(within(main).getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
  })

  it('AC-006-17: shows loading, then an error with Retry that loads again', async () => {
    const user = userEvent.setup()
    failList = true
    renderAt('/tickets')
    expect(screen.getByText('Loading tickets…')).toBeInTheDocument()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load the Ticket Queue.')
    failList = false
    await user.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('AC-006-17: AC-006-44: a 401 from the list still shows a sign-in prompt that returns here', async () => {
    me = null
    list401 = true
    renderAt('/tickets?tab=all')
    expect(await screen.findByRole('heading', { name: 'Sign in to see your tickets' })).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Sign in to continue' })
    expect(decodeURIComponent(link.getAttribute('href') ?? '')).toContain('/tickets?tab=all')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('AC-006-15 AC-006-17: has no axe violations signed in and signed out', async () => {
    const { container, unmount } = renderAt('/tickets')
    await screen.findByRole('table')
    expect(await axe(container)).toHaveNoViolations()
    unmount()
    me = null
    const out = renderAt('/tickets')
    await screen.findByRole('table')
    expect(await axe(out.container)).toHaveNoViolations()
  })
})

describe('Ticket Queue: public tickets (SPEC-006, CHG-022)', () => {
  it('AC-006-43: signed out, shows the public list with the signed-out caption and no sign-in prompt', async () => {
    me = null
    renderAt('/tickets')
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Ticket Queue' })).toBeInTheDocument()
    expect(screen.getByText('Public tickets from every bot. Sign in to file a ticket or see your own.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sign in to see your tickets' })).not.toBeInTheDocument()
  })

  it('AC-006-43: a User sees the User caption; staff see no public caption', async () => {
    me = { ...ME, roles: ['user'] }
    const { unmount } = renderAt('/tickets')
    expect(await screen.findByText('Your tickets, and public tickets from other bots.')).toBeInTheDocument()
    unmount()
    me = { ...ME, roles: ['employee'] }
    renderAt('/tickets')
    await screen.findByRole('table')
    expect(screen.queryByText('Your tickets, and public tickets from other bots.')).not.toBeInTheDocument()
    expect(screen.queryByText(/Public tickets from every bot/)).not.toBeInTheDocument()
  })

  it('AC-006-44: signed out, the empty state has the mascot, the copy and Submit a Ticket', async () => {
    me = null
    total = 0
    const { container } = renderAt('/tickets')
    expect(await screen.findByText('No public tickets yet.')).toBeInTheDocument()
    expect(screen.getByText('Tickets appear here once they pass review. The humans are keeping a low profile.')).toBeInTheDocument()
    expect(screen.getByTestId('queue-empty-mascot')).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-006-44 AC-006-47: signed out, a filter with no rows shows the same public empty state', async () => {
    me = null
    total = 0
    renderAt('/tickets?tab=all&q=INC0000999')
    expect(await screen.findByText('No public tickets yet.')).toBeInTheDocument()
    expect(screen.getByTestId('queue-empty-mascot')).toBeInTheDocument()
    expect(screen.queryByText('No tickets yet')).not.toBeInTheDocument()
  })
})

describe('Ticket Queue with deleted text (CHG-026)', () => {
  it.each([true, false])('AC-009-38: a deleted row reads Ticket text deleted and Deleted (desktop %s)', async (wide) => {
    desktop = wide
    deletedFirst = true
    renderAt('/tickets')
    const link = await screen.findByRole('link', { name: 'Ticket text deleted' })
    expect(link).toHaveAttribute('href', '/tickets/INC0000001')
    expect(screen.getByText('Deleted')).toHaveClass('text-muted-foreground')
    expect(screen.getByRole('link', { name: 'Human issue number 2' })).toBeInTheDocument()
  })

  it.each([true, false])('AC-009-39: has no axe violations with a deleted row, in both themes (desktop %s)', async (wide) => {
    desktop = wide
    deletedFirst = true
    const { container } = renderAt('/tickets')
    await screen.findByRole('link', { name: 'Ticket text deleted' })
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })
})

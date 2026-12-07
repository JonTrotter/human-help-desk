import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { DELETED_TEXT, type QueueItem } from '@/lib/tickets-api'
import { AssignedTickets } from './AssignedTickets'

let mode: 'ok' | 'empty' | 'fail' | 'hang' | 'signed-out'
let fetchMock: ReturnType<typeof vi.fn>
let tickets: QueueItem[]

const item = (n: number, overrides: Partial<QueueItem> = {}): QueueItem => ({
  number: `INC${String(n).padStart(7, '0')}`,
  type: 'incident',
  summary: `Assigned summary ${n}`,
  priority: 'P2',
  state: 'in_progress',
  createdAt: `2026-12-01T09:${String(10 + n).padStart(2, '0')}:00Z`,
  affectedHuman: 'Dave (Engineer, 1 yr)',
  ...overrides,
})

beforeEach(() => {
  mode = 'ok'
  // Newest first, as the API orders them. Seven, so the section must cap at 5.
  tickets = Array.from({ length: 7 }, (_, i) => item(7 - i))
  fetchMock = vi.fn(() => {
    if (mode === 'hang') return new Promise<Response>(() => {})
    if (mode === 'fail') return Promise.resolve(new Response('{}', { status: 500 }))
    if (mode === 'signed-out') return Promise.resolve(new Response('{}', { status: 401 }))
    const list = mode === 'empty' ? [] : tickets
    const body = { tickets: list, total: list.length, page: 1, pageSize: 20, counts: { open: list.length, resolved: 0, all: list.length } }
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

const renderIt = () =>
  render(
    <MemoryRouter>
      <AssignedTickets />
    </MemoryRouter>,
  )

const section = () => screen.getByRole('region', { name: 'Assigned to you' })

describe('Home: Assigned to you (SPEC-004, CHG-060)', () => {
  it('AC-004-32 asks for tab=open, assignee=me and page 1 only', async () => {
    renderIt()
    await within(section()).findAllByRole('listitem')
    const url = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost')
    expect(url.pathname).toBe('/api/tickets')
    expect(Object.fromEntries(url.searchParams)).toEqual({ tab: 'open', page: '1', assignee: 'me' })
  })

  it('AC-004-32 shows the heading, the open count and the 5 newest rows', async () => {
    renderIt()
    const rows = await within(section()).findAllByRole('listitem')
    expect(within(section()).getByRole('heading', { level: 2, name: 'Assigned to you' })).toBeInTheDocument()
    expect(rows.map((r) => within(r).getByText(/^INC/).textContent)).toEqual([
      'INC0000007',
      'INC0000006',
      'INC0000005',
      'INC0000004',
      'INC0000003',
    ])
    const count = within(section()).getByText('7 open')
    expect(count).toHaveClass('text-caption', 'tabular-nums')
  })

  it('AC-004-32 each row is a HomeTicketRow with its badge', async () => {
    tickets = [item(1, { isPublic: true, moderation: 'published' })]
    renderIt()
    const [row] = await within(section()).findAllByRole('listitem')
    expect(within(row).getByText('INC0000001')).toHaveClass('text-mono')
    expect(row).toHaveTextContent('P2')
    expect(row).toHaveTextContent('In Progress')
    expect(row).toHaveTextContent('2026-12-01 09:11 UTC')
    expect(row).toHaveTextContent('Public')
    expect(within(row).getByRole('link', { name: 'Assigned summary 1' })).toHaveAttribute('href', '/tickets/INC0000001')
    expect(row).not.toHaveTextContent('Dave')
  })

  it('AC-004-32 Go to Ticket Queue opens Assigned to me', async () => {
    renderIt()
    expect(within(section()).getByRole('link', { name: 'Go to Ticket Queue' })).toHaveAttribute('href', '/tickets?assignee=me')
    await within(section()).findAllByRole('listitem')
  })

  it('AC-004-32 sends one request and no more', async () => {
    renderIt()
    await within(section()).findAllByRole('listitem')
    await new Promise((r) => setTimeout(r, 50))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('AC-004-33 shows 3 skeleton rows and a hidden status while loading', () => {
    mode = 'hang'
    renderIt()
    const rows = screen.getAllByTestId('assigned-skeleton-row')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveClass('motion-reduce:animate-none')
    expect(rows[0].closest('ul')).toHaveAttribute('aria-hidden')
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Loading your assigned tickets…')
    expect(status).toHaveClass('sr-only')
    expect(section()).not.toHaveTextContent(/\d+ open/)
    expect(within(section()).getByRole('link', { name: 'Go to Ticket Queue' })).toBeInTheDocument()
  })

  it('AC-004-33 the empty state links to Unassigned and keeps the heading and 0 open', async () => {
    mode = 'empty'
    renderIt()
    expect(await screen.findByText('No tickets assigned to you. The humans are managing on their own, for now.')).toBeInTheDocument()
    expect(within(section()).getByRole('link', { name: 'Find Unassigned Tickets' })).toHaveAttribute('href', '/tickets?assignee=none')
    expect(within(section()).getByText('0 open')).toBeInTheDocument()
    expect(within(section()).getByRole('heading', { name: 'Assigned to you' })).toBeInTheDocument()
    expect(within(section()).getByRole('link', { name: 'Go to Ticket Queue' })).toBeInTheDocument()
  })

  it('AC-004-33 the error state retries only this section', async () => {
    mode = 'fail'
    renderIt()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load your assigned tickets.')
    expect(alert).toHaveTextContent('Check your connection and try again.')
    expect(section()).not.toHaveTextContent(/\d+ open/)
    expect(within(section()).getByRole('link', { name: 'Go to Ticket Queue' })).toBeInTheDocument()
    mode = 'ok'
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByRole('link', { name: 'Assigned summary 7' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const [u] of fetchMock.mock.calls) expect(new URL(String(u), 'http://localhost').searchParams.get('assignee')).toBe('me')
  })

  it('AC-004-33 a 401 hides the section with no error', async () => {
    mode = 'signed-out'
    const { container } = renderIt()
    await waitFor(() => expect(screen.queryByText('Assigned to you')).not.toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(container).toBeEmptyDOMElement()
  })

  it('AC-004-33 a summary with markup renders as text', async () => {
    tickets = [item(1, { summary: '<b>Human</b> & the <script>coffee</script>' })]
    renderIt()
    const link = await screen.findByRole('link', { name: '<b>Human</b> & the <script>coffee</script>' })
    expect(link.querySelector('b, script')).toBeNull()
  })

  it('AC-004-33 a deleted summary shows the deleted text', async () => {
    tickets = [item(1, { contentDeleted: true, summary: '' })]
    renderIt()
    expect(await screen.findByText(DELETED_TEXT.ticketTitle)).toBeInTheDocument()
  })

  it('AC-004-33 has no axe violations (each state, both themes, both widths)', async () => {
    for (const width of [390, 1440]) {
      window.innerWidth = width
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle('dark', dark)
        for (const m of ['hang', 'empty', 'ok', 'fail'] as const) {
          mode = m
          const { container, unmount } = renderIt()
          if (m === 'ok') await within(section()).findAllByRole('listitem')
          if (m === 'empty') await screen.findByText('0 open')
          if (m === 'fail') await screen.findByRole('alert')
          expect((await axe(container)).violations).toEqual([])
          unmount()
        }
      }
    }
  })
})

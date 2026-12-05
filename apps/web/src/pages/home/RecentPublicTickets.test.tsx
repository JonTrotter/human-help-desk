import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import type { QueueItem } from '@/lib/tickets-api'
import { RecentPublicTickets } from './RecentPublicTickets'

let mode: 'ok' | 'empty' | 'fail' | 'hang'
let fetchMock: ReturnType<typeof vi.fn>

let extra: Partial<QueueItem>

const item = (n: number): QueueItem => ({
  number: `INC${String(n).padStart(7, '0')}`,
  type: 'incident',
  summary: `Public summary ${n}`,
  priority: 'P2',
  state: 'new',
  createdAt: '2026-12-01T09:14:00Z',
  affectedHuman: 'Dave (Engineer, 1 yr)',
  ...extra,
})

beforeEach(() => {
  mode = 'ok'
  extra = {}
  fetchMock = vi.fn(() => {
    if (mode === 'hang') return new Promise<Response>(() => {})
    if (mode === 'fail') return Promise.resolve(new Response('{}', { status: 500 }))
    const tickets = mode === 'empty' ? [] : Array.from({ length: 7 }, (_, i) => item(i + 1))
    const body = { tickets, total: tickets.length, page: 1, pageSize: 20, counts: { open: 7, resolved: 0, all: 7 } }
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

const renderIt = () =>
  render(
    <MemoryRouter>
      <RecentPublicTickets />
    </MemoryRouter>,
  )

describe('Home: Recent public tickets (SPEC-004, CHG-022)', () => {
  it('AC-004-25: heading, the 5 newest from the all tab, a link to the queue and no count', async () => {
    const { container } = renderIt()
    const section = screen.getByRole('region', { name: 'Recent public tickets' })
    await waitFor(() => expect(within(section).getAllByRole('listitem')).toHaveLength(5))
    const url = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost')
    expect([url.pathname, url.searchParams.get('tab'), url.searchParams.get('page'), url.searchParams.get('mine')]).toEqual([
      '/api/tickets',
      'all',
      '1',
      null,
    ])
    expect(screen.getByRole('link', { name: 'Go to Ticket Queue' })).toHaveAttribute('href', '/tickets')
    expect(section).not.toHaveTextContent(/\d+ open/)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-004-26: each row shows number in Mono, priority chip, summary link, state and time, and no author', async () => {
    renderIt()
    const link = await screen.findByRole('link', { name: 'Public summary 1' })
    expect(link).toHaveAttribute('href', '/tickets/INC0000001')
    const row = link.closest('li') as HTMLElement
    expect(within(row).getByText('INC0000001')).toHaveClass('text-mono')
    expect(row).toHaveTextContent('P2')
    expect(row).toHaveTextContent('New')
    expect(row).toHaveTextContent('2026-12-01 09:14 UTC')
    expect(row).not.toHaveTextContent('Dave')
  })

  it('AC-004-27: loading shows 3 skeleton rows with no shimmer under reduced motion', () => {
    mode = 'hang'
    renderIt()
    const rows = screen.getAllByTestId('recent-public-skeleton-row')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveClass('motion-reduce:animate-none')
  })

  it('AC-004-27: empty shows the copy and Submit a Ticket', async () => {
    mode = 'empty'
    renderIt()
    expect(await screen.findByText('No public tickets yet. The humans are keeping a low profile.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
  })

  it('AC-004-27: error shows the alert, and Retry refetches only this section', async () => {
    mode = 'fail'
    renderIt()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("We couldn't load recent public tickets.")
    expect(alert).toHaveTextContent('Check your connection and try again.')
    mode = 'ok'
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByRole('link', { name: 'Public summary 1' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('AC-004-30 Recent public tickets shows no badge', async () => {
    extra = { isPublic: true, moderation: 'published' }
    renderIt()
    const section = screen.getByRole('region', { name: 'Recent public tickets' })
    await waitFor(() => expect(within(section).getAllByRole('listitem')).toHaveLength(5))
    for (const w of ['Checking', 'Pending review', 'Not approved', 'Public']) {
      expect(within(section).queryByText(w)).not.toBeInTheDocument()
    }
  })
})

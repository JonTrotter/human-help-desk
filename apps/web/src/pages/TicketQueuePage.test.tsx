import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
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
  isPublic: n % 2 === 0,
})

let me: typeof ME | null
let total: number
let failList: boolean
let list401: boolean
let fetchMock: ReturnType<typeof vi.fn>
let desktop: boolean
let deletedFirst = false
let meHangs = false
let patch: ((t: QueueItem, i: number) => QueueItem) | null = null

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

function listResponse(url: URL) {
  const page = Number(url.searchParams.get('page'))
  const tickets = Array.from({ length: total }, (_, i) => item(i + 1))
    .map((t, i) => (deletedFirst && i === 0 ? { ...t, summary: '', affectedHuman: '', contentDeleted: true } : t))
    .map((t, i) => (patch ? patch(t, i) : t))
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
  meHangs = false
  patch = null
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('1024px') ? desktop : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/me') {
      if (meHangs) return new Promise<Response>(() => {})
      return me ? json(200, me) : json(401, { error: 'x' })
    }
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
let go: ReturnType<typeof useNavigate> = () => {}
function Where() {
  const l = useLocation()
  location = l.pathname + l.search
  go = useNavigate()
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
    expect(headers).toEqual(['Number', 'Priority', 'Type', 'Summary', 'State', 'Assignee', 'Created'])
    const row = within(table).getAllByRole('row')[1]
    const cells = within(row).getAllByRole('cell')
    expect(cells[0]).toHaveTextContent('INC0000001')
    expect(within(cells[0]).getByText('INC0000001')).toHaveClass('text-mono')
    expect(cells[1]).toHaveTextContent('P2 High')
    expect(cells[2]).toHaveTextContent('Incident')
    expect(cells[3]).toHaveTextContent('Human issue number 1')
    expect(cells[4]).toHaveTextContent('Awaiting Human Feelings')
    expect(cells[5]).toHaveTextContent('Unassigned')
    expect(cells[6]).toHaveTextContent('2026-12-01 09:14 UTC')
    expect(within(row).getByRole('link', { name: /Human issue number 1/ })).toHaveAttribute('href', '/tickets/INC0000001')
    expect(listCalls()[0].search).toBe('?tab=open&page=1')
  })

  it('AC-006-15: uses Ticket Cards with the same data below 1024px', async () => {
    desktop = false
    renderAt('/tickets')
    const list = await screen.findByRole('list', { name: 'Tickets' })
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    const card = within(list).getAllByRole('listitem')[0]
    expect(card.textContent).toMatch(/INC0000001.*P2.*High.*Incident.*Human issue number 1.*Awaiting Human Feelings.*Assignee: Unassigned.*2026-12-01 09:14 UTC/)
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

describe('Ticket Queue: the Show menu and the Public badge (SPEC-006, CHG-037)', () => {
  const showMenu = () => screen.findByRole('combobox', { name: 'Show' })

  it('AC-006-89 signed in shows the Show menu with four options in order', async () => {
    renderAt('/tickets')
    const menu = await showMenu()
    expect(menu.tagName).toBe('SELECT')
    expect(within(menu).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'All tickets',
      'My tickets',
      'Public',
      'Not public',
    ])
    expect(menu).toHaveValue('all')
    // First in the menu row above the filter input (AC-006-129).
    expect(within(screen.getByTestId('queue-menus')).getAllByRole('combobox')[0]).toBe(menu)
    expect(screen.getByTestId('queue-menus')).not.toContainElement(screen.getByLabelText('Filter tickets'))
  })

  it.each([
    ['', null, null],
    ['&show=mine', 'true', null],
    ['&show=public', null, 'public'],
    ['&show=private', null, 'private'],
  ])('AC-006-89 each option sends its parameters (%s)', async (show, mine, visibility) => {
    renderAt(`/tickets?tab=all${show}`)
    await screen.findByRole('table')
    const call = listCalls().at(-1)!
    expect(call.searchParams.get('mine')).toBe(mine)
    expect(call.searchParams.get('visibility')).toBe(visibility)
    expect(call.searchParams.get('tab')).toBe('all')
  })

  it('AC-006-89 choosing an option updates the URL, keeps tab and q, resets page', async () => {
    const user = userEvent.setup()
    total = 45
    renderAt('/tickets?tab=all&q=coffee&page=2')
    const menu = await showMenu()
    await screen.findByRole('table')
    await user.selectOptions(menu, 'My tickets')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=mine'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&q=coffee&mine=true'))
    expect(screen.getByRole('combobox', { name: 'Show' })).toHaveFocus()
    expect(screen.getByRole('combobox', { name: 'Show' })).toHaveValue('mine')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show' }), 'Not public')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=private'))
    await waitFor(() => expect(listCalls().at(-1)?.searchParams.get('visibility')).toBe('private'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show' }), 'All tickets')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&q=coffee'))
  })

  it('AC-006-89 tabs, pagination and the filter keep show', async () => {
    const user = userEvent.setup()
    total = 45
    renderAt('/tickets?show=public')
    await screen.findByRole('table')
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: /Resolved/ })).toHaveAttribute('href', '/tickets?tab=resolved&show=public')
    const nav = screen.getByRole('navigation', { name: 'Pagination' })
    expect(within(nav).getByRole('link', { name: 'Page 2' })).toHaveAttribute('href', '/tickets?show=public&page=2')
    await user.type(screen.getByLabelText('Filter tickets'), 'coffee')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await waitFor(() => expect(location).toBe('/tickets?q=coffee&show=public'))
  })

  it('AC-006-89 mobile Load more keeps show', async () => {
    const user = userEvent.setup()
    desktop = false
    total = 25
    renderAt('/tickets?show=mine')
    await screen.findByRole('list', { name: 'Tickets' })
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(location).toBe('/tickets?show=mine&page=2'))
    expect(listCalls().every((u) => u.searchParams.get('mine') === 'true')).toBe(true)
  })

  it('AC-006-89 an unknown show is All tickets', async () => {
    renderAt('/tickets?show=everything')
    const menu = await showMenu()
    await screen.findByRole('table')
    expect(menu).toHaveValue('all')
    const call = listCalls().at(-1)!
    expect(call.searchParams.has('mine') || call.searchParams.has('visibility')).toBe(false)
    expect(screen.queryByText('everything')).not.toBeInTheDocument()
  })

  it('AC-006-89 AC-006-17 signed out or loading renders no menu', async () => {
    me = null
    const { unmount } = renderAt('/tickets')
    expect(screen.queryByRole('combobox', { name: 'Show' })).not.toBeInTheDocument()
    await screen.findByRole('table')
    expect(screen.queryByRole('combobox', { name: 'Show' })).not.toBeInTheDocument()
    unmount()
    // Signed out, show=mine still asks for mine, which gets the sign-in prompt that returns here.
    renderAt('/tickets?show=mine')
    expect(await screen.findByRole('heading', { name: 'Sign in to see your tickets' })).toBeInTheDocument()
    expect(listCalls().at(-1)?.searchParams.get('mine')).toBe('true')
    const link = screen.getByRole('link', { name: 'Sign in to continue' })
    expect(decodeURIComponent(link.getAttribute('href') ?? '')).toContain('/tickets?show=mine')
  })

  it.each([true, false])('AC-006-90 public rows and cards show a Public badge (desktop %s)', async (wide) => {
    desktop = wide
    renderAt('/tickets')
    await screen.findByRole('link', { name: 'Human issue number 2' })
    const badges = screen.getAllByText('Public', { selector: 'span' })
    expect(badges).toHaveLength(1)
    expect(badges[0]).toHaveClass('text-caption', 'bg-accent', 'text-accent-foreground')
    if (wide) {
      const rows = within(screen.getByRole('table')).getAllByRole('row')
      expect(within(rows[2]).getAllByRole('cell')[4]).toHaveTextContent(/^New\s*Public$/)
      expect(within(rows[1]).queryByText('Public')).not.toBeInTheDocument()
    } else {
      const cards = within(screen.getByRole('list', { name: 'Tickets' })).getAllByRole('listitem')
      expect(within(cards[1]).getByText('Public')).toBeInTheDocument()
      expect(within(cards[0]).queryByText('Public')).not.toBeInTheDocument()
    }
  })

  it('AC-006-90 signed out shows no badge', async () => {
    me = null
    renderAt('/tickets')
    await screen.findByRole('link', { name: 'Human issue number 2' })
    expect(screen.queryByText('Public', { selector: 'span' })).not.toBeInTheDocument()
  })

  it.each([true, false])('AC-006-90 shows no badge while sign-in status is loading (desktop %s) (issue #95)', async (wide) => {
    desktop = wide
    meHangs = true
    renderAt('/tickets')
    await screen.findByRole('link', { name: 'Human issue number 2' })
    expect(screen.queryByText('Public', { selector: 'span' })).not.toBeInTheDocument()
  })

  it('AC-006-89 AC-006-86 signed out, show=private sends no request and shows the empty page (issue #95)', async () => {
    me = null
    renderAt('/tickets?tab=all&show=private')
    expect(await screen.findByText('No public tickets yet.')).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: 'All (0)' })).toHaveAttribute('aria-current', 'page')
    expect(listCalls()).toHaveLength(0)
  })

  it('AC-006-89 show=private waits for sign-in status, then asks for private once', async () => {
    renderAt('/tickets?show=private')
    await screen.findByRole('table')
    expect(listCalls().map((u) => u.searchParams.get('visibility'))).toEqual(['private'])
  })

  it.each([
    ['mine', 'My tickets'],
    ['public', 'Public'],
    ['private', 'Not public'],
  ])('AC-006-91 empty view names the Show option (%s)', async (show, label) => {
    total = 0
    renderAt(`/tickets?show=${show}`)
    expect(await screen.findByText('No tickets yet')).toBeInTheDocument()
    expect(screen.getByText(`No tickets in this tab match “${label}”.`)).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
  })

  it('AC-006-91 with q the existing line wins', async () => {
    total = 0
    renderAt('/tickets?show=mine&q=coffee')
    expect(await screen.findByText('Nothing in this tab matches “coffee”.')).toBeInTheDocument()
    expect(screen.queryByText(/No tickets in this tab match/)).not.toBeInTheDocument()
  })

  it('AC-006-16 opening a show link restores the view', async () => {
    renderAt('/tickets?tab=resolved&show=private')
    const menu = await showMenu()
    await screen.findByRole('table')
    expect(menu).toHaveValue('private')
    expect(within(screen.getByRole('navigation', { name: 'Ticket tabs' })).getByRole('link', { name: /Resolved/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(listCalls().at(-1)?.search).toBe('?tab=resolved&page=1&visibility=private')
  })

  it.each([true, false])('AC-006-89 AC-006-90 has no axe violations with the menu and badges, in both themes (desktop %s)', async (wide) => {
    desktop = wide
    const { container } = renderAt('/tickets?tab=all&show=public')
    await showMenu()
    await screen.findByRole('link', { name: 'Human issue number 2' })
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })
})

describe('Ticket Queue: moderation badges (SPEC-006, CHG-038)', () => {
  // Rows 1 to 3 are pending, held and rejected and not public; row 4 is public; rows 5 and 6 are published, not public.
  const statuses = ['pending', 'held', 'rejected', 'published', 'published', 'published'] as const
  const withStatuses = () => {
    total = 6
    patch = (t, i) => ({ ...t, moderation: statuses[i], isPublic: i === 3 })
  }
  const rowsOrCards = (wide: boolean) =>
    wide
      ? within(screen.getByRole('table')).getAllByRole('row').slice(1)
      : within(screen.getByRole('list', { name: 'Tickets' })).getAllByRole('listitem')
  const BADGES = /^(Checking|Pending review|Not approved|Public)$/

  it.each([true, false])('AC-006-95 AC-006-15 rows and cards show Checking, Pending review and Not approved (desktop %s)', async (wide) => {
    desktop = wide
    withStatuses()
    renderAt('/tickets?tab=all&show=mine')
    await screen.findByRole('link', { name: 'Human issue number 6' })
    const items = rowsOrCards(wide)
    const expected = ['Checking', 'Pending review', 'Not approved']
    expected.forEach((label, i) => {
      const badge = within(items[i]).getByText(label, { selector: 'span' })
      expect(badge).toHaveClass('text-caption', 'bg-card', 'text-foreground', 'rounded-full')
      expect(within(items[i]).queryByText('Public', { selector: 'span' })).not.toBeInTheDocument()
      if (wide) expect(within(items[i]).getAllByRole('cell')[4]).toHaveTextContent(new RegExp(`^(New|Awaiting Human Feelings)\\s*${label}$`))
    })
    // Never the state's wording.
    expect(screen.queryByText(/Denied/)).not.toBeInTheDocument()
  })

  it.each([true, false])('AC-006-95 AC-006-90 a public row shows only the Public badge (desktop %s)', async (wide) => {
    desktop = wide
    withStatuses()
    renderAt('/tickets?tab=all')
    await screen.findByRole('link', { name: 'Human issue number 6' })
    const items = rowsOrCards(wide)
    expect(within(items[3]).getAllByText(BADGES, { selector: 'span' }).map((b) => b.textContent)).toEqual(['Public'])
    // Every row has at most one badge.
    for (const it of items) expect(within(it).queryAllByText(BADGES, { selector: 'span' }).length).toBeLessThanOrEqual(1)
  })

  it.each([true, false])("AC-006-95 a published row that isn't public shows no badge (desktop %s)", async (wide) => {
    desktop = wide
    withStatuses()
    renderAt('/tickets?tab=all')
    await screen.findByRole('link', { name: 'Human issue number 6' })
    const items = rowsOrCards(wide)
    expect(within(items[4]).queryByText(BADGES, { selector: 'span' })).not.toBeInTheDocument()
    expect(within(items[5]).queryByText(BADGES, { selector: 'span' })).not.toBeInTheDocument()
  })

  it.each([
    ['signed out', true],
    ['signed out', false],
    ['loading', true],
    ['loading', false],
  ])('AC-006-95 %s shows no moderation badge (desktop %s)', async (mode, wide) => {
    desktop = wide
    withStatuses()
    if (mode === 'signed out') me = null
    else meHangs = true
    renderAt('/tickets?tab=all')
    await screen.findByRole('link', { name: 'Human issue number 6' })
    for (const label of ['Checking', 'Pending review', 'Not approved', 'Public']) {
      expect(screen.queryByText(label, { selector: 'span' })).not.toBeInTheDocument()
    }
  })

  it.each([true, false])('AC-006-95 an unknown or missing moderation shows no badge (desktop %s)', async (wide) => {
    desktop = wide
    total = 3
    const values = [undefined, 'spicy', 'constructor']
    patch = (t, i) => ({ ...t, isPublic: false, moderation: values[i] as QueueItem['moderation'] })
    renderAt('/tickets?tab=all')
    await screen.findByRole('link', { name: 'Human issue number 3' })
    for (const it of rowsOrCards(wide)) {
      expect(within(it).queryByText(BADGES, { selector: 'span' })).not.toBeInTheDocument()
      expect(within(it).queryByText(/spicy|constructor|function/i)).not.toBeInTheDocument()
    }
  })

  it.each([true, false])('AC-006-95 signed-in queue with moderation badges has no axe violations, in both themes (desktop %s)', async (wide) => {
    desktop = wide
    withStatuses()
    const { container } = renderAt('/tickets?tab=all&show=mine')
    await screen.findByText('Not approved', { selector: 'span' })
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })
})

describe('Ticket Queue: the Sort menu (SPEC-006, CHG-046)', () => {
  const sortMenu = () => screen.findByRole('combobox', { name: 'Sort' })

  it.each([true, false])('AC-006-107 the Sort menu has three options in order, signed in and out (signed in %s)', async (signedIn) => {
    if (!signedIn) me = null
    renderAt('/tickets')
    await screen.findByRole('table')
    const menu = await sortMenu()
    expect(menu.tagName).toBe('SELECT')
    expect(within(menu).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Newest first',
      'Oldest first',
      'Highest priority',
    ])
    expect(menu).toHaveValue('newest')
    // Last in the menu row, after the Priority menu (AC-006-129).
    expect(within(screen.getByTestId('queue-menus')).getAllByRole('combobox').at(-1)).toBe(menu)
    const show = screen.queryByRole('combobox', { name: 'Show' })
    if (signedIn) {
      expect(show!.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    } else {
      expect(show).not.toBeInTheDocument()
    }
    expect(listCalls().at(-1)?.searchParams.has('sort')).toBe(false)
  })

  it.each([
    ['', null, 'newest'],
    ['&sort=oldest', 'oldest', 'oldest'],
    ['&sort=priority', 'priority', 'priority'],
  ])('AC-006-107 each sort sends its parameter (%s)', async (sort, sent, shown) => {
    renderAt(`/tickets?tab=all${sort}`)
    await screen.findByRole('table')
    expect(listCalls().at(-1)?.searchParams.get('sort')).toBe(sent)
    expect(await sortMenu()).toHaveValue(shown)
  })

  it('AC-006-107 choosing a sort updates the URL, resets the page and keeps focus', async () => {
    const user = userEvent.setup()
    total = 45
    renderAt('/tickets?tab=all&q=coffee&show=public&page=2')
    const menu = await sortMenu()
    await screen.findByRole('table')
    await user.selectOptions(menu, 'Highest priority')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=public&sort=priority'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&q=coffee&visibility=public&sort=priority'))
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveFocus()
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveValue('priority')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Oldest first')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=public&sort=oldest'))
    await waitFor(() => expect(listCalls().at(-1)?.searchParams.get('sort')).toBe('oldest'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Newest first')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=public'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&q=coffee&visibility=public'))
  })

  it('AC-006-107 choosing a sort is a new history entry, and Show and Sort keep each other', async () => {
    const user = userEvent.setup()
    renderAt('/tickets?tab=all')
    await screen.findByRole('table')
    await user.selectOptions(await sortMenu(), 'Oldest first')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&sort=oldest'))
    await act(async () => {
      await go(-1)
    })
    await waitFor(() => expect(location).toBe('/tickets?tab=all'))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveValue('newest'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Oldest first')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&sort=oldest'))
    // Show after sort keeps it; sort after show keeps show.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show' }), 'My tickets')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&show=mine&sort=oldest'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Highest priority')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&show=mine&sort=priority'))
  })

  it('AC-006-107 tab links, pagination, the filter and Show keep sort', async () => {
    const user = userEvent.setup()
    total = 45
    renderAt('/tickets?sort=oldest')
    await screen.findByRole('table')
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: /Resolved/ })).toHaveAttribute('href', '/tickets?tab=resolved&sort=oldest')
    const nav = screen.getByRole('navigation', { name: 'Pagination' })
    expect(within(nav).getByRole('link', { name: 'Page 2' })).toHaveAttribute('href', '/tickets?sort=oldest&page=2')
    await user.type(screen.getByLabelText('Filter tickets'), 'coffee')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await waitFor(() => expect(location).toBe('/tickets?q=coffee&sort=oldest'))
    await user.clear(screen.getByLabelText('Filter tickets'))
    await waitFor(() => expect(location).toBe('/tickets?sort=oldest'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show' }), 'Public')
    await waitFor(() => expect(location).toBe('/tickets?show=public&sort=oldest'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=open&page=1&visibility=public&sort=oldest'))
  })

  it('AC-006-107 an unknown sort is Newest first and isn\'t sent', async () => {
    renderAt('/tickets?sort=bogus')
    const menu = await sortMenu()
    await screen.findByRole('table')
    expect(menu).toHaveValue('newest')
    expect(listCalls().every((u) => !u.searchParams.has('sort'))).toBe(true)
    expect(screen.queryByText('bogus')).not.toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: /Resolved/ })).toHaveAttribute('href', '/tickets?tab=resolved')
  })

  it('AC-006-107 Load more appends pages in the chosen order', async () => {
    const user = userEvent.setup()
    desktop = false
    total = 45
    renderAt('/tickets?sort=priority&page=2')
    const list = await screen.findByRole('list', { name: 'Tickets' })
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(40))
    expect(listCalls().map((u) => [u.searchParams.get('page'), u.searchParams.get('sort')])).toEqual([
      ['1', 'priority'],
      ['2', 'priority'],
    ])
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(45))
    expect(location).toBe('/tickets?sort=priority&page=3')
    expect(listCalls().map((u) => u.searchParams.get('sort'))).toEqual(['priority', 'priority', 'priority'])
    // A new sort starts again from page 1.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Oldest first')
    await waitFor(() => expect(location).toBe('/tickets?sort=oldest'))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Tickets' })).getAllByRole('listitem')).toHaveLength(20))
    expect(listCalls().at(-1)?.search).toBe('?tab=open&page=1&sort=oldest')
  })

  it.each([
    [true, 'light'],
    [true, 'dark'],
    [false, 'light'],
    [false, 'dark'],
  ])('AC-006-107 has no axe violations with the menu shown (desktop %s, %s)', async (wide, theme) => {
    desktop = wide
    document.documentElement.classList.toggle('dark', theme === 'dark')
    try {
      const { container, unmount } = renderAt('/tickets?tab=all&sort=priority')
      await sortMenu()
      await screen.findByRole('link', { name: 'Human issue number 1' })
      expect(await axe(container)).toHaveNoViolations()
      unmount()
      me = null
      const out = renderAt('/tickets?tab=all&sort=priority')
      await sortMenu()
      await screen.findByRole('link', { name: 'Human issue number 1' })
      expect(await axe(out.container)).toHaveNoViolations()
    } finally {
      document.documentElement.classList.remove('dark')
    }
  })
})

describe('Ticket Queue: the Type and Priority menus (SPEC-006, CHG-054)', () => {
  const typeMenu = () => screen.findByRole('combobox', { name: 'Type' })
  const priorityMenu = () => screen.findByRole('combobox', { name: 'Priority' })

  it.each([true, false])(
    'AC-006-129 the Type and Priority menus have their options in order, signed in and out (signed in %s)',
    async (signedIn) => {
      if (!signedIn) me = null
      renderAt('/tickets')
      await screen.findByRole('table')
      const type = await typeMenu()
      const priority = await priorityMenu()
      expect(type.tagName).toBe('SELECT')
      expect(priority.tagName).toBe('SELECT')
      expect(within(type).getAllByRole('option').map((o) => o.textContent)).toEqual([
        'All types',
        'Incident',
        'Service Request',
        'Problem',
        'Change',
      ])
      expect(within(priority).getAllByRole('option').map((o) => o.textContent)).toEqual([
        'All priorities',
        'P1 · Critical',
        'P2 · High',
        'P3 · Moderate',
        'P4 · Low',
      ])
      expect(type).toHaveValue('')
      expect(priority).toHaveValue('')
      const call = listCalls().at(-1)!
      expect(call.searchParams.has('type') || call.searchParams.has('priority')).toBe(false)
    },
  )

  it.each([true, false])('AC-006-129 the menus come in order above the filter input (signed in %s)', async (signedIn) => {
    if (!signedIn) me = null
    renderAt('/tickets')
    await screen.findByRole('table')
    await typeMenu()
    const row = screen.getByTestId('queue-menus')
    const names = within(row)
      .getAllByRole('combobox')
      .map((c) => c.getAttribute('id') && document.querySelector(`label[for="${c.id}"]`)?.textContent)
    expect(names).toEqual(signedIn ? ['Show', 'Type', 'Priority', 'Sort'] : ['Type', 'Priority', 'Sort'])
    expect(row.className).toContain('flex-wrap')
    const filter = screen.getByLabelText('Filter tickets')
    expect(row).not.toContainElement(filter)
    expect(row.compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each([
    ['', null, null, '', ''],
    ['&type=incident', 'incident', null, 'incident', ''],
    ['&type=request', 'request', null, 'request', ''],
    ['&type=problem', 'problem', null, 'problem', ''],
    ['&type=change', 'change', null, 'change', ''],
    ['&priority=P1', null, 'P1', '', 'P1'],
    ['&priority=P2', null, 'P2', '', 'P2'],
    ['&priority=P3', null, 'P3', '', 'P3'],
    ['&priority=P4', null, 'P4', '', 'P4'],
    ['&type=change&priority=P1', 'change', 'P1', 'change', 'P1'],
  ])('AC-006-129 each option sends its parameter (%s)', async (query, type, priority, shownType, shownPriority) => {
    renderAt(`/tickets?tab=all${query}`)
    await screen.findByRole('table')
    const call = listCalls().at(-1)!
    expect(call.searchParams.get('type')).toBe(type)
    expect(call.searchParams.get('priority')).toBe(priority)
    expect(await typeMenu()).toHaveValue(shownType)
    expect(await priorityMenu()).toHaveValue(shownPriority)
  })

  it('AC-006-129 choosing a type or priority updates the URL, resets the page and keeps focus', async () => {
    const user = userEvent.setup()
    total = 45
    renderAt('/tickets?tab=all&q=coffee&show=public&sort=oldest&page=2')
    await screen.findByRole('table')
    await user.selectOptions(await typeMenu(), 'Change')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=public&type=change&sort=oldest'))
    await waitFor(() =>
      expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&q=coffee&visibility=public&sort=oldest&type=change'),
    )
    expect(screen.getByRole('combobox', { name: 'Type' })).toHaveFocus()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'P1 · Critical')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=public&type=change&priority=P1&sort=oldest'))
    await waitFor(() => expect(listCalls().at(-1)?.searchParams.get('priority')).toBe('P1'))
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveFocus()
    // A new history entry each time.
    await act(async () => {
      await go(-1)
    })
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=public&type=change&sort=oldest'))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveValue(''))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'All types')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&q=coffee&show=public&sort=oldest'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&q=coffee&visibility=public&sort=oldest'))
  })

  it('AC-006-129 tab links, pagination, the filter, Show and Sort keep type and priority', async () => {
    const user = userEvent.setup()
    total = 45
    renderAt('/tickets?type=problem&priority=P2')
    await screen.findByRole('table')
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: /Resolved/ })).toHaveAttribute(
      'href',
      '/tickets?tab=resolved&type=problem&priority=P2',
    )
    const nav = screen.getByRole('navigation', { name: 'Pagination' })
    expect(within(nav).getByRole('link', { name: 'Page 2' })).toHaveAttribute('href', '/tickets?type=problem&priority=P2&page=2')
    await user.type(screen.getByLabelText('Filter tickets'), 'coffee')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await waitFor(() => expect(location).toBe('/tickets?q=coffee&type=problem&priority=P2'))
    await user.clear(screen.getByLabelText('Filter tickets'))
    await waitFor(() => expect(location).toBe('/tickets?type=problem&priority=P2'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show' }), 'My tickets')
    await waitFor(() => expect(location).toBe('/tickets?show=mine&type=problem&priority=P2'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Highest priority')
    await waitFor(() => expect(location).toBe('/tickets?show=mine&type=problem&priority=P2&sort=priority'))
    await waitFor(() =>
      expect(listCalls().at(-1)?.search).toBe('?tab=open&page=1&mine=true&sort=priority&type=problem&priority=P2'),
    )
  })

  it("AC-006-129 unknown type and priority are All and aren't sent", async () => {
    renderAt('/tickets?type=bogus&priority=p1')
    await screen.findByRole('table')
    expect(await typeMenu()).toHaveValue('')
    expect(await priorityMenu()).toHaveValue('')
    expect(listCalls().every((u) => !u.searchParams.has('type') && !u.searchParams.has('priority'))).toBe(true)
    expect(screen.queryByText('bogus')).not.toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: /Resolved/ })).toHaveAttribute('href', '/tickets?tab=resolved')
  })

  it('AC-006-129 Load more appends pages with the filters', async () => {
    const user = userEvent.setup()
    desktop = false
    total = 45
    renderAt('/tickets?type=change&priority=P1&page=2')
    const list = await screen.findByRole('list', { name: 'Tickets' })
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(40))
    const sent = () => listCalls().map((u) => [u.searchParams.get('page'), u.searchParams.get('type'), u.searchParams.get('priority')])
    expect(sent()).toEqual([
      ['1', 'change', 'P1'],
      ['2', 'change', 'P1'],
    ])
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(45))
    expect(location).toBe('/tickets?type=change&priority=P1&page=3')
    expect(sent().at(-1)).toEqual(['3', 'change', 'P1'])
    // A new filter starts again from page 1.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'P2 · High')
    await waitFor(() => expect(location).toBe('/tickets?type=change&priority=P2'))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Tickets' })).getAllByRole('listitem')).toHaveLength(20))
    expect(listCalls().at(-1)?.search).toBe('?tab=open&page=1&type=change&priority=P2')
  })

  it.each([
    [true, 'light'],
    [true, 'dark'],
    [false, 'light'],
    [false, 'dark'],
  ])('AC-006-129 has no axe violations with every menu shown (desktop %s, %s)', async (wide, theme) => {
    desktop = wide
    document.documentElement.classList.toggle('dark', theme === 'dark')
    try {
      const { container, unmount } = renderAt('/tickets?tab=all&type=change&priority=P1')
      await screen.findByRole('combobox', { name: 'Show' })
      await typeMenu()
      await screen.findByRole('link', { name: 'Human issue number 1' })
      expect(await axe(container)).toHaveNoViolations()
      unmount()
      me = null
      const out = renderAt('/tickets?tab=all&type=change&priority=P1')
      await priorityMenu()
      await screen.findByRole('link', { name: 'Human issue number 1' })
      expect(await axe(out.container)).toHaveNoViolations()
    } finally {
      document.documentElement.classList.remove('dark')
    }
  })

  it.each(['', '&show=mine'])(
    'AC-006-130 signed in, an empty filtered view says no tickets match these filters (%s)',
    async (show) => {
      total = 0
      const { unmount } = renderAt(`/tickets?type=change${show}`)
      expect(await screen.findByText('No tickets yet')).toBeInTheDocument()
      expect(screen.getByText('No tickets in this tab match these filters.')).toBeInTheDocument()
      expect(screen.queryByText(/match “/)).not.toBeInTheDocument()
      unmount()
      renderAt(`/tickets?priority=P4${show}`)
      expect(await screen.findByText('No tickets in this tab match these filters.')).toBeInTheDocument()
    },
  )

  it('AC-006-130 with q the existing line wins', async () => {
    total = 0
    renderAt('/tickets?type=change&priority=P1&q=coffee')
    expect(await screen.findByText('Nothing in this tab matches “coffee”.')).toBeInTheDocument()
    expect(screen.queryByText('No tickets in this tab match these filters.')).not.toBeInTheDocument()
  })

  it('AC-006-130 signed out, an empty filtered view says no matching public tickets', async () => {
    me = null
    total = 0
    const { container } = renderAt('/tickets?tab=all&type=incident&q=coffee')
    expect(await screen.findByText('No matching public tickets.')).toBeInTheDocument()
    expect(screen.getByText('No public tickets in this tab match these filters.')).toBeInTheDocument()
    expect(screen.queryByText('No public tickets yet.')).not.toBeInTheDocument()
    expect(screen.getByTestId('queue-empty-mascot')).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
    expect(await axe(container)).toHaveNoViolations()
  })

  const AGENT = { name: 'Andy Agent', email: 'agent@hhd.local', roles: ['employee'] }
  const assigneeMenu = () => screen.findByRole('combobox', { name: 'Assignee' })
  const menuNames = () =>
    within(screen.getByTestId('queue-menus'))
      .getAllByRole('combobox')
      .map((c) => document.querySelector(`label[for="${c.id}"]`)?.textContent)

  it('AC-006-139 Agents see the Assignee menu after Show', async () => {
    me = AGENT
    renderAt('/tickets?tab=all')
    await screen.findByRole('table')
    const menu = await assigneeMenu()
    expect(menuNames()).toEqual(['Show', 'Assignee', 'Type', 'Priority', 'Sort'])
    expect(within(menu).getAllByRole('option').map((o) => [o.getAttribute('value'), o.textContent])).toEqual([
      ['', 'Anyone'],
      ['me', 'Assigned to me'],
      ['none', 'Unassigned'],
    ])
    expect(menu).toHaveValue('')
    expect(listCalls().every((u) => !u.searchParams.has('assignee'))).toBe(true)
  })

  it.each([['user'], ['moderator'], ['admin'], [null]])('AC-006-139 others see no menu and send no assignee (%s)', async (role) => {
    me = role ? { ...ME, roles: [role] } : null
    renderAt('/tickets?tab=all&assignee=me')
    await screen.findByRole('table')
    await typeMenu()
    expect(screen.queryByRole('combobox', { name: 'Assignee' })).toBeNull()
    expect(listCalls().length).toBeGreaterThan(0)
    expect(listCalls().every((u) => !u.searchParams.has('assignee'))).toBe(true)
  })

  it('AC-006-139 choosing updates the URL and keeps focus', async () => {
    const user = userEvent.setup()
    me = AGENT
    total = 45
    renderAt('/tickets?tab=all&type=change&page=2')
    await screen.findByRole('table')
    await user.selectOptions(await assigneeMenu(), 'Assigned to me')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&assignee=me&type=change'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&type=change&assignee=me'))
    expect(screen.getByRole('combobox', { name: 'Assignee' })).toHaveFocus()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'Unassigned')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&assignee=none&type=change'))
    await act(async () => {
      await go(-1)
    })
    await waitFor(() => expect(location).toBe('/tickets?tab=all&assignee=me&type=change'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'Anyone')
    await waitFor(() => expect(location).toBe('/tickets?tab=all&type=change'))
  })

  it('AC-006-139 links and other menus keep assignee', async () => {
    const user = userEvent.setup()
    me = AGENT
    total = 45
    renderAt('/tickets?assignee=none')
    await screen.findByRole('table')
    await assigneeMenu()
    const tabs = screen.getByRole('navigation', { name: 'Ticket tabs' })
    expect(within(tabs).getByRole('link', { name: /Resolved/ })).toHaveAttribute('href', '/tickets?tab=resolved&assignee=none')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'P1 · Critical')
    await waitFor(() => expect(location).toBe('/tickets?assignee=none&priority=P1'))
    await waitFor(() => expect(listCalls().at(-1)?.searchParams.get('assignee')).toBe('none'))
  })

  it('AC-006-139 unknown values are Anyone', async () => {
    me = AGENT
    renderAt('/tickets?tab=all&assignee=agent-2')
    await screen.findByRole('table')
    expect(await assigneeMenu()).toHaveValue('')
    expect(listCalls().every((u) => !u.searchParams.has('assignee'))).toBe(true)
  })

  it('AC-006-139 empty filtered list line', async () => {
    me = AGENT
    total = 0
    renderAt('/tickets?tab=all&assignee=me')
    expect(await screen.findByText('No tickets in this tab match these filters.')).toBeInTheDocument()
  })

  it.each([
    [true, 'light'],
    [true, 'dark'],
    [false, 'light'],
    [false, 'dark'],
  ])('AC-006-139 has no axe violations with every menu shown (desktop %s, %s)', async (wide, theme) => {
    me = AGENT
    desktop = wide
    document.documentElement.classList.toggle('dark', theme === 'dark')
    try {
      const { container } = renderAt('/tickets?tab=all&assignee=me&type=change&priority=P1')
      await assigneeMenu()
      await screen.findByRole('link', { name: 'Human issue number 1' })
      expect(await axe(container)).toHaveNoViolations()
    } finally {
      document.documentElement.classList.remove('dark')
    }
  })
})

describe('Ticket Queue: the assignee (SPEC-006, CHG-059)', () => {
  const readings: Pick<QueueItem, 'assignee' | 'assigneeName'>[] = [
    { assignee: 'you', assigneeName: 'Andy Agent' },
    { assignee: 'agent', assigneeName: 'Olga Other' },
    { assignee: 'agent', assigneeName: null },
    { assignee: null, assigneeName: null },
  ]
  const withReadings = () => {
    total = readings.length
    patch = (t, i) => ({ ...t, ...readings[i] })
  }
  const rows = async () => {
    const table = await screen.findByRole('table')
    return within(table).getAllByRole('row').slice(1)
  }
  const cards = async () => within(await screen.findByRole('list', { name: 'Tickets' })).getAllByRole('listitem')
  const assigneeCell = (row: HTMLElement) => within(row).getAllByRole('cell')[5]
  const assigneeLine = (card: HTMLElement) => within(card).getByText('Assignee:').parentElement as HTMLElement

  it('AC-006-142 desktop has an Assignee column after State', async () => {
    withReadings()
    renderAt('/tickets')
    const table = await screen.findByRole('table')
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers.indexOf('Assignee')).toBe(headers.indexOf('State') + 1)
    expect(headers.indexOf('Created')).toBe(headers.indexOf('Assignee') + 1)
    expect(within(table).getByRole('columnheader', { name: 'Assignee' })).toHaveAttribute('scope', 'col')
  })

  it.each([true, false])('AC-006-142 each reading: You, a name, An Agent, Unassigned (desktop %s)', async (wide) => {
    desktop = wide
    withReadings()
    renderAt('/tickets')
    const texts = wide
      ? (await rows()).map((r) => assigneeCell(r).textContent)
      : (await cards()).map((c) => assigneeLine(c).textContent)
    const want = ['You', 'Olga Other', 'An Agent', 'Unassigned']
    expect(texts).toEqual(wide ? want : want.map((w) => `Assignee: ${w}`))
  })

  it('AC-006-142 You is medium weight and Unassigned is muted', async () => {
    withReadings()
    renderAt('/tickets')
    const cells = (await rows()).map(assigneeCell)
    expect(within(cells[0]).getByText('You')).toHaveClass('text-label')
    for (const [i, text] of [[1, 'Olga Other'], [2, 'An Agent']] as const) {
      const el = within(cells[i]).getByText(text)
      expect(el).toHaveClass('text-small')
      expect(el).not.toHaveClass('text-muted-foreground')
    }
    const un = within(cells[3]).getByText('Unassigned')
    expect(un).toHaveClass('text-small')
    expect(un).toHaveClass('text-muted-foreground')
  })

  it('AC-006-142 cards show Assignee between the state and the time', async () => {
    desktop = false
    withReadings()
    renderAt('/tickets')
    const card = (await cards())[0]
    expect(card.textContent).toMatch(/Awaiting Human Feelings.*Assignee: You.*2026-12-01 09:14 UTC/)
    const line = assigneeLine(card)
    expect(line).toHaveClass('text-caption')
    expect(within(line).getByText('Assignee:')).toHaveClass('text-muted-foreground')
    expect(within(line).getByText('You')).toHaveClass('text-label')
    expect(within(assigneeLine((await cards())[3])).getByText('Unassigned')).toHaveClass('text-muted-foreground')
  })

  it.each([true, false])('AC-006-142 a missing field reads Unassigned (desktop %s)', async (wide) => {
    desktop = wide
    renderAt('/tickets')
    if (wide) {
      for (const r of await rows()) expect(assigneeCell(r)).toHaveTextContent('Unassigned')
    } else {
      for (const c of await cards()) expect(assigneeLine(c)).toHaveTextContent('Assignee: Unassigned')
    }
  })

  it.each([true, false])('AC-006-142 a name with markup renders as text (desktop %s)', async (wide) => {
    desktop = wide
    total = 1
    patch = (t) => ({ ...t, assignee: 'agent', assigneeName: '<img src=x onerror=alert(1)>Admin' })
    const { container } = renderAt('/tickets')
    expect(await screen.findByText('<img src=x onerror=alert(1)>Admin')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it.each([true, false])('AC-006-142 a long name wraps (desktop %s)', async (wide) => {
    desktop = wide
    total = 1
    const long = 'Bartholomew'.repeat(12)
    patch = (t) => ({ ...t, assignee: 'agent', assigneeName: long })
    renderAt('/tickets')
    const el = await screen.findByText(long)
    expect(el).toHaveClass('break-words')
    expect(el.textContent).toBe(long)
    expect(el.closest('td') ?? el).not.toHaveClass('whitespace-nowrap')
  })

  it.each([true, false])('AC-006-142 the assignee is text, not a link or control (desktop %s)', async (wide) => {
    desktop = wide
    withReadings()
    renderAt('/tickets')
    const places = wide ? (await rows()).map(assigneeCell) : (await cards()).map(assigneeLine)
    for (const p of places) {
      expect(within(p).queryByRole('link')).toBeNull()
      expect(within(p).queryByRole('button')).toBeNull()
    }
  })

  it('AC-006-142 no horizontal scroll at 390 px', async () => {
    desktop = false
    total = 1
    patch = (t) => ({ ...t, assignee: 'agent', assigneeName: 'Bartholomew'.repeat(12) })
    renderAt('/tickets')
    const line = assigneeLine((await cards())[0])
    // The card's last line wraps, and the name may break anywhere, so nothing forces the card wider than 390 px.
    expect(line.parentElement).toHaveClass('flex-wrap')
    expect(line).toHaveClass('min-w-0')
    expect(within(line).getByText('Bartholomew'.repeat(12))).toHaveClass('break-words')
  })

  it.each([true, false])('AC-006-142 has no axe violations, in both themes (desktop %s)', async (wide) => {
    desktop = wide
    withReadings()
    const { container } = renderAt('/tickets')
    await screen.findAllByText('You')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })
})

describe('Ticket Queue: Clear filters (SPEC-006, CHG-077)', () => {
  const AGENT = { name: 'Andy Agent', email: 'agent@hhd.local', roles: ['employee'] }
  const rowButton = () => within(screen.getByTestId('queue-menus')).queryByRole('button', { name: 'Clear filters' })
  const panelButton = () => within(screen.getByRole('region', { name: 'Tickets' })).queryByRole('button', { name: 'Clear filters' })

  it.each(['/tickets', '/tickets?tab=resolved', '/tickets?sort=oldest'])('AC-006-144 no button without a filter (%s)', async (path) => {
    me = AGENT
    renderAt(path)
    await screen.findByRole('table')
    await screen.findByRole('combobox', { name: 'Assignee' })
    expect(rowButton()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it.each([
    ['q=printer', ME],
    ['show=public', ME],
    ['type=incident', ME],
    ['priority=P1', ME],
    ['assignee=me', AGENT],
    ['type=change', null],
    ['show=public', null],
  ])('AC-006-144 each applied filter shows the button (%s)', async (query, who) => {
    me = who
    renderAt(`/tickets?tab=all&${query}`)
    await screen.findByRole('table')
    await waitFor(() => expect(rowButton()).toBeInTheDocument())
  })

  it.each([
    ['type=bogus', ME],
    ['priority=p1', ME],
    ['show=everything', ME],
    ['assignee=me', ME],
    ['assignee=me', null],
    ['assignee=agent-2', AGENT],
  ])("AC-006-144 ignored values don't show the button (%s)", async (query, who) => {
    me = who
    renderAt(`/tickets?tab=all&${query}`)
    await screen.findByRole('table')
    await screen.findByRole('combobox', { name: 'Type' })
    expect(rowButton()).toBeNull()
  })

  it("AC-006-144 the button is last in the menu row and doesn't submit", async () => {
    const user = userEvent.setup()
    renderAt('/tickets?tab=all&type=incident')
    await screen.findByRole('table')
    const row = screen.getByTestId('queue-menus')
    const button = await waitFor(() => rowButton()!)
    expect(button.tagName).toBe('BUTTON')
    expect(button).toHaveAttribute('type', 'button')
    expect(button.textContent).toBe('Clear filters')
    expect(row.lastElementChild).toBe(button)
    const sort = screen.getByRole('combobox', { name: 'Sort' })
    expect(sort.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.type(screen.getByLabelText('Filter tickets'), 'typed')
    await user.click(button)
    await waitFor(() => expect(location).toBe('/tickets?tab=all'))
    expect(listCalls().every((u) => u.searchParams.get('q') !== 'typed')).toBe(true)
  })

  it.each([
    [AGENT, '/tickets?tab=all&q=printer&show=public&assignee=me&type=incident&priority=P1&page=2'],
    [ME, '/tickets?tab=all&q=printer&show=public&assignee=me&type=incident&priority=P1&page=2'],
  ])('AC-006-144 clearing removes every filter from the URL and the request (%o)', async (who, path) => {
    const user = userEvent.setup()
    me = who
    total = 45
    renderAt(path)
    await screen.findByRole('table')
    await user.click(await waitFor(() => rowButton()!))
    await waitFor(() => expect(location).toBe('/tickets?tab=all'))
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1'))
    for (const p of ['q', 'visibility', 'mine', 'assignee', 'type', 'priority']) {
      expect(listCalls().at(-1)!.searchParams.has(p)).toBe(false)
    }
    await waitFor(() => expect(rowButton()).toBeNull())
  })

  it.each([
    ['/tickets?tab=resolved&sort=oldest&type=change', '/tickets?tab=resolved&sort=oldest'],
    ['/tickets?q=printer', '/tickets'],
    ['/tickets?sort=oldest&priority=P2', '/tickets?sort=oldest'],
  ])('AC-006-144 clearing keeps the tab and Sort (%s)', async (from, to) => {
    const user = userEvent.setup()
    renderAt(from)
    await screen.findByRole('table')
    await user.click(await waitFor(() => rowButton()!))
    await waitFor(() => expect(location).toBe(to))
  })

  it('AC-006-144 clearing empties typed text', async () => {
    const user = userEvent.setup()
    renderAt('/tickets?tab=all&q=printer')
    await screen.findByRole('table')
    const field = screen.getByLabelText('Filter tickets')
    expect(field).toHaveValue('printer')
    await user.type(field, ' and more')
    await user.click(rowButton()!)
    await waitFor(() => expect(location).toBe('/tickets?tab=all'))
    expect(field).toHaveValue('')
  })

  it('AC-006-144 typed text alone is cleared too (applied filter elsewhere)', async () => {
    const user = userEvent.setup()
    renderAt('/tickets?type=change')
    await screen.findByRole('table')
    const field = screen.getByLabelText('Filter tickets')
    await user.type(field, 'unsent')
    await user.click(rowButton()!)
    await waitFor(() => expect(location).toBe('/tickets'))
    expect(field).toHaveValue('')
  })

  it('AC-006-144 one press loads the list once', async () => {
    const user = userEvent.setup()
    me = AGENT
    renderAt('/tickets?tab=all&q=printer&show=public&assignee=me&type=incident&priority=P1')
    await screen.findByRole('table')
    const button = await waitFor(() => rowButton()!)
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(0))
    const before = listCalls().length
    await user.click(button)
    await waitFor(() => expect(location).toBe('/tickets?tab=all'))
    await screen.findByRole('table')
    await waitFor(() => expect(listCalls().length).toBe(before + 1))
    await new Promise((r) => setTimeout(r, 50))
    expect(listCalls().length).toBe(before + 1)
  })

  it.each([
    [ME, 'Show'],
    [null, 'Type'],
  ])('AC-006-144 focus moves to the first menu (%o)', async (who, menu) => {
    const user = userEvent.setup()
    me = who
    renderAt('/tickets?tab=all&type=incident')
    await screen.findByRole('table')
    await user.click(await waitFor(() => rowButton()!))
    await waitFor(() => expect(location).toBe('/tickets?tab=all'))
    await waitFor(() => expect(screen.getByRole('combobox', { name: menu })).toHaveFocus())
  })

  it('AC-006-144 Back restores the filters', async () => {
    const user = userEvent.setup()
    renderAt('/tickets?tab=all&type=incident&q=printer')
    await screen.findByRole('table')
    await user.click(await waitFor(() => rowButton()!))
    await waitFor(() => expect(location).toBe('/tickets?tab=all'))
    await act(async () => {
      await go(-1)
    })
    await waitFor(() => expect(location).toBe('/tickets?tab=all&type=incident&q=printer'))
    expect(screen.getByRole('combobox', { name: 'Type' })).toHaveValue('incident')
    expect(screen.getByLabelText('Filter tickets')).toHaveValue('printer')
    await waitFor(() => expect(rowButton()).toBeInTheDocument())
  })

  it.each([
    [true, 'light'],
    [true, 'dark'],
    [false, 'light'],
    [false, 'dark'],
  ])('AC-006-144 has no axe violations with the button shown (desktop %s, %s)', async (wide, theme) => {
    me = AGENT
    desktop = wide
    document.documentElement.classList.toggle('dark', theme === 'dark')
    try {
      const { container } = renderAt('/tickets?tab=all&assignee=me&type=change&priority=P1')
      await screen.findByRole('link', { name: 'Human issue number 1' })
      await waitFor(() => expect(rowButton()).toBeInTheDocument())
      expect(await axe(container)).toHaveNoViolations()
    } finally {
      document.documentElement.classList.remove('dark')
    }
  })

  it.each([
    [ME, 'q=printer', 'Nothing in this tab matches “printer”.'],
    [ME, 'show=public', 'No tickets in this tab match “Public”.'],
    [ME, 'type=change&priority=P1', 'No tickets in this tab match these filters.'],
    [AGENT, 'assignee=me', 'No tickets in this tab match these filters.'],
    [null, 'q=printer', 'No public tickets yet.'],
    [null, 'type=change&priority=P1', 'No matching public tickets.'],
  ])('AC-006-145 a filtered empty panel offers Clear filters before Submit a Ticket (%o %s)', async (who, query, line) => {
    me = who
    total = 0
    const { container } = renderAt(`/tickets?tab=all&${query}`)
    await waitFor(() => expect(container.textContent).toContain(line))
    const region = screen.getByRole('region', { name: 'Tickets' })
    const clear = await waitFor(() => panelButton()!)
    const submit = within(region).getByRole('link', { name: 'Submit a Ticket' })
    expect(clear).toHaveAttribute('type', 'button')
    expect(clear.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each([
    [ME, '/tickets'],
    [null, '/tickets'],
    [ME, '/tickets?tab=resolved&sort=oldest'],
  ])('AC-006-145 an unfiltered empty panel has no Clear filters (%o %s)', async (who, path) => {
    me = who
    total = 0
    renderAt(path)
    await within(screen.getByRole('region', { name: 'Tickets' })).findByRole('link', { name: 'Submit a Ticket' })
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it.each([
    [ME, 'Show'],
    [null, 'Type'],
  ])("AC-006-145 the panel's button clears like the row's (%o)", async (who, menu) => {
    const user = userEvent.setup()
    me = who
    total = 0
    renderAt('/tickets?tab=all&sort=oldest&type=change&priority=P1&q=nothing')
    await within(screen.getByRole('region', { name: 'Tickets' })).findByRole('link', { name: 'Submit a Ticket' })
    await user.click(await waitFor(() => panelButton()!))
    await waitFor(() => expect(location).toBe('/tickets?tab=all&sort=oldest'))
    expect(screen.getByLabelText('Filter tickets')).toHaveValue('')
    await waitFor(() => expect(listCalls().at(-1)?.search).toBe('?tab=all&page=1&sort=oldest'))
    await waitFor(() => expect(screen.getByRole('combobox', { name: menu })).toHaveFocus())
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })
})

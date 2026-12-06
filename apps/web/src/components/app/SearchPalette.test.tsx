import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppShell } from '@/components/app/AppShell'
import { SearchPalette } from '@/components/app/SearchPalette'

type Call = { url: string; signal?: AbortSignal | null }

const TICKETS = Array.from({ length: 7 }, (_, i) => ({
  number: `INC000000${i + 1}`,
  type: 'incident',
  summary: `Coffee ticket ${i + 1}`,
  priority: 'p3',
  state: i === 0 ? 'in_progress' : 'new',
  createdAt: '2026-12-01T00:00:00Z',
  affectedHuman: 'Dave (Engineer, 3 yrs)',
  contentDeleted: i === 1,
}))
TICKETS[1].summary = ''
const ARTICLES = Array.from({ length: 6 }, (_, i) => ({
  number: `KB000000${i + 1}`,
  title: `Coffee article ${i + 1}`,
  category: 'hardware',
  summary: 's',
  views: 1,
}))

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** Stubs fetch; `handler` may return a Response or a promise of one. Every call is recorded. */
function stubFetch(handler?: (url: string) => Response | Promise<Response>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, signal: init?.signal })
    if (url === '/api/me') return Promise.resolve(new Response(null, { status: 401 }))
    if (handler) return Promise.resolve(handler(url))
    if (url.startsWith('/api/tickets')) return Promise.resolve(json({ tickets: TICKETS, total: 7, page: 1, pageSize: 20, counts: {} }))
    if (url.startsWith('/api/kb/articles')) return Promise.resolve(json(ARTICLES))
    return Promise.resolve(json({}, 404))
  })
  return calls
}

function stubWidth(desktop: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: desktop,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function renderPalette(roles?: string[]) {
  const onClose = vi.fn()
  const user = userEvent.setup()
  const view = render(
    <MemoryRouter initialEntries={['/start']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <SearchPalette roles={roles} onClose={onClose} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
  const field = screen.getByRole('combobox')
  return { user, onClose, view, field }
}

/** The shell with the palette closed, for open and focus-return tests. */
function renderShell() {
  const user = userEvent.setup()
  const view = render(
    <MemoryRouter initialEntries={['/start']}>
      <AppShell>
        <button type="button">Page action</button>
        <Where />
      </AppShell>
    </MemoryRouter>,
  )
  const trigger = view.container.querySelector<HTMLButtonElement>('[data-search-trigger]')!
  return { user, view, trigger }
}

const where = () => screen.getByTestId('where').textContent
const options = () => screen.queryAllByRole('option')
const groupNames = () => screen.queryAllByRole('group').map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)
const status = () => within(screen.getByRole('dialog', { name: 'Search' })).getByRole('status')
const searchCalls = (calls: Call[]) => calls.filter((c) => c.url !== '/api/me')

async function typeAndWait(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
  await user.type(field, text)
  await waitFor(() => expect(status()).not.toHaveTextContent(/^$|Searching/))
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.documentElement.classList.remove('dark')
  localStorage.clear()
  sessionStorage.clear()
})

describe('SearchPalette opening (AC-002-22)', () => {
  it('AC-002-22 opens with an empty, focused field', async () => {
    stubFetch()
    stubWidth(true)
    const { user, trigger } = renderShell()
    await user.click(trigger)
    const field = screen.getByRole('combobox')
    expect(field).toHaveFocus()
    expect(field).toHaveValue('')
    await user.type(field, 'cof')
    await user.keyboard('{Escape}')
    await user.click(trigger)
    expect(screen.getByRole('combobox')).toHaveValue('')
    expect(screen.getByRole('combobox')).toHaveFocus()
  })
})

describe('SearchPalette results (AC-002-23)', () => {
  it('AC-002-23 shows pages for an empty query', () => {
    stubFetch()
    renderPalette(['moderator'])
    expect(groupNames()).toEqual(['Pages'])
    expect(options().map((o) => o.textContent)).toEqual([
      'Home',
      'Knowledge Base',
      'Submit a Ticket',
      'Ticket Queue',
      'Moderation',
      'Status',
      'Bot Directory',
    ])
    expect(status()).toHaveTextContent(/^$/)
  })

  it('AC-002-23 shows up to 5 per group in order with See all', async () => {
    const calls = stubFetch()
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'coffee')
    expect(groupNames()).toEqual(['Tickets', 'Knowledge Base'])
    expect(screen.getByRole('group', { name: 'Tickets' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Knowledge Base' })).toBeInTheDocument()
    const [tickets, kb] = screen.getAllByRole('group')
    const ticketOptions = within(tickets).getAllByRole('option')
    expect(ticketOptions).toHaveLength(6)
    expect(ticketOptions[0]).toHaveTextContent('Coffee ticket 1')
    expect(ticketOptions[0]).toHaveTextContent('INC0000001')
    expect(ticketOptions[0]).toHaveTextContent('In Progress')
    expect(ticketOptions[0]).toHaveAttribute('data-path', '/tickets/INC0000001')
    expect(ticketOptions[5]).toHaveTextContent('See all matching tickets')
    expect(ticketOptions[5]).toHaveAttribute('data-path', '/tickets?tab=all&q=coffee')
    const kbOptions = within(kb).getAllByRole('option')
    expect(kbOptions.map((o) => o.textContent?.slice(0, 16))).toEqual([
      'Coffee article 1',
      'Coffee article 2',
      'Coffee article 3',
      'Coffee article 4',
      'Coffee article 5',
      'See all matching',
    ])
    expect(kbOptions[0]).toHaveAttribute('data-path', '/kb/KB0000001')
    expect(kbOptions[5]).toHaveAttribute('data-path', '/kb?q=coffee')
    expect(searchCalls(calls).map((c) => c.url)).toEqual(['/api/tickets?tab=all&page=1&q=coffee', '/api/kb/articles?q=coffee'])
  })

  it('AC-002-23 a deleted ticket shows Ticket text deleted', async () => {
    stubFetch()
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'coffee')
    expect(within(screen.getAllByRole('group')[0]).getAllByRole('option')[1]).toHaveTextContent('Ticket text deleted')
  })

  it('AC-002-23 bots are filtered without a request', async () => {
    const calls = stubFetch((url) =>
      url.startsWith('/api/tickets') ? json({ tickets: [], total: 0, page: 1, pageSize: 20, counts: {} }) : json([]),
    )
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'lint')
    expect(groupNames()).toEqual(['Bots'])
    const [bot] = options()
    expect(bot).toHaveTextContent('Lint Lad')
    expect(bot).toHaveAttribute('data-path', '/bots/lint-lad')
    expect(searchCalls(calls).some((c) => c.url.includes('bot'))).toBe(false)
  })

  it('AC-002-23 makes one request per group per query and none on open', async () => {
    const calls = stubFetch()
    const { user, field } = renderPalette()
    await new Promise((r) => setTimeout(r, 300))
    expect(searchCalls(calls)).toEqual([])
    await user.type(field, 'c')
    await new Promise((r) => setTimeout(r, 300))
    expect(searchCalls(calls)).toEqual([])
    await typeAndWait(user, field, 'offee')
    expect(searchCalls(calls)).toHaveLength(2)
    await new Promise((r) => setTimeout(r, 300))
    expect(searchCalls(calls)).toHaveLength(2)
  })

  it('AC-002-23 waits 250 ms, aborts the previous request and ignores stale responses', async () => {
    const pending: { url: string; resolve: (r: Response) => void }[] = []
    const calls = stubFetch((url) => new Promise<Response>((resolve) => pending.push({ url, resolve })))
    const { user, field } = renderPalette()
    await user.type(field, 'coffee')
    await new Promise((r) => setTimeout(r, 150))
    expect(searchCalls(calls)).toEqual([])
    await waitFor(() => expect(searchCalls(calls)).toHaveLength(2))
    expect(status()).toHaveTextContent('Searching…')
    const first = searchCalls(calls)

    await user.type(field, ' mug')
    await waitFor(() => expect(searchCalls(calls)).toHaveLength(4))
    expect(first.every((c) => c.signal?.aborted)).toBe(true)
    // The old query's answers arrive late and are never shown.
    await act(async () => {
      pending[0].resolve(json({ tickets: TICKETS, total: 7, page: 1, pageSize: 20, counts: {} }))
      pending[1].resolve(json(ARTICLES))
    })
    expect(options()).toHaveLength(0)
    await act(async () => {
      pending[2].resolve(json({ tickets: [TICKETS[2]], total: 1, page: 1, pageSize: 20, counts: {} }))
      pending[3].resolve(json([]))
    })
    await waitFor(() => expect(status()).toHaveTextContent('1 result'))
    expect(options().map((o) => o.textContent?.slice(0, 15))).toEqual(['Coffee ticket 3', 'See all matchin'])
  })
})

describe('SearchPalette combobox (AC-002-24)', () => {
  it('AC-002-24 is a combobox with a listbox and active descendant', () => {
    stubFetch()
    const { field } = renderPalette()
    const listbox = screen.getByRole('listbox')
    expect(field).toHaveAttribute('aria-expanded', 'true')
    expect(field).toHaveAttribute('aria-controls', listbox.id)
    expect(field).toHaveAttribute('aria-autocomplete', 'list')
    const first = options()[0]
    expect(field).toHaveAttribute('aria-activedescendant', first.id)
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(first).not.toHaveAttribute('tabindex')
  })

  it('AC-002-24 Down and Up move across groups and wrap', async () => {
    stubFetch()
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'coffee')
    const all = options()
    expect(field).toHaveAttribute('aria-activedescendant', all[0].id)
    await user.keyboard('{ArrowUp}')
    expect(field).toHaveAttribute('aria-activedescendant', all[all.length - 1].id)
    await user.keyboard('{ArrowDown}')
    expect(field).toHaveAttribute('aria-activedescendant', all[0].id)
    for (let i = 0; i < 6; i++) await user.keyboard('{ArrowDown}')
    expect(field).toHaveAttribute('aria-activedescendant', all[6].id)
    expect(all[6]).toHaveTextContent('Coffee article 1')
    expect(all[6]).toHaveAttribute('aria-selected', 'true')
    expect(all[0]).toHaveAttribute('aria-selected', 'false')
    expect(field).toHaveFocus()
  })

  it('AC-002-24 Enter and click go to the option and return focus', async () => {
    stubFetch()
    stubWidth(true)
    const { user, trigger } = renderShell()
    await user.click(trigger)
    await typeAndWait(user, screen.getByRole('combobox'), 'coffee')
    await user.keyboard('{ArrowDown}{Enter}')
    expect(where()).toBe('/tickets/INC0000002')
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    await user.click(trigger)
    await typeAndWait(user, screen.getByRole('combobox'), 'coffee')
    await user.click(screen.getByRole('option', { name: /Coffee article 2/ }))
    expect(where()).toBe('/kb/KB0000002')
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('AC-002-24 Escape, the scrim and Close return focus and go nowhere', async () => {
    stubFetch()
    stubWidth(false)
    const { user, view } = renderShell()
    const icon = view.container.querySelector<HTMLButtonElement>('[data-search-icon]')!
    await user.click(icon)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(icon).toHaveFocus()

    await user.click(icon)
    await user.click(screen.getByTestId('search-scrim'))
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(icon).toHaveFocus()

    await user.click(icon)
    await user.click(screen.getByRole('button', { name: 'Close search' }))
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(icon).toHaveFocus()

    const action = screen.getByRole('button', { name: 'Page action' })
    action.focus()
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.getByRole('combobox')).toHaveFocus()
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(action).toHaveFocus()
    expect(where()).toBe('/start')
  })

  it('AC-002-24 Tab stays inside the dialog', async () => {
    stubFetch()
    stubWidth(false)
    const { user, field } = renderPalette()
    const close = screen.getByRole('button', { name: 'Close search' })
    await user.tab()
    expect(close).toHaveFocus()
    await user.tab()
    expect(field).toHaveFocus()
    await user.tab({ shift: true })
    expect(close).toHaveFocus()
    vi.unstubAllGlobals()
    stubWidth(true)
  })

  it('AC-002-24 Tab stays on the field from 1280px', async () => {
    stubFetch()
    stubWidth(true)
    const { user, field } = renderPalette()
    expect(screen.queryByRole('button', { name: 'Close search' })).not.toBeInTheDocument()
    await user.tab()
    expect(field).toHaveFocus()
    await user.tab({ shift: true })
    expect(field).toHaveFocus()
  })

  it('AC-002-24 the status says searching, the count or no matches', async () => {
    stubFetch((url) =>
      url.startsWith('/api/tickets') ? json({ tickets: [TICKETS[0]], total: 1, page: 1, pageSize: 20, counts: {} }) : json([]),
    )
    const { user, field } = renderPalette()
    expect(status()).toHaveTextContent(/^$/)
    await user.type(field, 'c')
    expect(status()).toHaveTextContent(/^$/)
    await user.type(field, 'offee')
    expect(status()).toHaveTextContent('Searching…')
    await waitFor(() => expect(status()).toHaveTextContent('1 result'))
    await user.clear(field)
    await typeAndWait(user, field, 'zzqx')
    expect(status()).toHaveTextContent('1 result')
    await user.clear(field)
    // "Ticket" matches two pages as well as the one ticket.
    await typeAndWait(user, field, 'ticket')
    expect(status()).toHaveTextContent('3 results')
  })

  it('AC-002-24 says no matches when every group is empty', async () => {
    stubFetch((url) => (url.startsWith('/api/tickets') ? json({ tickets: [], total: 0, page: 1, pageSize: 20, counts: {} }) : json([])))
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'zzqx')
    expect(status()).toHaveTextContent('No matches. Try fewer words.')
    expect(field).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('SearchPalette look (AC-002-25)', () => {
  it('AC-002-25 is a centered panel from 1280px and full screen below', () => {
    stubFetch()
    stubWidth(true)
    const { view } = renderPalette()
    let panel = screen.getByTestId('search-panel')
    expect(panel).toHaveAttribute('data-layout', 'panel')
    expect(panel).toHaveClass('mx-auto', 'mt-24', 'w-[640px]', 'bg-card')
    expect(screen.getByTestId('search-scrim')).toHaveClass('bg-black/50')
    expect(screen.getByRole('listbox')).toHaveClass('max-h-[60vh]', 'overflow-y-auto')
    view.unmount()

    stubWidth(false)
    renderPalette()
    panel = screen.getByTestId('search-panel')
    expect(panel).toHaveAttribute('data-layout', 'full')
    expect(panel).toHaveClass('h-full', 'w-full')
    expect(screen.getByRole('button', { name: 'Close search' })).toBeInTheDocument()
  })

  it('AC-002-25 the active option has a bar, not only a color', () => {
    stubFetch()
    renderPalette()
    const [first, second] = options()
    expect(first).toHaveClass('border-s-2', 'border-primary', 'bg-muted', 'min-h-11')
    expect(second).toHaveClass('border-s-2', 'border-transparent')
    expect(second).not.toHaveClass('bg-muted')
    expect(first.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getAllByRole('group')[0].firstElementChild).toHaveClass('text-caption', 'text-muted-foreground')
  })

  it('AC-002-25 a failing group shows its message and keeps the others', async () => {
    stubFetch((url) => (url.startsWith('/api/tickets') ? json({}, 500) : json(ARTICLES)))
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'coffee')
    const message = screen.getByText("Couldn't search tickets.")
    expect(message.parentElement).toHaveClass('text-small', 'text-destructive')
    expect(groupNames()).toEqual(['Knowledge Base'])
    expect(status()).toHaveTextContent("5 results Couldn't search tickets.")
  })

  it('AC-002-25 a failing Knowledge Base says so, and the next query tries again', async () => {
    let fail = true
    stubFetch((url) =>
      url.startsWith('/api/kb')
        ? fail
          ? json({}, 500)
          : json(ARTICLES)
        : json({ tickets: [], total: 0, page: 1, pageSize: 20, counts: {} }),
    )
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'coffee')
    expect(screen.getByText("Couldn't search the Knowledge Base.")).toBeInTheDocument()
    fail = false
    await typeAndWait(user, field, 's')
    expect(screen.queryByText("Couldn't search the Knowledge Base.")).not.toBeInTheDocument()
    expect(groupNames()).toEqual(['Knowledge Base'])
  })

  it('AC-002-25 has no axe violations', async () => {
    for (const desktop of [true, false]) {
      for (const dark of [false, true]) {
        for (const failing of [false, true]) {
          stubFetch(failing ? (url) => (url.startsWith('/api/tickets') ? json({}, 500) : json(ARTICLES)) : undefined)
          stubWidth(desktop)
          document.documentElement.classList.toggle('dark', dark)
          const { user, field, view } = renderPalette()
          await typeAndWait(user, field, 'coffee')
          expect(await axe(view.container), `desktop=${desktop} dark=${dark} failing=${failing}`).toHaveNoViolations()
          view.unmount()
          vi.unstubAllGlobals()
        }
      }
    }
  })
})

describe('SearchPalette keeps nothing (AC-002-26)', () => {
  it('AC-002-26 keeps nothing after it closes', async () => {
    stubFetch()
    stubWidth(true)
    const { user, trigger } = renderShell()
    await user.click(trigger)
    await typeAndWait(user, screen.getByRole('combobox'), 'coffee')
    expect(options().length).toBeGreaterThan(6)
    await user.keyboard('{Escape}')
    await user.click(trigger)
    expect(screen.getByRole('combobox')).toHaveValue('')
    expect(groupNames()).toEqual(['Pages'])
    expect(screen.queryByText(/Coffee/)).not.toBeInTheDocument()
  })

  it('AC-002-26 writes nothing to storage or the URL', async () => {
    stubFetch()
    stubWidth(true)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const cookie = document.cookie
    const { user, trigger } = renderShell()
    await user.click(trigger)
    await typeAndWait(user, screen.getByRole('combobox'), 'coffee')
    await user.keyboard('{Escape}')
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe(cookie)
    expect(where()).toBe('/start')
    setItem.mockRestore()
  })

  it('AC-002-26 renders summaries, titles and the query as text', async () => {
    const evil = '<img src=x onerror=alert(1)>'
    stubFetch((url) =>
      url.startsWith('/api/tickets')
        ? json({ tickets: [{ ...TICKETS[0], summary: evil }], total: 1, page: 1, pageSize: 20, counts: {} })
        : json([{ ...ARTICLES[0], title: `<b>${evil}</b>` }]),
    )
    const { user, field, view } = renderPalette()
    await typeAndWait(user, field, '<img')
    expect(view.container.querySelector('img')).toBeNull()
    expect(view.container.querySelector('b')).toBeNull()
    expect(screen.getByText(evil)).toBeInTheDocument()
    expect(screen.getByText(`<b>${evil}</b>`)).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /See all matching tickets/ })).toHaveAttribute(
      'data-path',
      '/tickets?tab=all&q=%3Cimg',
    )
  })
})

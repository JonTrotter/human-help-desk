import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppShell } from '@/components/app/AppShell'
import { SearchPalette } from '@/components/app/SearchPalette'
import { setSlashShortcut, SLASH_SHORTCUT_KEY } from '@/lib/slash-shortcut'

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
  const onAskAgent = vi.fn()
  const user = userEvent.setup()
  const view = render(
    <MemoryRouter initialEntries={['/start']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <SearchPalette roles={roles} onClose={onClose} onAskAgent={onAskAgent} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
  const field = screen.getByRole('combobox')
  return { user, onClose, onAskAgent, view, field }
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
  it('AC-002-23 shows pages, then actions, for an empty query', () => {
    stubFetch()
    renderPalette(['moderator'])
    expect(groupNames()).toEqual(['Pages', 'Actions'])
    expect(options().map((o) => o.textContent)).toEqual([
      'Home',
      'Knowledge Base',
      'Submit a Ticket',
      'Ticket Queue',
      'Moderation',
      'Status',
      'Bot Directory',
      'Ask an Agent',
      'Switch to dark theme',
      'Turn off the / shortcut',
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
    expect(groupNames()).toEqual(['Pages', 'Actions'])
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

// CHG-065: the priority chip and the one badge on ticket options (AC-002-47, AC-002-48).
const BADGED = [
  { summary: 'Printer on fire', priority: 'P1', isPublic: true, moderation: 'published' },
  { summary: 'Coffee machine held', priority: 'P2', isPublic: false, moderation: 'held' },
  { summary: 'Coffee machine checking', priority: 'P3', isPublic: true, moderation: 'pending' },
  { summary: 'Coffee machine rejected', priority: 'P4', isPublic: false, moderation: 'rejected' },
  { summary: 'Coffee private', priority: 'P3', isPublic: false },
].map((t, i) => ({
  number: `INC000010${i + 1}`,
  type: 'incident',
  state: 'new',
  createdAt: '2026-12-01T00:00:00Z',
  affectedHuman: 'Dave (Engineer, 3 yrs)',
  contentDeleted: false,
  ...t,
}))

function stubBadged(tickets: unknown[] = BADGED) {
  return stubFetch((url) =>
    url.startsWith('/api/tickets') ? json({ tickets, total: tickets.length, page: 1, pageSize: 20, counts: {} }) : json([]),
  )
}

const ticketOption = (name: RegExp | string) =>
  within(screen.getByRole('group', { name: 'Tickets' })).getByRole('option', { name: typeof name === 'string' ? new RegExp(name) : name })
const MODERATION_WORDS = ['Checking', 'Pending review', 'Not approved']

describe('SearchPalette ticket badges (AC-002-47)', () => {
  it('AC-002-47 a ticket option shows its number, priority chip and state, signed out or in', async () => {
    for (const roles of [undefined, ['user']]) {
      stubBadged()
      const { user, field, view } = renderPalette(roles)
      await typeAndWait(user, field, 'coffee')
      const words: Record<string, string> = { P1: 'Critical', P2: 'High', P3: 'Moderate', P4: 'Low' }
      for (const t of BADGED) {
        const option = ticketOption(t.number)
        expect(option).toHaveTextContent(t.summary)
        const chip = within(option).getByText(t.priority, { exact: true }).parentElement!
        expect(chip).toHaveTextContent(`${t.priority} ${words[t.priority]}`)
        expect(within(option).getByText('New', { exact: true })).toBeInTheDocument()
        // Order: summary, number, chip, state.
        const text = option.textContent!
        expect(text.indexOf(t.summary)).toBeLessThan(text.indexOf(t.number))
        expect(text.indexOf(t.number)).toBeLessThan(text.indexOf(`${t.priority} ${words[t.priority]}`))
        expect(text.indexOf(`${t.priority} ${words[t.priority]}`)).toBeLessThan(text.indexOf('New'))
      }
      view.unmount()
      vi.unstubAllGlobals()
    }
  })

  it('AC-002-47 signed out or loading, no Public or moderation badge', async () => {
    stubBadged()
    const { user, field } = renderPalette(undefined)
    await typeAndWait(user, field, 'coffee')
    const list = screen.getByRole('group', { name: 'Tickets' })
    for (const word of ['Public', ...MODERATION_WORDS]) {
      expect(within(list).queryByText(word, { exact: true })).not.toBeInTheDocument()
    }
  })

  it('AC-002-47 signed in, Public on a public ticket and the moderation badge in its place', async () => {
    stubBadged()
    const { user, field } = renderPalette(['user'])
    await typeAndWait(user, field, 'coffee')
    const expected: Record<string, string | null> = {
      INC0000101: 'Public',
      INC0000102: 'Pending review',
      INC0000103: 'Checking',
      INC0000104: 'Not approved',
      INC0000105: null,
    }
    for (const [number, badge] of Object.entries(expected)) {
      const option = ticketOption(number)
      for (const word of ['Public', ...MODERATION_WORDS]) {
        const found = within(option).queryByText(word, { exact: true })
        if (word === badge) {
          expect(found, `${number} ${word}`).toBeInTheDocument()
          // Right after the state label.
          expect(found!.previousElementSibling).toHaveTextContent('New')
        } else expect(found, `${number} ${word}`).not.toBeInTheDocument()
      }
    }
  })

  it('AC-002-47 a deleted ticket keeps its chip, state and badge', async () => {
    stubBadged([{ ...BADGED[0], summary: '', contentDeleted: true }])
    const { user, field } = renderPalette(['user'])
    await typeAndWait(user, field, 'coffee')
    const option = ticketOption('INC0000101')
    expect(option).toHaveTextContent('Ticket text deleted')
    expect(option).toHaveTextContent('P1 Critical')
    expect(within(option).getByText('New', { exact: true })).toBeInTheDocument()
    expect(within(option).getByText('Public', { exact: true })).toBeInTheDocument()
  })

  it('AC-002-47 unknown priority and moderation values show nothing extra', async () => {
    stubBadged([
      { ...BADGED[0], priority: 'p9<script>', isPublic: false, moderation: 'bogus' },
      { ...BADGED[1], number: 'INC0000106', priority: 'constructor', isPublic: true, moderation: 'toString' },
    ])
    const { user, field } = renderPalette(['user'])
    await typeAndWait(user, field, 'coffee')
    const odd = ticketOption('INC0000101')
    expect(odd.querySelector('.rounded-full')).toBeNull()
    for (const word of ['Public', ...MODERATION_WORDS]) expect(within(odd).queryByText(word, { exact: true })).not.toBeInTheDocument()
    const proto = ticketOption('INC0000106')
    expect(within(proto).getByText('Public', { exact: true })).toBeInTheDocument()
    expect(proto.querySelectorAll('.rounded-full')).toHaveLength(1)
    expect(document.querySelector('script')).toBeNull()
  })

  it('AC-002-47 See all matching tickets has no chip or badge', async () => {
    stubBadged()
    const { user, field } = renderPalette(['user'])
    await typeAndWait(user, field, 'coffee')
    const all = ticketOption('See all matching tickets')
    expect(all.querySelector('.rounded-full')).toBeNull()
    expect(all).toHaveTextContent(/^See all matching tickets$/)
  })
})

describe('SearchPalette ticket badges look (AC-002-48)', () => {
  it("AC-002-48 the chip uses the queue's classes and names the priority in words", async () => {
    stubBadged()
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'coffee')
    const words: Record<string, string> = { P1: 'Critical', P2: 'High', P3: 'Moderate', P4: 'Low' }
    for (const t of BADGED) {
      const code = within(ticketOption(t.number)).getByText(t.priority, { exact: true })
      expect(code).toHaveClass('text-mono')
      const chip = code.parentElement!
      expect(chip).toHaveClass(
        'inline-flex',
        'items-center',
        'gap-1',
        'rounded-full',
        'px-2',
        'py-0.5',
        'text-caption',
        `bg-priority-${t.priority.toLowerCase()}-subtle`,
        `text-priority-${t.priority.toLowerCase()}`,
      )
      expect(chip).toHaveTextContent(`${t.priority} ${words[t.priority]}`)
    }
  })

  it('AC-002-48 the second line wraps', async () => {
    stubBadged()
    const { user, field } = renderPalette(['user'])
    await typeAndWait(user, field, 'coffee')
    const option = ticketOption('INC0000101')
    const number = within(option).getByText('INC0000101', { exact: true })
    const line = number.parentElement!
    expect(line).toHaveClass('flex', 'flex-wrap', 'items-center', 'gap-x-2', 'gap-y-1', 'text-small', 'text-muted-foreground')
    expect(option).toHaveClass('min-h-11')
    expect(option).not.toHaveClass('h-11')
    expect(line.parentElement).toHaveClass('min-w-0')
  })

  it("AC-002-48 the option's name includes the chip and badge and it has no focusable child", async () => {
    stubBadged()
    const { user, field } = renderPalette(['user'])
    await typeAndWait(user, field, 'coffee')
    const option = ticketOption('INC0000101')
    expect(option).toHaveAccessibleName('Printer on fire INC0000101 P1 Critical New Public')
    expect(option).toHaveAttribute('role', 'option')
    expect(option.querySelectorAll('a, button, input, [tabindex]')).toHaveLength(0)
    expect(option.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('AC-002-48 has no axe violations with chips and badges', async () => {
    for (const desktop of [true, false]) {
      for (const dark of [false, true]) {
        stubBadged()
        stubWidth(desktop)
        document.documentElement.classList.toggle('dark', dark)
        const { user, field, view } = renderPalette(['user'])
        await typeAndWait(user, field, 'coffee')
        // The first ticket option is active, the badged ones after it are inactive.
        await user.keyboard('{ArrowDown}')
        expect(screen.getAllByRole('option').some((o) => o.getAttribute('aria-selected') === 'true' && /INC/.test(o.textContent!))).toBe(true)
        expect(await axe(view.container), `desktop=${desktop} dark=${dark}`).toHaveNoViolations()
        view.unmount()
        vi.unstubAllGlobals()
      }
    }
  })
})

describe('SearchPalette actions (CHG-068)', () => {
  const names = () => options().map((o) => o.textContent)

  it('AC-002-53 a query shows only the matching actions, from one character', async () => {
    const calls = stubFetch()
    const { user, field } = renderPalette()
    await user.type(field, 'n')
    // Nothing waits for 2 characters or a request: "Ask an Agent" matches "n" at once.
    expect(groupNames()).toContain('Actions')
    expect(within(screen.getByRole('group', { name: 'Actions' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ask an Agent', 'Turn off the / shortcut'])
    await user.clear(field)
    await user.type(field, 'chat')
    expect(names()).toContain('Ask an Agent')
    expect(names()).not.toContain('Switch to dark theme')
    await user.clear(field)
    await user.type(field, 'LIGHT')
    expect(names()).toContain('Switch to dark theme')
    expect(names()).not.toContain('Ask an Agent')
    await user.clear(field)
    await typeAndWait(user, field, 'coffee')
    expect(groupNames()).not.toContain('Actions')
    // The Actions group sits after Pages and before Tickets.
    await user.clear(field)
    await typeAndWait(user, field, 'agent')
    expect(groupNames()).toEqual(['Actions', 'Tickets', 'Knowledge Base'])
    expect(searchCalls(calls).length).toBeGreaterThan(0)
  })

  it('AC-002-53 actions show signed out, signed in and while loading', () => {
    stubFetch()
    for (const roles of [undefined, ['user'], ['admin']]) {
      const { view } = renderPalette(roles)
      expect(names()).toEqual(expect.arrayContaining(['Ask an Agent', 'Switch to dark theme']))
      view.unmount()
    }
  })

  it('AC-002-53 the theme action follows the theme while the palette is open', async () => {
    stubFetch()
    renderPalette()
    expect(screen.getByRole('option', { name: 'Switch to dark theme' })).toBeInTheDocument()
    act(() => {
      localStorage.setItem('hhd.theme', 'dark')
      window.dispatchEvent(new StorageEvent('storage', { key: 'hhd.theme' }))
    })
    expect(screen.getByRole('option', { name: 'Switch to light theme' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Switch to dark theme' })).not.toBeInTheDocument()
  })

  it('AC-002-54 choosing Ask an Agent calls onAskAgent and goes nowhere', async () => {
    stubFetch()
    const { user, onAskAgent, onClose } = renderPalette()
    await user.click(screen.getByRole('option', { name: 'Ask an Agent' }))
    expect(onAskAgent).toHaveBeenCalledTimes(1)
    // The shell closes the palette for this action (AC-002-54), so the palette doesn't call onClose too.
    expect(onClose).not.toHaveBeenCalled()
    expect(where()).toBe('/start')
  })

  it('AC-002-54 the theme action switches the theme, closes and stays on the page', async () => {
    stubFetch()
    const { user, onClose, onAskAgent } = renderPalette()
    await user.click(screen.getByRole('option', { name: 'Switch to dark theme' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onAskAgent).not.toHaveBeenCalled()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(Object.keys(localStorage)).toEqual(['hhd.theme'])
    expect(localStorage.getItem('hhd.theme')).toBe('dark')
    expect(sessionStorage.length).toBe(0)
    expect(where()).toBe('/start')
    await user.click(screen.getByRole('option', { name: 'Switch to light theme' }))
    // Light is the system's theme here, so the choice is cleared, as the toggle does (AC-002-28).
    expect(localStorage.getItem('hhd.theme')).toBeNull()
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('AC-002-54 Enter on the active action runs it', async () => {
    stubFetch()
    const { user, field, onAskAgent, onClose } = renderPalette()
    await user.type(field, 'theme')
    await user.keyboard('{Enter}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    await user.clear(field)
    await user.type(field, 'chat')
    await user.keyboard('{Enter}')
    expect(onAskAgent).toHaveBeenCalledTimes(1)
    expect(where()).toBe('/start')
  })

  it('AC-002-54 actions make no request', async () => {
    const calls = stubFetch()
    const { user } = renderPalette()
    await user.click(screen.getByRole('option', { name: 'Switch to dark theme' }))
    await user.click(screen.getByRole('option', { name: 'Ask an Agent' }))
    await new Promise((r) => setTimeout(r, 300))
    expect(searchCalls(calls)).toEqual([])
  })

  it('AC-002-55 action options carry their icon, data-action and no path', () => {
    stubFetch()
    renderPalette()
    const ask = screen.getByRole('option', { name: 'Ask an Agent' })
    const theme = screen.getByRole('option', { name: 'Switch to dark theme' })
    expect(ask).toHaveAttribute('data-action', 'ask-agent')
    expect(theme).toHaveAttribute('data-action', 'theme')
    for (const o of [ask, theme]) {
      expect(o).not.toHaveAttribute('data-path')
      expect(o).not.toHaveAttribute('aria-pressed')
      expect(o).toHaveClass('min-h-11', 'border-s-2')
      expect(o.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
      expect(o.querySelector('.text-body')).toHaveTextContent(o.textContent!)
      expect(o.querySelector('.text-small')).toBeNull()
    }
    expect(ask.querySelector('svg')).toHaveClass('lucide-message-square')
    expect(theme.querySelector('svg')).toHaveClass('lucide-moon')
    expect(screen.getByRole('option', { name: 'Home' })).not.toHaveAttribute('data-action')
  })

  it("AC-002-55 an action's name is its label and it has no focusable child", () => {
    stubFetch()
    document.documentElement.setAttribute('data-theme', 'dark')
    renderPalette()
    const theme = screen.getByRole('option', { name: 'Switch to light theme' })
    expect(theme.querySelector('svg')).toHaveClass('lucide-sun')
    for (const o of [screen.getByRole('option', { name: 'Ask an Agent' }), theme]) {
      expect(o).toHaveAccessibleName(o.textContent!)
      expect(o.querySelector('a, button, input, [tabindex]')).toBeNull()
    }
  })

  it('AC-002-55 actions count in the status', async () => {
    stubFetch((url) => (url.startsWith('/api/tickets') ? json({ tickets: [], total: 0, page: 1, pageSize: 20, counts: {} }) : json([])))
    const { user, field } = renderPalette()
    await typeAndWait(user, field, 'theme')
    expect(status()).toHaveTextContent('1 result')
    await user.clear(field)
    await typeAndWait(user, field, 'ag')
    // "ag": Agent access is admin-only, so the action and one bot match, and the status counts both.
    expect(names()).toEqual(['Ask an Agent', 'PageretteHelp desk agent'])
    expect(status()).toHaveTextContent('2 results')
  })

  it('AC-002-55 has no axe violations with actions', async () => {
    for (const desktop of [true, false]) {
      for (const dark of [false, true]) {
        for (const query of ['', 'theme']) {
          stubFetch()
          stubWidth(desktop)
          document.documentElement.classList.toggle('dark', dark)
          const { user, field, view } = renderPalette()
          // Empty: the actions are inactive (Home is active). "theme": the theme action is the active option.
          if (query) await typeAndWait(user, field, query)
          if (query) expect(screen.getByRole('option', { name: /^Switch to (dark|light) theme$/ })).toHaveAttribute('aria-selected', 'true')
          else expect(screen.getByRole('option', { name: 'Ask an Agent' })).toHaveAttribute('aria-selected', 'false')
          expect(await axe(view.container), `desktop=${desktop} dark=${dark} query=${query}`).toHaveNoViolations()
          view.unmount()
          vi.unstubAllGlobals()
        }
      }
    }
  })
})

describe('SearchPalette "/" shortcut action (CHG-072)', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    act(() => setSlashShortcut(true))
    localStorage.clear()
    vi.unstubAllGlobals()
    document.documentElement.classList.remove('dark')
  })

  const actionNames = () => within(screen.getByRole('group', { name: 'Actions' })).getAllByRole('option').map((o) => o.textContent)

  it('AC-002-62 the shortcut action shows for every reader on an empty query', () => {
    stubFetch()
    for (const roles of [undefined, ['user'], ['admin']]) {
      const { view } = renderPalette(roles)
      expect(actionNames()).toEqual(['Ask an Agent', 'Switch to dark theme', 'Turn off the / shortcut'])
      view.unmount()
    }
    act(() => setSlashShortcut(false))
    const { view } = renderPalette()
    expect(actionNames()).toEqual(['Ask an Agent', 'Switch to dark theme', 'Turn on the / shortcut'])
    view.unmount()
  })

  it('AC-002-62 the shortcut action switches it, closes and stays on the page', async () => {
    const calls = stubFetch()
    stubWidth(true)
    const { user, trigger } = renderShell()
    window.scrollTo(0, 0)
    // By click.
    await user.click(trigger)
    await user.click(screen.getByRole('option', { name: 'Turn off the / shortcut' }))
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(Object.keys(localStorage)).toEqual([SLASH_SHORTCUT_KEY])
    expect(localStorage.getItem(SLASH_SHORTCUT_KEY)).toBe('off')
    expect(sessionStorage.length).toBe(0)
    expect(where()).toBe('/start')
    // By Enter on the active option.
    await user.click(trigger)
    await user.type(screen.getByRole('combobox'), 'slash')
    expect(screen.getByRole('option', { name: 'Turn on the / shortcut' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(localStorage.length).toBe(0)
    expect(where()).toBe('/start')
    await new Promise((r) => setTimeout(r, 300))
    expect(searchCalls(calls)).toEqual([])
  })

  it("AC-002-62 the shortcut action's label follows a change while open", () => {
    stubFetch()
    renderPalette()
    expect(screen.getByRole('option', { name: 'Turn off the / shortcut' })).toBeInTheDocument()
    act(() => {
      localStorage.setItem(SLASH_SHORTCUT_KEY, 'off')
      window.dispatchEvent(new StorageEvent('storage', { key: SLASH_SHORTCUT_KEY, newValue: 'off' }))
    })
    expect(screen.getByRole('option', { name: 'Turn on the / shortcut' })).toBeInTheDocument()
    act(() => setSlashShortcut(true))
    expect(screen.getByRole('option', { name: 'Turn off the / shortcut' })).toBeInTheDocument()
  })

  it("AC-002-62 the shortcut action has its icon and data-action and no axe violations", async () => {
    stubFetch()
    const { view } = renderPalette()
    const off = screen.getByRole('option', { name: 'Turn off the / shortcut' })
    expect(off).toHaveAttribute('data-action', 'slash-shortcut')
    expect(off).not.toHaveAttribute('data-path')
    expect(off.querySelector('svg')).toHaveClass('lucide-keyboard-off')
    expect(off.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(off).toHaveAccessibleName('Turn off the / shortcut')
    expect(off.querySelector('a, button, input, [tabindex]')).toBeNull()
    act(() => setSlashShortcut(false))
    const on = screen.getByRole('option', { name: 'Turn on the / shortcut' })
    expect(on.querySelector('svg')).toHaveClass('lucide-keyboard')
    expect(on.querySelector('svg')).not.toHaveClass('lucide-keyboard-off')
    view.unmount()
    act(() => setSlashShortcut(true))

    for (const desktop of [true, false]) {
      for (const dark of [false, true]) {
        stubFetch()
        stubWidth(desktop)
        document.documentElement.classList.toggle('dark', dark)
        const { user, field, view } = renderPalette()
        await user.type(field, 'slash')
        expect(screen.getByRole('option', { name: 'Turn off the / shortcut' })).toHaveAttribute('aria-selected', 'true')
        expect(await axe(view.container), `desktop=${desktop} dark=${dark}`).toHaveNoViolations()
        view.unmount()
        vi.unstubAllGlobals()
      }
    }
  })
})

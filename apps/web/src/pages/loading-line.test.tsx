import { act, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '@/lib/auth-api'
import type { StatusResponse } from '@/lib/status-api'
import { AccountDeletePage, AccountPage } from './AccountPages'
import { AccountTypePage } from './AccountTypePage'
import { AdminAgentsPage } from './AdminAgentsPage'
import { BotProfilePage } from './BotProfilePage'
import { HomePage } from './HomePage'
import { KbArticlePage } from './KbArticlePage'
import { KbComparePage } from './KbComparePage'
import { KbEditorPage } from './KbEditorPage'
import { KbRevisionPage } from './KbRevisionPage'
import { KnowledgeBasePage } from './KnowledgeBasePage'
import { ModerationPage } from './ModerationPage'
import { NewTicketPage } from './NewTicketPage'
import { NotificationsPage } from './NotificationsPage'
import { SettingsPage } from './SettingsPage'
import { StatusPage } from './StatusPage'
import { TicketPage } from './TicketPage'
import { TicketQueuePage } from './TicketQueuePage'

const LINE = 'Contacting the human…'

const STAFF: Me = {
  name: 'Ada Admin',
  email: 'ada@example.com',
  roles: ['user', 'employee', 'moderator', 'admin'],
  accountType: 'employee',
  accountTypeLocked: false,
  agentRevoked: false,
  signedInRecently: true,
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A request that never answers, unless it's aborted. */
function pending(init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })
}

type Handler = (url: string, init?: RequestInit) => Promise<Response>

/** `me`: the signed-in account, or `'pending'` to hold the sign-in check. Every other request is held unless `handler` answers it. */
function stubFetch(me: Me | 'pending', handler?: Handler) {
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/me')) return me === 'pending' ? pending(init) : Promise.resolve(json(200, me))
    return handler ? handler(url, init) : pending(init)
  })
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  })
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
  await flush()
}

function renderAt(path: string, url: string, element: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path={path} element={element} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

type Row = { name: string; path: string; url: string; element: ReactNode; me: Me | 'pending'; status: string }

const ROWS: Row[] = [
  { name: '/kb', path: '/kb', url: '/kb', element: <KnowledgeBasePage />, me: STAFF, status: 'Loading articles…' },
  { name: '/kb/:number', path: '/kb/:number', url: '/kb/KB0000001', element: <KbArticlePage />, me: STAFF, status: 'Loading article…' },
  { name: '/kb/new, checking sign-in', path: '/kb/new', url: '/kb/new', element: <KbEditorPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/kb/:number/edit, loading the article', path: '/kb/:number/edit', url: '/kb/KB0000001/edit', element: <KbEditorPage />, me: STAFF, status: 'Loading the article…' },
  { name: '/kb/:number/revisions/:rev, checking sign-in', path: '/kb/:number/revisions/:rev', url: '/kb/KB0000001/revisions/2', element: <KbRevisionPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/kb/:number/revisions/:rev, loading', path: '/kb/:number/revisions/:rev', url: '/kb/KB0000001/revisions/2', element: <KbRevisionPage />, me: STAFF, status: 'Loading the revision…' },
  { name: '/kb/:number/compare, checking sign-in', path: '/kb/:number/compare', url: '/kb/KB0000001/compare?from=1&to=2', element: <KbComparePage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/kb/:number/compare, loading', path: '/kb/:number/compare', url: '/kb/KB0000001/compare?from=1&to=2', element: <KbComparePage />, me: STAFF, status: 'Loading the versions…' },
  { name: '/status', path: '/status', url: '/status', element: <StatusPage />, me: STAFF, status: 'Loading service status…' },
  { name: '/tickets', path: '/tickets', url: '/tickets', element: <TicketQueuePage />, me: STAFF, status: 'Loading tickets…' },
  { name: '/tickets/new', path: '/tickets/new', url: '/tickets/new', element: <NewTicketPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/tickets/:number', path: '/tickets/:number', url: '/tickets/INC0000001', element: <TicketPage />, me: STAFF, status: 'Loading the ticket…' },
  { name: '/moderation, checking sign-in', path: '/moderation', url: '/moderation', element: <ModerationPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/moderation, the queue', path: '/moderation', url: '/moderation', element: <ModerationPage />, me: STAFF, status: 'Loading the moderation queue…' },
  { name: '/moderation, the appeals', path: '/moderation', url: '/moderation?view=appeals', element: <ModerationPage />, me: STAFF, status: 'Loading appeals…' },
  { name: '/admin/agents, checking sign-in', path: '/admin/agents', url: '/admin/agents', element: <AdminAgentsPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/notifications, checking sign-in', path: '/notifications', url: '/notifications', element: <NotificationsPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/notifications, the list', path: '/notifications', url: '/notifications', element: <NotificationsPage />, me: STAFF, status: 'Loading notifications…' },
  { name: '/account', path: '/account', url: '/account', element: <AccountPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/account/delete', path: '/account/delete', url: '/account/delete', element: <AccountDeletePage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/settings', path: '/settings', url: '/settings', element: <SettingsPage />, me: 'pending', status: 'Checking your sign-in…' },
  { name: '/account-type', path: '/account-type', url: '/account-type', element: <AccountTypePage />, me: 'pending', status: 'Checking your sign-in…' },
]

/** The status text of the waiting state, announced at once (AC-002-41). */
function statusText(text: string) {
  return screen.getAllByRole('status').find((el) => el.textContent === text)
}

describe('the loading line on each page (CHG-063)', () => {
  it.each(ROWS)('AC-002-39 each waiting state shows the line after 1 s: $name', async (row) => {
    stubFetch(row.me)
    renderAt(row.path, row.url, row.element)
    await flush()
    expect(statusText(row.status)).toBeDefined()
    expect(screen.queryByText(LINE)).toBeNull()
    await advance(1000)
    expect(screen.getAllByText(LINE)).toHaveLength(1)
    expect(statusText(row.status)).toBeDefined()
  })

  it("AC-002-39 each waiting state shows the line after 1 s: /admin/agents, the list's Loading…", async () => {
    stubFetch(STAFF)
    renderAt('/admin/agents', '/admin/agents', <AdminAgentsPage />)
    await flush()
    await advance(1000)
    const loading = screen.getByText('Loading…')
    const line = screen.getByTestId('loading-line')
    expect(line).toHaveTextContent(LINE)
    expect(loading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-002-38 the line sits below Ticket Detail’s status text', async () => {
    stubFetch(STAFF)
    renderAt('/tickets/:number', '/tickets/INC0000001', <TicketPage />)
    await advance(1000)
    const status = statusText('Loading the ticket…')!
    expect(status.nextElementSibling).toBe(screen.getByTestId('loading-line'))
  })

  it('AC-002-39 Home and a Bot Profile show no line', async () => {
    stubFetch(STAFF)
    const home = renderAt('/', '/', <HomePage />)
    await advance(6000)
    expect(screen.queryByTestId('loading-line')).toBeNull()
    home.unmount()
    renderAt('/bots/:handle', '/bots/ada', <BotProfilePage />)
    await advance(6000)
    expect(screen.queryByTestId('loading-line')).toBeNull()
  })

  it('AC-002-39 one line at a time on Moderation and Notifications', async () => {
    stubFetch(STAFF)
    const mod = renderAt('/moderation', '/moderation', <ModerationPage />)
    await advance(6000)
    expect(screen.getAllByTestId('loading-line')).toHaveLength(1)
    mod.unmount()
    renderAt('/notifications', '/notifications', <NotificationsPage />)
    await advance(6000)
    expect(screen.getAllByTestId('loading-line')).toHaveLength(1)
  })

  it('AC-002-40 sign-in check then queue is one wait on Moderation', async () => {
    let answerMe: (r: Response) => void = () => {}
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      String(input).startsWith('/api/me') ? new Promise<Response>((r) => (answerMe = r)) : pending(init),
    )
    renderAt('/moderation', '/moderation', <ModerationPage />)
    await advance(800)
    expect(statusText('Checking your sign-in…')).toBeDefined()
    await act(async () => answerMe(json(200, STAFF)))
    await flush()
    expect(statusText('Loading the moderation queue…')).toBeDefined()
    expect(screen.queryByText(LINE)).toBeNull()
    await advance(200)
    expect(screen.getByText(LINE)).toBeInTheDocument()
  })

  it('AC-002-40 Retry after an error starts at 0', async () => {
    let calls = 0
    stubFetch(STAFF, async (url, init) => {
      if (!url.startsWith('/api/status')) return pending(init)
      calls += 1
      return calls === 1 ? json(500, {}) : pending(init)
    })
    renderAt('/status', '/status', <StatusPage />)
    await flush()
    const retry = screen.getByRole('button', { name: 'Retry' })
    await advance(2000)
    await act(async () => retry.click())
    await flush()
    expect(statusText('Loading service status…')).toBeDefined()
    await advance(999)
    expect(screen.queryByText(LINE)).toBeNull()
    await advance(1)
    expect(screen.getByText(LINE)).toBeInTheDocument()
  })

  it('AC-002-38 the line is gone once the page loads', async () => {
    let answer: (r: Response) => void = () => {}
    stubFetch(STAFF, (url, init) => (url.startsWith('/api/status') ? new Promise((r) => (answer = r)) : pending(init)))
    renderAt('/status', '/status', <StatusPage />)
    await advance(1500)
    expect(screen.getByText(LINE)).toBeInTheDocument()
    const body: StatusResponse = { overall: 'operational', services: [], activeIncidents: [], pastIncidents: [] }
    await act(async () => answer(json(200, body)))
    await flush()
    expect(screen.queryByTestId('loading-line')).toBeNull()
    expect(screen.queryByText('Loading service status…')).toBeNull()
    await advance(10_000)
    expect(screen.queryByTestId('loading-line')).toBeNull()
  })

  it('AC-002-41 the four waiting states announce what is loading', async () => {
    const cases: [string, string, ReactNode, Me | 'pending', string][] = [
      ['/moderation', '/moderation', <ModerationPage />, 'pending', 'Checking your sign-in…'],
      ['/moderation', '/moderation', <ModerationPage />, STAFF, 'Loading the moderation queue…'],
      ['/moderation', '/moderation?view=appeals', <ModerationPage />, STAFF, 'Loading appeals…'],
      ['/kb/new', '/kb/new', <KbEditorPage />, 'pending', 'Checking your sign-in…'],
      ['/kb/:number/edit', '/kb/KB0000001/edit', <KbEditorPage />, STAFF, 'Loading the article…'],
      ['/kb/:number/revisions/:rev', '/kb/KB0000001/revisions/2', <KbRevisionPage />, 'pending', 'Checking your sign-in…'],
      ['/kb/:number/revisions/:rev', '/kb/KB0000001/revisions/2', <KbRevisionPage />, STAFF, 'Loading the revision…'],
      ['/kb/:number/compare', '/kb/KB0000001/compare?from=1&to=2', <KbComparePage />, 'pending', 'Checking your sign-in…'],
      ['/kb/:number/compare', '/kb/KB0000001/compare?from=1&to=2', <KbComparePage />, STAFF, 'Loading the versions…'],
    ]
    for (const [path, url, element, me, text] of cases) {
      stubFetch(me)
      const view = renderAt(path, url, element)
      await flush()
      const status = statusText(text)
      expect(status, `${url}: ${text}`).toBeDefined()
      expect(status).toHaveClass('sr-only')
      expect(within(status!.closest('[aria-busy="true"]') as HTMLElement).getByText(text)).toBe(status)
      view.unmount()
      await flush()
    }
  })
})

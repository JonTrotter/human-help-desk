import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import { REFRESH_MS } from '@/pages/StatusPage'
import type { StatusResponse, StatusService } from '@/lib/status-api'

const days = (percent: number | null) =>
  Array.from({ length: 90 }, (_, i) => ({ date: new Date(Date.UTC(2026, 8, 3 + i)).toISOString().slice(0, 10), percent }))

const service = (key: string, name: string, over: Partial<StatusService> = {}): StatusService => ({
  key,
  name,
  state: 'operational',
  lastCheckedAt: '2026-12-01T11:59:00Z',
  uptimePercent: 99.9,
  uptime: days(100),
  ...over,
})

const NAMES: [string, string][] = [
  ['api-health', 'Core Consciousness'],
  ['kb-list', 'Knowledge Retrieval'],
  ['kb-article', 'Article Recall'],
  ['web', 'Visual Cortex'],
]

const HEALTHY: StatusResponse = {
  overall: 'operational',
  services: NAMES.map(([k, n]) => service(k, n)),
  activeIncidents: [],
  pastIncidents: [
    {
      serviceKey: 'kb-list',
      title: 'Elevated latency in Knowledge Retrieval',
      startedAt: '2026-11-25T09:00:00Z',
      resolvedAt: '2026-11-25T09:47:00Z',
    },
  ],
}

const DOWN: StatusResponse = {
  overall: 'outage',
  services: [
    service('api-health', 'Core Consciousness', { state: 'outage', uptimePercent: 97.5 }),
    service('kb-list', 'Knowledge Retrieval', { state: 'degraded' }),
    ...NAMES.slice(2).map(([k, n]) => service(k, n)),
  ],
  activeIncidents: [
    {
      serviceKey: 'api-health',
      serviceName: 'Core Consciousness',
      title: 'Core Consciousness is unresponsive',
      startedAt: '2026-12-01T11:56:00Z',
    },
  ],
  pastIncidents: [],
}

const EMPTY: StatusResponse = {
  overall: 'operational',
  services: NAMES.map(([k, n]) => service(k, n, { lastCheckedAt: null, uptimePercent: null, uptime: days(null) })),
  activeIncidents: [],
  pastIncidents: [],
}

let respond: () => Promise<Response>

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}

beforeEach(() => {
  respond = () => json(HEALTHY)
  vi.stubGlobal(
    'fetch',
    vi.fn(() => respond()),
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  setVisibility('visible')
  setOnline(true)
})

function renderStatus() {
  return render(
    <MemoryRouter initialEntries={['/status']}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

const banner = () => screen.findByTestId('status-banner')

describe('Status page (/status)', () => {
  it('AC-005-7: shows the overall banner, then one Status Row per service with a text state and uptime text', async () => {
    renderStatus()
    expect(await banner()).toHaveTextContent('All systems operational')
    expect(screen.getByRole('heading', { level: 1, name: 'System Status' })).toBeInTheDocument()
    const rows = screen.getAllByTestId('status-row')
    expect(rows.map((r) => within(r).getByRole('heading', { level: 3 }).textContent)).toEqual(NAMES.map(([, n]) => n))
    for (const row of rows) {
      expect(row).toHaveTextContent('Operational')
      expect(within(row).getByRole('img', { name: '99.9% uptime over 90 days' })).toBeInTheDocument()
    }
    expect(rows[0]).toHaveTextContent('Last checked Dec 1, 2026, 11:59 UTC')
    expect(screen.queryByRole('heading', { name: 'Active incidents' })).not.toBeInTheDocument()
  })

  it('AC-005-7: shows past incidents after the rows, with times and duration', async () => {
    renderStatus()
    await banner()
    const past = screen.getByRole('region', { name: 'Past incidents' })
    expect(past).toHaveTextContent('Elevated latency in Knowledge Retrieval')
    expect(past).toHaveTextContent('Resolved. Nov 25, 2026, 09:00 UTC to Nov 25, 2026, 09:47 UTC (47 min)')
    const sections = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(sections).toEqual(['Services', 'Past incidents'])
  })

  it('AC-005-7: an outage shows its state in text and the active incident timeline before past incidents', async () => {
    respond = () => json(DOWN)
    renderStatus()
    expect(await banner()).toHaveTextContent('Major outage in progress')
    const rows = screen.getAllByTestId('status-row')
    expect(rows[0]).toHaveTextContent('Outage')
    expect(rows[1]).toHaveTextContent('Degraded')
    expect(within(rows[0]).getByRole('img', { name: '97.5% uptime over 90 days' })).toBeInTheDocument()
    const active = screen.getByRole('region', { name: 'Active incidents' })
    expect(active).toHaveTextContent('Core Consciousness is unresponsive')
    expect(active).toHaveTextContent('Started Dec 1, 2026, 11:56 UTC')
    const sections = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(sections).toEqual(['Services', 'Active incidents', 'Past incidents'])
    expect(screen.getByRole('region', { name: 'Past incidents' })).toHaveTextContent('No incidents in the last 30 days.')
  })

  it('AC-005-7: shows skeleton rows while loading', async () => {
    respond = () => new Promise<Response>(() => {})
    renderStatus()
    expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent('Loading service status…')
    expect(screen.getAllByTestId('status-skeleton-row')).toHaveLength(4)
  })

  it('AC-005-6: an empty database shows every service operational and the empty state', async () => {
    respond = () => json(EMPTY)
    renderStatus()
    expect(await banner()).toHaveTextContent('All systems operational')
    expect(screen.getByText('No checks have run yet.')).toBeInTheDocument()
    expect(screen.getByTestId('status-empty-mascot')).toBeInTheDocument()
    const rows = screen.getAllByTestId('status-row')
    expect(rows).toHaveLength(4)
    for (const row of rows) {
      expect(row).toHaveTextContent('Operational')
      expect(row).toHaveTextContent('Not checked yet')
      expect(within(row).getByRole('img', { name: 'No uptime data yet over 90 days' })).toBeInTheDocument()
    }
  })

  it('AC-005-6: a 503 shows the error state, and Retry loads the page', async () => {
    respond = () => json({ error: 'The status page can’t reach its records right now.' }, 503)
    renderStatus()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load the system status.')
    respond = () => json(HEALTHY)
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await banner()).toHaveTextContent('All systems operational')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('AC-005-7: the Status nav item is current, and axe finds no violations', async () => {
    respond = () => json(DOWN)
    const { container } = renderStatus()
    await banner()
    expect(screen.getAllByRole('link', { name: /Status/ }).some((l) => l.getAttribute('aria-current') === 'page')).toBe(true)
    expect(await axe(container)).toHaveNoViolations()
  })
})

// CHG-083: the page refreshes itself (AC-005-9).

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  window.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

const CAPTION = 'Updates every minute while this page is open.'
const FAILED = 'Couldn’t refresh the status.'
const statusCalls = () => (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.filter(([u]) => u === '/api/status')
const live = () => screen.getByTestId('status-live')
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** Renders the page with fake timers and waits for the first load. */
async function renderLoaded() {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-01T12:00:00Z') })
  const view = renderStatus()
  await banner()
  return view
}

describe('Status page refresh (AC-005-9)', () => {
  it('AC-005-9 refreshes every 60 s while visible', async () => {
    await renderLoaded()
    expect(screen.getByText(CAPTION)).toHaveClass('text-small', 'text-muted-foreground')
    expect(statusCalls()).toHaveLength(1)
    await tick(REFRESH_MS - 1000)
    expect(statusCalls()).toHaveLength(1)
    await tick(1000)
    expect(statusCalls()).toHaveLength(2)
    await tick(REFRESH_MS)
    expect(statusCalls()).toHaveLength(3)
    // The same credential-free GET as the first load.
    expect(statusCalls()[2][1]).toMatchObject({ cache: 'no-store' })
    expect(statusCalls()[2][1]).not.toHaveProperty('credentials', 'include')
  })

  it('AC-005-9 a refresh updates the page in place', async () => {
    await renderLoaded()
    const h1 = screen.getByRole('heading', { level: 1, name: 'System Status' })
    h1.setAttribute('tabindex', '-1')
    h1.focus()
    let busy = false
    const seen = new MutationObserver(() => {
      if (document.querySelector('[aria-busy="true"]') || screen.queryAllByTestId('status-skeleton-row').length) busy = true
    })
    seen.observe(document.body, { subtree: true, childList: true, attributes: true })
    respond = () => json(DOWN)
    await tick(REFRESH_MS)
    await waitFor(() => expect(screen.getByTestId('status-banner')).toHaveTextContent('Major outage in progress'))
    seen.disconnect()
    expect(busy).toBe(false)
    expect(screen.getAllByTestId('status-row')[0]).toHaveTextContent('Outage')
    expect(screen.getByRole('region', { name: 'Active incidents' })).toHaveTextContent('Core Consciousness is unresponsive')
    expect(screen.getByRole('region', { name: 'Past incidents' })).toHaveTextContent('No incidents in the last 30 days.')
    expect(document.activeElement).toBe(h1)
    respond = () => json(EMPTY)
    await tick(REFRESH_MS)
    await screen.findByText('No checks have run yet.')
  })

  it('AC-005-9 announces a change of the overall state only', async () => {
    await renderLoaded()
    expect(live()).toHaveAttribute('role', 'status')
    expect(live()).toHaveClass('sr-only')
    expect(live()).toHaveTextContent('')
    await tick(REFRESH_MS)
    expect(statusCalls()).toHaveLength(2)
    expect(live()).toHaveTextContent('')
    respond = () => json(DOWN)
    await tick(REFRESH_MS)
    await waitFor(() => expect(live()).toHaveTextContent('Status changed: Major outage in progress.'))
    await tick(REFRESH_MS)
    expect(statusCalls()).toHaveLength(4)
    expect(live()).toHaveTextContent('')
  })

  it('AC-005-9 a failed refresh keeps the status and shows when it’s from', async () => {
    await renderLoaded()
    respond = () => json({ error: 'x' }, 503)
    await tick(REFRESH_MS)
    const note = await screen.findByText(/^Couldn’t refresh\. Showing the status from/)
    expect(note).toHaveTextContent('Couldn’t refresh. Showing the status from Dec 1, 2026, 12:00 UTC. Trying again every minute.')
    expect(note).toHaveClass('text-small', 'text-muted-foreground')
    expect(note.querySelector('time')).toHaveAttribute('dateTime', expect.stringMatching(/^2026-12-01T12:00:/))
    expect(screen.queryByText(CAPTION)).not.toBeInTheDocument()
    expect(screen.getByTestId('status-banner')).toHaveTextContent('All systems operational')
    expect(screen.getAllByTestId('status-row')).toHaveLength(4)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    respond = () => Promise.reject(new TypeError('network'))
    await tick(REFRESH_MS)
    expect(statusCalls()).toHaveLength(3)
    expect(screen.getByText(/^Couldn’t refresh\./)).toHaveTextContent('from Dec 1, 2026, 12:00 UTC')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByTestId('status-banner')).toHaveTextContent('All systems operational')
  })

  it('AC-005-9 announces the first failure in a run only', async () => {
    await renderLoaded()
    respond = () => json({ error: 'x' }, 503)
    await tick(REFRESH_MS)
    await waitFor(() => expect(live()).toHaveTextContent(FAILED))
    await tick(REFRESH_MS)
    expect(statusCalls()).toHaveLength(3)
    expect(live()).toHaveTextContent('')
  })

  it('AC-005-9 a success after a failure brings the caption back', async () => {
    await renderLoaded()
    respond = () => json({ error: 'x' }, 503)
    await tick(REFRESH_MS)
    await screen.findByText(/^Couldn’t refresh\./)
    respond = () => json(HEALTHY)
    await tick(REFRESH_MS)
    await screen.findByText(CAPTION)
    expect(screen.queryByText(/^Couldn’t refresh\./)).not.toBeInTheDocument()
    expect(live()).toHaveTextContent('')
    // A later failure after the success is a new run, so it's announced again.
    respond = () => json({ error: 'x' }, 503)
    await tick(REFRESH_MS)
    await waitFor(() => expect(live()).toHaveTextContent(FAILED))
  })

  it('AC-005-9 sends nothing while hidden and refreshes at once when visible', async () => {
    await renderLoaded()
    act(() => setVisibility('hidden'))
    await tick(REFRESH_MS * 5)
    expect(statusCalls()).toHaveLength(1)
    act(() => setVisibility('visible'))
    expect(statusCalls()).toHaveLength(2)
    await tick(REFRESH_MS - 1000)
    expect(statusCalls()).toHaveLength(2)
    await tick(1000)
    expect(statusCalls()).toHaveLength(3)
  })

  it('AC-005-9 sends nothing offline and refreshes at once online', async () => {
    await renderLoaded()
    act(() => setOnline(false))
    await tick(REFRESH_MS * 3)
    expect(statusCalls()).toHaveLength(1)
    act(() => setOnline(true))
    await waitFor(() => expect(statusCalls()).toHaveLength(2))
    await tick(REFRESH_MS - 1000)
    expect(statusCalls()).toHaveLength(2)
    await tick(1000)
    expect(statusCalls()).toHaveLength(3)
  })

  it('AC-005-9 one request at a time', async () => {
    await renderLoaded()
    let release: (r: Response) => void = () => {}
    respond = () => new Promise<Response>((r) => (release = r))
    await tick(REFRESH_MS)
    const late = release
    respond = () => json(HEALTHY)
    await tick(REFRESH_MS)
    expect(statusCalls()).toHaveLength(3)
    expect(statusCalls()[1][1].signal?.aborted).toBe(true)
    expect(statusCalls()[2][1].signal?.aborted).toBe(false)
    await act(async () => {
      late(await json(DOWN))
    })
    await tick(10)
    expect(screen.getByTestId('status-banner')).toHaveTextContent('All systems operational')
    expect(live()).toHaveTextContent('')
  })

  it('AC-005-9 no refresh while loading or in the error state', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    respond = () => new Promise<Response>(() => {})
    const view = renderStatus()
    await tick(REFRESH_MS * 2)
    expect(statusCalls()).toHaveLength(1)
    expect(screen.queryByText(CAPTION)).not.toBeInTheDocument()
    view.unmount()
    respond = () => json({ error: 'x' }, 503)
    renderStatus()
    const alert = await screen.findByRole('alert')
    await tick(REFRESH_MS * 2)
    expect(statusCalls()).toHaveLength(2)
    expect(screen.queryByText(CAPTION)).not.toBeInTheDocument()
    expect(screen.queryByTestId('status-live')).not.toBeInTheDocument()
    respond = () => json(HEALTHY)
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await banner()).toHaveTextContent('All systems operational')
    expect(screen.getByText(CAPTION)).toBeInTheDocument()
  })

  it('AC-005-9 leaving the page stops refreshing', async () => {
    const view = await renderLoaded()
    respond = () => new Promise<Response>(() => {})
    await tick(REFRESH_MS)
    expect(statusCalls()).toHaveLength(2)
    view.unmount()
    expect(statusCalls()[1][1].signal?.aborted).toBe(true)
    await tick(REFRESH_MS * 3)
    expect(statusCalls()).toHaveLength(2)
  })

  it('AC-005-9 stores nothing in the browser', async () => {
    localStorage.clear()
    sessionStorage.clear()
    await renderLoaded()
    respond = () => json({ error: 'x' }, 503)
    await tick(REFRESH_MS)
    await screen.findByText(/^Couldn’t refresh\./)
    respond = () => json(DOWN)
    await tick(REFRESH_MS)
    await waitFor(() => expect(screen.getByTestId('status-banner')).toHaveTextContent('Major outage in progress'))
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(window.location.search).toBe('')
  })

  it.each(['light', 'dark'])('AC-005-9 has no axe violations in the %s theme with the caption and the note', async (theme) => {
    if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
    try {
      const { container } = await renderLoaded()
      expect(screen.getByText(CAPTION)).toBeInTheDocument()
      expect(await axe(container)).toHaveNoViolations()
      respond = () => json({ error: 'x' }, 503)
      await tick(REFRESH_MS)
      await screen.findByText(/^Couldn’t refresh\./)
      expect(await axe(container)).toHaveNoViolations()
    } finally {
      document.documentElement.removeAttribute('data-theme')
    }
  })
})

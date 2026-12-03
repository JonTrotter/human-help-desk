import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
import type { KbArticle, KbCategory } from '@/lib/kb-api'
import type { StatusResponse, StatusService } from '@/lib/status-api'

const service = (key: string, name: string, over: Partial<StatusService> = {}): StatusService => ({
  key,
  name,
  state: 'operational',
  lastCheckedAt: '2026-12-01T11:58:00Z',
  uptimePercent: 99.9,
  uptime: [],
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
  services: NAMES.map(([k, n], i) =>
    service(k, n, i === 2 ? { lastCheckedAt: '2026-12-01T11:59:00Z' } : {}),
  ),
  activeIncidents: [],
  pastIncidents: [],
}

const EMPTY: StatusResponse = {
  overall: 'operational',
  services: NAMES.map(([k, n]) => service(k, n, { lastCheckedAt: null, uptimePercent: null })),
  activeIncidents: [],
  pastIncidents: [],
}

const CATEGORIES: KbCategory[] = [{ slug: 'power-and-caffeine', name: 'Power & Caffeine', articleCount: 1 }]
const ARTICLES: KbArticle[] = [
  { number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 'Coffee.', views: 1 },
]

let status: () => Promise<Response>
let fetchMock: ReturnType<typeof vi.fn>

function json(body: unknown, code = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } }))
}

beforeEach(() => {
  status = () => json(HEALTHY)
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/status') return status()
    if (url.pathname === '/api/kb/categories') return json(CATEGORIES)
    if (url.pathname === '/api/kb/articles') return json(ARTICLES)
    return json({}, 401)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function renderHome() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

const section = () => screen.getByRole('region', { name: 'Human status' })
const statusCalls = () =>
  fetchMock.mock.calls.filter(([u]) => new URL(String(u), 'http://localhost').pathname === '/api/status').length
const rowNames = () =>
  within(section())
    .getAllByTestId('home-status-row')
    .map((r) => within(r).getByTestId('home-status-name').textContent)

describe('Home: Human status', () => {
  it('AC-004-15: shows the section after the Action Cards and before Trending articles', async () => {
    renderHome()
    await screen.findByTestId('home-status-banner')
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['What do you need?', 'Recent public tickets', 'Human status', 'Trending articles', 'Chat with a human-support agent'])
  })

  it('AC-004-15: shows the overall banner text, the latest Last checked time in Mono, and a Go to System Status link', async () => {
    renderHome()
    const banner = await screen.findByTestId('home-status-banner')
    expect(banner).toHaveTextContent('All systems operational')
    expect(within(section()).getByText('Last checked', { exact: false })).toHaveTextContent(
      'Last checked 2026-12-01 11:59 UTC',
    )
    const time = section().querySelector('time')
    expect(time).toHaveAttribute('dateTime', '2026-12-01T11:59:00Z')
    expect(time).toHaveClass('text-mono')
    expect(within(section()).getByRole('link', { name: 'Go to System Status' })).toHaveAttribute('href', '/status')
  })

  it('AC-004-15: the banner uses the Status page text for degraded and outage', async () => {
    status = () => json({ ...HEALTHY, overall: 'degraded' })
    const { unmount } = renderHome()
    expect(await screen.findByTestId('home-status-banner')).toHaveTextContent('Some systems degraded')
    unmount()
    status = () => json({ ...HEALTHY, overall: 'outage' })
    renderHome()
    expect(await screen.findByTestId('home-status-banner')).toHaveTextContent('Major outage in progress')
  })

  it('AC-004-15: Go to System Status opens /status', async () => {
    renderHome()
    await screen.findByTestId('home-status-banner')
    await userEvent.click(within(section()).getByRole('link', { name: 'Go to System Status' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'System Status' })).toBeInTheDocument()
  })

  it('AC-004-16: each row shows a decorative dot, the name and a text state label', async () => {
    renderHome()
    await screen.findByTestId('home-status-banner')
    const rows = within(section()).getAllByTestId('home-status-row')
    expect(rows).toHaveLength(4)
    expect(rowNames()).toEqual(NAMES.map(([, n]) => n))
    for (const row of rows) {
      expect(row).toHaveTextContent('Operational')
      const dot = row.querySelector('.bg-success')
      expect(dot).toHaveAttribute('aria-hidden')
    }
  })

  it('AC-004-16: orders rows worst state first, config order within a state, and shows at most 5', async () => {
    status = () =>
      json({
        ...HEALTHY,
        overall: 'outage',
        services: [
          service('a', 'Alpha'),
          service('b', 'Bravo', { state: 'degraded' }),
          service('c', 'Charlie'),
          service('d', 'Delta'),
          service('e', 'Echo', { state: 'degraded' }),
          service('f', 'Foxtrot'),
          service('g', 'Golf', { state: 'outage' }),
        ],
      })
    renderHome()
    await screen.findByTestId('home-status-banner')
    expect(rowNames()).toEqual(['Golf', 'Bravo', 'Echo', 'Alpha', 'Charlie'])
    const labels = within(section())
      .getAllByTestId('home-status-row')
      .map((r) => r.querySelector('[data-testid="home-status-state"]')?.textContent)
    expect(labels).toEqual(['Outage', 'Degraded', 'Degraded', 'Operational', 'Operational'])
  })

  it('AC-004-17: shows a skeleton banner and 4 skeleton rows while loading, with no shimmer under reduced motion', () => {
    status = () => new Promise<Response>(() => {})
    renderHome()
    expect(within(section()).getByRole('status')).toHaveTextContent('Loading human status…')
    expect(within(section()).getByTestId('home-status-skeleton-banner')).toHaveClass('motion-reduce:animate-none')
    const rows = within(section()).getAllByTestId('home-status-skeleton-row')
    expect(rows).toHaveLength(4)
    for (const row of rows) expect(row).toHaveClass('animate-pulse', 'motion-reduce:animate-none')
  })

  it('AC-004-17: shows the empty state, with no banner and no rows, when no service has been checked', async () => {
    status = () => json(EMPTY)
    renderHome()
    expect(await within(section()).findByText('No checks have run yet.')).toBeInTheDocument()
    expect(section()).toHaveTextContent('The checker probes every service once a minute. Check back shortly.')
    expect(within(section()).getByRole('link', { name: 'Go to System Status' })).toHaveAttribute('href', '/status')
    expect(screen.queryByTestId('home-status-banner')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-status-row')).not.toBeInTheDocument()
    expect(section()).not.toHaveTextContent('All systems operational')
  })

  it('AC-004-17: on a 503, shows the error state, and Retry refetches only this section', async () => {
    status = () => json({ error: 'unavailable' }, 503)
    renderHome()
    const alert = await within(section()).findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t load the system status.')
    expect(alert).toHaveTextContent('Check your connection and try again.')
    // The rest of Home is unchanged.
    expect(await screen.findByText('Human will not boot before coffee')).toBeInTheDocument()

    status = () => json(HEALTHY)
    fetchMock.mockClear()
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByTestId('home-status-banner')).toHaveTextContent('All systems operational')
    const paths = fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://localhost').pathname)
    expect(paths).toEqual(['/api/status'])
  })

  it('AC-004-18: renders a service name with markup as text, never as HTML', async () => {
    const evil = '<img src=x onerror="alert(1)"><b>Pwned</b>'
    status = () => json({ ...HEALTHY, services: [service('x', evil)] })
    renderHome()
    await screen.findByTestId('home-status-banner')
    expect(rowNames()).toEqual([evil])
    expect(section().querySelector('img')).toBeNull()
    expect(section().querySelector('b')).toBeNull()
  })

  it('AC-004-18: requests GET /api/status once per page load, with no polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderHome()
    await screen.findByTestId('home-status-banner')
    expect(statusCalls()).toBe(1)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(statusCalls()).toBe(1)
  })

  it('AC-004-15: the loaded section has no axe violations', async () => {
    const { container } = renderHome()
    await screen.findByTestId('home-status-banner')
    expect(await axe(container)).toHaveNoViolations()
  })
})

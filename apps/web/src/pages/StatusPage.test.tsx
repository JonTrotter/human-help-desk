import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AppRoutes } from '@/App'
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
  vi.unstubAllGlobals()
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

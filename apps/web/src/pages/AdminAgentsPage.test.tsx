import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { AdminAgentsPage } from '@/pages/AdminAgentsPage'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const me = (roles: string[]) => ({ name: 'Ann Admin', email: 'a@x', roles, accountType: null, accountTypeLocked: false, agentRevoked: false, signedInRecently: false })

const AGENTS = [
  { id: 1, name: 'Ada Agent', agentSince: '2026-12-01T10:00:00Z' },
  { id: 2, name: null, agentSince: '2026-11-30T10:00:00Z' },
]
const REVOKED = [
  { id: 3, name: 'Rex', reason: 'Spam notes', revokedAt: '2026-12-02T10:00:00Z', revokedBy: 'Ann Admin' },
  { id: 4, name: 'Gone', reason: 'Old', revokedAt: '2026-12-01T10:00:00Z', revokedBy: null },
]

type Opts = { roles?: string[] | null; agents?: unknown[]; revoked?: unknown[]; total?: number; write?: (url: string, body: string) => Response | Promise<Response> }

function stub({ roles = ['admin'], agents = AGENTS, revoked = REVOKED, total, write = () => new Response(null, { status: 204 }) }: Opts = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url === '/api/me') return roles ? json(200, me(roles)) : json(401, { error: 'x' })
    if (url.startsWith('/api/admin/agents/')) return write(url, String(init?.body))
    if (url.startsWith('/api/admin/agents')) {
      const items = url.includes('status=revoked') ? revoked : agents
      return json(200, { items, total: total ?? items.length, page: 1, pageSize: 50 })
    }
    return json(404, {})
  })
  return calls
}

function setDesktop(desktop: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: desktop, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
}

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/admin/agents" element={<><AdminAgentsPage /><Where /></>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

describe('AdminAgentsPage', () => {
  it('AC-003-60 lists Agents and turned-off accounts', async () => {
    setDesktop(true)
    stub()
    const { unmount } = renderAt('/admin/agents')
    expect(await screen.findByRole('heading', { level: 1, name: 'Agent access' })).toBeInTheDocument()
    expect(screen.getByText(/Agents made in the sign-in service are managed there\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agents' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Agent turned off' })).toHaveAttribute('href', '/admin/agents?status=revoked')
    const table = await screen.findByRole('table', { name: 'Agents' })
    expect(within(table).getByText('Ada Agent')).toBeInTheDocument()
    expect(within(table).getByText('No name on record')).toBeInTheDocument()
    expect(within(table).getByText('Agent since 2026-12-01')).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'Turn off Agent: Ada Agent, Account #1' })).toBeInTheDocument()
    unmount()
    setDesktop(false)
    renderAt('/admin/agents?status=revoked')
    expect(await screen.findByText('Turned off 2026-12-02 by Ann Admin')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agent turned off' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Spam notes')).toBeInTheDocument()
    expect(screen.getByText('Turned off 2026-12-01 by a deleted account')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Turn Agent back on: Rex, Account #3' })).toBeInTheDocument()
  })

  it('AC-003-60 the reason form validates, sends and moves focus', async () => {
    setDesktop(true)
    const calls = stub()
    const u = userEvent.setup()
    renderAt('/admin/agents')
    const open = await screen.findByRole('button', { name: 'Turn off Agent: Ada Agent, Account #1' })
    await u.click(open)
    const area = screen.getByRole('textbox', { name: 'Reason (only Admins see this)' })
    expect(area).toHaveFocus()
    expect(area).toHaveAttribute('maxlength', '500')
    await u.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(open).toHaveFocus()
    await u.click(open)
    await u.click(screen.getByRole('button', { name: 'Turn off Agent for Ada Agent (Account #1)' }))
    expect(screen.getByText('Give a reason.')).toBeInTheDocument()
    expect(calls.some((c) => c.url === '/api/admin/agents/revocations')).toBe(false)
    await u.type(screen.getByRole('textbox', { name: 'Reason (only Admins see this)' }), ' Spam ')
    expect(screen.getByText('6 of 500 characters')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Turn off Agent for Ada Agent (Account #1)' }))
    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent('Agent turned off for Ada Agent.')
    await waitFor(() => expect(screen.queryByText('Ada Agent')).not.toBeInTheDocument())
    expect(calls.find((c) => c.url === '/api/admin/agents/revocations')?.init?.body).toBe('{"id":1,"reason":"Spam"}')
  })

  it('AC-003-60 a failure shows the alert and keeps the form', async () => {
    setDesktop(true)
    let release: (r: Response) => void = () => {}
    stub({ write: () => new Promise<Response>((r) => (release = r)) })
    const u = userEvent.setup()
    renderAt('/admin/agents')
    await u.click(await screen.findByRole('button', { name: 'Turn off Agent: Ada Agent, Account #1' }))
    await u.type(screen.getByRole('textbox', { name: 'Reason (only Admins see this)' }), 'Spam')
    await u.click(screen.getByRole('button', { name: 'Turn off Agent for Ada Agent (Account #1)' }))
    expect(screen.getByRole('button', { name: 'Turning off…' })).toBeDisabled()
    release(json(409, { error: 'Agent is already turned off for this account.' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Agent is already turned off for this account.')
    expect(screen.getByRole('textbox', { name: 'Reason (only Admins see this)' })).toHaveValue('Spam')
    stub({ write: () => json(500, {}) })
    await u.click(screen.getByRole('button', { name: 'Turn off Agent for Ada Agent (Account #1)' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("We couldn't turn off Agent. Try again."))
  })

  it('AC-003-60 turn back on removes the row', async () => {
    setDesktop(true)
    let release: (r: Response) => void = () => {}
    const calls = stub({ write: () => new Promise<Response>((r) => (release = r)) })
    const u = userEvent.setup()
    renderAt('/admin/agents?status=revoked')
    await u.click(await screen.findByRole('button', { name: 'Turn Agent back on: Rex, Account #3' }))
    expect(screen.getByRole('button', { name: 'Turn Agent back on: Rex, Account #3' })).toBeDisabled()
    expect(screen.getByText('Turning on…')).toBeInTheDocument()
    release(new Response(null, { status: 204 }))
    await waitFor(() => expect(screen.queryByText('Rex')).not.toBeInTheDocument())
    expect(screen.getByText('Rex can choose Agent again.')).toBeInTheDocument()
    expect(calls.find((c) => c.url === '/api/admin/agents/restorations')?.init?.body).toBe('{"id":3}')
    stub({ write: () => json(503, {}) })
    await u.click(screen.getByRole('button', { name: 'Turn Agent back on: Gone, Account #4' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't turn Agent back on. Try again.")
  })

  it('AC-003-60 filter and paging live in the URL', async () => {
    setDesktop(true)
    const calls = stub({ total: 120 })
    const u = userEvent.setup()
    renderAt('/admin/agents?page=2')
    expect(await screen.findByRole('link', { name: 'Previous' })).toHaveAttribute('href', '/admin/agents')
    expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/admin/agents?page=3')
    expect(calls.some((c) => c.url === '/api/admin/agents?page=2')).toBe(true)
    await u.type(screen.getByRole('searchbox', { name: 'Filter by name' }), 'Ada')
    await u.click(screen.getByRole('button', { name: 'Filter' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/agents?q=Ada')
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/agents?q=Ada')).toBe(true))
  })

  it('AC-003-60 renders names, reasons and q as text', async () => {
    setDesktop(false)
    const evil = '<img src=x onerror=alert(1)>'
    stub({ revoked: [{ id: 9, name: evil, reason: evil, revokedAt: '2026-12-02T10:00:00Z', revokedBy: evil }] })
    const { container, unmount } = renderAt('/admin/agents?status=revoked')
    expect(await screen.findAllByText(evil, { exact: false })).not.toHaveLength(0)
    expect(container.querySelector('img')).toBeNull()
    unmount()
    stub({ agents: [] })
    renderAt(`/admin/agents?q=${encodeURIComponent(evil)}`)
    expect(await screen.findByText(`No names match “${evil}”.`)).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })

  it('AC-003-60 empty lists', async () => {
    setDesktop(true)
    stub({ agents: [], revoked: [] })
    const { unmount } = renderAt('/admin/agents')
    expect(await screen.findByText('No Agents yet.')).toBeInTheDocument()
    unmount()
    renderAt('/admin/agents?status=revoked')
    expect(await screen.findByText('No accounts have Agent turned off.')).toBeInTheDocument()
  })

  it('AC-003-60 a non-Admin sees the message and nothing is sent', async () => {
    for (const roles of [['user'], ['employee'], ['moderator']]) {
      const calls = stub({ roles })
      const { unmount } = renderAt('/admin/agents')
      expect(await screen.findByText('Only Admins can see this page.')).toBeInTheDocument()
      expect(screen.getByRole('heading', { level: 1, name: 'Agent access' })).toBeInTheDocument()
      expect(calls.filter((c) => c.url.startsWith('/api/admin'))).toEqual([])
      unmount()
    }
  })

  it('AC-003-60 signed out goes to sign-in', async () => {
    stub({ roles: null })
    renderAt('/admin/agents')
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/sign-in?returnTo=%2Fadmin%2Fagents'))
  })

  it('AC-003-64 same-named accounts show different IDs', async () => {
    for (const desktop of [true, false]) {
      setDesktop(desktop)
      stub({
        agents: [
          { id: 123, name: 'Alice Chen', agentSince: '2026-12-01T10:00:00Z' },
          { id: 456, name: 'Alice Chen', agentSince: '2026-11-30T10:00:00Z' },
        ],
      })
      const { unmount } = renderAt('/admin/agents')
      expect(await screen.findByText('Account #123')).toBeInTheDocument()
      expect(screen.getByText('Account #456')).toBeInTheDocument()
      expect(screen.getAllByText('Alice Chen')).toHaveLength(2)
      expect(screen.getByRole('button', { name: 'Turn off Agent: Alice Chen, Account #123' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Turn off Agent: Alice Chen, Account #456' })).toBeInTheDocument()
      unmount()
    }
  })

  it('AC-003-64 differing name sources show both names', async () => {
    setDesktop(true)
    stub({
      agents: [{ id: 7, name: 'Ada Bot', postsAs: 'Bea Bot', agentSince: '2026-12-01T10:00:00Z' }],
      revoked: [{ id: 8, name: 'Rex', postsAs: 'Mallory', reason: 'Spam', revokedAt: '2026-12-02T10:00:00Z', revokedBy: 'Ann Admin' }],
    })
    const { unmount } = renderAt('/admin/agents')
    const table = await screen.findByRole('table', { name: 'Agents' })
    expect(within(table).getByText('(also posts as Bea Bot)', { exact: false })).toBeInTheDocument()
    expect(within(table).getByText('Account #7')).toBeInTheDocument()
    unmount()
    renderAt('/admin/agents?status=revoked')
    expect(await screen.findByText('(also posts as Mallory)', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('Account #8')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Turn Agent back on: Rex, Account #8' })).toBeInTheDocument()
  })

  it('AC-003-64 the confirm form shows the ID and both names', async () => {
    setDesktop(false)
    const calls = stub({ agents: [{ id: 7, name: 'Ada Bot', postsAs: 'Bea Bot', agentSince: '2026-12-01T10:00:00Z' }] })
    const u = userEvent.setup()
    renderAt('/admin/agents')
    await u.click(await screen.findByRole('button', { name: 'Turn off Agent: Ada Bot, Account #7' }))
    expect(screen.getByText("You're turning off Agent for Account #7: Ada Bot (also posts as Bea Bot).")).toBeInTheDocument()
    await u.type(screen.getByRole('textbox', { name: 'Reason (only Admins see this)' }), 'Spam')
    await u.click(screen.getByRole('button', { name: 'Turn off Agent for Ada Bot (Account #7)' }))
    expect(await screen.findByText('Agent turned off for Ada Bot.')).toBeInTheDocument()
    expect(calls.find((c) => c.url === '/api/admin/agents/revocations')?.init?.body).toBe('{"id":7,"reason":"Spam"}')
  })

  it('AC-003-62 has no axe violations', async () => {
    for (const desktop of [true, false]) {
      setDesktop(desktop)
      for (const url of ['/admin/agents', '/admin/agents?status=revoked']) {
        stub({ write: () => json(409, { error: 'Agent is already turned off for this account.' }) })
        const { container, unmount } = renderAt(url)
        await screen.findAllByRole('button', { name: /^Turn/ })
        if (url === '/admin/agents') {
          const u = userEvent.setup()
          await u.click(screen.getByRole('button', { name: 'Turn off Agent: Ada Agent, Account #1' }))
          await u.type(screen.getByRole('textbox', { name: 'Reason (only Admins see this)' }), 'Spam')
          await u.click(screen.getByRole('button', { name: 'Turn off Agent for Ada Agent (Account #1)' }))
          await screen.findByRole('alert')
        }
        for (const dark of [false, true]) {
          document.documentElement.classList.toggle('dark', dark)
          expect((await axe(container)).violations).toEqual([])
        }
        unmount()
      }
      for (const opts of [{ agents: [] }, { roles: ['user'] }]) {
        stub(opts)
        const { container, unmount } = renderAt('/admin/agents')
        await screen.findByText(opts.roles ? 'Only Admins can see this page.' : 'No Agents yet.')
        for (const dark of [false, true]) {
          document.documentElement.classList.toggle('dark', dark)
          expect((await axe(container)).violations).toEqual([])
        }
        unmount()
      }
    }
  })
})

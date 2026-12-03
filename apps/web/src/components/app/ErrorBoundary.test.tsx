import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'
import { ServerErrorPage } from '@/pages/ServerErrorPage'

const SECRET = 'db password hunter2 at /srv/app/secret.rs'

const crash = vi.hoisted(() => ({ status: false, shell: false, renders: 0 }))

// The Status page throws on demand: a stand-in for any page with a render bug.
vi.mock('@/pages/StatusPage', () => ({
  StatusPage: () => {
    crash.renders++
    if (crash.status) throw new TypeError(SECRET)
    return <h1>Status</h1>
  },
}))

// The shell throws on demand, for the outer boundary (AC-002-16).
vi.mock('@/components/app/AppShell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/app/AppShell')>()
  return {
    AppShell: (props: Parameters<typeof actual.AppShell>[0]) => {
      if (crash.shell) throw new Error(SECRET)
      return actual.AppShell(props)
    },
  }
})

let fetchSpy: ReturnType<typeof vi.fn>

beforeEach(() => {
  crash.status = false
  crash.shell = false
  crash.renders = 0
  fetchSpy = vi.fn(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', fetchSpy)
  // React logs caught render errors to the console; that's the only report (AC-002-14). Keep the test output quiet.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A button inside the router that navigates, so tests can move between paths like a visitor would. */
function GoTo({ to }: { to: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(to)}>
      go {to}
    </button>
  )
}

function GoBy({ delta }: { delta: number }) {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(delta)}>
      go {delta}
    </button>
  )
}

function renderApp(path: string, extra?: React.ReactNode) {
  return render(
    <ErrorBoundary fallback={<ServerErrorPage standalone />}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        {extra}
      </MemoryRouter>
    </ErrorBoundary>,
  )
}

const errorHeading = () => screen.queryByRole('heading', { level: 1, name: 'Something went wrong' })

describe('ErrorBoundary in the app', () => {
  it('AC-002-13: a throwing route renders the page inside the shell, nav still present and current item kept', () => {
    crash.status = true
    renderApp('/status')
    const main = screen.getByRole('main')
    expect(
      within(main).getByRole('heading', {
        level: 1,
        name: 'Something went wrong',
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    expect(screen.getAllByRole('navigation', { name: 'Main' }).length).toBeGreaterThan(0)
    const current = document.querySelectorAll('[aria-current="page"]')
    expect(current.length).toBeGreaterThan(0)
    for (const link of current) expect(link).toHaveTextContent('Status')
  })

  it("AC-002-14: never renders the error's message or stack; nothing is fetched", () => {
    crash.status = true
    fetchSpy.mockClear()
    const { container } = renderApp('/status')
    const text = container.textContent ?? ''
    expect(text).not.toContain('hunter2')
    expect(text).not.toMatch(/TypeError|secret\.rs|at StatusPage|componentStack/)
    // The shell's own requests (who's signed in) are the only fetches; none carries the error.
    for (const call of fetchSpy.mock.calls) expect(JSON.stringify(call)).not.toContain('hunter2')
    expect(fetchSpy.mock.calls.every(([url]) => String(url) === '/api/me' || String(url).startsWith('/api/me'))).toBe(
      true,
    )
  })

  it('AC-002-15: navigating to another path clears the error', async () => {
    crash.status = true
    renderApp('/status')
    expect(errorHeading()).toBeInTheDocument()
    crash.status = false
    await userEvent.setup().click(screen.getAllByRole('link', { name: 'Back to Home' })[0])
    expect(errorHeading()).not.toBeInTheDocument()
    const current = document.querySelectorAll('[aria-current="page"]')
    for (const link of current) expect(link).toHaveTextContent('Home')
  })

  it('AC-002-15: Back and Forward to another path clear the error too', async () => {
    renderApp(
      '/',
      <>
        <GoTo to="/status" />
        <GoBy delta={-1} />
        <GoBy delta={1} />
      </>,
    )
    const user = userEvent.setup()
    crash.status = true
    await user.click(screen.getByRole('button', { name: 'go /status' }))
    expect(errorHeading()).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'go -1' }))
    expect(errorHeading()).not.toBeInTheDocument()
    crash.status = false
    await user.click(screen.getByRole('button', { name: 'go 1' }))
    expect(errorHeading()).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Status' })).toBeInTheDocument()
  })

  it('AC-002-15: stays on the error page on the same path, without re-rendering the page in a loop', async () => {
    crash.status = true
    renderApp('/status', <GoTo to="/status" />)
    expect(errorHeading()).toBeInTheDocument()
    const rendersAfterCrash = crash.renders
    await userEvent.setup().click(screen.getByRole('button', { name: 'go /status' }))
    expect(errorHeading()).toBeInTheDocument()
    expect(crash.renders).toBe(rendersAfterCrash)
  })

  it('AC-002-16: a throwing shell renders the standalone page in a main landmark with a plain / link', () => {
    crash.shell = true
    const { container } = renderApp('/kb')
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    const main = screen.getByRole('main')
    expect(
      within(main).getByRole('heading', {
        level: 1,
        name: 'Something went wrong',
      }),
    ).toBeInTheDocument()
    expect(within(main).getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
    expect(container.textContent).not.toContain('hunter2')
  })
})

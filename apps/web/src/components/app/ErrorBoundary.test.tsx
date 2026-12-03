import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'

const SECRET = 'SECRET-ERROR-MESSAGE /srv/internal/path'

/** The article API answers 200 with `null`, which the article page doesn't expect: it throws while rendering. */
function stubFetch() {
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/kb/articles/')) {
      return new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Promise<Response>(() => {})
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

let consoleError: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  // React logs caught render errors to the console (AC-002-14); keep the test output quiet.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  consoleError.mockRestore()
  vi.unstubAllGlobals()
  vi.doUnmock('@/components/app/AppShell')
  vi.resetModules()
})

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

const errorHeading = () => screen.findByRole('heading', { level: 1, name: 'Something went wrong' })

function Thrower({ message = SECRET }: { message?: string }): never {
  const error = new Error(message)
  error.stack = `Error: ${message}\n    at Thrower (/srv/internal/path/Thrower.tsx:1:1)`
  throw error
}

describe('ErrorBoundary', () => {
  it('AC-002-13: a throwing route renders the Something went wrong page inside the shell', async () => {
    stubFetch()
    renderAt('/kb/KB0000001')
    const h1 = await errorHeading()
    expect(screen.getByRole('main')).toContainElement(h1)
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    expect(screen.getAllByRole('navigation', { name: 'Main' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Reload Page' })).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
  })

  it('AC-002-13: the nav item the route marks stays current', async () => {
    stubFetch()
    renderAt('/kb/KB0000001')
    await errorHeading()
    const current = document.querySelectorAll('[aria-current="page"]')
    expect(current.length).toBeGreaterThan(0)
    for (const link of current) expect(link).toHaveTextContent('Knowledge Base')
  })

  it("AC-002-14: never renders the error's message or stack", () => {
    render(
      <ErrorBoundary fallback={<p>fallback</p>}>
        <Thrower />
      </ErrorBoundary>,
    )
    expect(screen.getByText('fallback')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/SECRET|srv|Thrower|internal/)
  })

  it("AC-002-14: the in-app page shows none of the error's details and nothing extra is fetched", async () => {
    const fetch = stubFetch()
    renderAt('/kb/KB0000001')
    await errorHeading()
    const text = screen.getByRole('main').textContent ?? ''
    expect(text).not.toMatch(/TypeError|null|undefined|category|stack|at /)
    // Only the page's own requests: the session check and the article. No error is reported anywhere.
    const urls = fetch.mock.calls.map(([input]) => String(input))
    for (const url of urls) expect(url).toMatch(/^\/api\/(me|kb\/articles\/KB0000001)$/)
  })

  it('AC-002-15: navigating to another path clears the error', async () => {
    stubFetch()
    renderAt('/kb/KB0000001')
    await errorHeading()
    await userEvent.setup().click(within(screen.getByRole('main')).getByRole('link', { name: 'Back to Home' }))
    expect(screen.queryByRole('heading', { name: 'Something went wrong' })).not.toBeInTheDocument()
    const current = document.querySelectorAll('[aria-current="page"]')
    for (const link of current) expect(link).toHaveTextContent('Home')
  })

  it('AC-002-15: stays on the error page on the same path', () => {
    const { rerender } = render(
      <ErrorBoundary resetKey="/a" fallback={<p>fallback</p>}>
        <Thrower />
      </ErrorBoundary>,
    )
    const renders = consoleError.mock.calls.length
    rerender(
      <ErrorBoundary resetKey="/a" fallback={<p>fallback</p>}>
        <Thrower />
      </ErrorBoundary>,
    )
    expect(screen.getByText('fallback')).toBeInTheDocument()
    // The child isn't rendered again, so nothing new is thrown or logged.
    expect(consoleError.mock.calls.length).toBe(renders)
  })

  it('AC-002-15: a new reset key renders the children again', () => {
    const { rerender } = render(
      <ErrorBoundary resetKey="/a" fallback={<p>fallback</p>}>
        <Thrower />
      </ErrorBoundary>,
    )
    rerender(
      <ErrorBoundary resetKey="/b" fallback={<p>fallback</p>}>
        <p>fine</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('fine')).toBeInTheDocument()
    expect(screen.queryByText('fallback')).not.toBeInTheDocument()
  })

  it('AC-002-16: a throwing shell renders the standalone page in a main landmark with a plain / link', async () => {
    stubFetch()
    vi.resetModules()
    vi.doMock('@/components/app/AppShell', () => ({
      AppShell: () => {
        throw new Error(SECRET)
      },
    }))
    document.body.innerHTML = '<div id="root"></div>'
    await import('@/main')
    const h1 = await errorHeading()
    const main = screen.getByRole('main')
    expect(main).toContainElement(h1)
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(within(main).getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
    expect(document.body.textContent).not.toMatch(/SECRET|srv/)
  })
})

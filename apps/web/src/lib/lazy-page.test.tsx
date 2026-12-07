// SPEC-002 (CHG-075): lazyPage, the helper every split page loads through (AC-002-64, AC-002-66).
import { act, render, screen } from '@testing-library/react'
import { Suspense, type ComponentType, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'
import { lazyPage } from '@/lib/lazy-page'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const Hello = ({ name }: { name: string }) => <h1>Hello {name}</h1>

/** Clears on a path change, as AppRoutes' boundary does (AC-002-15). */
function PathBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary resetKey={useLocation().pathname} fallback={<p>Something went wrong</p>}>
      {children}
    </ErrorBoundary>
  )
}

let go: (to: string) => void = () => {}
function Nav() {
  go = useNavigate()
  return null
}

/** The page under an error boundary and a Suspense, as in AppRoutes; `/other` is a static page. */
async function renderPage(Page: ComponentType<{ name: string }>) {
  // An awaited act, so React's retry after a suspension with `use` is flushed.
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/page']}>
        <Nav />
        <PathBoundary>
          <Suspense fallback={<p>Waiting</p>}>
            <Routes>
              <Route path="/page" element={<Page name="Ada" />} />
              <Route path="/other" element={<p>Other</p>} />
            </Routes>
          </Suspense>
        </PathBoundary>
      </MemoryRouter>,
    )
  })
}

describe('lazyPage', () => {
  it('AC-002-64 suspends on its first render and renders when its load resolves', async () => {
    const gate = deferred<ComponentType<{ name: string }>>()
    const Page = lazyPage(() => gate.promise)
    await renderPage(Page)
    expect(screen.getByText('Waiting')).toBeInTheDocument()
    await act(async () => gate.resolve(Hello))
    expect(await screen.findByRole('heading', { name: 'Hello Ada' })).toBeInTheDocument()
  })

  it('AC-002-64 loads once', async () => {
    const gate = deferred<ComponentType<{ name: string }>>()
    const load = vi.fn(() => gate.promise)
    const Page = lazyPage(load)
    await renderPage(Page)
    await renderPage(Page)
    void Page.preload()
    await act(async () => gate.resolve(Hello))
    expect(await screen.findAllByRole('heading', { name: 'Hello Ada' })).toHaveLength(2)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('AC-002-64 a loaded page renders at once', async () => {
    const load = vi.fn(async () => Hello)
    const Page = lazyPage(load)
    await Page.preload()
    // A plain synchronous render: no fallback, no wait, the heading is there in the first commit.
    render(
      <MemoryRouter>
        <Suspense fallback={<p>Waiting</p>}>
          <Page name="Ada" />
        </Suspense>
      </MemoryRouter>,
    )
    expect(screen.queryByText('Waiting')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Hello Ada' })).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('AC-002-64 preload loads ahead', async () => {
    const load = vi.fn(async () => Hello)
    const Page = lazyPage(load)
    await Page.preload()
    expect(load).toHaveBeenCalledTimes(1)
    await renderPage(Page)
    expect(screen.queryByText('Waiting')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Hello Ada' })).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('AC-002-66 a failed load reaches the boundary and the next render retries', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = true
    const load = vi.fn(async () => {
      if (fail) throw new Error('Failed to fetch dynamically imported module')
      return Hello
    })
    const Page = lazyPage(load)
    await renderPage(Page)
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument()
    // Staying on the entry keeps the error page and starts no new load.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(load).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Something went wrong')).toBeInTheDocument()

    fail = false
    await act(async () => go('/other'))
    expect(screen.getByText('Other')).toBeInTheDocument()
    await act(async () => go('/page'))
    expect(await screen.findByRole('heading', { name: 'Hello Ada' })).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(2)
    consoleError.mockRestore()
  })
})

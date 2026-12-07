// SPEC-002 (CHG-075): each page's code loads when it's first opened (AC-002-64 to AC-002-66). The static checks read
// App.tsx as text, as spa-routes.test.ts does. The rendering checks load a fresh App with the Status page's module
// mocked to wait for a gate, since src/test/setup.ts has already loaded every real page.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { act, render, screen, within } from '@testing-library/react'
import type { ComponentType } from 'react'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const raw = readFileSync(path.resolve(__dirname, '../App.tsx'), 'utf8')
// The code without its comments, so a comment that mentions import() isn't read as a call.
const source = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const STATIC_PAGES = ['HomePage', 'NotFoundPage', 'ServerErrorPage']

describe('App.tsx imports', () => {
  it('AC-002-64 only Home, Not Found and Something went wrong are static', () => {
    const statics = [...source.matchAll(/^import .* from '@\/pages\/(\w+)'/gm)].map((m) => m[1])
    expect(statics.sort()).toEqual(STATIC_PAGES)
    // Every other page element in ROUTES is a lazyPage.
    const start = source.indexOf('const ROUTES')
    const table = source.slice(start, source.indexOf('\n]', start))
    const elements = [...table.matchAll(/element: <(\w+)/g)].map((m) => m[1])
    expect(elements.length).toBeGreaterThanOrEqual(20)
    const lazies = new Set([...source.matchAll(/^const (\w+) = lazyPage\(/gm)].map((m) => m[1]))
    for (const name of elements) {
      if (name === 'HomePage') continue
      expect(lazies.has(name), `${name} comes through lazyPage`).toBe(true)
    }
    expect(table).toContain("{ path: '/', element: <HomePage />")
  })

  it('AC-002-64 every page import is a literal path', () => {
    const calls = [...source.matchAll(/\bimport\(([^)]*)\)/g)].map((m) => m[1])
    expect(calls.length).toBeGreaterThanOrEqual(20)
    for (const arg of calls) {
      expect(arg).toMatch(/^'@\/pages\/\w+'$/)
    }
    for (const line of source.split('\n').filter((l) => l.includes('lazyPage('))) {
      if (line.startsWith('import')) continue
      expect(line).toMatch(/^const (\w+) = lazyPage\(\(\) => import\('@\/pages\/\w+'\)\.then\(\(m\) => m\.\w+\)\)$/)
    }
  })
})

type Gate = { open: () => void; fail: boolean }

/** Loads a fresh App whose Status page waits for `gate.open()`, or fails while `gate.fail` is set. */
async function freshApp() {
  vi.resetModules()
  let open: () => void = () => {}
  let opened = new Promise<void>((resolve) => (open = resolve))
  const gate: Gate = {
    open: () => open(),
    fail: false,
  }
  let attempts = 0
  vi.doMock('@/pages/StatusPage', async () => {
    attempts += 1
    await opened
    if (gate.fail) {
      opened = new Promise<void>((resolve) => (open = resolve))
      throw new Error('Failed to fetch dynamically imported module')
    }
    return { StatusPage: () => <h1>System Status</h1> }
  })
  const { AppRoutes } = (await import('@/App')) as { AppRoutes: ComponentType }
  return { AppRoutes, gate, attempts: () => attempts }
}

let go: (to: string) => void = () => {}
function Nav() {
  go = useNavigate()
  return null
}

async function renderAt(AppRoutes: ComponentType, at: string) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[at]}>
        <Nav />
        <AppRoutes />
      </MemoryRouter>,
    )
  })
}

const main = () => screen.getByRole('main')

describe('AppRoutes with a page still loading', () => {
  beforeEach(() => vi.stubGlobal('fetch', () => new Promise<Response>(() => {})))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.doUnmock('@/pages/StatusPage')
    vi.resetModules()
  })

  it('AC-002-65 the first page shows the page-loading state', async () => {
    const { AppRoutes, gate } = await freshApp()
    await renderAt(AppRoutes, '/status')
    expect(within(main()).getByRole('status')).toHaveTextContent('Loading the page…')
    expect(within(main()).queryByRole('heading', { level: 1 })).toBeNull()
    expect(document.title).toBe('System Status · Human Help Desk')
    await act(async () => gate.open())
    expect(await within(main()).findByRole('heading', { level: 1, name: 'System Status' })).toBeInTheDocument()
    expect(screen.queryByTestId('page-loading')).toBeNull()
  })

  it('AC-002-65 a page change keeps the current page until the next arrives', async () => {
    const { AppRoutes, gate } = await freshApp()
    await renderAt(AppRoutes, '/no-such-page')
    expect(within(main()).getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    const title = document.title
    await act(async () => go('/status'))
    // Still the Not Found page, its title, and no page-loading state.
    expect(within(main()).getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(screen.queryByTestId('page-loading')).toBeNull()
    expect(document.title).toBe(title)
    await act(async () => gate.open())
    expect(await within(main()).findByRole('heading', { level: 1, name: 'System Status' })).toBeInTheDocument()
    expect(document.title).toBe('System Status · Human Help Desk')
  })

  it('AC-002-66 a failed page shows Something went wrong in the shell', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { AppRoutes, gate, attempts } = await freshApp()
    gate.fail = true
    await renderAt(AppRoutes, '/status')
    await act(async () => gate.open())
    expect(await within(main()).findByRole('heading', { level: 1, name: 'Something went wrong' })).toBeInTheDocument()
    expect(within(main()).getByRole('button', { name: 'Reload Page' })).toBeInTheDocument()
    // Inside the shell: the nav is still there.
    expect(screen.getByRole('navigation', { name: /main/i })).toBeInTheDocument()

    // Away and back: the page's code is fetched again, and the page renders when it arrives.
    gate.fail = false
    await act(async () => go('/no-such-page'))
    await act(async () => go('/status'))
    await act(async () => gate.open())
    expect(await within(main()).findByRole('heading', { level: 1, name: 'System Status' })).toBeInTheDocument()
    expect(attempts()).toBe(2)
    consoleError.mockRestore()
  })
})

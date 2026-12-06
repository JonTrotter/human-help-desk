import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { HIDDEN_POLL_MS, NotificationBell, POLL_MS } from '@/components/app/NotificationBell'
import { ME_CHANGED_EVENT } from '@/lib/auth-api'
import { NOTIFICATIONS_CHANGED_EVENT } from '@/lib/notifications-api'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ME = { name: 'Ada', email: 'ada@hhd.local', roles: ['user'] }

/** Stubs fetch: `/api/me` signed in (or not), and the count from `count()`. Returns the count calls. */
function stub(count: () => Response | Promise<Response> = () => json({ unread: 3 }), signedIn = true) {
  const calls: { url: string; signal?: AbortSignal | null }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/me') return signedIn ? json(ME) : json({ error: 'x' }, 401)
    calls.push({ url, signal: init?.signal })
    return count()
  })
  return calls
}

function renderBell(path = '/', onUnreadChange?: (unread: number) => void) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <NotificationBell onUnreadChange={onUnreadChange} />
      <Link to="/elsewhere">Elsewhere</Link>
    </MemoryRouter>,
  )
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  setVisibility('visible')
})

describe('NotificationBell', () => {
  it('AC-014-7 names and badge for 0, 1, 99 and 100', async () => {
    for (const [n, name, badge] of [
      [0, 'Notifications', null],
      [1, 'Notifications, 1 unread', '1'],
      [99, 'Notifications, 99 unread', '99'],
      [100, 'Notifications, more than 99 unread', '99+'],
    ] as const) {
      stub(() => json({ unread: n }))
      const view = renderBell()
      const link = await screen.findByRole('link', { name })
      expect(link).toHaveAttribute('href', '/notifications')
      const b = screen.queryByTestId('notification-badge')
      if (badge === null) expect(b).toBeNull()
      else {
        expect(b).toHaveTextContent(badge)
        expect(b).toHaveAttribute('aria-hidden')
      }
      expect(link.querySelector('svg')).toHaveAttribute('aria-hidden')
      view.unmount()
    }
  })

  it('AC-014-7 marks the link current on /notifications', async () => {
    stub()
    renderBell('/notifications')
    expect(await screen.findByRole('link', { name: 'Notifications, 3 unread' })).toHaveAttribute('aria-current', 'page')
  })

  it('AC-014-7 signed out shows no bell and sends nothing', async () => {
    const calls = stub(undefined, false)
    renderBell()
    await act(async () => {})
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('link', { name: /Notifications/ })).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('AC-014-7 fetches on sign-in, route change, visibility and the changed event', async () => {
    const calls = stub()
    renderBell()
    await screen.findByRole('link', { name: 'Notifications, 3 unread' })
    expect(calls).toHaveLength(1)
    await userEvent.click(screen.getByRole('link', { name: 'Elsewhere' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    act(() => setVisibility('visible'))
    await waitFor(() => expect(calls).toHaveLength(3))
    act(() => {
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    })
    await waitFor(() => expect(calls).toHaveLength(4))
    expect(calls.every((c) => c.url === '/api/notifications/count')).toBe(true)
  })

  it('AC-014-7 polls every 60 s while visible, one request at a time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let release: (r: Response) => void = () => {}
    const pending = new Promise<Response>((r) => (release = r))
    let first = true
    const calls = stub(() => {
      if (first) {
        first = false
        return pending
      }
      return json({ unread: 2 })
    })
    renderBell()
    await waitFor(() => expect(calls).toHaveLength(1))
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(calls).toHaveLength(2)
    expect(calls[0].signal?.aborted).toBe(true)
    release(json({ unread: 9 }))
    await screen.findByRole('link', { name: 'Notifications, 2 unread' })
    act(() => setVisibility('hidden'))
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3))
    expect(calls).toHaveLength(2)
  })

  it('AC-014-7 sends nothing offline and keeps the count on failure', async () => {
    let fail = false
    const calls = stub(() => (fail ? json({ error: 'x' }, 500) : json({ unread: 5 })))
    renderBell()
    await screen.findByRole('link', { name: 'Notifications, 5 unread' })
    fail = true
    act(() => {
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    })
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(screen.getByRole('link', { name: 'Notifications, 5 unread' })).toBeInTheDocument()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => {
      window.dispatchEvent(new Event('offline'))
    })
    act(() => {
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(calls).toHaveLength(2)
    vi.restoreAllMocks()
  })

  it('AC-014-7 stays quiet when the count fetch fails: no badge, no crash', async () => {
    // Vitest fails the run on any unhandled rejection, so a throw that escaped would show up here.
    const calls = stub(() => Promise.reject(new TypeError('Failed to fetch')))
    renderBell()
    await waitFor(() => expect(calls).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByRole('link', { name: 'Notifications' })).toHaveAttribute('href', '/notifications')
    expect(screen.queryByTestId('notification-badge')).toBeNull()
    // It keeps trying on the next trigger.
    act(() => {
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    })
    await waitFor(() => expect(calls).toHaveLength(2))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('notification-badge')).toBeNull()
  })

  it('AC-014-7 a 401 clears the count and stops polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let signedOut = false
    const calls = stub(() => (signedOut ? json({ error: 'x' }, 401) : json({ unread: 4 })))
    renderBell()
    await screen.findByRole('link', { name: 'Notifications, 4 unread' })
    signedOut = true
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    await screen.findByRole('link', { name: 'Notifications' })
    const n = calls.length
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3))
    expect(calls).toHaveLength(n)
  })

  it("AC-014-7 signing out forgets the count, so the next sign-in doesn't show it", async () => {
    let signedIn = true
    let release: (r: Response) => void = () => {}
    let hold = false
    let held = false
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/me') return signedIn ? json(ME) : json({ error: 'x' }, 401)
      if (!hold) return json({ unread: 5 })
      held = true
      return new Promise<Response>((r) => (release = r))
    })
    renderBell()
    await screen.findByRole('link', { name: 'Notifications, 5 unread' })
    signedIn = false
    act(() => void window.dispatchEvent(new Event(ME_CHANGED_EVENT)))
    await waitFor(() => expect(screen.queryByRole('link', { name: /Notifications/ })).toBeNull())
    signedIn = true
    hold = true
    act(() => void window.dispatchEvent(new Event(ME_CHANGED_EVENT)))
    expect(await screen.findByRole('link', { name: 'Notifications' })).not.toHaveAttribute('aria-label', /unread/)
    // The bell asks for the count in a passive effect, which on a slow machine can run after findByRole resolves.
    // Release the held response only once that request is in flight, or the release goes nowhere.
    await waitFor(() => expect(held).toBe(true))
    expect(screen.getByRole('link', { name: 'Notifications' })).not.toHaveAttribute('aria-label', /unread/)
    await act(async () => release(json({ unread: 2 })))
    await screen.findByRole('link', { name: 'Notifications, 2 unread' })
  })

  it('AC-014-7 writes nothing to storage', async () => {
    localStorage.clear()
    sessionStorage.clear()
    const cookie = document.cookie
    stub()
    renderBell()
    await screen.findByRole('link', { name: 'Notifications, 3 unread' })
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe(cookie)
  })

  it('AC-014-7 has no axe violations', async () => {
    for (const dark of [false, true]) {
      for (const width of [390, 1440]) {
        document.documentElement.classList.toggle('dark', dark)
        vi.stubGlobal('innerWidth', width)
        stub()
        const view = renderBell()
        await screen.findByRole('link', { name: 'Notifications, 3 unread' })
        expect(await axe(view.container), `dark=${dark} width=${width}`).toHaveNoViolations()
        view.unmount()
      }
    }
    document.documentElement.classList.remove('dark')
  })

  it('AC-002-57 reports each count to onUnreadChange, 0 included', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let signedIn = true
    let answer: Response | (() => Response) = () => json({ unread: 3 })
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/me') return signedIn ? json(ME) : json({ error: 'x' }, 401)
      return typeof answer === 'function' ? answer() : answer
    })
    const seen: number[] = []
    renderBell('/', (n) => seen.push(n))
    await screen.findByRole('link', { name: 'Notifications, 3 unread' })
    expect(seen.at(-1)).toBe(3)
    answer = () => json({ unread: 0 })
    act(() => void window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT)))
    await screen.findByRole('link', { name: 'Notifications' })
    expect(seen.at(-1)).toBe(0)
    answer = () => json({ unread: 7 })
    act(() => void window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT)))
    await screen.findByRole('link', { name: 'Notifications, 7 unread' })
    expect(seen.at(-1)).toBe(7)
    // A 401 clears it to 0.
    answer = () => json({ error: 'x' }, 401)
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    await screen.findByRole('link', { name: 'Notifications' })
    expect(seen.at(-1)).toBe(0)
    // Back to 5 on the next route change, then signing out reports 0 at once.
    answer = () => json({ unread: 5 })
    await userEvent.click(screen.getByRole('link', { name: 'Elsewhere' }))
    await screen.findByRole('link', { name: 'Notifications, 5 unread' })
    expect(seen.at(-1)).toBe(5)
    signedIn = false
    act(() => void window.dispatchEvent(new Event(ME_CHANGED_EVENT)))
    await waitFor(() => expect(screen.queryByRole('link', { name: /Notifications/ })).toBeNull())
    expect(seen.at(-1)).toBe(0)
  })

  it('AC-002-58 polls every 5 min while hidden and every 60 s while visible', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const calls = stub()
    renderBell()
    await waitFor(() => expect(calls).toHaveLength(1))
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(calls).toHaveLength(2)
    act(() => setVisibility('hidden'))
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_POLL_MS - 1000))
    expect(calls).toHaveLength(2)
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(calls).toHaveLength(3)
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_POLL_MS))
    expect(calls).toHaveLength(4)
    act(() => setVisibility('visible'))
    await waitFor(() => expect(calls).toHaveLength(5))
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(calls).toHaveLength(6)
  })

  it('AC-002-58 switching visibility sends no extra request when hidden and one when visible', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let release: (r: Response) => void = () => {}
    let hold = false
    const calls = stub(() => (hold ? new Promise<Response>((r) => (release = r)) : json({ unread: 3 })))
    renderBell()
    await waitFor(() => expect(calls).toHaveLength(1))
    act(() => setVisibility('hidden'))
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(calls).toHaveLength(1)
    hold = true
    act(() => setVisibility('visible'))
    await waitFor(() => expect(calls).toHaveLength(2))
    // One request at a time: the next one aborts the one in flight.
    act(() => void window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT)))
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(calls[1].signal?.aborted).toBe(true)
    release(json({ unread: 1 }))
    act(() => setVisibility('hidden'))
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2))
    expect(calls).toHaveLength(3)
  })

  it('AC-002-58 a 401 stops polling while hidden too', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let signedOut = false
    const calls = stub(() => (signedOut ? json({ error: 'x' }, 401) : json({ unread: 4 })))
    renderBell()
    await screen.findByRole('link', { name: 'Notifications, 4 unread' })
    act(() => setVisibility('hidden'))
    signedOut = true
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_POLL_MS))
    await screen.findByRole('link', { name: 'Notifications' })
    const n = calls.length
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_POLL_MS * 3))
    expect(calls).toHaveLength(n)
    // Becoming visible doesn't restart it either; the next route change does.
    act(() => setVisibility('visible'))
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2))
    expect(calls).toHaveLength(n)
    signedOut = false
    await userEvent.click(screen.getByRole('link', { name: 'Elsewhere' }))
    await screen.findByRole('link', { name: 'Notifications, 4 unread' })
  })

  it('AC-002-58 sends nothing while hidden and offline', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const calls = stub()
    renderBell()
    await screen.findByRole('link', { name: 'Notifications, 3 unread' })
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => void window.dispatchEvent(new Event('offline')))
    act(() => setVisibility('hidden'))
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_POLL_MS * 2))
    expect(calls).toHaveLength(1)
    vi.restoreAllMocks()
  })

  it('AC-002-58 signed out, nothing is fetched while hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const calls = stub(undefined, false)
    renderBell()
    act(() => setVisibility('hidden'))
    await act(() => vi.advanceTimersByTimeAsync(HIDDEN_POLL_MS * 2))
    expect(calls).toHaveLength(0)
  })
})

import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { NotificationsPage } from '@/pages/NotificationsPage'
import { NOTIFICATIONS_CHANGED_EVENT, type NotificationItem } from '@/lib/notifications-api'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ME = { name: 'Ada', email: 'ada@hhd.local', roles: ['user'] }
const AT = '2026-12-06T10:30:00Z'

const STATE: NotificationItem = { id: 'state:2', kind: 'state', ticketNumber: 'INC0000123', at: AT, unread: true, toState: 'in_progress', assigned: false }
const REPLY: NotificationItem = { id: 'reply:5', kind: 'reply', ticketNumber: 'INC0000123', at: AT, unread: false, assigned: false }
const HELD_STATE: NotificationItem = { ...STATE, id: 'state:7', ticketNumber: 'INC0000456', assigned: true, by: 'requester', toState: 'resolved' }
const HELD_REPLY: NotificationItem = { ...REPLY, id: 'reply:8', ticketNumber: 'INC0000456', unread: true, assigned: true, by: 'requester' }
const TAKE_OVER: NotificationItem = { id: 'assignment:9', kind: 'assignment', ticketNumber: 'INC0000789', at: AT, unread: true, assigned: false }

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>

function stub(handler: Handler, signedIn = true) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/me') return signedIn ? json(ME) : json({ error: 'x' }, 401)
    calls.push({ url, init })
    return handler(url, init)
  })
  return calls
}

const list = (items: NotificationItem[], unread = items.filter((i) => i.unread).length) => json({ items, unread })

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/notifications']}>
      <Routes>
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/tickets/:number" element={<p>Ticket page</p>} />
        <Route path="/sign-in" element={<p>Sign in page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('NotificationsPage', () => {
  it('AC-014-8 signed out redirects to sign in', async () => {
    stub(() => list([]), false)
    renderPage()
    expect(await screen.findByText('Sign in page')).toBeInTheDocument()
  })

  it('AC-014-8 the heading, caption and list in order', async () => {
    stub(() => list([STATE, REPLY]))
    renderPage()
    const ul = await screen.findByRole('list', { name: 'Notifications' })
    const h1 = screen.getByRole('heading', { level: 1, name: 'Notifications' })
    expect(h1).toHaveAttribute('tabindex', '-1')
    const caption = screen.getByText('From the last 30 days.')
    const button = screen.getByRole('button', { name: 'Mark all as read' })
    for (const [a, b] of [
      [h1, caption],
      [caption, button],
      [button, ul],
    ]) {
      expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    const items = within(ul).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    const time = items[0].querySelector('time')
    expect(time).toHaveAttribute('datetime', AT)
    expect(time).toHaveTextContent('2026-12-06 10:30 UTC')
    expect(within(items[0]).getByRole('link')).toHaveAttribute('href', '/tickets/INC0000123')
  })

  it('AC-014-8 every sentence in the table', async () => {
    const d = (id: number, decision: NotificationItem['decision'], itemKind: NotificationItem['itemKind']): NotificationItem => ({
      id: `decision:${id}`,
      kind: 'decision',
      ticketNumber: 'INC0000123',
      at: AT,
      unread: false,
      decision,
      itemKind,
      assigned: false,
    })
    stub(() =>
      list([
        STATE,
        REPLY,
        d(1, 'approve', 'ticket'),
        d(2, 'reject', 'reply'),
        d(3, 'make_public', 'ticket'),
        d(4, 'take_down', 'note'),
        d(5, 'appeal_overturn', 'reply'),
        d(6, 'appeal_uphold', 'ticket'),
      ]),
    )
    renderPage()
    const ul = await screen.findByRole('list', { name: 'Notifications' })
    expect(within(ul).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'An Agent changed INC0000123 to In Progress.',
      'An Agent replied to INC0000123.',
      'A Moderator approved INC0000123.',
      'A Moderator didn’t approve your reply on INC0000123.',
      'A Moderator made INC0000123 public.',
      'A Moderator took down your internal note on INC0000123.',
      'Your appeal was accepted: your reply on INC0000123 is published.',
      'Your appeal was decided: the decision on INC0000123 stands.',
    ])
    expect(within(ul).getAllByText('INC0000123')[0]).toHaveClass('text-mono')
  })

  it('AC-014-8 sentences for edits and edit appeals', async () => {
    const d = (id: number, decision: NotificationItem['decision'], itemKind: NotificationItem['itemKind']): NotificationItem => ({
      id: `decision:${id}`,
      kind: 'decision',
      ticketNumber: 'INC0000123',
      at: AT,
      unread: false,
      decision,
      itemKind,
      assigned: false,
    })
    stub(() => list([d(1, 'edit_approve', 'ticket'), d(2, 'appeal_restore', 'reply'), d(3, 'appeal_keep', 'ticket')]))
    renderPage()
    const ul = await screen.findByRole('list', { name: 'Notifications' })
    expect(within(ul).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'A Moderator edited and published INC0000123.',
      'Your appeal was accepted: your original text on your reply on INC0000123 is back.',
      'Your appeal was decided: the edit to INC0000123 stands.',
    ])
  })

  it('AC-014-8 unread items show New and read ones don\'t', async () => {
    stub(() => list([STATE, REPLY]))
    renderPage()
    const items = within(await screen.findByRole('list', { name: 'Notifications' })).getAllByRole('listitem')
    expect(within(items[0]).getByText('New')).toBeInTheDocument()
    expect(within(items[0]).getByRole('link')).toHaveClass('text-label')
    expect(within(items[1]).queryByText('New')).toBeNull()
    expect(within(items[1]).getByRole('link')).toHaveClass('text-body')
  })

  it('AC-014-8 renders every value as text and builds only ticket paths', async () => {
    const evil = '<img src=x onerror=alert(1)>/../../admin'
    stub(() => list([{ ...REPLY, ticketNumber: evil }]))
    const view = renderPage()
    const link = within(await screen.findByRole('list', { name: 'Notifications' })).getByRole('link')
    expect(link.getAttribute('href')).toBe(`/tickets/${encodeURIComponent(evil)}`)
    expect(link).toHaveTextContent(evil)
    expect(view.container.querySelector('img')).toBeNull()
  })

  it('AC-014-9 loading, empty and error states', async () => {
    stub(() => new Promise<Response>(() => {}))
    let view = renderPage()
    await waitFor(() => expect(screen.getAllByTestId('notification-skeleton')).toHaveLength(3))
    view.unmount()

    stub(() => list([]))
    view = renderPage()
    expect(await screen.findByText('No notifications from the last 30 days.')).toBeInTheDocument()
    expect(screen.getByTestId('notifications-empty-mascot')).toBeInTheDocument()
    expect(screen.getByText(/When an Agent replies to your ticket or changes its state/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
    expect(screen.getByText('Your humans have been suspiciously well behaved.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull()
    view.unmount()

    let fail = true
    stub(() => (fail ? json({ error: 'x' }, 500) : list([REPLY])))
    renderPage()
    expect(await screen.findByText('We couldn’t load your notifications. Check your connection and try again.')).toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('list', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('AC-014-9 opening an unread item marks it read, then navigates', async () => {
    const changed = vi.fn()
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, changed)
    const calls = stub((url) => (url === '/api/notifications/read' ? json({ marked: 1 }) : list([STATE, REPLY])))
    renderPage()
    await userEvent.click(await screen.findByRole('link', { name: 'An Agent changed INC0000123 to In Progress.' }))
    expect(await screen.findByText('Ticket page')).toBeInTheDocument()
    const mark = calls.find((c) => c.url === '/api/notifications/read')
    expect(mark?.init?.body).toBe('{"ids":["state:2"]}')
    expect(changed).toHaveBeenCalledTimes(1)
    window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, changed)
  })

  it('AC-014-9 a read item just navigates', async () => {
    const calls = stub(() => list([STATE, REPLY]))
    renderPage()
    await userEvent.click(await screen.findByRole('link', { name: /An Agent replied to INC0000123/ }))
    expect(await screen.findByText('Ticket page')).toBeInTheDocument()
    expect(calls.filter((c) => c.url === '/api/notifications/read')).toHaveLength(0)
  })

  it('AC-014-9 a slow mark still navigates after 2 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    stub((url) => (url === '/api/notifications/read' ? new Promise<Response>(() => {}) : list([STATE])))
    renderPage()
    const link = await screen.findByRole('link', { name: 'An Agent changed INC0000123 to In Progress.' })
    act(() => link.click())
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(screen.queryByText('Ticket page')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(600))
    expect(await screen.findByText('Ticket page')).toBeInTheDocument()
  })

  it('AC-014-9 a modified click marks nothing', async () => {
    const calls = stub(() => list([STATE]))
    renderPage()
    const link = await screen.findByRole('link', { name: 'An Agent changed INC0000123 to In Progress.' })
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
    }
    await new Promise((r) => setTimeout(r, 20))
    expect(calls.filter((c) => c.url === '/api/notifications/read')).toHaveLength(0)
  })

  it('AC-014-9 Mark all as read clears, announces and moves focus', async () => {
    const changed = vi.fn()
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, changed)
    let marked = false
    let release: () => void = () => {}
    stub(async (url) => {
      if (url === '/api/notifications/read-all') {
        await new Promise<void>((r) => (release = r))
        marked = true
        return json({ marked: 1 })
      }
      return marked ? list([{ ...STATE, unread: false }, REPLY]) : list([STATE, REPLY])
    })
    renderPage()
    const button = await screen.findByRole('button', { name: 'Mark all as read' })
    await userEvent.click(button)
    expect(await screen.findByRole('button', { name: 'Marking…' })).toBeDisabled()
    act(() => release())
    expect(await screen.findByText('All notifications marked as read.')).toBeInTheDocument()
    expect(screen.queryByText('New')).toBeNull()
    expect(screen.queryByRole('button', { name: /Mark/ })).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
    expect(changed).toHaveBeenCalled()
    window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, changed)
  })

  it('AC-014-9 Mark all as read reloads and says when some are still unread', async () => {
    let gets = 0
    stub((url) => {
      if (url === '/api/notifications/read-all') return json({ marked: 500 })
      gets += 1
      return list([STATE], 1)
    })
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }))
    expect(await screen.findByText('Some notifications are still unread. Press Mark all as read again.')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Mark all as read' })
    expect(button).toBeEnabled()
    await waitFor(() => expect(button).toHaveFocus())
    expect(gets).toBe(2)
  })

  it('AC-014-9 Mark all as read failures', async () => {
    // Any other status: an alert under the button, enabled again.
    stub((url) => (url === '/api/notifications/read-all' ? json({ error: 'x' }, 500) : list([STATE])))
    let view = renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t mark your notifications as read. Try again.')
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeEnabled()
    view.unmount()

    // 401: the signed-out message with a sign-in link back here.
    stub((url) => (url === '/api/notifications/read-all' ? json({ error: 'x' }, 401) : list([STATE])))
    view = renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }))
    expect(await screen.findByText('You’re signed out. Sign in to see your notifications.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in to continue' })).toHaveAttribute(
      'href',
      '/api/auth/login?returnTo=%2Fnotifications',
    )
    view.unmount()

    // The reload fails after a 200: the event still goes, the load error shows, focus on the H1.
    const changed = vi.fn()
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, changed)
    let gets = 0
    stub((url) => {
      if (url === '/api/notifications/read-all') return json({ marked: 1 })
      gets += 1
      return gets === 1 ? list([STATE]) : json({ error: 'x' }, 500)
    })
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }))
    expect(await screen.findByText('We couldn’t load your notifications. Check your connection and try again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Marking…' })).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
    expect(changed).toHaveBeenCalled()
    window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, changed)
  })

  it('AC-014-15 every assignee and assignment sentence', async () => {
    stub(() =>
      list([
        HELD_STATE,
        { ...HELD_STATE, id: 'state:10', by: 'agent', toState: 'in_progress' },
        HELD_REPLY,
        { ...HELD_REPLY, id: 'reply:11', by: 'agent' },
        TAKE_OVER,
      ]),
    )
    renderPage()
    const ul = await screen.findByRole('list', { name: 'Notifications' })
    expect(within(ul).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'The requester changed INC0000456 to Resolved. It’s assigned to you.',
      'Another Agent changed INC0000456 to In Progress. It’s assigned to you.',
      'The requester replied to INC0000456. It’s assigned to you.',
      'Another Agent replied to INC0000456. It’s assigned to you.',
      'Another Agent took over INC0000789 from you.',
    ])
    expect(within(ul).getByText('INC0000789')).toHaveClass('text-mono')
    expect(within(ul).getAllByRole('link')[4]).toHaveAttribute('href', '/tickets/INC0000789')
  })

  it('AC-014-15 the assignment icon', async () => {
    stub(() => list([TAKE_OVER, HELD_REPLY]))
    renderPage()
    const items = within(await screen.findByRole('list', { name: 'Notifications' })).getAllByRole('listitem')
    const take = items[0].querySelector('svg')
    expect(take).toHaveClass('lucide-user-minus')
    expect(take).toHaveAttribute('aria-hidden')
    expect(items[1].querySelector('svg')).toHaveClass('lucide-message-square')
  })

  it('AC-014-15 an unknown kind falls back', async () => {
    const odd = [
      { ...TAKE_OVER, id: 'escalation:1', kind: 'escalation' },
      { ...HELD_REPLY, id: 'reply:12', by: 'robot' },
    ] as unknown as NotificationItem[]
    stub(() => list(odd))
    renderPage()
    const ul = await screen.findByRole('list', { name: 'Notifications' })
    expect(within(ul).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Something happened on INC0000789.',
      'Something happened on INC0000456.',
    ])
    for (const li of within(ul).getAllByRole('listitem')) expect(li.querySelector('svg')).toHaveClass('lucide-bell')
  })

  it('AC-014-15 the empty state mentions assigned tickets', async () => {
    stub(() => list([]))
    renderPage()
    expect(
      await screen.findByText(
        'When an Agent replies to your ticket or changes its state, a Moderator decides on something you wrote, or something happens on a ticket assigned to you, it shows up here.',
      ),
    ).toBeInTheDocument()
  })

  it('AC-014-15 has no axe violations with assignee items', async () => {
    for (const dark of [false, true]) {
      for (const width of [390, 1440]) {
        document.documentElement.classList.toggle('dark', dark)
        vi.stubGlobal('innerWidth', width)
        stub(() => list([HELD_REPLY, HELD_STATE, TAKE_OVER, REPLY]))
        const view = renderPage()
        await screen.findByRole('list', { name: 'Notifications' })
        expect(await axe(view.container), `dark=${dark} width=${width}`).toHaveNoViolations()
        view.unmount()
      }
    }
    document.documentElement.classList.remove('dark')
  })

  it('AC-014-9 has no axe violations', async () => {
    const cases: [string, Handler][] = [
      ['unread and read', () => list([STATE, REPLY])],
      ['assignee items', () => list([HELD_REPLY, HELD_STATE, TAKE_OVER])],
      ['empty', () => list([])],
      ['error', () => json({ error: 'x' }, 500)],
    ]
    for (const dark of [false, true]) {
      for (const width of [390, 1440]) {
        for (const [label, handler] of cases) {
          document.documentElement.classList.toggle('dark', dark)
          vi.stubGlobal('innerWidth', width)
          stub(handler)
          const view = renderPage()
          await waitFor(() => expect(screen.queryByText('Loading notifications…')).toBeNull())
          await screen.findByRole('heading', { level: 1 })
          expect(await axe(view.container), `${label} dark=${dark} width=${width}`).toHaveNoViolations()
          view.unmount()
        }
      }
    }
    document.documentElement.classList.remove('dark')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchNotifications, fetchUnreadCount, markAllRead, markRead, type NotificationItem } from '@/lib/notifications-api'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

afterEach(() => vi.unstubAllGlobals())

describe('notifications-api', () => {
  it('AC-014-15 the item type carries assigned and by', async () => {
    const assigned: NotificationItem = {
      id: 'reply:3',
      kind: 'reply',
      ticketNumber: 'INC0000001',
      at: '2026-12-06T10:30:00Z',
      unread: true,
      assigned: true,
      by: 'requester',
    }
    const takeOver: NotificationItem = {
      id: 'assignment:4',
      kind: 'assignment',
      ticketNumber: 'INC0000001',
      at: '2026-12-06T10:30:00Z',
      unread: true,
      assigned: false,
    }
    vi.stubGlobal('fetch', async () => json({ items: [assigned, takeOver], unread: 2 }))
    expect(await fetchNotifications()).toEqual({ ok: true, value: { items: [assigned, takeOver], unread: 2 } })
  })

  it('AC-014-7 fetchUnreadCount maps 200 and 401', async () => {
    const fetchMock = vi.fn(async () => json({ unread: 7 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchUnreadCount()).toEqual({ ok: true, value: 7 })
    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/count', expect.objectContaining({ credentials: 'same-origin' }))
    vi.stubGlobal('fetch', async () => json({ error: 'x' }, 401))
    expect(await fetchUnreadCount()).toEqual({ ok: false, status: 401 })
  })

  it('AC-014-7 fetchUnreadCount maps a network error, an abort and a bad body to status 0', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await fetchUnreadCount()).toEqual({ ok: false, status: 0 })
    const controller = new AbortController()
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted()
      return json({ unread: 1 })
    })
    controller.abort()
    expect(await fetchUnreadCount(controller.signal)).toEqual({ ok: false, status: 0 })
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 200 }))
    expect(await fetchUnreadCount()).toEqual({ ok: false, status: 0 })
  })

  it('AC-014-9 markRead and markAllRead send same-origin JSON and map each status', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => json({ marked: 1 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await markRead(['state:1'])).toEqual({ ok: true, value: 1 })
    expect(fetchMock).toHaveBeenLastCalledWith('/api/notifications/read', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{"ids":["state:1"]}',
    })
    expect(await markAllRead()).toEqual({ ok: true, value: 1 })
    expect(fetchMock.mock.lastCall?.[0]).toBe('/api/notifications/read-all')
    for (const status of [401, 403, 413, 500]) {
      vi.stubGlobal('fetch', async () => json({ error: 'x' }, status))
      expect(await markRead(['state:1'])).toEqual({ ok: false, status })
      expect(await markAllRead()).toEqual({ ok: false, status })
    }
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    expect(await markAllRead()).toEqual({ ok: false, status: 0 })
  })
})

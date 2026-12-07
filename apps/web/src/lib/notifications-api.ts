/** The notifications API (SPEC-014, CHG-051). */

/** Dispatched on `window` after marks change, so the top bar's bell fetches its count again (AC-014-7). */
export const NOTIFICATIONS_CHANGED_EVENT = 'hhd:notifications-changed'

export type NotificationItem = {
  id: string
  kind: 'state' | 'reply' | 'decision' | 'assignment'
  ticketNumber: string
  at: string
  unread: boolean
  toState?: string
  decision?: 'approve' | 'reject' | 'make_public' | 'take_down' | 'appeal_overturn' | 'appeal_uphold' | 'edit_approve' | 'appeal_restore' | 'appeal_keep'
  itemKind?: 'ticket' | 'reply' | 'note'
  /** About a ticket assigned to you (AC-014-13, CHG-058). */
  assigned: boolean
  /** Who acted, as a role, only when `assigned` (AC-014-13). */
  by?: 'requester' | 'agent'
}

export type NotificationsList = { items: NotificationItem[]; unread: number }

export type Fetched<T> = { ok: true; value: T } | { ok: false; status: number }

/** `GET /api/notifications/count` (AC-014-3). A network failure, an abort or a body that isn't JSON is status 0. */
export async function fetchUnreadCount(signal?: AbortSignal): Promise<Fetched<number>> {
  try {
    const res = await fetch('/api/notifications/count', { credentials: 'same-origin', signal })
    if (!res.ok) return { ok: false, status: res.status }
    const body = (await res.json()) as { unread?: unknown }
    return typeof body.unread === 'number' ? { ok: true, value: body.unread } : { ok: false, status: 0 }
  } catch {
    return { ok: false, status: 0 }
  }
}

/** `GET /api/notifications` (AC-014-2). */
export async function fetchNotifications(signal?: AbortSignal): Promise<Fetched<NotificationsList>> {
  try {
    const res = await fetch('/api/notifications', { credentials: 'same-origin', signal })
    if (!res.ok) return { ok: false, status: res.status }
    const body = (await res.json()) as NotificationsList
    if (!Array.isArray(body.items) || typeof body.unread !== 'number') return { ok: false, status: 0 }
    return { ok: true, value: body }
  } catch {
    return { ok: false, status: 0 }
  }
}

async function post(path: string, body?: unknown): Promise<Fetched<number>> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) return { ok: false, status: res.status }
    const json = (await res.json()) as { marked?: unknown }
    return { ok: true, value: typeof json.marked === 'number' ? json.marked : 0 }
  } catch {
    return { ok: false, status: 0 }
  }
}

/** `POST /api/notifications/read` (AC-014-4). */
export const markRead = (ids: string[]) => post('/api/notifications/read', { ids })

/** `POST /api/notifications/read-all` (AC-014-5). */
export const markAllRead = () => post('/api/notifications/read-all')

/** The bell's accessible name (AC-014-7). */
export function bellName(unread: number) {
  if (unread <= 0) return 'Notifications'
  if (unread >= 100) return 'Notifications, more than 99 unread'
  return `Notifications, ${unread} unread`
}

/** The badge's text (AC-014-7). */
export const badgeText = (unread: number) => (unread > 99 ? '99+' : String(unread))

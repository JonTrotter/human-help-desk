import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Bell } from 'lucide-react'
import { badgeText, bellName, fetchUnreadCount, NOTIFICATIONS_CHANGED_EVENT } from '@/lib/notifications-api'
import { useOnline } from '@/lib/use-online'
import { useMe } from '@/lib/use-me'
import { cn } from '@/lib/utils'

/** How often the count is fetched while the page is visible (AC-014-7). */
export const POLL_MS = 60_000

/** How often the count is fetched while the page is hidden, so a background tab's title follows it (AC-002-58). */
export const HIDDEN_POLL_MS = 300_000

/**
 * The top bar's notifications link (AC-014-7). Signed in only. It fetches the unread count on sign-in, every route
 * change, every 60 seconds while visible and every 5 minutes while hidden (AC-002-58), when the page becomes visible
 * again and on `NOTIFICATIONS_CHANGED_EVENT`, one request at a time. Nothing is stored in the browser. Each count it
 * holds, 0 included, goes to `onUnreadChange`, which the shell puts in the title (AC-002-57).
 */
export function NotificationBell({ onUnreadChange }: { onUnreadChange?: (unread: number) => void } = {}) {
  const me = useMe()
  const signedIn = !!me
  const online = useOnline()
  const { pathname } = useLocation()
  const [unread, setUnread] = useState(0)
  // A 401 stops polling until the next route change.
  const [stopped, setStopped] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  const onlineRef = useRef(online)
  onlineRef.current = online
  const stoppedRef = useRef(stopped)
  stoppedRef.current = stopped

  // Report every count the bell holds, so the title and the badge always agree (AC-002-57). A layout effect, so the
  // shell's title changes before the browser paints the bell's change, and signing out drops it at once.
  const report = useRef(onUnreadChange)
  report.current = onUnreadChange
  const held = signedIn ? unread : 0
  useLayoutEffect(() => {
    report.current?.(held)
  }, [held])

  const refresh = useRef(() => {})
  refresh.current = () => {
    if (!signedIn || !onlineRef.current) return
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    fetchUnreadCount(controller.signal)
      .then((r) => {
        if (controller.signal.aborted) return
        if (r.ok) setUnread(r.value)
        else if (r.status === 401) {
          setUnread(0)
          setStopped(true)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (inFlight.current === controller) inFlight.current = null
      })
  }

  // Sign-in and every route change. Signing out forgets the count, so the next account never sees it.
  useEffect(() => {
    if (!signedIn) {
      setUnread(0)
      return
    }
    setStopped(false)
    refresh.current()
  }, [signedIn, pathname])

  // The interval, visibility and the changed event.
  useEffect(() => {
    if (!signedIn || stopped) return
    // One timer, whose period follows visibility: 60 s visible, 5 min hidden (AC-014-7, AC-002-58).
    let timer: ReturnType<typeof setInterval> | undefined
    const start = () => {
      if (timer !== undefined) clearInterval(timer)
      const period = document.visibilityState === 'visible' ? POLL_MS : HIDDEN_POLL_MS
      timer = setInterval(() => refresh.current(), period)
    }
    const stop = () => {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh.current()
      start()
    }
    const onChanged = () => refresh.current()
    start()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged)
    }
  }, [signedIn, stopped])

  useEffect(() => () => inFlight.current?.abort(), [])

  if (!signedIn) return null
  const current = pathname === '/notifications'
  return (
    <Link
      to="/notifications"
      data-notification-bell
      aria-label={bellName(unread)}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'relative inline-flex size-11 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring',
      )}
    >
      <Bell aria-hidden className="size-5" />
      {unread > 0 && (
        <span
          aria-hidden
          data-testid="notification-badge"
          className="absolute end-0 top-0 min-w-5 rounded-full bg-primary px-1 text-center text-caption text-primary-foreground"
        >
          {badgeText(unread)}
        </span>
      )}
    </Link>
  )
}

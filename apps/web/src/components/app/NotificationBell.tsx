import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Bell } from 'lucide-react'
import { badgeText, bellName, fetchUnreadCount, NOTIFICATIONS_CHANGED_EVENT } from '@/lib/notifications-api'
import { useOnline } from '@/lib/use-online'
import { useMe } from '@/lib/use-me'
import { cn } from '@/lib/utils'

/** How often the count is fetched while the page is visible (AC-014-7). */
export const POLL_MS = 60_000

/**
 * The top bar's notifications link (AC-014-7). Signed in only. It fetches the unread count on sign-in, every route
 * change, every 60 seconds while visible, when the page becomes visible again and on `NOTIFICATIONS_CHANGED_EVENT`,
 * one request at a time. Nothing is stored in the browser.
 */
export function NotificationBell() {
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
    let timer: ReturnType<typeof setInterval> | undefined
    const start = () => {
      if (timer === undefined && document.visibilityState === 'visible') {
        timer = setInterval(() => refresh.current(), POLL_MS)
      }
    }
    const stop = () => {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh.current()
        start()
      } else stop()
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

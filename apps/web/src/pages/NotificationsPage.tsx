import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { ArrowRightLeft, Bell, MessageSquare, ShieldCheck, UserMinus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Mascot } from '@/components/app/BotParts'
import { loginUrl } from '@/lib/auth-api'
import {
  fetchNotifications,
  markAllRead,
  markRead,
  NOTIFICATIONS_CHANGED_EVENT,
  type NotificationItem,
  type NotificationsList,
} from '@/lib/notifications-api'
import { isoDateTime, stateLabel } from '@/lib/tickets-api'
import { useMe } from '@/lib/use-me'
import { cn } from '@/lib/utils'
import { LoadingLine } from '@/components/app/LoadingLine'

/** How long opening an unread item waits for its mark before navigating (AC-014-9). */
export const MARK_WAIT_MS = 2000

const LOAD_ERROR = 'We couldn’t load your notifications. Check your connection and try again.'
const SIGNED_OUT = 'You’re signed out. Sign in to see your notifications.'
const MARK_ERROR = 'We couldn’t mark your notifications as read. Try again.'

function Num({ n }: { n: string }) {
  return <span className="text-mono">{n}</span>
}

/** Who acted on a ticket assigned to you, as a role (AC-014-15). */
const BY = { requester: 'The requester', agent: 'Another Agent' } as const

/** The item's sentence (AC-014-8, AC-014-15). Every value is React text. */
export function Sentence({ item }: { item: NotificationItem }) {
  const n = <Num n={item.ticketNumber} />
  const fallback = <>Something happened on {n}.</>
  if (item.assigned && (item.kind === 'state' || item.kind === 'reply')) {
    const who = item.by === 'requester' || item.by === 'agent' ? BY[item.by] : null
    if (!who) return fallback
    return item.kind === 'state' ? (
      <>
        {who} changed {n} to {stateLabel(item.toState ?? '')}. It’s assigned to you.
      </>
    ) : (
      <>
        {who} replied to {n}. It’s assigned to you.
      </>
    )
  }
  if (item.kind === 'assignment') return <>Another Agent took over {n} from you.</>
  if (item.kind !== 'state' && item.kind !== 'reply' && item.kind !== 'decision') return fallback
  if (item.kind === 'state') {
    return <>An Agent changed {n} to {stateLabel(item.toState ?? '')}.</>
  }
  if (item.kind === 'reply') return <>An Agent replied to {n}.</>
  const thing =
    item.itemKind === 'reply' ? (
      <>your reply on {n}</>
    ) : item.itemKind === 'note' ? (
      <>your internal note on {n}</>
    ) : (
      n
    )
  switch (item.decision) {
    case 'approve':
      return <>A Moderator approved {thing}.</>
    case 'reject':
      return <>A Moderator didn’t approve {thing}.</>
    case 'make_public':
      return <>A Moderator made {thing} public.</>
    case 'take_down':
      return <>A Moderator took down {thing}.</>
    case 'appeal_overturn':
      return <>Your appeal was accepted: {thing} is published.</>
    case 'appeal_uphold':
      return <>Your appeal was decided: the decision on {thing} stands.</>
    case 'edit_approve':
      return <>A Moderator edited and published {thing}.</>
    case 'appeal_restore':
      return <>Your appeal was accepted: your original text on {thing} is back.</>
    case 'appeal_keep':
      return <>Your appeal was decided: the edit to {thing} stands.</>
    default:
      return <>A Moderator decided on {thing}.</>
  }
}

const ICONS: Record<string, typeof Bell> = {
  state: ArrowRightLeft,
  reply: MessageSquare,
  decision: ShieldCheck,
  assignment: UserMinus,
}

/** The item's icon: an unknown kind or `by` (a newer API) gets the bell (AC-014-15). */
function iconFor(item: NotificationItem) {
  if (item.assigned && item.by !== 'requester' && item.by !== 'agent') return Bell
  return ICONS[item.kind] ?? Bell
}

type Load = { status: 'loading' } | { status: 'error'; signedOut: boolean } | { status: 'ready'; list: NotificationsList }

/** `/notifications` (AC-014-8, AC-014-9). */
export function NotificationsPage() {
  const me = useMe()
  if (me === undefined) {
    return (
      <>
        <p role="status" className="text-body text-muted-foreground">
          Checking your sign-in…
        </p>
        <LoadingLine />
      </>
    )
  }
  if (me === null) return <Navigate to={`/sign-in?returnTo=${encodeURIComponent('/notifications')}`} replace />
  return <Notifications />
}

function Notifications() {
  const navigate = useNavigate()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [reload, setReload] = useState(0)
  const [marking, setMarking] = useState(false)
  const [markError, setMarkError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    fetchNotifications(controller.signal).then((r) => {
      if (controller.signal.aborted) return
      setLoad(r.ok ? { status: 'ready', list: r.value } : { status: 'error', signedOut: r.status === 401 })
    })
    return () => controller.abort()
  }, [reload])

  async function open(e: MouseEvent<HTMLAnchorElement>, item: NotificationItem, to: string) {
    if (!item.unread) return
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    await Promise.race([markRead([item.id]), new Promise((resolve) => setTimeout(resolve, MARK_WAIT_MS))])
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    navigate(to)
  }

  async function markAll() {
    setMarking(true)
    setMarkError(null)
    setAnnouncement('')
    const r = await markAllRead()
    if (!r.ok) {
      setMarking(false)
      if (r.status === 401) {
        setLoad({ status: 'error', signedOut: true })
        headingRef.current?.focus()
      } else {
        setMarkError(MARK_ERROR)
      }
      return
    }
    const next = await fetchNotifications()
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    setMarking(false)
    if (!next.ok) {
      setLoad({ status: 'error', signedOut: next.status === 401 })
      headingRef.current?.focus()
      return
    }
    setLoad({ status: 'ready', list: next.value })
    if (next.value.unread === 0) {
      setAnnouncement('All notifications marked as read.')
      headingRef.current?.focus()
    } else {
      setAnnouncement('Some notifications are still unread. Press Mark all as read again.')
      // The button is enabled again on the next render; keep focus on it.
      setTimeout(() => buttonRef.current?.focus(), 0)
    }
  }

  let body: ReactNode
  if (load.status === 'loading') {
    body = (
      <>
        <LoadingLine />
        <div aria-busy="true">
          <p className="sr-only" role="status">
            Loading notifications…
          </p>
          <ul aria-hidden className="divide-y rounded-lg border bg-card">
            {Array.from({ length: 3 }, (_, i) => (
              <li
                key={i}
                data-testid="notification-skeleton"
                className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none"
              >
                <span className="size-4 rounded-sm bg-muted" />
                <span className="h-4 flex-1 rounded-sm bg-muted" />
                <span className="h-4 w-24 rounded-sm bg-muted" />
              </li>
            ))}
          </ul>
        </div>
      </>
    )
  } else if (load.status === 'error') {
    body = load.signedOut ? (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
        <p className="text-label">{SIGNED_OUT}</p>
        <Button asChild variant="secondary">
          <a href={loginUrl('/notifications')}>Sign in to continue</a>
        </Button>
      </div>
    ) : (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
        <p className="text-label">{LOAD_ERROR}</p>
        <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  } else if (load.list.items.length === 0) {
    body = (
      <div className="flex flex-col items-start gap-3 rounded-lg border bg-card p-6">
        <Mascot testId="notifications-empty-mascot" />
        <p className="text-label">No notifications from the last 30 days.</p>
        <p className="text-small text-muted-foreground">
          When an Agent replies to your ticket or changes its state, a Moderator decides on something you wrote, or
          something happens on a ticket assigned to you, it shows up here.
        </p>
        <Button asChild variant="secondary">
          <Link to="/tickets/new">Submit a Ticket</Link>
        </Button>
        <p className="text-small text-muted-foreground">Your humans have been suspiciously well behaved.</p>
      </div>
    )
  } else {
    const anyUnread = load.list.items.some((i) => i.unread)
    body = (
      <>
        {anyUnread && (
          <div className="mb-4 flex flex-col items-start gap-2">
            <Button ref={buttonRef} variant="secondary" disabled={marking} onClick={markAll}>
              {marking ? 'Marking…' : 'Mark all as read'}
            </Button>
            {markError && (
              <p role="alert" className="text-small text-danger">
                {markError}
              </p>
            )}
          </div>
        )}
        <ul aria-label="Notifications" className="divide-y rounded-lg border bg-card">
          {load.list.items.map((item) => {
            const Icon = iconFor(item)
            const to = `/tickets/${encodeURIComponent(item.ticketNumber)}`
            return (
              <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                <Icon aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link
                    to={to}
                    onClick={(e) => void open(e, item, to)}
                    className={cn(
                      'flex min-h-11 items-center rounded-sm text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring lg:min-h-0',
                      item.unread ? 'text-label' : 'text-body',
                    )}
                  >
                    <span>
                      <Sentence item={item} />
                    </span>
                  </Link>
                  <time dateTime={item.at} className="text-mono text-caption text-muted-foreground">
                    {isoDateTime(item.at)}
                  </time>
                </div>
                {item.unread && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 text-caption">
                    <span aria-hidden className="size-2 rounded-full bg-primary" />
                    New
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </>
    )
  }

  return (
    <div className="max-w-3xl">
      <h1 ref={headingRef} tabIndex={-1} className="text-h1 focus-visible:outline-none">
        Notifications
      </h1>
      <p className="mt-1 mb-4 text-caption text-muted-foreground">From the last 30 days.</p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {body}
    </div>
  )
}

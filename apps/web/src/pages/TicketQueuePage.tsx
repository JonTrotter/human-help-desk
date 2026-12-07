import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import { cleanQuery } from '@/lib/kb-api'
import { ticketTypeFor } from '@/lib/ticket-types'
import {
  assigneeText,
  fetchTicketQueue,
  isoDateTime,
  PRIORITY_BADGE,
  PRIORITY_LABELS,
  QUEUE_MAX_QUERY,
  QUEUE_PAGE_SIZE,
  QUEUE_SHOWS,
  QUEUE_SORTS,
  QUEUE_TABS,
  QUEUE_PRIORITIES,
  QUEUE_TYPES,
  SignedOutError,
  showParams,
  DELETED_TEXT,
  type QueueItem,
  type QueuePage,
  type QueueShow,
  type QueueSort,
  type QueuePriority,
  QUEUE_ASSIGNEES,
  type QueueAssignee,
  type QueueTab,
  type QueueType,
} from '@/lib/tickets-api'
import { cn } from '@/lib/utils'
import { useMe } from '@/lib/use-me'
import { Mascot } from '@/components/app/BotParts'
import { StateWithBadge } from '@/pages/ticket/TicketBadge'
import { LoadingLine } from '@/components/app/LoadingLine'

/** Tables become cards below 1024px (design spec §3). Pagination follows the same switch (§5). */
const DESKTOP = '(min-width: 1024px)'
const MAX_PAGE = 100_000
/** A queue menu: full width on its own line on a phone, its natural width in the row from `sm` (AC-006-129). */
const MENU =
  'h-[var(--layout-control-height)] min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:flex-none'

function useIsDesktop() {
  const supported = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  const [desktop, setDesktop] = useState(() => (supported ? window.matchMedia(DESKTOP).matches : true))
  useEffect(() => {
    // Check again here: the effect can run after the render that saw `matchMedia`, and it may be gone by then.
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(DESKTOP)
    const onChange = () => setDesktop(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return desktop
}

type View = { key: string; pages: number; items: QueueItem[]; total: number; counts: QueuePage['counts'] }
type Load = { status: 'loading' } | { status: 'error' } | { status: 'signed-out' } | { status: 'ok'; view: View }

/**
 * The URL is untrusted: unknown tabs fall back to Open, unknown shows to All tickets (AC-006-89), unknown sorts to
 * Newest first (AC-006-107), unknown types and priorities to All (AC-006-129), bad pages to 1, and `q` is cleaned
 * like the KB's.
 */
function readParams(params: URLSearchParams) {
  const rawTab = params.get('tab')
  const tab: QueueTab = QUEUE_TABS.some((t) => t.value === rawTab) ? (rawTab as QueueTab) : 'open'
  const q = cleanQuery(params.get('q') ?? '').text
  const rawPage = params.get('page') ?? ''
  const page = /^\d{1,6}$/.test(rawPage) && Number(rawPage) >= 1 ? Math.min(Number(rawPage), MAX_PAGE) : 1
  const rawShow = params.get('show')
  const show: QueueShow = QUEUE_SHOWS.some((s) => s.value === rawShow) ? (rawShow as QueueShow) : 'all'
  const rawSort = params.get('sort')
  const sort: QueueSort = QUEUE_SORTS.some((s) => s.value === rawSort) ? (rawSort as QueueSort) : 'newest'
  const rawType = params.get('type')
  const type = QUEUE_TYPES.find((t) => t.value === rawType)?.value
  const rawPriority = params.get('priority')
  const priority = QUEUE_PRIORITIES.find((p) => p.value === rawPriority)?.value
  // Only an Agent's page uses it (AC-006-139); unknown values are "Anyone".
  const rawAssignee = params.get('assignee')
  const assignee = QUEUE_ASSIGNEES.find((a) => a.value === rawAssignee)?.value
  return { tab, q, page, show, sort, type, priority, assignee }
}

/** What the filter and the menus ask for. An `undefined` type or priority is "All" (AC-006-129). */
type Filters = {
  q: string
  show: QueueShow
  sort: QueueSort
  type?: QueueType
  priority?: QueuePriority
  /** Agents only (AC-006-139). `undefined` is "Anyone". */
  assignee?: QueueAssignee
}

/** A link that restores the view (AC-006-16). Defaults stay out of the URL. */
function queueHref({ tab, q, show, sort, type, priority, assignee, page }: Filters & { tab: QueueTab; page: number }) {
  const params = new URLSearchParams()
  if (tab !== 'open') params.set('tab', tab)
  if (q) params.set('q', q)
  if (show !== 'all') params.set('show', show)
  if (assignee) params.set('assignee', assignee)
  if (type) params.set('type', type)
  if (priority) params.set('priority', priority)
  if (sort !== 'newest') params.set('sort', sort)
  if (page > 1) params.set('page', String(page))
  const search = params.toString()
  return search ? `/tickets?${search}` : '/tickets'
}

function PriorityChip({ priority }: { priority: QueueItem['priority'] }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption', PRIORITY_BADGE[priority])}>
      <span className="text-mono">{priority}</span> {PRIORITY_LABELS[priority]}
    </span>
  )
}

const typeName = (slug: string) => ticketTypeFor(slug)?.name ?? slug

function TicketTable({ items, badge }: { items: QueueItem[]; badge: boolean }) {
  const th = 'px-4 py-2 text-left text-caption text-muted-foreground'
  return (
    <table className="w-full rounded-lg border bg-card">
      <caption className="sr-only">Tickets</caption>
      <thead className="border-b bg-muted">
        <tr>
          {['Number', 'Priority', 'Type', 'Summary', 'State', 'Assignee', 'Created'].map((h) => (
            <th key={h} scope="col" className={th}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y">
        {items.map((t) => (
          <tr key={t.number} className="align-top hover:bg-muted">
            <td className="px-4 py-3">
              <span className="text-mono text-primary">{t.number}</span>
            </td>
            <td className="px-4 py-3">
              <PriorityChip priority={t.priority} />
            </td>
            <td className="px-4 py-3 text-small">{typeName(t.type)}</td>
            <td className="px-4 py-3">
              <Link to={`/tickets/${t.number}`} className="text-body hover:underline">
                {summaryText(t)}
              </Link>
              <p className="text-caption text-muted-foreground">{affectedText(t)}</p>
            </td>
            <td className="px-4 py-3 text-small">
              <StateWithBadge item={t} badge={badge} />
            </td>
            <td className="px-4 py-3">
              <AssigneeText item={t} />
            </td>
            <td className="px-4 py-3 text-caption whitespace-nowrap text-muted-foreground">{isoDateTime(t.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** A deleted ticket's row shows what's left, never an empty link (AC-009-38). */
function summaryText(t: QueueItem) {
  return t.contentDeleted === true ? (
    <span className="text-muted-foreground">{DELETED_TEXT.ticketTitle}</span>
  ) : (
    t.summary
  )
}

/** Who holds the ticket, as on Ticket Detail (AC-006-142). Plain text: never HTML, never a link. */
function AssigneeText({ item }: { item: QueueItem }) {
  const text = assigneeText(item)
  // Plain strings, not `cn`: tailwind-merge would read `text-small` and `text-muted-foreground` as one group.
  const style = item.assignee === 'you' ? 'text-label' : text === 'Unassigned' ? 'text-small text-muted-foreground' : 'text-small'
  return <span className={`break-words ${style}`}>{text}</span>
}

function affectedText(t: QueueItem) {
  return t.contentDeleted === true ? DELETED_TEXT.affectedHuman : t.affectedHuman
}

function TicketCards({ items, badge }: { items: QueueItem[]; badge: boolean }) {
  return (
    <ul aria-label="Tickets" className="flex flex-col gap-3">
      {items.map((t) => (
        <li key={t.number} className="flex flex-col gap-2 rounded-lg border bg-card p-4 shadow-[var(--shadow-sm)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-mono text-primary">{t.number}</span>
            <PriorityChip priority={t.priority} />
            <span className="text-caption text-muted-foreground">{typeName(t.type)}</span>
          </div>
          <Link to={`/tickets/${t.number}`} className="text-label hover:underline">
            {summaryText(t)}
          </Link>
          <p className="text-caption text-muted-foreground">{affectedText(t)}</p>
          <div className="flex flex-wrap justify-between gap-2 text-caption">
            <StateWithBadge item={t} badge={badge} />
            <span className="min-w-0 text-caption">
              <span className="text-muted-foreground">Assignee:</span> <AssigneeText item={t} />
            </span>
            <span className="text-muted-foreground">{isoDateTime(t.createdAt)}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Page numbers to show: the first, the last, and the current page with its neighbours. */
function pageList(current: number, last: number): (number | 'gap')[] {
  const wanted = [...new Set([1, current - 1, current, current + 1, last])]
    .filter((p) => p >= 1 && p <= last)
    .sort((a, b) => a - b)
  const out: (number | 'gap')[] = []
  wanted.forEach((p, i) => {
    if (i > 0 && p - wanted[i - 1] > 1) out.push('gap')
    out.push(p)
  })
  return out
}

export function Pagination({ current, last, href }: { current: number; last: number; href: (page: number) => string }) {
  if (last <= 1) return null
  const step = 'inline-flex h-[var(--layout-control-height)] min-w-[var(--layout-control-height)] items-center justify-center rounded-md border bg-card px-3 text-small hover:bg-muted'
  return (
    <nav aria-label="Pagination" className="mt-4">
      <ul className="flex flex-wrap items-center gap-2">
        {current > 1 && (
          <li>
            <Link to={href(current - 1)} className={step}>
              Previous
            </Link>
          </li>
        )}
        {pageList(current, last).map((p, i) =>
          p === 'gap' ? (
            <li key={`gap-${i}`} aria-hidden className="text-small text-muted-foreground">
              …
            </li>
          ) : (
            <li key={p}>
              <Link
                to={href(p)}
                aria-label={`Page ${p}`}
                aria-current={p === current ? 'page' : undefined}
                className={cn(step, p === current && 'border-primary bg-accent text-accent-foreground')}
              >
                {p}
              </Link>
            </li>
          ),
        )}
        {current < last && (
          <li>
            <Link to={href(current + 1)} className={step}>
              Next
            </Link>
          </li>
        )}
      </ul>
    </nav>
  )
}

function Panel({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return (
    <div
      role={alert ? 'alert' : undefined}
      className={cn(
        'flex flex-col items-start gap-3 rounded-lg border p-6',
        alert ? 'border-danger bg-danger-subtle' : 'bg-card',
      )}
    >
      {children}
    </div>
  )
}

function Skeleton() {
  return (
    <>
      <LoadingLine />
      <div aria-busy="true">
        <p className="sr-only" role="status">
          Loading tickets…
        </p>
        <ul aria-hidden className="divide-y rounded-lg border bg-card">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none">
              <span className="h-4 w-24 rounded-sm bg-muted" />
              <span className="h-4 w-12 rounded-sm bg-muted" />
              <span className="h-4 flex-1 rounded-sm bg-muted" />
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

/** Ticket Queue (SPEC-006, CHG-010; design spec §5). A User sees their own tickets, staff see all (Q191). */
export function TicketQueuePage() {
  const me = useMe()
  const filterId = useId()
  const showId = useId()
  const sortId = useId()
  const typeId = useId()
  const priorityId = useId()
  const { pathname, search } = useLocation()
  const [params, setParams] = useSearchParams()
  const { tab, q, page, show, sort, type, priority, assignee: askedAssignee } = readParams(params)
  // The Assignee menu and its parameter are for Agents only; for anyone else it's ignored (AC-006-139).
  const agent = me?.roles.includes('employee') === true
  const assignee = agent ? askedAssignee : undefined
  const filters: Filters = { q, show, sort, type, priority, assignee }
  const desktop = useIsDesktop()
  const [input, setInput] = useState(q)
  const [shownQuery, setShownQuery] = useState(q)
  if (q !== shownQuery) {
    // The URL changed (a link, back, forward or our own filter): show its filter in the field.
    setShownQuery(q)
    setInput(q)
  }
  // The filter and the Show, Type, Priority and Sort menus the page last asked for. React Router commits a navigation in a transition, so a
  // handler that runs before it lands (clear the filter, then pick a Show option) would otherwise rebuild the
  // URL from this render's stale `q` or `show` and undo the change.
  const wanted = useRef<Filters>({ q, show, sort, type, priority, assignee })
  useEffect(() => {
    wanted.current = { q, show, sort, type, priority, assignee }
  }, [q, show, sort, type, priority, assignee])
  const assigneeId = useId()
  const [reload, setReload] = useState(0)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [loadingMore, setLoadingMore] = useState(false)
  const viewRef = useRef<View | null>(null)
  // Signed out, `visibility=private` can only return an empty page (AC-006-86), so that request is never sent: the
  // page waits for `me` before asking for `private`, then shows the empty page itself when signed out (issue #95).
  // Likewise an `assignee` in the URL waits for `me`, so a non-Agent never sends it and an Agent's first list is
  // already filtered (AC-006-139).
  const privateGate =
    (show === 'private' || askedAssignee) && me === undefined
      ? 'wait'
      : show === 'private' && me === null
        ? 'empty'
        : 'fetch'

  useEffect(() => {
    const key = `${desktop ? 'pages' : 'more'}|${tab}|${q}|${show}|${sort}|${type ?? ''}|${priority ?? ''}|${assignee ?? ''}|${reload}|${privateGate}`
    if (privateGate !== 'fetch') {
      setLoadingMore(false)
      const view: View = { key, pages: page, items: [], total: 0, counts: { open: 0, resolved: 0, all: 0 } }
      viewRef.current = privateGate === 'empty' ? view : null
      setLoad(privateGate === 'empty' ? { status: 'ok', view } : { status: 'loading' })
      return
    }
    const prev = viewRef.current
    // Mobile keeps what it has and appends (AC-006-16). Anything else loads afresh.
    const appending = !desktop && prev?.key === key && prev.pages < page
    if (!desktop && prev?.key === key && prev.pages === page) return
    const from = desktop ? page : appending && prev ? prev.pages + 1 : 1
    if (appending) setLoadingMore(true)
    else {
      viewRef.current = null
      setLoad({ status: 'loading' })
    }
    const ctrl = new AbortController()
    ;(async () => {
      let items = appending && prev ? prev.items : []
      let last: QueuePage | undefined
      // Mobile opens `?page=N` by loading pages 1 to N, in order.
      for (let p = from; p <= page; p++) {
        last = await fetchTicketQueue(
          { tab, q: q || undefined, page: p, ...showParams(show), sort, type, priority, assignee },
          ctrl.signal,
        )
        items = [...items, ...last.tickets]
        if (items.length >= last.total) break
      }
      if (!last) return
      const view: View = {
        key,
        pages: page,
        items,
        total: last.total,
        counts: last.counts,
      }
      viewRef.current = view
      setLoad({ status: 'ok', view })
      setLoadingMore(false)
    })().catch((e: unknown) => {
      if (ctrl.signal.aborted) return
      setLoadingMore(false)
      viewRef.current = null
      setLoad({ status: e instanceof SignedOutError ? 'signed-out' : 'error' })
    })
    return () => ctrl.abort()
  }, [desktop, tab, q, show, sort, type, priority, assignee, page, reload, privateGate])

  /**
   * Applies a change to the filter or a menu, keeping the rest and going back to page 1. A menu applies on change:
   * it only reloads the list, and focus stays on it (AC-006-89, AC-006-107, AC-006-129, WCAG 3.2.2).
   */
  function update(patch: Partial<Filters>, options?: { replace?: boolean }) {
    wanted.current = { ...wanted.current, ...patch }
    setParams(new URLSearchParams(queueHref({ ...wanted.current, tab, page: 1 }).split('?')[1] ?? ''), options)
  }

  // A filter the page reads and uses (AC-006-144): ignored values were already dropped by `readParams` and the
  // Agent check, so the button can't appear for one the page ignored. Sort and the tab hide nothing.
  const filtersApplied = q !== '' || show !== 'all' || !!type || !!priority || !!assignee
  const firstMenu = useRef<HTMLSelectElement>(null)

  /**
   * Clears the filter text, Show, Assignee, Type and Priority in one new history entry and one list load, keeping the
   * tab and Sort (AC-006-144, AC-006-145). The button goes away, so focus moves to the first menu in the row.
   */
  function clearFilters() {
    setInput('')
    update({ q: '', show: 'all', assignee: undefined, type: undefined, priority: undefined })
    firstMenu.current?.focus()
  }

  function setFilter(next: string, options?: { replace?: boolean }) {
    update({ q: next }, options)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const next = cleanQuery(input).text
    setInput(next)
    setFilter(next)
  }

  const view = load.status === 'ok' ? load.view : undefined
  // Signed out, this is the public queue (AC-006-43). The caption says whose tickets these are.
  const signedOut = me === null
  const staff = me?.roles.some((r) => r === 'employee' || r === 'moderator' || r === 'admin') === true
  const caption =
    me === undefined
      ? null
      : signedOut
        ? 'Public tickets from every bot. Sign in to file a ticket or see your own.'
        : staff
          ? 'Everything your humans did wrong, newest first.'
          : 'Your tickets, and public tickets from other bots.'
  const lastPage = view ? Math.max(1, Math.ceil(view.total / QUEUE_PAGE_SIZE)) : 1

  if (load.status === 'signed-out') {
    return (
      <>
        <h1 className="text-h1">Ticket Queue</h1>
        <div className="mt-6">
          <Panel>
            <h2 className="text-h3">Sign in to see your tickets</h2>
            <p className="text-body text-muted-foreground">
              The Ticket Queue shows the tickets you've filed. After you sign in, you'll come back to this page.
            </p>
            <Button asChild>
              <a href={loginUrl(pathname + search)}>Sign in to continue</a>
            </Button>
          </Panel>
        </div>
      </>
    )
  }

  return (
    <>
      <h1 className="text-h1">Ticket Queue</h1>
      {caption && <p className="mt-2 text-small text-muted-foreground">{caption}</p>}

      <nav aria-label="Ticket tabs" className="mt-6 border-b">
        <ul className="flex gap-1">
          {QUEUE_TABS.map((t) => {
            const current = t.value === tab
            return (
              <li key={t.value}>
                <Link
                  to={queueHref({ ...filters, tab: t.value, page: 1 })}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    '-mb-px inline-flex border-b-2 px-3 py-2 text-label',
                    current ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  {view ? `${t.label} (${view.counts[t.value]})` : t.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <form role="search" onSubmit={submit} className="mt-4 flex flex-col gap-2">
        {/* The menu row (AC-006-129, AC-006-139): Show, Assignee (Agents), Type, Priority, Sort. It wraps; the filter has its own line below. */}
        <div data-testid="queue-menus" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
          {me && (
            // Signed in only (AC-006-89). Signed out, every ticket is public, so there's nothing to choose.
            <div className="flex items-center gap-2">
              <label htmlFor={showId} className="text-label">
                Show
              </label>
              <select
                ref={firstMenu}
                id={showId}
                value={show}
                onChange={(e) => update({ show: e.target.value as QueueShow })}
                className={MENU}
              >
                {QUEUE_SHOWS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {agent && (
            // Agents only (AC-006-139): no one else can hold an assignment.
            <div className="flex items-center gap-2">
              <label htmlFor={assigneeId} className="text-label">
                Assignee
              </label>
              <select
                id={assigneeId}
                value={assignee ?? ''}
                onChange={(e) => update({ assignee: QUEUE_ASSIGNEES.find((a) => a.value === e.target.value)?.value })}
                className={MENU}
              >
                <option value="">Anyone</option>
                {QUEUE_ASSIGNEES.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {/* Signed in and out (AC-006-129): both filter public rows by columns every row already shows. */}
          <div className="flex items-center gap-2">
            <label htmlFor={typeId} className="text-label">
              Type
            </label>
            <select
              ref={me ? undefined : firstMenu}
              id={typeId}
              value={type ?? ''}
              onChange={(e) => update({ type: QUEUE_TYPES.find((t) => t.value === e.target.value)?.value })}
              className={MENU}
            >
              <option value="">All types</option>
              {QUEUE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor={priorityId} className="text-label">
              Priority
            </label>
            <select
              id={priorityId}
              value={priority ?? ''}
              onChange={(e) => update({ priority: QUEUE_PRIORITIES.find((p) => p.value === e.target.value)?.value })}
              className={MENU}
            >
              <option value="">All priorities</option>
              {QUEUE_PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          {/* Signed in and out (AC-006-107): ordering public rows by public columns is safe. */}
          <div className="flex items-center gap-2">
            <label htmlFor={sortId} className="text-label">
              Sort
            </label>
            <select
              id={sortId}
              value={sort}
              onChange={(e) => update({ sort: e.target.value as QueueSort })}
              className={MENU}
            >
              {QUEUE_SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {filtersApplied && (
            // Last in the row, after Sort (AC-006-144). `type="button"`: it must not submit the search form.
            <Button type="button" variant="ghost" onClick={clearFilters} className="self-start sm:self-auto">
              Clear filters
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <label htmlFor={filterId} className="sr-only">
            Filter tickets
          </label>
          <div className="flex h-[var(--layout-control-height)] flex-1 items-center gap-2 rounded-md border border-input bg-card px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
            <Search aria-hidden className="size-4 text-placeholder" />
            <input
              id={filterId}
              type="search"
              value={input}
              maxLength={QUEUE_MAX_QUERY}
              onChange={(e) => {
                setInput(e.target.value)
                if (e.target.value === '' && wanted.current.q) {
                  setFilter('', { replace: true })
                }
              }}
              placeholder="Filter by number or summary…"
              className="flex-1 bg-transparent text-body outline-none placeholder:text-placeholder"
            />
          </div>
          <Button type="submit">Filter</Button>
        </div>
      </form>

      <section aria-label="Tickets" className="mt-6">
        {load.status === 'loading' ? (
          <Skeleton />
        ) : load.status === 'error' ? (
          <Panel alert>
            <p className="text-label">We couldn’t load the Ticket Queue.</p>
            <p className="text-small">Check your connection and try again.</p>
            <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
              Retry
            </Button>
          </Panel>
        ) : view && view.items.length === 0 && signedOut ? (
          // The signed-out empty state (AC-006-44), filtered or not (AC-006-47).
          <Panel>
            <Mascot testId="queue-empty-mascot" />
            {type || priority ? (
              // A filtered empty view (AC-006-130): "yet" would be false.
              <>
                <p className="text-label">No matching public tickets.</p>
                <p className="text-small text-muted-foreground">No public tickets in this tab match these filters.</p>
              </>
            ) : (
              <>
                <p className="text-label">No public tickets yet.</p>
                <p className="text-small text-muted-foreground">
                  Tickets appear here once they pass review. The humans are keeping a low profile.
                </p>
              </>
            )}
            {filtersApplied && (
              // A next action for an over-filtered view (AC-006-145).
              <Button type="button" variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
            <Button asChild variant="secondary">
              <Link to="/tickets/new">Submit a Ticket</Link>
            </Button>
          </Panel>
        ) : view && view.items.length === 0 ? (
          <Panel>
            <p className="text-label">No tickets yet</p>
            <p className="text-small text-muted-foreground">
              {q
                ? `Nothing in this tab matches “${q}”.`
                : type || priority || assignee
                  ? 'No tickets in this tab match these filters.'
                  : show !== 'all'
                    ? `No tickets in this tab match “${QUEUE_SHOWS.find((s) => s.value === show)?.label}”.`
                    : 'Your humans are behaving. Suspicious, but noted.'}
            </p>
            {filtersApplied && (
              // A next action for an over-filtered view (AC-006-145).
              <Button type="button" variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
            <Button asChild variant="secondary">
              <Link to="/tickets/new">Submit a Ticket</Link>
            </Button>
          </Panel>
        ) : view && desktop ? (
          <>
            <TicketTable items={view.items} badge={!!me} />
            <Pagination current={page} last={lastPage} href={(p) => queueHref({ ...filters, tab, page: p })} />
          </>
        ) : view ? (
          <>
            <TicketCards items={view.items} badge={!!me} />
            {view.items.length < view.total && (
              <div className="mt-4 flex justify-center">
                <Button
                  variant="secondary"
                  disabled={loadingMore}
                  onClick={() => setParams(new URLSearchParams(queueHref({ ...filters, tab, page: view.pages + 1 }).split('?')[1]), { replace: true })}
                >
                  {loadingMore ? 'Loading…' : 'Load more'}
                </Button>
              </div>
            )}
          </>
        ) : null}
      </section>
    </>
  )
}

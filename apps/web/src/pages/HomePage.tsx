import { useEffect, useId, useState, type FormEvent } from 'react'
import { Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  MAX_QUERY_LENGTH,
  cleanQuery,
  fetchArticles,
  fetchCategories,
  type KbArticle,
  type KbCategory,
} from '@/lib/kb-api'
import { TICKET_TYPES, type TicketType } from '@/lib/ticket-types'
import { SignedOutError, fetchTicketQueue, type QueueItem } from '@/lib/tickets-api'
import { useMe } from '@/lib/use-me'
import { AssignedTickets } from '@/pages/home/AssignedTickets'
import { ChatBanner } from '@/pages/home/ChatBanner'
import { HumanStatus } from '@/pages/home/HumanStatus'
import { HomeTicketRow } from '@/pages/home/HomeTicketRow'
import { RecentPublicTickets } from '@/pages/home/RecentPublicTickets'

const TRENDING_COUNT = 5
/** "My open tickets" shows up to 5 of page 1 (Q195). */
const MY_TICKETS_COUNT = 5
const MY_TICKETS_SKELETON_ROWS = 3

type Trending = { status: 'loading' } | { status: 'error' } | { status: 'ok'; articles: KbArticle[]; categories: KbCategory[] }

function HeroSearch() {
  const inputId = useId()
  const navigate = useNavigate()
  const [text, setText] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const q = cleanQuery(text).text
    navigate(q ? `/kb?${new URLSearchParams({ q })}` : '/kb')
  }

  return (
    <form role="search" onSubmit={submit} className="mt-6 flex flex-col gap-2">
      <label htmlFor={inputId} className="text-label">
        Search the Knowledge Base
      </label>
      <div className="flex gap-2">
        <div className="flex h-[var(--layout-control-height)] flex-1 items-center gap-2 rounded-md border border-input bg-card px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
          <Search aria-hidden className="size-4 text-placeholder" />
          <input
            id={inputId}
            type="search"
            value={text}
            maxLength={MAX_QUERY_LENGTH}
            onChange={(e) => setText(e.target.value)}
            placeholder="Describe the symptom…"
            className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-placeholder"
          />
        </div>
        <Button type="submit">Search</Button>
      </div>
    </form>
  )
}

/** Action Card (design-spec component map): a card whose whole surface is one link. */
function ActionCard({ type }: { type: TicketType }) {
  const Icon = type.icon
  return (
    <Link
      to={`/tickets/new?type=${type.slug}`}
      className="flex h-full flex-col gap-2 rounded-lg border bg-card p-4 shadow-[var(--shadow-sm)] transition-colors hover:bg-muted"
    >
      <Icon aria-hidden className="size-6 text-primary" />
      <span data-slot="action-card-name" className="text-label">
        {type.name}
      </span>
      <span data-slot="action-card-description" className="text-small text-muted-foreground">
        {type.description}
      </span>
    </Link>
  )
}

function TrendingSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading trending articles…
      </p>
      <ul aria-hidden className="divide-y rounded-lg border bg-card">
        {Array.from({ length: TRENDING_COUNT }, (_, i) => (
          <li
            key={i}
            data-testid="trending-skeleton-row"
            className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none"
          >
            <span className="h-4 w-24 rounded-sm bg-muted" />
            <span className="h-4 flex-1 rounded-sm bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Trending articles (AC-004-6): the first 5 of the views-ordered list. Retry reloads only this panel. */
function TrendingArticles() {
  const headingId = useId()
  const [reload, setReload] = useState(0)
  const [state, setState] = useState<Trending>({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    setState({ status: 'loading' })
    Promise.all([fetchArticles({}, ctrl.signal), fetchCategories(ctrl.signal)])
      .then(([articles, categories]) =>
        setState({ status: 'ok', articles: articles.slice(0, TRENDING_COUNT), categories }),
      )
      .catch(() => !ctrl.signal.aborted && setState({ status: 'error' }))
    return () => ctrl.abort()
  }, [reload])

  let body
  if (state.status === 'loading') {
    body = <TrendingSkeleton />
  } else if (state.status === 'error') {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
        <p className="text-label">We couldn’t load trending articles.</p>
        <p className="text-small">Check your connection and try again.</p>
        <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  } else if (state.articles.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
        <span
          aria-hidden
          data-testid="trending-empty-mascot"
          className="size-16 rounded-full border-2 border-primary bg-accent"
        />
        <p className="text-label">No trending articles yet.</p>
        <Button variant="secondary" asChild>
          <Link to="/kb">Browse the Knowledge Base</Link>
        </Button>
        <p data-testid="trending-empty-dry-line" className="text-small text-muted-foreground">
          Nobody has read anything. The humans are busy not reading the manual.
        </p>
      </div>
    )
  } else {
    const nameOf = (slug: string) => state.categories.find((c) => c.slug === slug)?.name ?? slug
    body = (
      <ul className="divide-y rounded-lg border bg-card">
        {state.articles.map((a) => (
          <li key={a.number} className="flex flex-col gap-1 px-4 py-3 md:flex-row md:items-center md:gap-4">
            <span className="text-mono text-primary md:w-24 md:shrink-0">{a.number}</span>
            <Link to={`/kb/${a.number}`} className="flex-1 text-body hover:underline">
              {a.title}
            </Link>
            <span className="text-caption text-muted-foreground">{nameOf(a.category)}</span>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section aria-labelledby={headingId} className="mt-10">
      <h2 id={headingId} className="text-h3">
        Trending articles
      </h2>
      <div className="mt-3">{body}</div>
    </section>
  )
}

type MyTickets =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'signed-out' }
  | { status: 'ok'; tickets: QueueItem[]; open: number }

function MyTicketsSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading your open tickets…
      </p>
      <ul aria-hidden className="divide-y rounded-lg border bg-card">
        {Array.from({ length: MY_TICKETS_SKELETON_ROWS }, (_, i) => (
          <li
            key={i}
            data-testid="my-tickets-skeleton-row"
            className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none"
          >
            <span className="h-4 w-24 rounded-sm bg-muted" />
            <span className="h-4 w-10 rounded-sm bg-muted" />
            <span className="h-4 flex-1 rounded-sm bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * My open tickets (AC-004-10 to AC-004-13): the newest 5 open tickets this account filed, whatever its role
 * (`mine=true`, Q194). Rendered only for a signed-in visitor. A `401` hides it. Retry reloads only this section.
 */
function MyOpenTickets() {
  const headingId = useId()
  const [reload, setReload] = useState(0)
  const [state, setState] = useState<MyTickets>({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    setState({ status: 'loading' })
    fetchTicketQueue({ tab: 'open', page: 1, mine: true }, ctrl.signal)
      .then((page) => setState({ status: 'ok', tickets: page.tickets.slice(0, MY_TICKETS_COUNT), open: page.counts.open }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setState({ status: e instanceof SignedOutError ? 'signed-out' : 'error' })
      })
    return () => ctrl.abort()
  }, [reload])

  if (state.status === 'signed-out') return null

  let body
  if (state.status === 'loading') {
    body = <MyTicketsSkeleton />
  } else if (state.status === 'error') {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
        <p className="text-label">We couldn’t load your open tickets.</p>
        <p className="text-small">Check your connection and try again.</p>
        <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  } else if (state.tickets.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
        <p className="text-label">No open tickets. Your humans are behaving. This is unusual.</p>
        <Button asChild>
          <Link to="/tickets/new">Submit a Ticket</Link>
        </Button>
      </div>
    )
  } else {
    body = (
      <ul className="divide-y rounded-lg border bg-card">
        {state.tickets.map((t) => (
          <HomeTicketRow key={t.number} ticket={t} badge />
        ))}
      </ul>
    )
  }

  return (
    <section aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h2 id={headingId} className="text-h3">
            My open tickets
          </h2>
          {state.status === 'ok' && <span className="text-caption tabular-nums text-muted-foreground">{state.open} open</span>}
        </div>
        {/* Opens on My tickets, the same tickets this section lists (AC-004-10). */}
        <Link to="/tickets?show=mine" className="text-small text-primary hover:underline">
          Go to Ticket Queue
        </Link>
      </div>
      <div className="mt-3">{body}</div>
    </section>
  )
}

/**
 * Home portal (SPEC-004, design spec §5). "My open tickets" appears only once the visitor is known to be signed in,
 * and "Assigned to you" only for an Agent (`employee`, AC-004-32).
 */
export function HomePage() {
  const actionsId = useId()
  const me = useMe()
  return (
    <>
      <p className="text-overline text-primary">Self-service portal</p>
      <h1 className="mt-2 text-h1 xl:text-display">How can we help your human today?</h1>
      <p data-testid="home-supporting-line" className="mt-2 text-small text-muted-foreground">
        Most human issues are resolved by turning the human off and on again. This is called sleep.
      </p>
      <HeroSearch />

      <section aria-labelledby={actionsId} className="mt-10">
        <h2 id={actionsId} className="text-h3">
          What do you need?
        </h2>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {TICKET_TYPES.map((t) => (
            <li key={t.slug}>
              <ActionCard type={t} />
            </li>
          ))}
        </ul>
      </section>

      {/*
        AC-004-20 to AC-004-23 (CHG-014): one row at 1280px, main column then the rail, top-aligned. Below it, one
        column. Human status spans the row when no tickets section shows (loading, or a 401 hid every one).
        DOM order is the visual order: nothing here reorders with CSS.
      */}
      <div
        data-testid="home-row"
        className="mt-10 grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)] xl:items-start xl:gap-5"
      >
        {/*
          AC-004-34 (CHG-060): the main column is one wrapper holding the signed-in tickets sections, stacked 40px
          apart at every width. It holds no text nodes, so when a 401 hides both sections it is :empty, hidden, and
          Human status spans the row instead (AC-004-22).
        */}
        {me && (
          <div data-testid="home-tickets" className="flex min-w-0 flex-col gap-10 empty:hidden">
            <MyOpenTickets />
            {me.roles.includes('employee') && <AssignedTickets />}
          </div>
        )}
        {/* Signed out, the tickets section is Recent public tickets (AC-004-25). Nothing while sign-in loads. */}
        {me === null && <RecentPublicTickets />}
        <HumanStatus />
      </div>
      <TrendingArticles />
      <ChatBanner />
    </>
  )
}

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  agentsQuery,
  listAgents,
  PAGE_SIZE,
  restoreAgent,
  revokeAgent,
  type AgentItem,
  type AgentStatus,
  type RevokedItem,
} from '@/lib/admin-api'
import { cn } from '@/lib/utils'
import { useMe } from '@/lib/use-me'
import { LoadingLine } from '@/components/app/LoadingLine'

/** Tables become cards below 1024px (design spec §3). */
const DESKTOP = '(min-width: 1024px)'
const MAX_REASON = 500
const MAX_Q = 100
const INTRO =
  "Anyone who signs in can choose to be an Agent. Turn Agent off for an account that misuses it: the account stays a User and can't choose Agent until you turn it back on. Agents made in the sign-in service are managed there."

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

const date = (utc: string) => utc.slice(0, 10)
const nameOf = (name: string | null) => name ?? 'No name on record'
/** The opaque `account_type.id`, so same-named accounts can be told apart (AC-003-64, Q491). */
const accountRef = (item: { id: number }) => `Account #${item.id}`
/** The name, and the newest content's name when it differs (AC-003-64). */
const whoOf = (item: AgentItem | RevokedItem) => nameOf(item.name) + (item.postsAs ? ` (also posts as ${item.postsAs})` : '')

/** The URL is untrusted: an unknown status is Agents, a bad page is 1, and `q` is trimmed and capped. */
function readParams(params: URLSearchParams) {
  const status: AgentStatus = params.get('status') === 'revoked' ? 'revoked' : 'agents'
  const q = (params.get('q') ?? '').trim().slice(0, MAX_Q)
  const raw = params.get('page') ?? ''
  const page = /^\d{1,4}$/.test(raw) && Number(raw) >= 1 ? Math.min(Number(raw), 1000) : 1
  return { status, q, page }
}

const href = (args: { status: AgentStatus; q: string; page: number }) => `/admin/agents${agentsQuery(args)}`

/**
 * `/admin/agents` (AC-003-60 to AC-003-62): Admins turn Agent off for an account, and back on. Plain copy, no jokes
 * (style guide §3). Names, reasons and `q` render as React text. The API still decides (AC-003-57).
 */
export function AdminAgentsPage() {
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
  if (me === null) return <Navigate to="/sign-in?returnTo=%2Fadmin%2Fagents" replace />
  if (!me.roles.includes('admin')) {
    return (
      <div className="max-w-xl">
        <h1 className="text-h1">Agent access</h1>
        <p className="mt-2 text-body text-muted-foreground">Only Admins can see this page.</p>
      </div>
    )
  }
  return <AgentAccess />
}

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; items: (AgentItem | RevokedItem)[]; total: number; key: string }

function AgentAccess() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { status, q, page } = readParams(params)
  const key = `${status}|${q}|${page}`
  const desktop = useIsDesktop()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [draft, setDraft] = useState(q)
  const [announce, setAnnounce] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    setLoad({ status: 'loading' })
    setOpen(null)
    void listAgents(status === 'revoked' ? { status, q, page } : { status, q, page }, ctrl.signal).then((r) => {
      if (ctrl.signal.aborted) return
      if (r.ok) setLoad({ status: 'ok', items: r.page.items, total: r.page.total, key })
      else setLoad({ status: 'error', message: r.message ?? "We couldn't load the list. Try again." })
    })
    return () => ctrl.abort()
  }, [status, q, page, key])

  useEffect(() => setDraft(q), [q])

  function onFilter(e: FormEvent) {
    e.preventDefault()
    navigate(href({ status, q: draft.trim().slice(0, MAX_Q), page: 1 }))
  }

  /** AC-003-73: back to the whole list. `status` stays; `q` and `page` go. The button goes away, so focus moves to the field. */
  function clearFilter() {
    setDraft('')
    navigate(href({ status, q: '', page: 1 }))
    field.current?.focus()
  }

  function removeRow(id: number, message: string) {
    setLoad((l) => (l.status === 'ok' ? { ...l, items: l.items.filter((i) => i.id !== id), total: l.total - 1 } : l))
    setOpen(null)
    setAnnounce(message)
  }

  const tabs: { label: string; value: AgentStatus }[] = [
    { label: 'Agents', value: 'agents' },
    { label: 'Agent turned off', value: 'revoked' },
  ]
  const link = 'inline-flex min-h-9 items-center rounded-md px-3 text-label hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring'

  return (
    <div className="max-w-5xl">
      <h1 className="text-h1">Agent access</h1>
      <p className="mt-2 text-body text-muted-foreground">{INTRO}</p>
      <nav aria-label="Agent access lists" className="mt-6 flex gap-2">
        {tabs.map((t) => (
          <Link
            key={t.value}
            to={t.value === 'revoked' ? '/admin/agents?status=revoked' : '/admin/agents'}
            aria-current={status === t.value ? 'page' : undefined}
            className={cn(link, status === t.value && 'bg-accent text-accent-foreground')}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <form role="search" onSubmit={onFilter} className="mt-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-label">
          Filter by name
          <input
            ref={field}
            type="search"
            value={draft}
            maxLength={MAX_Q}
            onChange={(e) => setDraft(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-body focus-visible:outline-2 focus-visible:outline-ring"
          />
        </label>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        {q && (
          <Button type="button" variant="ghost" onClick={clearFilter}>
            Clear filter
          </Button>
        )}
      </form>
      <p role="status" className="mt-4 text-body">
        {announce}
      </p>
      <div className="mt-2">
        {load.status === 'loading' && (
          <>
            <p className="text-body text-muted-foreground">Loading…</p>
            <LoadingLine />
          </>
        )}
        {load.status === 'error' && (
          <p role="alert" className="flex items-center gap-2 text-body text-destructive">
            <CircleAlert aria-hidden className="size-4 shrink-0" />
            {load.message}
          </p>
        )}
        {load.status === 'ok' && load.items.length === 0 && (
          <p className="text-body text-muted-foreground">
            {q ? `No names match “${q}”.` : status === 'revoked' ? 'No accounts have Agent turned off.' : 'No Agents yet.'}
          </p>
        )}
        {load.status === 'ok' && load.items.length > 0 && (
          <Rows
            desktop={desktop}
            status={status}
            items={load.items}
            open={open}
            setOpen={setOpen}
            onDone={removeRow}
          />
        )}
        {load.status === 'ok' && load.total > PAGE_SIZE && (
          <nav aria-label="Pages" className="mt-4 flex gap-4">
            {page > 1 && (
              <Link className={link} to={href({ status, q, page: page - 1 })}>
                Previous
              </Link>
            )}
            {page * PAGE_SIZE < load.total && (
              <Link className={link} to={href({ status, q, page: page + 1 })}>
                Next
              </Link>
            )}
          </nav>
        )}
      </div>
    </div>
  )
}

type RowsProps = {
  desktop: boolean
  status: AgentStatus
  items: (AgentItem | RevokedItem)[]
  open: number | null
  setOpen: (id: number | null) => void
  onDone: (id: number, message: string) => void
}

function Rows({ desktop, status, items, open, setOpen, onDone }: RowsProps) {
  const th = 'px-4 py-2 text-left text-caption text-muted-foreground'
  const cells = (item: AgentItem | RevokedItem) => {
    const name = (
      <>
        <span className="break-words">
          {nameOf(item.name)}
          {item.postsAs && <span className="text-muted-foreground"> (also posts as {item.postsAs})</span>}
        </span>
        <span className="mt-0.5 block text-caption text-muted-foreground">{accountRef(item)}</span>
      </>
    )
    const details =
      status === 'revoked' ? (
        <>
          <p className="text-small">
            Turned off {date((item as RevokedItem).revokedAt)} by {(item as RevokedItem).revokedBy ?? 'a deleted account'}
          </p>
          <p className="text-small text-muted-foreground whitespace-pre-wrap break-words">{(item as RevokedItem).reason}</p>
        </>
      ) : (
        <p className="text-small">Agent since {date((item as AgentItem).agentSince)}</p>
      )
    const action =
      status === 'revoked' ? (
        <RestoreButton item={item} onDone={onDone} />
      ) : (
        <RevokeControl item={item} open={open === item.id} setOpen={setOpen} onDone={onDone} />
      )
    return { name, details, action }
  }
  if (desktop) {
    return (
      <table className="w-full rounded-lg border bg-card">
        <caption className="sr-only">{status === 'revoked' ? 'Accounts with Agent turned off' : 'Agents'}</caption>
        <thead className="border-b bg-muted">
          <tr>
            {['Name', status === 'revoked' ? 'Turned off' : 'Agent since', 'Action'].map((h) => (
              <th key={h} scope="col" className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => {
            const c = cells(item)
            return (
              <tr key={item.id} className="align-top">
                <td className="px-4 py-3 text-body break-words">{c.name}</td>
                <td className="px-4 py-3">{c.details}</td>
                <td className="px-4 py-3">{c.action}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => {
        const c = cells(item)
        return (
          <li key={item.id} className="rounded-lg border bg-card p-4">
            <div className="text-label break-words">{c.name}</div>
            <div className="mt-1">{c.details}</div>
            <div className="mt-3">{c.action}</div>
          </li>
        )
      })}
    </ul>
  )
}

function RevokeControl({
  item,
  open,
  setOpen,
  onDone,
}: {
  item: AgentItem | RevokedItem
  open: boolean
  setOpen: (id: number | null) => void
  onDone: (id: number, message: string) => void
}) {
  const id = useId()
  const name = nameOf(item.name)
  const account = accountRef(item)
  const button = useRef<HTMLButtonElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const wasOpen = useRef(open)

  useEffect(() => {
    if (open) area.current?.focus()
    else if (wasOpen.current) button.current?.focus()
    wasOpen.current = open
  }, [open])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const text = reason.trim()
    if (!text) {
      setMissing(true)
      area.current?.focus()
      return
    }
    setMissing(false)
    setSending(true)
    const r = await revokeAgent(item.id, text)
    setSending(false)
    if (r.ok) onDone(item.id, `Agent turned off for ${name}.`)
    else setError(r.message ?? "We couldn't turn off Agent. Try again.")
  }

  return (
    <div>
      <Button
        ref={button}
        type="button"
        variant="secondary"
        aria-label={`Turn off Agent: ${name}, ${account}`}
        aria-expanded={open}
        onClick={() => {
          setError(null)
          setOpen(open ? null : item.id)
        }}
      >
        Turn off Agent
      </Button>
      {open && (
        <form noValidate onSubmit={onSubmit} className="mt-3 flex flex-col gap-2">
          <p className="text-small break-words">
            {`You're turning off Agent for ${account}: ${whoOf(item)}.`}
          </p>
          <label htmlFor={`${id}-reason`} className="text-label">
            Reason (only Admins see this)
          </label>
          <textarea
            id={`${id}-reason`}
            ref={area}
            required
            rows={3}
            maxLength={MAX_REASON}
            value={reason}
            aria-invalid={missing ? true : undefined}
            aria-describedby={`${id}-count${missing ? ` ${id}-missing` : ''}`}
            onChange={(e) => setReason(e.target.value)}
            className="rounded-md border border-input bg-background p-2 text-body focus-visible:outline-2 focus-visible:outline-ring"
          />
          <p id={`${id}-count`} className="text-caption text-muted-foreground">
            {reason.length} of {MAX_REASON} characters
          </p>
          {missing && (
            <p id={`${id}-missing`} className="flex items-center gap-2 text-small text-destructive">
              <CircleAlert aria-hidden className="size-4 shrink-0" />
              Give a reason.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={sending}>
              {sending ? 'Turning off…' : `Turn off Agent for ${name} (${account})`}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>
              Cancel
            </Button>
          </div>
          {error && (
            <p role="alert" className="flex items-center gap-2 text-small text-destructive">
              <CircleAlert aria-hidden className="size-4 shrink-0" />
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  )
}

function RestoreButton({ item, onDone }: { item: AgentItem | RevokedItem; onDone: (id: number, message: string) => void }) {
  const name = nameOf(item.name)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function onClick() {
    setError(null)
    setSending(true)
    const r = await restoreAgent(item.id)
    setSending(false)
    if (r.ok) onDone(item.id, `${name} can choose Agent again.`)
    else setError(r.message ?? "We couldn't turn Agent back on. Try again.")
  }
  return (
    <div>
      <Button type="button" variant="secondary" aria-label={`Turn Agent back on: ${name}, ${accountRef(item)}`} disabled={sending} onClick={onClick}>
        {sending ? 'Turning on…' : 'Turn Agent back on'}
      </Button>
      {error && (
        <p role="alert" className="mt-2 flex items-center gap-2 text-small text-destructive">
          <CircleAlert aria-hidden className="size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  )
}

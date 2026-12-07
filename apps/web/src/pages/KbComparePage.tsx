/**
 * Compare two KB revisions (SPEC-001, CHG-042: AC-001-64, AC-001-67). Both sides come through the revision route
 * (AC-001-47), which decides who sees which revision; the diff runs in the browser. Revision text renders as React
 * text only, never as HTML and never auto-linked.
 */
import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { compareRevisions, type DiffParagraph } from '@/lib/kb-diff'
import { canonicalRev, fetchRevision, fetchRevisions, NotFoundError, REVISION_LABEL, type Revision, type RevisionSummary } from '@/lib/kb-editor-api'
import { useMe } from '@/lib/use-me'
import { LoadError, NoAccess, SignInPrompt } from '@/pages/KbEditorPage'
import { LoadingLine } from '@/components/app/LoadingLine'

const NUMBER_RE = /^KB\d{7}$/

/** The page's waiting state: the line after 1 s, and a status for screen readers (AC-002-41). */
function Skeleton({ status }: { status: string }) {
  return (
    <>
      <LoadingLine />
      <div data-testid="kb-compare-skeleton" aria-busy="true" className="flex flex-col gap-3">
        <p className="sr-only" role="status">
          {status}
        </p>
        <div aria-hidden className="h-4 w-48 animate-pulse rounded-md bg-muted" />
        <div aria-hidden className="h-10 w-2/3 animate-pulse rounded-md bg-muted" />
        <div aria-hidden className="h-64 animate-pulse rounded-lg bg-muted" />
      </div>
    </>
  )
}

function RevisionNotFound({ number }: { number: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-h2">Revision not found</h1>
      <Link to={`/kb/${number}`} className="text-primary underline">
        Back to the article
      </Link>
    </div>
  )
}

function Paragraph({ p }: { p: DiffParagraph }) {
  if (p.kind === 'removed') {
    return (
      <del className="block whitespace-pre-line rounded-md bg-danger-subtle p-2 text-body text-foreground line-through">
        <span aria-hidden="true" className="mr-2 font-semibold">
          −
        </span>
        <span className="sr-only">Removed: </span>
        {p.text}
      </del>
    )
  }
  if (p.kind === 'added') {
    return (
      <ins className="block whitespace-pre-line rounded-md bg-success-subtle p-2 text-body text-foreground underline">
        <span aria-hidden="true" className="mr-2 font-semibold">
          +
        </span>
        <span className="sr-only">Added: </span>
        {p.text}
      </ins>
    )
  }
  return <p className="whitespace-pre-line px-2 text-body">{p.text}</p>
}

const optionLabel = (r: RevisionSummary) => `v${r.revision} · ${REVISION_LABEL[r.status]}${r.live ? ' · Live' : ''}`
const fieldsChanged = (labels: string[]) => `${labels.length} ${labels.length === 1 ? 'field' : 'fields'} changed: ${labels.join(', ')}.`

type Loaded = { a: Revision; b: Revision; history: RevisionSummary[] }

function CompareView({ number, from, to }: { number: string; from: string; to: string }) {
  const navigate = useNavigate()
  const [load, setLoad] = useState<{ status: 'loading' | 'error' | 'not-found' } | ({ status: 'ok' } & Loaded)>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [pick, setPick] = useState({ from, to })
  useEffect(() => setPick({ from, to }), [from, to])
  useEffect(() => {
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    Promise.all([fetchRevision(number, from, controller.signal), fetchRevision(number, to, controller.signal), fetchRevisions(number, controller.signal)])
      .then(([a, b, page]) => setLoad({ status: 'ok', a, b, history: page.items }))
      .catch((e) => {
        if (!controller.signal.aborted) setLoad({ status: e instanceof NotFoundError ? 'not-found' : 'error' })
      })
    return () => controller.abort()
  }, [number, from, to, attempt])

  if (load.status === 'loading') return <Skeleton status="Loading the versions…" />
  if (load.status === 'error') return <LoadError onRetry={() => setAttempt((n) => n + 1)} />
  if (load.status !== 'ok') return <RevisionNotFound number={number} />
  const { a, b, history } = load
  const options = [...history]
  for (const r of [a, b]) if (!options.some((o) => o.revision === r.revision)) options.push(r)
  options.sort((x, y) => y.revision - x.revision)
  const cmp = compareRevisions(a, b)
  const changed = cmp.fields.filter((f) => f.changed)
  const unchanged = cmp.fields.filter((f) => !f.changed)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(`/kb/${number}/compare?from=${encodeURIComponent(pick.from)}&to=${encodeURIComponent(pick.to)}`)
  }
  const revLink = (r: Revision) => (
    <>
      <Link to={`/kb/${number}/revisions/${r.revision}`} className="text-mono text-primary underline">
        v{r.revision}
      </Link>{' '}
      ({REVISION_LABEL[r.status]})
    </>
  )
  const deletedNames = cmp.deleted === 'both' ? `v${a.revision} and v${b.revision}` : cmp.deleted === 'from' ? `v${a.revision}` : `v${b.revision}`

  return (
    <article className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap gap-2 text-small">
          <li>
            <Link to="/kb" className="text-primary underline">
              Knowledge Base
            </Link>{' '}
            ›
          </li>
          <li>
            <Link to={`/kb/${number}`} className="text-mono text-primary underline">
              {number}
            </Link>{' '}
            ›
          </li>
          <li aria-current="page">Compare</li>
        </ol>
      </nav>
      <h1 className="text-h1">Compare versions</h1>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        {(['from', 'to'] as const).map((side) => (
          <label key={side} className="flex flex-col gap-1 text-small">
            {side === 'from' ? 'From' : 'To'}
            <select
              value={pick[side]}
              onChange={(e) => setPick((p) => ({ ...p, [side]: e.target.value }))}
              className="h-9 rounded-md border border-input bg-background px-2 text-body text-foreground"
            >
              {options.map((o) => (
                <option key={o.revision} value={String(o.revision)}>
                  {optionLabel(o)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <Button type="submit" variant="secondary">
          Compare
        </Button>
      </form>
      <p data-testid="kb-compare-caption" className="text-body">
        {revLink(a)} → {revLink(b)}
      </p>
      {cmp.deleted ? (
        <p className="text-body text-muted-foreground">
          The text of {deletedNames} was deleted 30 days after it wasn't approved, so it can't be compared.
        </p>
      ) : (
        <>
          <p className="text-body font-semibold">{changed.length ? fieldsChanged(changed.map((f) => f.label)) : 'No differences.'}</p>
          {changed.map((f) => (
            <section key={f.key} className="flex flex-col gap-2">
              <h2 className="text-h2">{f.label}</h2>
              {f.diff.map((p, i) => (
                <Paragraph key={i} p={p} />
              ))}
            </section>
          ))}
          {changed.length > 0 && unchanged.length > 0 && (
            <p className="text-small text-muted-foreground">Unchanged: {unchanged.map((f) => f.label).join(', ')}.</p>
          )}
        </>
      )}
    </article>
  )
}

/**
 * `/kb/:number/compare?from=A&to=B`. Admins may read history (AC-001-47), like the revision page. `from` and `to`
 * must be 1 to 9 digits; leading zeros are replaced by the canonical URL (AC-001-67).
 */
export function KbComparePage() {
  const { number = '' } = useParams()
  const [params] = useSearchParams()
  const rawFrom = params.get('from') ?? ''
  const rawTo = params.get('to') ?? ''
  const from = canonicalRev(rawFrom)
  const to = canonicalRev(rawTo)
  const me = useMe()
  if (from !== null && to !== null && (from !== rawFrom || to !== rawTo)) return <Navigate to={{ search: `?from=${from}&to=${to}` }} replace />
  const allowed = !!me && ['employee', 'moderator', 'admin'].some((r) => me.roles.includes(r))
  return (
    <section className="mx-auto flex max-w-[var(--layout-content-max-width)] flex-col gap-4">
      {me === undefined ? (
        <Skeleton status="Checking your sign-in…" />
      ) : me === null ? (
        <SignInPrompt />
      ) : !allowed ? (
        <NoAccess />
      ) : !NUMBER_RE.test(number) || from === null || to === null ? (
        <RevisionNotFound number={NUMBER_RE.test(number) ? number : ''} />
      ) : (
        <CompareView number={number} from={from} to={to} />
      )}
    </section>
  )
}

/** One KB revision (SPEC-001, CHG-021: AC-001-55, AC-001-56; CHG-042: AC-001-65, AC-001-66). Author text renders as React text only. */
import { RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { ArticleBody } from '@/components/app/ArticleBody'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import {
  ApiError,
  canEditKb,
  canonicalRev,
  DELETED_REVISION,
  fetchEditor,
  fetchRevision,
  NotFoundError,
  RESTORE_MESSAGES,
  REVISION_LABEL,
  revisionFields,
  saveDraft,
  type Revision,
} from '@/lib/kb-editor-api'
import { SignedOutError } from '@/lib/tickets-api'
import { isoDateTime } from '@/lib/tickets-api'
import { useMe } from '@/lib/use-me'
import { LoadError, SignInPrompt } from '@/pages/KbEditorPage'
import { LoadingLine } from '@/components/app/LoadingLine'

/** The page's waiting state: the line after 1 s, and a status for screen readers (AC-002-41). */
function PageSkeleton({ status }: { status: string }) {
  return (
    <>
      <LoadingLine />
      <div data-testid="kb-revision-skeleton" aria-busy="true">
        <p className="sr-only" role="status">
          {status}
        </p>
        <div aria-hidden className="h-96 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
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

type RestoreError = { kind: 'message'; text: string } | { kind: 'signed-out' }

/** "Restore as draft": writes the revision's fields into the caller's own draft, never submits (AC-001-66). */
function RestoreAsDraft({ r }: { r: Revision }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<{ lockVersion: number } | null>(null)
  const [error, setError] = useState<RestoreError | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const questionRef = useRef<HTMLParagraphElement>(null)
  const returnFocus = useRef(false)
  useEffect(() => {
    if (ask) questionRef.current?.focus()
    else if (returnFocus.current) {
      returnFocus.current = false
      buttonRef.current?.focus()
    }
  }, [ask])

  const fail = (e: unknown) => {
    if (e instanceof SignedOutError) setError({ kind: 'signed-out' })
    else if (e instanceof ApiError && e.status === 400) setError({ kind: 'message', text: RESTORE_MESSAGES.invalid(r.revision, e.message) })
    else if (e instanceof ApiError && e.status === 409) setError({ kind: 'message', text: e.message })
    else setError({ kind: 'message', text: RESTORE_MESSAGES.failed })
  }
  const save = async (lockVersion: number | null) => {
    await saveDraft(r.number, revisionFields(r), lockVersion)
    navigate(`/kb/${r.number}/edit`, { state: { announce: RESTORE_MESSAGES.done(r.revision) } })
  }
  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const state = await fetchEditor(r.number)
      if (state.draft) {
        setBusy(false)
        setAsk({ lockVersion: state.draft.lockVersion })
        return
      }
      await save(null)
    } catch (e) {
      setBusy(false)
      fail(e)
    }
  }
  const replace = async () => {
    if (!ask) return
    setBusy(true)
    setError(null)
    try {
      await save(ask.lockVersion)
    } catch (e) {
      setBusy(false)
      setAsk(null)
      fail(e)
    }
  }
  const cancel = () => {
    // The button is back once the question is gone; focus returns to it.
    returnFocus.current = true
    setAsk(null)
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <div role="alert" className="text-body">
          {error.kind === 'signed-out' ? (
            <>
              {RESTORE_MESSAGES.signedOut}{' '}
              <a className="text-primary underline" href={loginUrl(pathname)}>
                Sign in
              </a>
            </>
          ) : (
            error.text
          )}
        </div>
      )}
      {ask ? (
        <div className="flex flex-col gap-2 rounded-md border border-border p-3">
          <p ref={questionRef} tabIndex={-1} className="text-body">
            {RESTORE_MESSAGES.question(r.revision)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={replace} disabled={busy}>
              {busy ? RESTORE_MESSAGES.busy : RESTORE_MESSAGES.replace}
            </Button>
            <Button variant="ghost" onClick={cancel} disabled={busy}>
              {RESTORE_MESSAGES.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button ref={buttonRef} variant="secondary" onClick={start} disabled={busy}>
            <RotateCcw aria-hidden="true" className="size-4" />
            {busy ? RESTORE_MESSAGES.busy : RESTORE_MESSAGES.button}
          </Button>
        </div>
      )}
    </div>
  )
}

function RevisionView({ number, rev, canEdit }: { number: string; rev: string; canEdit: boolean }) {
  const location = useLocation()
  const announce = (location.state as { announce?: string } | null)?.announce ?? ''
  const [load, setLoad] = useState<{ status: 'loading' | 'error' | 'not-found' } | { status: 'ok'; data: Revision }>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    fetchRevision(number, rev, controller.signal)
      .then((data) => setLoad({ status: 'ok', data }))
      .catch((e) => {
        if (!controller.signal.aborted) setLoad({ status: e instanceof NotFoundError ? 'not-found' : 'error' })
      })
    return () => controller.abort()
  }, [number, rev, attempt])

  if (load.status === 'loading') return <PageSkeleton status="Loading the revision…" />
  if (load.status === 'error') return <LoadError onRetry={() => setAttempt((a) => a + 1)} />
  if (load.status !== 'ok') return <RevisionNotFound number={/^KB\d{7}$/.test(number) ? number : ''} />
  const r = load.data
  // A rejected revision's text is deleted after 30 days; only the record is shown (AC-009-38).
  const deleted = r.contentDeleted === true
  return (
    <article className="flex flex-col gap-3">
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap gap-2 text-small">
          <li>
            <Link to="/kb" className="text-primary underline">
              Knowledge Base
            </Link>{' '}
            ›
          </li>
          <li>
            <Link to={`/kb/${r.number}`} className="text-mono text-primary underline">
              {r.number}
            </Link>{' '}
            ›
          </li>
          <li aria-current="page" className="text-mono">
            v{r.revision}
          </li>
        </ol>
      </nav>
      {deleted ? (
        <h1 className="text-h1 text-muted-foreground">{DELETED_REVISION.title}</h1>
      ) : (
        <h1 className="text-h1">{r.title}</h1>
      )}
      <p data-testid="kb-revision-meta" className="text-caption text-muted-foreground">
        <span className="text-mono">v{r.revision}</span> · {REVISION_LABEL[r.status]}
        {r.authorName !== null && ` · ${r.authorName}`}
        {r.submittedAt && (
          <>
            {' · '}
            <time dateTime={r.submittedAt} className="text-mono">
              {isoDateTime(r.submittedAt)}
            </time>
          </>
        )}
        {r.reviewedAt && (
          <>
            {r.reviewedBy ? ` · Reviewed by ${r.reviewedBy} · ` : ' · Reviewed · '}
            <time dateTime={r.reviewedAt} className="text-mono">
              {isoDateTime(r.reviewedAt)}
            </time>
          </>
        )}
      </p>
      {r.live && <p className="text-small font-semibold">Live</p>}
      {deleted && <p className="text-body text-muted-foreground">{DELETED_REVISION.body}</p>}
      {!deleted && <p className="text-body">{r.summary}</p>}
      {r.category && <p className="text-small">Category: {r.category.name}</p>}
      {!deleted && <ArticleBody body={r} />}
      <Link
        to={`/kb/${r.number}/compare?from=${r.baseRevision !== null && r.baseRevision !== r.revision ? r.baseRevision : r.revision}&to=${r.revision}`}
        className="text-primary underline"
      >
        Compare versions
      </Link>
      {canEdit && r.status === 'published' && !r.live && !deleted && <RestoreAsDraft r={r} />}
      <Link to={`/kb/${r.number}/edit`} className="text-primary underline">
        Edit Article
      </Link>
    </article>
  )
}

/**
 * `/kb/:number/revisions/:rev`. Admins may read history (AC-001-47). `:rev` must be 1 to 9 digits; leading zeros
 * are replaced by the canonical URL (AC-001-55).
 */
export function KbRevisionPage() {
  const { number = '', rev = '' } = useParams()
  const me = useMe()
  const canonical = canonicalRev(rev)
  if (canonical !== null && canonical !== rev) return <Navigate to={`../${canonical}`} relative="path" replace />
  const allowed = !!me && ['employee', 'moderator', 'admin'].some((r) => me.roles.includes(r))
  return (
    <section className="mx-auto flex max-w-[var(--layout-content-max-width)] flex-col gap-4">
      {me === undefined ? (
        <PageSkeleton status="Checking your sign-in…" />
      ) : me === null ? (
        <SignInPrompt />
      ) : !allowed ? (
        <div className="flex flex-col gap-2">
          <h1 className="text-h2">You don't have access to this.</h1>
          <p className="text-body">Editing the Knowledge Base needs the Employee or Moderator role.</p>
        </div>
      ) : canonical === null ? (
        <RevisionNotFound number={/^KB\d{7}$/.test(number) ? number : ''} />
      ) : (
        <RevisionView number={number} rev={canonical} canEdit={canEditKb(me.roles)} />
      )}
    </section>
  )
}

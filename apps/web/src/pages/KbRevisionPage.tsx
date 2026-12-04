/** One KB revision (SPEC-001, CHG-021: AC-001-55, AC-001-56). Author text renders as React text only. */
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ArticleBody } from '@/components/app/ArticleBody'
import { DELETED_REVISION, fetchRevision, NotFoundError, REVISION_LABEL, type Revision } from '@/lib/kb-editor-api'
import { isoDateTime } from '@/lib/tickets-api'
import { useMe } from '@/lib/use-me'
import { LoadError, SignInPrompt } from '@/pages/KbEditorPage'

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

function RevisionView({ number, rev }: { number: string; rev: string }) {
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

  if (load.status === 'loading') return <div data-testid="kb-revision-skeleton" aria-busy="true" className="h-96 animate-pulse rounded-lg bg-muted" />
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
      <Link to={`/kb/${r.number}/edit`} className="text-primary underline">
        Edit Article
      </Link>
    </article>
  )
}

/** `/kb/:number/revisions/:rev`. Admins may read history (AC-001-47). */
export function KbRevisionPage() {
  const { number = '', rev = '' } = useParams()
  const me = useMe()
  const allowed = !!me && ['employee', 'moderator', 'admin'].some((r) => me.roles.includes(r))
  return (
    <section className="mx-auto flex max-w-[var(--layout-content-max-width)] flex-col gap-4">
      {me === undefined ? (
        <div data-testid="kb-revision-skeleton" aria-busy="true" className="h-96 animate-pulse rounded-lg bg-muted" />
      ) : me === null ? (
        <SignInPrompt />
      ) : !allowed ? (
        <div className="flex flex-col gap-2">
          <h1 className="text-h2">You don't have access to this.</h1>
          <p className="text-body">Editing the Knowledge Base needs the Employee or Moderator role.</p>
        </div>
      ) : (
        <RevisionView number={number} rev={rev} />
      )}
    </section>
  )
}

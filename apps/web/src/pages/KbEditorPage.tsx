/** The KB Editor (SPEC-001, CHG-021: AC-001-50 to AC-001-54, AC-001-56). Plain-text fields, no toolbar (Q183, Q248). */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ArticleBody } from '@/components/app/ArticleBody'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import {
  ApiError,
  BLANK,
  canEditKb,
  createArticle,
  fetchEditor,
  fetchRevisions,
  KB_CATEGORIES,
  MAX,
  NotFoundError,
  REVISION_LABEL,
  saveDraft,
  submitDraft,
  validateFields,
  type Draft,
  type EditorState,
  type KbFields,
  type RevisionPage,
} from '@/lib/kb-editor-api'
import { isoDateTime, SignedOutError } from '@/lib/tickets-api'
import { useMe } from '@/lib/use-me'
import { LoadingLine } from '@/components/app/LoadingLine'

/** The page's waiting state: the line after 1 s, and a status for screen readers (AC-002-41). */
function PageSkeleton({ status }: { status: string }) {
  return (
    <>
      <LoadingLine />
      <div data-testid="kb-editor-skeleton" aria-busy="true">
        <p className="sr-only" role="status">
          {status}
        </p>
        <div aria-hidden className="h-96 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
      </div>
    </>
  )
}

export const AUTOSAVE_MS = 10_000
const CONTROL =
  'w-full rounded-md border border-input bg-background px-3 py-2 text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive'
const HELP = 'Plain text. Leave a blank line between paragraphs or steps.'

export function SignInPrompt() {
  const { pathname } = useLocation()
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body">Sign in to edit the Knowledge Base.</p>
      <a className="text-primary underline" href={loginUrl(pathname)}>
        Sign in
      </a>
    </div>
  )
}

export function NoAccess() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-h2">You don't have access to this.</h1>
      <p className="text-body">Editing the Knowledge Base needs the Employee or Moderator role.</p>
    </div>
  )
}

export function ArticleNotFound() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-h2">Article not found</h1>
      <Link to="/kb" className="text-primary underline">
        Back to the Knowledge Base
      </Link>
    </div>
  )
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-2">
      <p className="text-body">We couldn't load this page. Check your connection and try again.</p>
      <div>
        <Button variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      </div>
    </div>
  )
}

type Field = keyof KbFields
const FIELDS: { key: Field; label: string; required: boolean; multi: boolean; help?: string }[] = [
  { key: 'title', label: 'Title', required: true, multi: false },
  { key: 'category', label: 'Category', required: true, multi: false },
  { key: 'summary', label: 'Summary', required: true, multi: false, help: 'Shown in search results and lists.' },
  { key: 'appliesTo', label: 'Applies to', required: true, multi: false },
  { key: 'symptoms', label: 'Symptoms', required: true, multi: true, help: HELP },
  { key: 'cause', label: 'Cause', required: true, multi: true, help: HELP },
  { key: 'resolution', label: 'Resolution', required: true, multi: true, help: HELP },
  { key: 'note', label: 'Note (optional)', required: false, multi: true },
]

type Alert =
  | { kind: 'changed'; message: string }
  | { kind: 'signed-out' }
  | { kind: 'error' }
  | { kind: 'stale'; message: string; liveRevision: number | null }
  | { kind: 'limit'; message: string }

export function PublishingPanel({ state }: { state: EditorState | null }) {
  const status = state?.draft ? 'Draft' : state?.published ? 'Published' : 'Not published'
  return (
    <section aria-labelledby="publishing-h" className="rounded-lg border p-4">
      <h2 id="publishing-h" className="text-overline uppercase text-muted-foreground">
        Publishing
      </h2>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-small">
        <dt>Status</dt>
        <dd>
          <span className="rounded-sm bg-muted px-2 text-caption">{status}</span>
        </dd>
        <dt>Version</dt>
        <dd>{state?.liveRevision ? <span className="text-mono">v{state.liveRevision}</span> : 'None yet'}</dd>
      </dl>
      {!!state?.waiting.length && (
        <p className="mt-2 text-small">
          Waiting for review: {state.waiting.map((w) => `v${w.revision} (${REVISION_LABEL[w.status]})`).join(', ')}
        </p>
      )}
      <p className="mt-2 text-small text-muted-foreground">
        A moderator reviews every change before it's published. Nobody approves their own.
      </p>
    </section>
  )
}

export function RevisionHistory({ number, page }: { number: string; page: RevisionPage | null }) {
  return (
    <section aria-labelledby="history-h" className="rounded-lg border p-4">
      <h2 id="history-h" className="text-overline uppercase text-muted-foreground">
        Revision history
      </h2>
      {!page || page.items.length === 0 ? (
        <p className="mt-2 text-small">No published versions yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {page.items.map((r) => (
            <li key={r.revision} className="text-small">
              <Link to={`/kb/${number}/revisions/${r.revision}`} className="text-mono text-primary underline">
                v{r.revision}
              </Link>{' '}
              {REVISION_LABEL[r.status]}
              {r.live && ' · Live'}
              {r.authorName !== null && ` · ${r.authorName}`}
              {r.submittedAt && (
                <>
                  {' · '}
                  <time dateTime={r.submittedAt} className="text-mono">
                    {isoDateTime(r.submittedAt)}
                  </time>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {page && page.total > 20 && <p className="mt-2 text-small">Showing the 20 newest of {page.total}.</p>}
    </section>
  )
}

function fromDraft(d: Draft): KbFields {
  return {
    title: d.title,
    category: d.category,
    summary: d.summary,
    appliesTo: d.appliesTo,
    symptoms: d.symptoms,
    cause: d.cause,
    resolution: d.resolution,
    note: d.note,
  }
}

function Editor({ number }: { number?: string }) {
  const navigate = useNavigate()
  const { pathname, state: navState } = useLocation()
  const [current, setCurrent] = useState(number)
  const [load, setLoad] = useState<'loading' | 'error' | 'not-found' | 'ok'>(number ? 'loading' : 'ok')
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<EditorState | null>(null)
  const [history, setHistory] = useState<RevisionPage | null>(null)
  const [fields, setFields] = useState<KbFields>(BLANK)
  const [lock, setLock] = useState<number | null>(null)
  const [savedAt, setSavedAt] = useState<string>()
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<'save' | 'submit'>()
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [alert, setAlert] = useState<Alert>()
  const [stopped, setStopped] = useState(false)
  const [preview, setPreview] = useState(false)
  const [announcement, setAnnouncement] = useState<string>((navState as { announce?: string } | null)?.announce ?? '')
  const busyRef = useRef(false)
  const ids = useId()
  const previewRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (!number) return
    const controller = new AbortController()
    setLoad('loading')
    Promise.all([fetchEditor(number, controller.signal), fetchRevisions(number, controller.signal)])
      .then(([s, h]) => {
        setState(s)
        setHistory(h)
        setFields(s.draft ? fromDraft(s.draft) : (s.live ?? BLANK))
        setLock(s.draft?.lockVersion ?? null)
        setSavedAt(s.draft?.savedAt)
        setLoad('ok')
      })
      .catch((e) => {
        if (!controller.signal.aborted) setLoad(e instanceof NotFoundError ? 'not-found' : 'error')
      })
    return () => controller.abort()
  }, [number, attempt])

  useEffect(() => {
    if (!dirty) return
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [dirty])

  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.field) {
      setErrors({ [e.field]: e.message })
      requestAnimationFrame(() => document.getElementById(`${ids}-${e.field}`)?.focus())
    } else if (e instanceof ApiError && e.code === 'draft_changed') {
      setAlert({ kind: 'changed', message: e.message })
      setStopped(true)
    } else if (e instanceof ApiError && e.code === 'stale_base') {
      setAlert({ kind: 'stale', message: e.message, liveRevision: e.liveRevision ?? null })
    } else if (e instanceof ApiError && (e.code === 'review_limit' || e.code === 'new_article_limit')) {
      setAlert({ kind: 'limit', message: e.message })
    } else if (e instanceof SignedOutError) {
      setAlert({ kind: 'signed-out' })
    } else {
      setAlert({ kind: 'error' })
    }
  }, [ids])

  /** Saves, returning the draft's lock version, or `undefined` on failure. */
  const save = useCallback(
    async (announce: boolean): Promise<{ number: string; lock: number } | undefined> => {
      busyRef.current = true
      try {
        const d = current ? await saveDraft(current, fields, lock) : null
        let num = current
        let draft = d
        if (!current) {
          const created = await createArticle(fields)
          num = created.number
          draft = created.draft
          setCurrent(num)
          navigate(`/kb/${num}/edit`, { replace: true, state: announce ? { announce: 'Draft saved.' } : null })
        }
        setLock(draft!.lockVersion)
        setSavedAt(draft!.savedAt)
        setDirty(false)
        setErrors({})
        setAlert(undefined)
        setState((s) => (s ? { ...s, draft: draft! } : s))
        if (announce) setAnnouncement('Draft saved.')
        return { number: num!, lock: draft!.lockVersion }
      } catch (e) {
        fail(e)
        return undefined
      } finally {
        busyRef.current = false
      }
    },
    [current, fields, lock, navigate, fail],
  )

  useEffect(() => {
    if (!current || lock === null || !dirty || stopped) return
    const t = window.setTimeout(() => {
      if (!busyRef.current) void save(false)
    }, AUTOSAVE_MS)
    return () => window.clearTimeout(t)
  }, [current, lock, dirty, stopped, save])

  async function onSave() {
    setBusy('save')
    await save(true)
    setBusy(undefined)
  }

  async function onSubmit(confirmBase: number | null = null) {
    const found = validateFields(fields, true)
    if (found.length) {
      setErrors(Object.fromEntries(found.map((e) => [e.field, e.message])))
      document.getElementById(`${ids}-${found[0].field}`)?.focus()
      return
    }
    setBusy('submit')
    try {
      let target = current && lock !== null && !dirty ? { number: current, lock } : await save(false)
      if (!target) return
      const res = await submitDraft(target.number, target.lock, confirmBase)
      setDirty(false)
      navigate(`/kb/${target.number}/revisions/${res.revision}`, { state: { announce: `Submitted v${res.revision} for review.` } })
      target = undefined
    } catch (e) {
      fail(e)
    } finally {
      setBusy(undefined)
    }
  }

  function set(key: Field, value: string) {
    setFields((f) => ({ ...f, [key]: key === 'category' || key === 'note' ? value || null : value }))
    setDirty(true)
  }

  function togglePreview() {
    const next = !preview
    setPreview(next)
    requestAnimationFrame(() => (next ? previewRef.current : document.getElementById(`${ids}-title`))?.focus())
  }

  if (load === 'loading') return <PageSkeleton status="Loading the article…" />
  if (load === 'error') return <LoadError onRetry={() => setAttempt((a) => a + 1)} />
  if (load === 'not-found') return <ArticleNotFound />

  const isNew = !number
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap gap-2 text-small">
          <li>
            <Link to="/kb" className="text-primary underline">
              Knowledge Base
            </Link>{' '}
            ›
          </li>
          {isNew ? (
            <li aria-current="page">New article</li>
          ) : (
            <>
              <li>
                <Link to={`/kb/${number}`} className="text-mono text-primary underline">
                  {number}
                </Link>{' '}
                ›
              </li>
              <li aria-current="page">Edit</li>
            </>
          )}
        </ol>
      </nav>
      <h1 className="text-h1">{isNew ? 'New Article' : 'Edit Article'}</h1>
      <p data-testid="kb-editor-caption" className="text-caption text-muted-foreground">
        {savedAt ? (
          <>
            Draft saved{' '}
            <time dateTime={savedAt} className="text-mono">
              {isoDateTime(savedAt)}
            </time>
            . Autosave is on, because humans forget.
          </>
        ) : (
          'Not saved yet.'
        )}
      </p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <div className="grid gap-6 min-[1280px]:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)]">
        <div className="flex flex-col gap-4">
          {alert && (
            <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive p-3 text-small">
              {alert.kind === 'signed-out' ? (
                <p>
                  You're signed out. Sign in to continue.{' '}
                  <a className="text-primary underline" href={loginUrl(pathname)}>
                    Sign in
                  </a>
                </p>
              ) : alert.kind === 'error' ? (
                <p>We couldn't save your draft. Check your connection and try again.</p>
              ) : (
                <p>{alert.message}</p>
              )}
              {alert.kind === 'changed' && (
                <div>
                  <Button variant="secondary" onClick={() => window.location.reload()}>
                    Reload
                  </Button>
                </div>
              )}
              {alert.kind === 'stale' && (
                <div className="flex flex-wrap items-center gap-3">
                  <a href={`/kb/${current}`} target="_blank" rel="noreferrer" className="text-primary underline">
                    View the live version<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <Button variant="secondary" onClick={() => onSubmit(alert.liveRevision)}>
                    Submit anyway
                  </Button>
                </div>
              )}
            </div>
          )}
          {preview ? (
            <section aria-labelledby={`${ids}-preview`} className="flex flex-col gap-3">
              <h2 id={`${ids}-preview`} ref={previewRef} tabIndex={-1} className="text-h1">
                {fields.title}
              </h2>
              <p className="text-body">{fields.summary}</p>
              <ArticleBody body={fields} />
            </section>
          ) : (
            <form noValidate className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
              <p className="text-small text-muted-foreground">* required</p>
              {FIELDS.map(({ key, label, required, multi, help }) => {
                const id = `${ids}-${key}`
                const error = errors[key]
                const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
                const common = {
                  id,
                  'aria-invalid': error ? true : undefined,
                  'aria-describedby': described,
                  className: CONTROL,
                }
                return (
                  <div key={key} className="flex flex-col gap-1">
                    <label htmlFor={id} className="text-label">
                      {label}
                      {required && ' *'}
                    </label>
                    {help && (
                      <p id={`${id}-help`} className="text-small text-muted-foreground">
                        {help}
                      </p>
                    )}
                    {key === 'category' ? (
                      <select {...common} value={fields.category ?? ''} onChange={(e) => set(key, e.target.value)}>
                        <option value="">Choose a category</option>
                        {KB_CATEGORIES.map((c) => (
                          <option key={c.slug} value={c.slug}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    ) : multi ? (
                      <textarea {...common} rows={key === 'note' ? 3 : 6} maxLength={MAX[key]} value={fields[key] ?? ''} onChange={(e) => set(key, e.target.value)} />
                    ) : (
                      <input {...common} type="text" maxLength={MAX[key]} value={fields[key] ?? ''} onChange={(e) => set(key, e.target.value)} />
                    )}
                    {error && (
                      <p id={`${id}-error`} className="text-small text-destructive">
                        {error}
                      </p>
                    )}
                  </div>
                )
              })}
            </form>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!!busy} onClick={() => onSubmit()}>
              {busy === 'submit' ? 'Submitting…' : 'Submit for Review'}
            </Button>
            <Button variant="secondary" disabled={!!busy} onClick={onSave}>
              {busy === 'save' ? 'Saving…' : 'Save Draft'}
            </Button>
            <Button variant="ghost" onClick={togglePreview}>
              {preview ? 'Back to Editing' : 'Preview'}
            </Button>
          </div>
        </div>
        <aside className="flex flex-col gap-4">
          <PublishingPanel state={state} />
          <RevisionHistory number={current ?? ''} page={history} />
        </aside>
      </div>
    </div>
  )
}

/** `/kb/new` and `/kb/:number/edit`. */
export function KbEditorPage() {
  const { number } = useParams()
  const me = useMe()
  return (
    <section className="mx-auto flex max-w-[var(--layout-content-max-width)] flex-col gap-4">
      {me === undefined ? (
        <PageSkeleton status="Checking your sign-in…" />
      ) : me === null ? (
        <SignInPrompt />
      ) : !canEditKb(me.roles) ? (
        <NoAccess />
      ) : (
        <Editor key={number ?? 'new'} number={number} />
      )}
    </section>
  )
}

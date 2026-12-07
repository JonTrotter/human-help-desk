import { useEffect, useId, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Link as LinkIcon, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { canEditKb } from '@/lib/kb-editor-api'
import { useMe } from '@/lib/use-me'
import { fetchArticle, NotFoundError, sendFeedback, type KbArticleDetail } from '@/lib/kb-api'
import { readAnswer, rememberAnswer } from '@/lib/kb-feedback'
import { linkArticleNumbers } from '@/lib/kb-number-links'
import { LoadingLine } from '@/components/app/LoadingLine'

type Load = { status: 'loading' } | { status: 'error' } | { status: 'not-found' } | { status: 'ok'; data: KbArticleDetail }

const NUMBER = /^KB\d{7}$/
const SECTIONS = [
  { id: 'symptoms', title: 'Symptoms', field: 'symptoms' },
  { id: 'cause', title: 'Cause', field: 'cause' },
  { id: 'resolution', title: 'Resolution', field: 'resolution' },
] as const

const count = new Intl.NumberFormat('en-US')
const plural = (n: number, word: string) => `${count.format(n)} ${word}${n === 1 ? '' : 's'}`

/** `updatedAt` is always UTC (`2026-11-30T09:14:00Z`), so slicing never shifts the date. */
const isoDate = (utc: string) => utc.slice(0, 10)
const isoDateTime = (utc: string) => `${utc.slice(0, 10)} ${utc.slice(11, 16)} UTC`

/** Plain-text sections (Q183): paragraphs are separated by a blank line. No Markdown, no HTML. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)

function Feedback({ number }: { number: string }) {
  const labelId = useId()
  const [answered, setAnswered] = useState(() => readAnswer(number) !== null)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)

  async function answer(helpful: boolean) {
    if (inFlight.current) return
    inFlight.current = true
    setSending(true)
    setFailed(false)
    try {
      await sendFeedback(number, helpful)
      rememberAnswer(number, helpful)
      setAnswered(true)
    } catch {
      setFailed(true)
      inFlight.current = false
    } finally {
      setSending(false)
    }
  }

  return (
    <div role="group" aria-labelledby={labelId} className="mt-8 flex flex-col gap-3 rounded-lg border bg-card p-4">
      <p id={labelId} className="text-label">
        Was this helpful?
      </p>
      <div role="status">
        {answered && (
          <>
            <p className="text-body">Thanks for your feedback.</p>
            <p className="text-small text-muted-foreground">It has been logged. No human was consulted.</p>
          </>
        )}
      </div>
      {!answered && (
        <div className="flex gap-2">
          <Button variant="secondary" disabled={sending} onClick={() => answer(true)}>
            Yes
          </Button>
          <Button variant="secondary" disabled={sending} onClick={() => answer(false)}>
            No
          </Button>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-small text-danger">
          We couldn’t send your feedback. Check your connection and try again.
        </p>
      )}
    </div>
  )
}

type CopyResult = 'none' | 'copied' | 'failed'

/**
 * "Copy Link" (AC-001-79, AC-001-80): writes the article's canonical link, built from the page's own origin and the
 * loaded number, never from the address's query or fragment. The result line is always rendered so it's announced.
 */
function useCopyLink(number: string) {
  const link = `${window.location.origin}/kb/${number}`
  const [result, setResult] = useState<CopyResult>('none')

  async function copy() {
    setResult('none')
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(link)
      setResult('copied')
    } catch {
      setResult('failed')
    }
  }

  return { link, result, copy }
}

function CopyLinkButton({ onCopy }: { onCopy: () => void }) {
  return (
    <Button variant="secondary" onClick={onCopy}>
      <LinkIcon aria-hidden className="size-4" />
      Copy Link
    </Button>
  )
}

function CopyLinkResult({ link, result }: { link: string; result: CopyResult }) {
  return (
    <>
      <div role="status" data-testid="kb-copy-status">
        {result === 'copied' && <p className="mt-2 text-small">Link copied.</p>}
      </div>
      {result === 'failed' && (
        <div role="alert" className="mt-2 text-small text-danger">
          <p>Couldn’t copy the link. Here it is to copy yourself:</p>
          <p className="mt-1 break-all text-mono text-foreground">{link}</p>
        </div>
      )}
    </>
  )
}

function RailCard({ title, children, as = 'section' }: { title: string; children: React.ReactNode; as?: 'section' | 'nav' }) {
  const headingId = useId()
  const Tag = as
  return (
    <Tag aria-labelledby={headingId} className="rounded-lg border bg-card p-4">
      <h2 id={headingId} className="text-overline text-muted-foreground">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </Tag>
  )
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1">
      <dt className="text-small text-muted-foreground">{label}</dt>
      <dd className="text-right text-small">{children}</dd>
    </div>
  )
}

function Article({ article }: { article: KbArticleDetail }) {
  const titleId = useId()
  const me = useMe()
  const { link, result, copy } = useCopyLink(article.number)
  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
          <li>
            <Link to="/kb" className="text-primary hover:underline">
              Knowledge Base
            </Link>
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden>›</span>
            <span>{article.category.name}</span>
          </li>
        </ol>
      </nav>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <h1 id={titleId} className="text-h1">
          {article.title}
        </h1>
        <div className="flex flex-wrap gap-2">
          <CopyLinkButton onCopy={copy} />
          {canEditKb(me?.roles) && (
            <Button asChild variant="secondary">
              <Link to={`/kb/${article.number}/edit`}>
                <Pencil aria-hidden className="size-4" />
                Edit Article
              </Link>
            </Button>
          )}
        </div>
      </div>
      <CopyLinkResult link={link} result={result} />
      <p data-testid="kb-article-meta" className="mt-2 text-caption text-muted-foreground">
        <span className="text-mono">{article.number}</span> · Updated {isoDate(article.updatedAt)} ·{' '}
        {plural(article.views, 'view')}
      </p>
      <div className="mt-3">
        <span
          data-testid="kb-category-badge"
          className="inline-flex rounded-full bg-accent px-3 py-1 text-caption text-accent-foreground"
        >
          {article.category.name}
        </span>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)]">
        <article aria-labelledby={titleId} className="min-w-0">
          {SECTIONS.map((s) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-heading`} className="mb-8 scroll-mt-24">
              <h2 id={`${s.id}-heading`} className="text-h2">
                {s.title}
              </h2>
              <div className="mt-3 flex flex-col gap-3">
                {paragraphs(article[s.field]).map((p, i) => (
                  <p key={i} className="text-body">
                    {linkArticleNumbers(p, article.number)}
                  </p>
                ))}
              </div>
            </section>
          ))}
          {article.note && (
            <div role="note" className="rounded-lg border border-note-border bg-note p-4">
              <p className="text-label">Note</p>
              <div className="mt-2 flex flex-col gap-3">
                {paragraphs(article.note).map((p, i) => (
                  <p key={i} className="text-body">
                    {linkArticleNumbers(p, article.number)}
                  </p>
                ))}
              </div>
            </div>
          )}
          <Feedback number={article.number} />
        </article>

        <aside aria-label="Article information" className="flex flex-col gap-4">
          <RailCard title="On this page" as="nav">
            <ul className="flex flex-col gap-2">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-small text-primary hover:underline">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </RailCard>
          <RailCard title="Article details">
            <dl className="divide-y">
              <DetailRow label="Number">
                <span className="text-mono">{article.number}</span>
              </DetailRow>
              <DetailRow label="Category">{article.category.name}</DetailRow>
              <DetailRow label="Applies to">{article.appliesTo}</DetailRow>
              <DetailRow label="Updated">{isoDateTime(article.updatedAt)}</DetailRow>
              <DetailRow label="Views">{count.format(article.views)}</DetailRow>
              <DetailRow label="Helpful">
                {count.format(article.helpful.yes)} yes · {count.format(article.helpful.no)} no
              </DetailRow>
            </dl>
          </RailCard>
          <RailCard title="Related">
            {article.related.length === 0 ? (
              <p className="text-small text-muted-foreground">No related articles yet.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {article.related.map((r) => (
                  <li key={r.number}>
                    <Link to={`/kb/${r.number}`} className="flex flex-col gap-1 hover:underline">
                      <span className="text-mono text-primary">{r.number}</span>
                      <span className="text-small">{r.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </RailCard>
        </aside>
      </div>
    </>
  )
}

function ArticleSkeleton() {
  return (
    <>
      <LoadingLine />
      <div aria-busy="true">
        <p className="sr-only" role="status">
          Loading article…
        </p>
        <div aria-hidden data-testid="kb-article-skeleton" className="animate-pulse motion-reduce:animate-none">
          <div className="h-4 w-48 rounded-sm bg-muted" />
          <div className="mt-4 h-8 w-3/4 rounded-sm bg-muted" />
          <div className="mt-3 h-4 w-64 rounded-sm bg-muted" />
          <div className="mt-6 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)]">
            <div>
              {SECTIONS.map((s) => (
                <div key={s.id} data-testid="kb-skeleton-section" className="mb-8">
                  <div className="h-6 w-32 rounded-sm bg-muted" />
                  <div className="mt-3 h-4 w-full rounded-sm bg-muted" />
                  <div className="mt-2 h-4 w-5/6 rounded-sm bg-muted" />
                </div>
              ))}
            </div>
            <div data-testid="kb-skeleton-rail" className="flex flex-col gap-4">
              <div className="h-32 rounded-lg border bg-card" />
              <div className="h-48 rounded-lg border bg-card" />
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

function NotFound({ number }: { number: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
      <span aria-hidden data-testid="kb-empty-mascot" className="size-16 rounded-full border-2 border-primary bg-accent" />
      <h1 className="text-h2">Article not found</h1>
      {/* Only a well-formed number is repeated, so a crafted URL can't put its words on the page (AC-001-36). */}
      <p className="text-body">
        {NUMBER.test(number) ? `No published article has the number ${number}.` : 'No published article has that number.'}
      </p>
      <Button asChild variant="secondary">
        <Link to="/kb">Back to Knowledge Base</Link>
      </Button>
      <p className="text-small text-muted-foreground">It may have been archived, or never written, like most documentation.</p>
    </div>
  )
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
      <p className="text-label">We couldn’t load this article.</p>
      <p className="text-small">Check your connection and try again.</p>
      <Button variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}

function ArticleLoader({ number }: { number: string }) {
  const valid = NUMBER.test(number)
  const [reload, setReload] = useState(0)
  const [load, setLoad] = useState<Load>(valid ? { status: 'loading' } : { status: 'not-found' })

  useEffect(() => {
    if (!valid) return
    const ctrl = new AbortController()
    setLoad({ status: 'loading' })
    fetchArticle(number, ctrl.signal)
      .then((data) => setLoad({ status: 'ok', data }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setLoad({ status: e instanceof NotFoundError ? 'not-found' : 'error' })
      })
    return () => ctrl.abort()
  }, [number, valid, reload])

  switch (load.status) {
    case 'loading':
      return <ArticleSkeleton />
    case 'not-found':
      return <NotFound number={number} />
    case 'error':
      return <ErrorState onRetry={() => setReload((n) => n + 1)} />
    case 'ok':
      return <Article article={load.data} />
  }
}

/** KB article page (SPEC-001, CHG-004, design spec §5 and §7). */
export function KbArticlePage() {
  const { number = '' } = useParams()
  // A new number is a new page: fresh load and feedback state.
  return <ArticleLoader key={number} number={number} />
}

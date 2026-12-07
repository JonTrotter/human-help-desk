import { canEditKb } from '@/lib/kb-editor-api'
import { useMe } from '@/lib/use-me'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { Plus, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  MAX_QUERY_LENGTH,
  cleanQuery,
  fetchArticles,
  fetchCategories,
  type KbArticle,
  type KbCategory,
} from '@/lib/kb-api'
import { cn } from '@/lib/utils'
import { LoadingLine } from '@/components/app/LoadingLine'

const POPULAR_COUNT = 5
const SKELETON_ROWS = 5

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ok'; data: T }

const views = new Intl.NumberFormat('en-US')
const plural = (n: number, word: string) => `${views.format(n)} ${word}${n === 1 ? '' : 's'}`

function CategoryCard({
  category,
  selected,
  onSelect,
}: {
  category: KbCategory
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex flex-col items-start gap-1 rounded-lg border bg-card p-4 text-left shadow-[var(--shadow-sm)] transition-colors hover:bg-muted',
        selected && 'border-primary bg-accent text-accent-foreground hover:bg-accent',
      )}
    >
      <span className="text-label">{category.name}</span>
      <span className={cn('text-caption', selected ? 'text-accent-foreground' : 'text-muted-foreground')}>
        {plural(category.articleCount, 'article')}
      </span>
    </button>
  )
}

function ArticleRow({ article, categoryName }: { article: KbArticle; categoryName: string }) {
  return (
    <li className="flex flex-col gap-1 px-4 py-3 md:flex-row md:items-center md:gap-4">
      <span className="text-mono text-primary md:w-24 md:shrink-0">{article.number}</span>
      <Link to={`/kb/${article.number}`} className="flex-1 text-body hover:underline">
        {article.title}
      </Link>
      <span className="text-caption text-muted-foreground">
        {categoryName} · {plural(article.views, 'view')}
      </span>
    </li>
  )
}

function SkeletonRows() {
  return (
    <>
      <LoadingLine />
      <div aria-busy="true">
        <p className="sr-only" role="status">
          Loading articles…
        </p>
        <ul aria-hidden className="divide-y rounded-lg border bg-card">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <li
              key={i}
              data-testid="kb-skeleton-row"
              className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none"
            >
              <span className="h-4 w-24 rounded-sm bg-muted" />
              <span className="h-4 flex-1 rounded-sm bg-muted" />
              <span className="hidden h-4 w-32 rounded-sm bg-muted md:block" />
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

function EmptyState({ subject, onClear }: { subject: string; onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
      <span
        aria-hidden
        data-testid="kb-empty-mascot"
        className="size-16 rounded-full border-2 border-primary bg-accent"
      />
      <p className="text-label">No articles match {subject}.</p>
      <Button variant="secondary" onClick={onClear}>
        Clear search
      </Button>
      <p data-testid="kb-empty-dry-line" className="text-small text-muted-foreground">
        The humans have found a new way to break. Nobody has documented it yet.
      </p>
    </div>
  )
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger bg-danger-subtle p-6">
      <p className="text-label">We couldn’t load the Knowledge Base.</p>
      <p className="text-small">Check your connection and try again.</p>
      <Button variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}

/** Knowledge Base list page (SPEC-001, design spec §5 and §7). */
export function KnowledgeBasePage() {
  const me = useMe()
  const searchId = useId()
  const listHeadingId = useId()
  const [params, setParams] = useSearchParams()
  // The search lives in the URL (AC-001-9), trimmed like the API does (AC-001-3). The URL is untrusted, so
  // format and control characters are stripped and the text is cut to 100 characters (AC-001-37).
  const { text: query, cut } = cleanQuery(params.get('q') ?? '')
  const echoed = `“${query}${cut ? '…' : ''}”`
  const [input, setInput] = useState(query)
  const [shownQuery, setShownQuery] = useState(query)
  if (query !== shownQuery) {
    // The URL changed (a link, back or forward): show its query in the field.
    setShownQuery(query)
    setInput(query)
  }
  const [category, setCategory] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [categories, setCategories] = useState<Load<KbCategory[]>>({ status: 'loading' })
  const [articles, setArticles] = useState<Load<KbArticle[]>>({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    setCategories({ status: 'loading' })
    fetchCategories(ctrl.signal)
      .then((data) => setCategories({ status: 'ok', data }))
      .catch(() => !ctrl.signal.aborted && setCategories({ status: 'error' }))
    return () => ctrl.abort()
  }, [reload])

  useEffect(() => {
    const ctrl = new AbortController()
    setArticles({ status: 'loading' })
    fetchArticles({ q: query || undefined, category: category ?? undefined }, ctrl.signal)
      .then((data) => setArticles({ status: 'ok', data }))
      .catch(() => !ctrl.signal.aborted && setArticles({ status: 'error' }))
    return () => ctrl.abort()
  }, [query, category, reload])

  const categoryList = categories.status === 'ok' ? categories.data : []
  const nameOf = (slug: string) => categoryList.find((c) => c.slug === slug)?.name ?? slug
  const filtered = query !== '' || category !== null
  const failed = categories.status === 'error' || articles.status === 'error'

  function setQuery(q: string, options?: { replace?: boolean }) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (q) next.set('q', q)
        else next.delete('q')
        return next
      },
      options,
    )
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const q = cleanQuery(input).text
    setInput(q)
    setShownQuery(q)
    setQuery(q)
  }

  function clearAll() {
    setInput('')
    setShownQuery('')
    setQuery('')
    setCategory(null)
  }

  let heading = 'Popular articles'
  if (articles.status === 'ok' && filtered) {
    const count = articles.data.length
    if (query) {
      heading = `${plural(count, 'result')} for ${echoed}`
      if (category) heading += ` in ${nameOf(category)}`
    } else if (category) {
      heading = `${nameOf(category)} · ${plural(count, 'article')}`
    }
  } else if (filtered) {
    heading = query ? `Results for ${echoed}` : nameOf(category ?? '')
  }

  const emptySubject = query ? echoed : nameOf(category ?? '')
  const shown = articles.status === 'ok' ? (filtered ? articles.data : articles.data.slice(0, POPULAR_COUNT)) : []

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-h1">Knowledge Base</h1>
        {canEditKb(me?.roles) && (
          <Button asChild>
            <Link to="/kb/new">
              <Plus aria-hidden className="size-4" />
              New Article
            </Link>
          </Button>
        )}
      </div>
      <p className="mt-2 text-small text-muted-foreground">
        Documented fixes for common human issues. Most of them involve coffee.
      </p>

      <form role="search" onSubmit={submit} className="mt-6 flex gap-2">
        <label htmlFor={searchId} className="sr-only">
          Search the Knowledge Base
        </label>
        <div className="flex h-[var(--layout-control-height)] flex-1 items-center gap-2 rounded-md border border-input bg-card px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
          <Search aria-hidden className="size-4 text-placeholder" />
          <input
            id={searchId}
            type="search"
            value={input}
            maxLength={MAX_QUERY_LENGTH}
            onChange={(e) => {
              setInput(e.target.value)
              if (e.target.value === '') {
                setShownQuery('')
                setQuery('', { replace: true })
              }
            }}
            placeholder="Search articles…"
            className="flex-1 bg-transparent text-body outline-none placeholder:text-placeholder"
          />
        </div>
        <Button type="submit">Search</Button>
      </form>

      {failed ? (
        <div className="mt-8">
          <ErrorState onRetry={() => setReload((n) => n + 1)} />
        </div>
      ) : (
        <>
          <section aria-label="Categories" className="mt-8">
            <h2 className="sr-only">Categories</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {categories.status === 'loading'
                ? Array.from({ length: 6 }, (_, i) => (
                    <div
                      key={i}
                      aria-hidden
                      className="h-20 animate-pulse rounded-lg border bg-card motion-reduce:animate-none"
                    />
                  ))
                : categoryList.map((c) => (
                    <CategoryCard
                      key={c.slug}
                      category={c}
                      selected={category === c.slug}
                      onSelect={() => setCategory((cur) => (cur === c.slug ? null : c.slug))}
                    />
                  ))}
            </div>
          </section>

          <section aria-labelledby={listHeadingId} className="mt-8">
            <h2 id={listHeadingId} className="text-h3" aria-live="polite">
              {heading}
            </h2>
            <div className="mt-3">
              {articles.status === 'loading' ? (
                <SkeletonRows />
              ) : shown.length === 0 ? (
                <EmptyState subject={emptySubject} onClear={clearAll} />
              ) : (
                <ul className="divide-y rounded-lg border bg-card">
                  {shown.map((a) => (
                    <ArticleRow key={a.number} article={a} categoryName={nameOf(a.category)} />
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </>
  )
}

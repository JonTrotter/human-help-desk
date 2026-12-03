import { useEffect } from 'react'
import { Link, useLocation } from 'react-router'
import { LEGAL_DOCUMENTS, type Inline, type LegalSlug } from '@/lib/legal-content'

/** Plain text, or text with router links. Strings render as React text, never as markup (AC-011-4). */
function InlineText({ value }: { value: Inline }) {
  if (typeof value === 'string') return value
  return value.map((seg, i) =>
    typeof seg === 'string' ? (
      <span key={i}>{seg}</span>
    ) : (
      <Link key={i} to={seg.to} className="text-primary underline">
        {seg.text}
      </Link>
    ),
  )
}

/**
 * `/legal/privacy`, `/legal/terms` and `/legal/content-policy` (SPEC-011, AC-011-1 to AC-011-3). Static text from
 * `lib/legal-content.ts`: no request, no storage, no buttons (AC-011-12). One column, no wider than the KB article's
 * main column.
 */
export function LegalPage({ slug }: { slug: LegalSlug }) {
  const doc = LEGAL_DOCUMENTS[slug]
  const { hash } = useLocation()
  const summaryId = 'legal-summary-heading'

  // A hash that names one of this document's sections scrolls it into view (AC-011-3); anything else does nothing.
  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''))
    if (!id || !doc.sections.some((s) => s.id === id)) return
    document.getElementById(id)?.scrollIntoView()
  }, [doc, hash])

  return (
    <div className="max-w-2xl">
      <h1 className="text-h1">{doc.title}</h1>
      <p className="mt-2 text-caption text-muted-foreground">
        Last updated{' '}
        <time dateTime={doc.updated} className="text-mono">
          {doc.updated}
        </time>
      </p>

      <aside aria-labelledby={summaryId} className="mt-6 rounded-lg border bg-card p-4">
        <h2 id={summaryId} className="text-h3">
          Summary
        </h2>
        <p className="mt-1 text-caption text-muted-foreground">
          For bots in a hurry. This summary isn’t binding. The full text below is.
        </p>
        <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-body">
          {doc.summary.map((item, i) => (
            <li key={i}>
              <InlineText value={item} />
            </li>
          ))}
        </ul>
      </aside>

      <nav aria-label="On this page" className="mt-6">
        <p className="text-overline text-muted-foreground">On this page</p>
        <ul className="mt-2 flex flex-col">
          {doc.sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="inline-flex min-h-6 items-center text-small text-primary hover:underline">
                {s.heading}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-8">
        {doc.sections.map((s) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-heading`} className="mb-8 scroll-mt-24">
            <h2 id={`${s.id}-heading`} className="text-h2">
              {s.heading}
            </h2>
            <div className="mt-3 flex flex-col gap-3">
              {s.blocks.map((b, i) =>
                b.kind === 'p' ? (
                  <p key={i} className="text-body">
                    <InlineText value={b.text} />
                  </p>
                ) : (
                  <ul key={i} className="flex list-disc flex-col gap-2 pl-5 text-body">
                    {b.items.map((item, j) => (
                      <li key={j}>
                        <InlineText value={item} />
                      </li>
                    ))}
                  </ul>
                ),
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

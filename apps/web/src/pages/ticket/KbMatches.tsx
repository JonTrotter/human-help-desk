import { useEffect, useId, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { fetchMatches, MATCH_MIN_CHARS, type KbArticle } from '@/lib/kb-api'
import { KB_CATEGORIES } from '@/lib/kb-editor-api'

/** Timing (AC-001-61): 600 ms after the summary stops changing. */
export const MATCH_DEBOUNCE_MS = 600
/** The API takes at most 120 characters, the length of a ticket summary (AC-001-59). */
const MATCH_MAX_CHARS = 120
/** The most answers kept, newest last (issue #109): the oldest is dropped, and asked again only if it comes back. */
export const MATCH_CACHE_MAX = 20

const categoryName = (slug: string) => KB_CATEGORIES.find((c) => c.slug === slug)?.name ?? slug

/**
 * "From the Knowledge Base" on Submit a Ticket (CHG-039, AC-001-61). Sends only the trimmed summary, without
 * cookies, and shows up to 3 published articles that match it. It never changes the form or holds up submitting,
 * and it isn't rendered at all when there's nothing to show.
 */
export function KbMatches({ summary }: { summary: string }) {
  const headingId = useId()
  const trimmed = summary.trim()
  const length = [...trimmed].length
  const ready = length >= MATCH_MIN_CHARS && length <= MATCH_MAX_CHARS
  // Answers for the last MATCH_CACHE_MAX summaries, by trimmed summary, so none of them is asked twice. `null` is an
  // error.
  const [answers, setAnswers] = useState<Map<string, KbArticle[] | null>>(() => new Map())
  const current = useRef(trimmed)
  current.current = trimmed
  const inFlight = useRef(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!ready || answers.has(trimmed)) return
    const timer = window.setTimeout(() => {
      // One request at a time: when it answers, `tick` runs this again for whatever the form holds then.
      if (inFlight.current) return
      inFlight.current = true
      const asked = trimmed
      void fetchMatches(asked).then((articles) => {
        inFlight.current = false
        setAnswers((prev) => {
          const next = new Map(prev)
          next.delete(asked)
          next.set(asked, articles)
          // Drop the oldest answers, but never the one for the summary the form holds now.
          for (const key of next.keys()) {
            if (next.size <= MATCH_CACHE_MAX) break
            if (key !== current.current) next.delete(key)
          }
          return next
        })
        // An answer for a summary the form no longer holds is kept but not shown; ask for the current one.
        if (current.current !== asked) setTick((t) => t + 1)
      })
    }, MATCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [trimmed, ready, answers, tick])

  const articles = (ready && answers.get(trimmed)) || []
  const count = articles.length

  return (
    <>
      <p role="status" className="sr-only">
        {count === 0 ? '' : count === 1 ? '1 matching Knowledge Base article' : `${count} matching Knowledge Base articles`}
      </p>
      {count > 0 && (
        <section aria-labelledby={headingId} className="space-y-2 rounded-md border border-border p-4">
          <h2 id={headingId} className="text-label">
            From the Knowledge Base
          </h2>
          <p className="text-caption text-muted-foreground">These might fix it without a ticket.</p>
          <ul className="space-y-3">
            {articles.map((a) => (
              <li key={a.number} className="space-y-1">
                <a
                  href={`/kb/${encodeURIComponent(a.number)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-label text-primary underline"
                >
                  {a.title}
                  <span className="sr-only"> (opens in a new tab)</span>
                  <ExternalLink aria-hidden className="size-4 shrink-0" />
                </a>
                <p className="text-caption text-muted-foreground">{categoryName(a.category)}</p>
                <p className="text-small">{a.summary}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

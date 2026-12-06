import { useEffect, useId, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fetchMatches, MATCH_MIN_CHARS, sendFeedback, type KbArticle } from '@/lib/kb-api'
import { KB_CATEGORIES } from '@/lib/kb-editor-api'
import { readAnswer, rememberAnswer } from '@/lib/kb-feedback'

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
 *
 * Each article has "This fixed it" (CHG-045, AC-001-72, AC-001-73): a press counts as a yes on the article's
 * "Was this helpful?" count, once per device (the same memory as the article page), and sends nothing from the form.
 * `onFixed` gets the article and whether this press sent the vote.
 */
export function KbMatches({
  summary,
  onFixed,
}: {
  summary: string
  onFixed?: (article: KbArticle, voted: boolean) => void
}) {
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

  // AC-001-72, AC-001-73: one press at a time; a failure shows an alert under that article only.
  const [recording, setRecording] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const pressing = useRef(false)

  async function fixedIt(article: KbArticle) {
    if (pressing.current) return
    setFailed(null)
    if (readAnswer(article.number) !== null) {
      onFixed?.(article, false)
      return
    }
    pressing.current = true
    setRecording(article.number)
    try {
      // Only the article number and `{ helpful: true }`: nothing from the draft leaves the browser.
      await sendFeedback(article.number, true)
    } catch {
      setFailed(article.number)
      return
    } finally {
      pressing.current = false
      setRecording(null)
    }
    rememberAnswer(article.number, true)
    onFixed?.(article, true)
  }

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
                {onFixed && (
                  <div className="space-y-2 pt-1">
                    <Button type="button" variant="secondary" disabled={recording !== null} onClick={() => void fixedIt(a)}>
                      {recording === a.number ? 'Recording…' : 'This fixed it'}
                      <span className="sr-only">: {a.title}</span>
                    </Button>
                    {failed === a.number && (
                      <p role="alert" className="text-small text-danger">
                        We couldn’t record that. Check your connection and try again.
                      </p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

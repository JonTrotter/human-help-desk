import { useLayoutEffect, useReducer, useState } from 'react'
import { useLocation } from 'react-router'

/** The line shows once a page's main content has been waiting this long (AC-002-38). */
export const SHOW_AFTER_MS = 1000
/** …and changes, once, at this point. */
export const SECOND_LINE_MS = 5000

/**
 * The current wait (AC-002-40): the history entry it belongs to, when it started, and how many
 * lines are mounted for it. A line that mounts for the same entry while another is mounted, or in
 * the same commit as the last one unmounting (a hand-over from one waiting state to the next),
 * keeps the start. Anything rendered in between ends the wait.
 */
type Wait = { key: string; start: number; mounted: number; releasing: boolean }
let wait: Wait | null = null

function startFor(key: string): number {
  return wait && wait.key === key && (wait.mounted > 0 || wait.releasing) ? wait.start : Date.now()
}

/**
 * The mascot loading line for a page whose main content is still loading (AC-002-38 to AC-002-41).
 * Renders nothing for the first second. Not a live region: the waiting state's own `role="status"`
 * text is what's announced. No animation or transition, in any motion setting.
 */
export function LoadingLine() {
  const { key } = useLocation()
  const [clock, setClock] = useState(() => ({ key, start: startFor(key) }))
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  if (clock.key !== key) setClock({ key, start: startFor(key) })

  useLayoutEffect(() => {
    if (!wait || wait.key !== clock.key || !(wait.mounted > 0 || wait.releasing)) {
      wait = { key: clock.key, start: clock.start, mounted: 0, releasing: false }
    }
    const record = wait
    record.mounted += 1
    record.releasing = false
    const elapsed = Date.now() - clock.start
    const timers = [SHOW_AFTER_MS, SECOND_LINE_MS]
      .filter((at) => at > elapsed)
      .map((at) => setTimeout(rerender, at - elapsed))
    return () => {
      timers.forEach(clearTimeout)
      record.mounted -= 1
      if (record.mounted > 0) return
      // Keep the wait open until the commit is done, so a waiting state mounted in its place
      // carries on the clock; then end it.
      record.releasing = true
      void Promise.resolve().then(() => {
        record.releasing = false
        if (record.mounted === 0 && wait === record) wait = null
      })
    }
  }, [clock.key, clock.start])

  const elapsed = Date.now() - clock.start
  if (elapsed < SHOW_AFTER_MS) return null
  return (
    <p data-testid="loading-line" className="flex items-center gap-2 py-2 text-body text-muted-foreground">
      <span aria-hidden data-testid="loading-line-mascot" className="size-6 shrink-0 rounded-full border-2 border-primary bg-accent" />
      <span>{elapsed < SECOND_LINE_MS ? 'Contacting the human…' : 'Waiting for the human to finish their thought…'}</span>
    </p>
  )
}

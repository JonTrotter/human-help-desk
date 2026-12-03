import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'
import { useOnline } from '@/lib/use-online'

/** How long "You're back online." stays before the region empties (AC-002-18). */
const BACK_ONLINE_MS = 5000

type Shown = 'offline' | 'back' | null

/**
 * The offline banner (AC-002-17, AC-002-18, design-spec §7): directly below the top bar and sticky under it. The
 * `status` region is always in the DOM, so screen readers announce the text politely when it appears. It doesn't
 * block the page, retry requests or queue changes.
 */
export function OfflineBanner() {
  const online = useOnline()
  const [shown, setShown] = useState<Shown>(online ? null : 'offline')
  const [seen, setSeen] = useState(online)
  // Adjust state while rendering when the connection changes, rather than in an effect.
  if (online !== seen) {
    setSeen(online)
    setShown(online ? (shown ? 'back' : null) : 'offline')
  }

  useEffect(() => {
    if (shown !== 'back') return
    // A further `offline` event changes `shown`, and the cleanup cancels this timer (AC-002-18).
    const timer = setTimeout(() => setShown(null), BACK_ONLINE_MS)
    return () => clearTimeout(timer)
  }, [shown])

  return (
    <div role="status" className="sticky top-14 z-20 xl:top-[var(--layout-topbar-height)]">
      {shown && (
        <div
          data-testid="offline-banner"
          className="flex items-center gap-2 border-b bg-warning-subtle px-4 py-2 text-body text-foreground xl:px-10"
        >
          {shown === 'offline' ? (
            <>
              <WifiOff aria-hidden className="size-4 shrink-0" />
              <span>You're offline. Pages won't load and changes won't save until you're back.</span>
            </>
          ) : (
            <span>You're back online.</span>
          )}
        </div>
      )}
    </div>
  )
}

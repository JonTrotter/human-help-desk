import { useEffect, useRef, useState } from 'react'
import { WifiOff } from 'lucide-react'
import { useOnline } from '@/lib/use-online'

/** How long "You're back online." stays before the region empties (AC-002-18). */
export const BACK_ONLINE_MS = 5000

/**
 * The offline banner (AC-002-17, AC-002-18, design-spec §7). The `status` region is always in the DOM and empty
 * while online, so screen readers announce the banner politely when it appears. It sticks right below the top bar.
 * It doesn't block the page, retry requests or queue changes.
 */
export function OfflineBanner() {
  const online = useOnline()
  const [backOnline, setBackOnline] = useState(false)
  const wasOffline = useRef(!online)

  useEffect(() => {
    if (!online) {
      wasOffline.current = true
      setBackOnline(false)
      return
    }
    if (!wasOffline.current) return
    wasOffline.current = false
    setBackOnline(true)
    // A later `offline` event or unmounting runs the cleanup, which cancels the timer.
    const timer = window.setTimeout(() => setBackOnline(false), BACK_ONLINE_MS)
    return () => window.clearTimeout(timer)
  }, [online])

  return (
    <div role="status" data-testid="offline-region" className="sticky top-14 z-20 xl:top-[var(--layout-topbar-height)]">
      {!online && (
        <div className="flex items-center gap-2 border-b bg-warning-subtle px-4 py-2 text-body text-foreground xl:px-10">
          <WifiOff aria-hidden className="size-4 shrink-0" />
          <span>You're offline. Pages won't load and changes won't save until you're back.</span>
        </div>
      )}
      {online && backOnline && (
        <div className="flex items-center gap-2 border-b bg-warning-subtle px-4 py-2 text-body text-foreground xl:px-10">
          <span>You're back online.</span>
        </div>
      )}
    </div>
  )
}

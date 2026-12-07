import { useEffect } from 'react'

/**
 * While `active`, asks the browser to confirm before the page unloads (SPEC-006 AC-006-147, AC-006-148; SPEC-001
 * AC-001-51). The browser shows its own dialog; no text is passed (`returnValue` is `''`). The listener exists only
 * while `active`, so pages without unsent text keep the back/forward cache. In-app navigation doesn't unload.
 */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [active])
}

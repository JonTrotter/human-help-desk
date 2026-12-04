import { useEffect, useState } from 'react'
import { fetchMe, ME_CHANGED_EVENT, type Me } from '@/lib/auth-api'

/**
 * The signed-in account, `null` when signed out, `undefined` while it's loading (AC-003-9, AC-003-10). It reads
 * the account again on `ME_CHANGED_EVENT` (AC-003-36).
 */
export function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    window.addEventListener(ME_CHANGED_EVENT, bump)
    return () => window.removeEventListener(ME_CHANGED_EVENT, bump)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    fetchMe(controller.signal)
      .then(setMe)
      .catch(() => {
        if (!controller.signal.aborted) setMe(null)
      })
    return () => controller.abort()
  }, [version])
  return me
}

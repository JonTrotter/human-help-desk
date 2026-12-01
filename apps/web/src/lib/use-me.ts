import { useEffect, useState } from 'react'
import { fetchMe, type Me } from '@/lib/auth-api'

/** The signed-in account, `null` when signed out, `undefined` while it's loading (AC-003-9, AC-003-10). */
export function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    fetchMe(controller.signal)
      .then(setMe)
      .catch(() => {
        if (!controller.signal.aborted) setMe(null)
      })
    return () => controller.abort()
  }, [])
  return me
}

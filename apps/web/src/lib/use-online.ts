import { useEffect, useState } from 'react'

/**
 * Whether the browser reports it's online (AC-002-17): `navigator.onLine` when the component mounts, then the
 * `online` and `offline` events. The listeners are removed on unmount (AC-002-18).
 */
export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])
  return online
}

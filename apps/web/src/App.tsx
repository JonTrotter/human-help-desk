import { useEffect, useState } from 'react'
import { AppShell } from '@/components/app/AppShell'
import { Button } from '@/components/ui/button'

type Health = { status: string } | null

/** Walking skeleton: the shell plus a live check against /api/health. Real pages arrive through specs. */
export default function App() {
  const [health, setHealth] = useState<Health>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setHealth)
      .catch(() => setError(true))
  }, [])

  return (
    <AppShell active="/">
      <p className="text-overline text-primary">Self-service portal</p>
      <h1 className="mt-2 text-h1 xl:text-display">How can we help your human today?</h1>
      <p className="mt-2 text-small text-muted-foreground">
        Most human issues are resolved by turning the human off and on again. This is called sleep.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button>Submit a Ticket</Button>
        <Button variant="secondary">Browse Knowledge Base</Button>
      </div>
      <p className="mt-8 text-caption text-muted-foreground" role="status">
        API: <span className="text-mono">{error ? 'unreachable' : health ? health.status : 'checking…'}</span>
      </p>
    </AppShell>
  )
}

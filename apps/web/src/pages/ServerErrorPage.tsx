import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

/**
 * The "Something went wrong" page for render errors (AC-002-13, design-spec §5): the mascot, the fact, the next
 * action and one dry line, on the Not Found page's card. It renders fixed text only, never the error or the
 * address (AC-002-14).
 *
 * `standalone` is for when the app shell itself failed (AC-002-16): the page brings its own `main` landmark, and
 * "Back to Home" is a plain link that loads the page fresh, because the router may be the part that broke.
 */
export function ServerErrorPage({ standalone = false }: { standalone?: boolean }) {
  const card = (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
      <span aria-hidden data-testid="server-error-mascot" className="size-16 rounded-full border-2 border-primary bg-accent" />
      <h1 className="text-h1">Something went wrong</h1>
      <p className="text-body">
        This page stopped working because of a problem on our side. Reload the page, or go back to Home.
      </p>
      <div className="flex flex-col items-center gap-2">
        <Button type="button" onClick={() => window.location.reload()}>
          Reload Page
        </Button>
        <Button asChild variant="secondary">
          {standalone ? <a href="/">Back to Home</a> : <Link to="/">Back to Home</Link>}
        </Button>
      </div>
      <p className="text-small text-muted-foreground">Turning it off and on again works on most humans, too.</p>
    </div>
  )
  if (!standalone) return card
  return (
    <main id="main" className="mx-auto max-w-[var(--layout-content-max-width)] px-4 py-6 md:px-6 xl:py-8">
      {card}
    </main>
  )
}

import { useEffect } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { useErrorPageShown } from '@/components/app/error-page-context'
import { documentTitle, ERROR_PAGE_NAME } from '@/lib/page-title'

/**
 * The "Something went wrong" page for render errors (AC-002-13, design-spec §5): the mascot, the fact, the next
 * action and one dry line, in the Not Found page's card. It renders fixed text only: never the error, the path or
 * the query (AC-002-14). `standalone` is for when the app shell itself failed (AC-002-16): the page brings its own
 * `main` landmark, and "Back to Home" is a plain link that loads the page fresh, since the router may be what broke.
 * Either way it sets its own title on mount (AC-002-34); the shell sets the route's title again on the next path.
 * Inside the shell it also tells the shell it's showing, so a page change announces its name (AC-002-35).
 */
export function ServerErrorPage({ standalone = false }: { standalone?: boolean }) {
  const errorShown = useErrorPageShown()
  useEffect(() => {
    document.title = documentTitle(ERROR_PAGE_NAME)
    if (!errorShown) return
    errorShown.current = true
    return () => {
      errorShown.current = false
    }
  }, [errorShown])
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
    <main id="main" className="mx-auto max-w-[var(--layout-content-max-width)] px-4 py-6 md:px-6 xl:px-0 xl:py-8">
      {card}
    </main>
  )
}

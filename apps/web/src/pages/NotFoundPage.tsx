import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

/**
 * Any path that matches no route (AC-002-8, design-spec §5 and §7): the mascot, the fact, the next action and one
 * dry line. It renders fixed text only and never the requested path, so a crafted URL can't put its words here.
 */
export function NotFoundPage() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
      <span aria-hidden data-testid="not-found-mascot" className="size-16 rounded-full border-2 border-primary bg-accent" />
      <h1 className="text-h1">Page not found</h1>
      <p className="text-body">There's no page at this address. Check the link, or go back to Home.</p>
      <div className="flex flex-col items-center gap-2">
        <Button asChild>
          <Link to="/">Back to Home</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/kb">Browse the Knowledge Base</Link>
        </Button>
      </div>
      <p className="text-small text-muted-foreground">Links like this are maintained by humans.</p>
    </div>
  )
}

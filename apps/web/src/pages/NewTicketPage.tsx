import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { ticketTypeFor } from '@/lib/ticket-types'

/**
 * `/tickets/new` until ticket submission exists (SPEC-004, AC-004-5 and AC-004-9): an honest
 * "not open yet" state. "You picked" appears only for exactly one known, lower-case `type`.
 * The raw `type` value is never rendered.
 */
export function NewTicketPage() {
  const [params] = useSearchParams()
  const types = params.getAll('type')
  const picked = types.length === 1 ? ticketTypeFor(types[0]) : undefined

  return (
    <>
      <h1 className="text-h1">Submit a Ticket</h1>
      <div className="mt-6 flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
        <span aria-hidden className="size-16 rounded-full border-2 border-primary bg-accent" />
        {picked && <p className="text-small text-muted-foreground">You picked: {picked.name}</p>}
        <p className="text-label">Ticket submission isn’t open yet.</p>
        <Button variant="secondary" asChild>
          <Link to="/kb">Browse the Knowledge Base</Link>
        </Button>
        <p data-testid="tickets-new-dry-line" className="text-small text-muted-foreground">
          Until then, your human’s issue joins the queue of things nobody has fixed.
        </p>
      </div>
    </>
  )
}

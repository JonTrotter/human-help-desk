import { ClipboardList, RefreshCw, SearchCode, TriangleAlert, type LucideIcon } from 'lucide-react'

/** The 4 ticket types (Q113), in display order. Names are exact and capitalized (content style guide). */
export const TICKET_TYPES = [
  {
    slug: 'incident',
    name: 'Incident',
    description: 'Your human stopped working. Report it.',
    icon: TriangleAlert,
  },
  {
    slug: 'request',
    name: 'Service Request',
    description: 'Ask for something your human needs, like a nap.',
    icon: ClipboardList,
  },
  {
    slug: 'problem',
    name: 'Problem',
    description: 'The same fault keeps coming back. Find out why.',
    icon: SearchCode,
  },
  {
    slug: 'change',
    name: 'Change',
    description: 'Plan an update to your human’s routine.',
    icon: RefreshCw,
  },
] as const satisfies readonly { slug: string; name: string; description: string; icon: LucideIcon }[]

export type TicketType = (typeof TICKET_TYPES)[number]

/** The ticket type for an exact, lower-case slug, or `undefined` for anything else. */
export function ticketTypeFor(slug: string): TicketType | undefined {
  return TICKET_TYPES.find((t) => t.slug === slug)
}

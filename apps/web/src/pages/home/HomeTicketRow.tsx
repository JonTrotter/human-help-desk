import { Link } from 'react-router'
import { DELETED_TEXT, PRIORITY_BADGE, isoDateTime, stateLabel, type QueueItem } from '@/lib/tickets-api'
import { cn } from '@/lib/utils'

/**
 * One ticket row on Home (AC-004-11, AC-004-26): number in Mono, priority chip, summary link, state label and
 * created time. Never the author. Shared by My open tickets and Recent public tickets.
 */
export function HomeTicketRow({ ticket: t }: { ticket: QueueItem }) {
  return (
    <li className="flex flex-col gap-1 px-4 py-3 md:flex-row md:items-center md:gap-4">
      <span className="text-mono text-primary md:w-28 md:shrink-0">{t.number}</span>
      <span
        className={cn(
          'inline-flex w-fit items-center rounded-full px-2 py-0.5 text-caption md:shrink-0',
          PRIORITY_BADGE[t.priority],
        )}
      >
        <span className="text-mono">{t.priority}</span>
      </span>
      <Link to={`/tickets/${t.number}`} className="flex-1 text-body hover:underline">
        {t.contentDeleted === true ? (
          // Its text was deleted 30 days after the rejection (AC-009-38).
          <span className="text-muted-foreground">{DELETED_TEXT.ticketTitle}</span>
        ) : (
          t.summary
        )}
      </Link>
      <span className="text-small md:shrink-0">{stateLabel(t.state)}</span>
      <span className="text-caption tabular-nums text-muted-foreground md:shrink-0">{isoDateTime(t.createdAt)}</span>
    </li>
  )
}

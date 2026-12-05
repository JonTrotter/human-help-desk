import { MODERATION_LABEL, stateLabel, type QueueItem } from '@/lib/tickets-api'

/*
 * The ticket badges, shared by the Ticket Queue (AC-006-90, AC-006-95) and Home's My open tickets (AC-004-29), so the
 * two pages can't disagree. Moved here unchanged from TicketQueuePage.tsx by CHG-040.
 */

/** Marks a ticket anyone can read (AC-006-90): a word in a pill, never color alone. */
export function PublicBadge({ item }: { item: QueueItem }) {
  if (item.isPublic !== true) return null
  return <span className="inline-flex rounded-full bg-accent px-2 py-0.5 text-caption text-accent-foreground">Public</span>
}

/** The label for a status that isn't published (AC-006-95), or `null` for published, missing or unknown values. */
// eslint-disable-next-line react-refresh/only-export-components -- the rule's function lives beside its badges.
export function moderationLabel(item: QueueItem): string | null {
  const m = item.moderation
  if (typeof m !== 'string' || m === 'published' || !Object.prototype.hasOwnProperty.call(MODERATION_LABEL, m)) return null
  return MODERATION_LABEL[m as keyof typeof MODERATION_LABEL]
}

/** Marks a ticket that isn't published (AC-006-95): AC-009-18's words in a neutral badge, never color alone. */
export function ModerationBadge({ label }: { label: string }) {
  return <span className="inline-flex rounded-full bg-card px-2 py-0.5 text-caption text-foreground">{label}</span>
}

/** One badge at most after the state label, signed in only: a moderation badge, or else "Public" (AC-006-95). */
export function StateWithBadge({ item, badge }: { item: QueueItem; badge: boolean }) {
  const moderation = badge ? moderationLabel(item) : null
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span>{stateLabel(item.state)}</span>
      {badge && (moderation ? <ModerationBadge label={moderation} /> : <PublicBadge item={item} />)}
    </span>
  )
}

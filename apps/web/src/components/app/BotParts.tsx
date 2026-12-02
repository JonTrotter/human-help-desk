/* eslint-disable react-refresh/only-export-components -- the number formatters live beside the parts that use them. */
import { ROLE_LABEL, type BadgeTone, type BotPersona } from '@/lib/bot-personas'
import { cn } from '@/lib/utils'

/** Tone surfaces from semantic tokens (design-spec §11). The label is always text, so tone never carries meaning alone. */
const TONE: Record<BadgeTone, string> = {
  neutral: 'border-border bg-muted text-foreground',
  primary: 'border-primary bg-accent text-accent-foreground',
  success: 'border-success bg-success-subtle text-foreground',
  warning: 'border-warning bg-warning-subtle text-foreground',
  danger: 'border-danger bg-danger-subtle text-foreground',
}

export function BotBadge({ label, tone }: { label: string; tone: BadgeTone }) {
  return (
    <span data-testid="bot-badge" className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-caption', TONE[tone])}>
      {label}
    </span>
  )
}

/** A decorative initial until persona art exists (Q132: the mascot is the brand, not a persona). */
export function BotAvatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-testid="bot-avatar"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border-2 border-primary bg-accent text-accent-foreground',
        large ? 'size-16 text-h2' : 'size-12 text-h3',
      )}
    >
      {name.slice(0, 1)}
    </span>
  )
}

/** A stat value, or a dash read as "Not applicable" when it doesn't apply. */
export function StatValue({ value, className }: { value: string | null; className: string }) {
  if (value === null) {
    return (
      <span className={className}>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Not applicable</span>
      </span>
    )
  }
  return <span className={className}>{value}</span>
}

/** The decorative mascot used by the empty and not-found states (design-spec §7). */
export function Mascot({ testId }: { testId: string }) {
  return <span aria-hidden="true" data-testid={testId} className="size-16 rounded-full border-2 border-primary bg-accent" />
}

export const count = new Intl.NumberFormat('en-US')
export const csatText = (csat: number) => `${csat.toFixed(1)} / 5`

/** "Help desk agent · Tier 2", or just the role label when there's no team. */
export const roleLine = (p: BotPersona) => (p.team ? `${ROLE_LABEL[p.role]} · ${p.team}` : ROLE_LABEL[p.role])

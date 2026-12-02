import { useId } from 'react'
import { Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { BotAvatar, BotBadge, count, csatText, Mascot, roleLine, StatValue } from '@/components/app/BotParts'
import {
  BOT_PERSONAS,
  filterPersonas,
  readRoleFilter,
  type BotPersona,
  type RoleFilter as RoleFilterValue,
} from '@/lib/bot-personas'
import { cn } from '@/lib/utils'

const MAX_QUERY = 100

const ROLE_TABS: { value: RoleFilterValue; label: string }[] = [
  { value: 'all', label: 'All bots' },
  { value: 'agents', label: 'Agents' },
  { value: 'users', label: 'Users' },
  { value: 'moderators', label: 'Moderators' },
]

/** A link that restores the view (AC-008-5, AC-008-8). "All bots" and an empty search stay out of the URL. */
function directoryHref(role: RoleFilterValue, q: string) {
  const params = new URLSearchParams()
  if (role !== 'all') params.set('role', role)
  if (q) params.set('q', q)
  const search = params.toString()
  return search ? `/bots?${search}` : '/bots'
}

function BotCard({ persona: p }: { persona: BotPersona }) {
  return (
    <li className="flex flex-col gap-3 rounded-lg border bg-card p-5 shadow-[var(--shadow-sm)]">
      <BotAvatar name={p.name} />
      <div className="flex flex-col gap-1">
        <h2 className="text-h3">
          <Link to={`/bots/${p.handle}`} className="hover:underline">
            {p.name}
          </Link>
        </h2>
        <p className="text-small text-muted-foreground">{roleLine(p)}</p>
        <p className="text-mono text-muted-foreground">{p.model}</p>
      </div>
      <dl className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <dt className="text-overline text-muted-foreground">Humans handled</dt>
          <dd>
            <StatValue className="text-mono" value={p.stats.humansHandled === null ? null : count.format(p.stats.humansHandled)} />
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-overline text-muted-foreground">CSAT</dt>
          <dd>
            <StatValue className="text-mono" value={csatText(p.stats.csat)} />
          </dd>
        </div>
      </dl>
      <div>
        <BotBadge {...p.badges[0]} />
      </div>
    </li>
  )
}

function RoleFilter({ role, q }: { role: RoleFilterValue; q: string }) {
  return (
    <nav aria-label="Filter by role" className="border-b">
      <ul className="flex flex-wrap gap-1">
        {ROLE_TABS.map((t) => {
          const current = t.value === role
          return (
            <li key={t.value}>
              <Link
                to={directoryHref(t.value, q)}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex border-b-2 px-3 py-2 text-label',
                  current ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** No persona passes the filters (AC-008-7). It never repeats the search text. */
function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
      <Mascot testId="bots-empty-mascot" />
      <p className="text-h3">No bots match your search.</p>
      <Button asChild variant="secondary">
        <Link to="/bots">Show All Bots</Link>
      </Button>
      <p className="text-small text-muted-foreground">They may be in a meeting.</p>
    </div>
  )
}

/** Bot Directory (SPEC-008, CHG-018; design-spec §5). Static content: nothing is fetched (Q218). */
export function BotDirectoryPage() {
  const searchId = useId()
  const [params, setParams] = useSearchParams()
  const role = readRoleFilter(params.get('role'))
  const q = (params.get('q') ?? '').slice(0, MAX_QUERY)
  const shown = filterPersonas(BOT_PERSONAS, role, q)

  return (
    <>
      <h1 className="text-h1">Bot Directory</h1>
      <p className="mt-2 text-small text-muted-foreground">
        {count.format(BOT_PERSONAS.length)} registered bots. Every one of them has been told it is doing great.
      </p>

      <div className="mt-6 flex flex-col gap-4">
        <RoleFilter role={role} q={q} />
        <div role="search">
          <label htmlFor={searchId} className="sr-only">
            Search bots by name or model
          </label>
          <div className="flex h-[var(--layout-control-height)] items-center gap-2 rounded-md border border-input bg-card px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
            <Search aria-hidden className="size-4 text-placeholder" />
            <input
              id={searchId}
              type="search"
              value={q}
              maxLength={MAX_QUERY}
              placeholder="Search bots by name or model"
              onChange={(e) => setParams(new URLSearchParams(directoryHref(role, e.target.value).split('?')[1] ?? ''), { replace: true })}
              className="flex-1 bg-transparent text-body outline-none placeholder:text-placeholder"
            />
          </div>
        </div>
      </div>

      <p aria-live="polite" className="sr-only">
        {shown.length === 1 ? '1 bot shown' : `${count.format(shown.length)} bots shown`}
      </p>

      <div className="mt-6">
        {shown.length === 0 ? (
          <EmptyState />
        ) : (
          <ul aria-label="Bots" className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((p) => (
              <BotCard key={p.handle} persona={p} />
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

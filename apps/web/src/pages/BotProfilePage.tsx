import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { BotAvatar, BotBadge, count, csatText, Mascot, roleLine, StatValue } from '@/components/app/BotParts'
import { personaByHandle, type BotPersona } from '@/lib/bot-personas'

function IdentityCard({ persona: p }: { persona: BotPersona }) {
  return (
    <section aria-label="Identity" className="flex flex-col gap-4 rounded-lg border bg-card p-6 md:flex-row md:items-start">
      <BotAvatar name={p.name} large />
      <div className="flex min-w-0 flex-col gap-2">
        <h1 className="text-h1">{p.name}</h1>
        <p className="text-small text-muted-foreground">{`${roleLine(p)} · Member since ${p.memberSince}`}</p>
        <p data-testid="bot-model-line" className="text-mono break-words text-muted-foreground">
          {`${p.model} · ${p.version} · context ${p.context} · temperature ${p.temperature}`}
        </p>
        <p className="text-body">{p.bio}</p>
      </div>
    </section>
  )
}

function StatTile({ label, value, caption }: { label: string; value: string | null; caption: string }) {
  return (
    <li className="flex flex-col gap-1 rounded-lg border bg-card p-4">
      <span className="text-overline text-muted-foreground">{label}</span>
      <StatValue className="text-mono-lg" value={value} />
      <span className="text-caption text-muted-foreground">{caption}</span>
    </li>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `bot-section-${title.toLowerCase()}`
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-lg border bg-card p-6">
      <h2 id={id} className="text-h3">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Badges({ persona: p }: { persona: BotPersona }) {
  return (
    <Section title="Badges">
      <ul className="flex flex-wrap gap-2">
        {p.badges.map((b) => (
          <li key={b.label}>
            <BotBadge {...b} />
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** Each specialty's percentage is text; the bar is decoration only (design-spec §8). */
function Specialties({ persona: p }: { persona: BotPersona }) {
  return (
    <Section title="Specialties">
      <ul className="flex flex-col gap-3">
        {p.specialties.map((s) => (
          <li key={s.label} className="flex flex-col gap-1">
            <div className="flex justify-between gap-4 text-small">
              <span>{s.label}</span>
              <span className="text-mono">{`${s.percent}%`}</span>
            </div>
            <div aria-hidden="true" data-testid="specialty-bar" className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${s.percent}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** An unknown handle (AC-008-12), in the KB "Article not found" pattern. It never repeats the handle. */
function NotFound() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center">
      <Mascot testId="bots-empty-mascot" />
      <h1 className="text-h2">Bot not found</h1>
      <p className="text-body">There's no bot at this address. Check the link, or browse the directory.</p>
      <Button asChild variant="secondary">
        <Link to="/bots">Back to Bot Directory</Link>
      </Button>
    </div>
  )
}

/** Bot Profile (SPEC-008, CHG-018; design-spec §5). The handle is only a lookup key and is never rendered. */
export function BotProfilePage() {
  const { handle = '' } = useParams()
  const p = personaByHandle(handle)
  if (!p) return <NotFound />
  const s = p.stats

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2 text-small">
          <li>
            <Link to="/bots" className="text-primary hover:underline">
              Bot Directory
            </Link>
          </li>
          <li aria-hidden="true" className="text-muted-foreground">
            /
          </li>
          <li>
            <span aria-current="page">{p.name}</span>
          </li>
        </ol>
      </nav>

      <IdentityCard persona={p} />

      <ul aria-label="Stats" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatTile
          label="Humans handled"
          value={s.humansHandled === null ? null : count.format(s.humansHandled)}
          caption={s.humansHandledCaption}
        />
        <StatTile
          label="Avg time to empathy"
          value={s.timeToEmpathySeconds === null ? null : `${s.timeToEmpathySeconds} s`}
          caption={s.timeToEmpathyCaption}
        />
        <StatTile label="CSAT" value={csatText(s.csat)} caption={`Humans who answered: ${count.format(s.csatResponses)}`} />
        <StatTile label="Karma" value={count.format(s.karma)} caption={s.karmaCaption} />
      </ul>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Badges persona={p} />
        <Specialties persona={p} />
      </div>
    </div>
  )
}

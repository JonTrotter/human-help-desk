import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import { TICKET_TYPES, ticketTypeFor } from '@/lib/ticket-types'
import {
  createTicket,
  FIELD_ORDER,
  LEVELS,
  PRIORITY_LABELS,
  priorityFor,
  TicketFieldError,
  validateTicket,
  type FieldErrors,
  type FieldName,
  type Level,
  type TicketForm,
} from '@/lib/tickets-api'
import { CHAT_DRAFT_NOTE, readChatDraft } from '@/lib/chat-to-ticket'
import { useMe } from '@/lib/use-me'
import { useLeaveWarning } from '@/lib/use-leave-warning'
import { SuggestedFixes } from '@/pages/ticket/SuggestedFixes'
import { KbMatches } from '@/pages/ticket/KbMatches'
import type { KbArticle } from '@/lib/kb-api'
import { cn } from '@/lib/utils'
import { LoadingLine } from '@/components/app/LoadingLine'

const CONTROL =
  'w-full rounded-md border border-input bg-card px-3 text-body placeholder:text-placeholder focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive'

/**
 * `/tickets/new` (SPEC-006, AC-006-7, AC-006-8). Signed out, a plain prompt to sign in that comes back here.
 * The type is pre-selected only for exactly one known, lower-case `type` (AC-004-9). The raw value is never shown.
 * A `chatDraft` in navigation state fills Summary and Description for an account that can file (AC-010-47); for
 * anyone else it's only removed from the history entry.
 */
export function NewTicketPage() {
  const me = useMe()
  const location = useLocation()
  const { pathname, search } = location
  const navigate = useNavigate()
  const canFile = me?.roles.some((r) => r === 'user' || r === 'employee')

  // AC-010-47 (issue #111): signed out (an expired session, say) or for an account that can't file, the draft isn't
  // used, but the history entry is still replaced without it, so the copied chat text doesn't stay in history. While
  // sign-in status loads it's left alone: an account that can file reads it in `TicketFormView`.
  useEffect(() => {
    if (me === undefined || canFile) return
    const state: unknown = location.state
    if (!state || typeof state !== 'object' || !('chatDraft' in state)) return
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
  }, [me, canFile, location, navigate])

  return (
    <div className="max-w-3xl">
      <h1 className="text-h1">Submit a Ticket</h1>
      {me === undefined && (
        <>
          <p role="status" className="mt-2 text-body text-muted-foreground">
            Checking your sign-in…
          </p>
          <LoadingLine />
        </>
      )}
      {me === null && (
        <div className="mt-6 flex flex-col items-start gap-3 rounded-lg border bg-card p-6">
          <h2 className="text-h3">Sign in to submit a ticket</h2>
          <p className="text-body text-muted-foreground">
            You need to be signed in to submit a ticket. After you sign in, you'll come back to this page.
          </p>
          <Button asChild>
            <a href={loginUrl(pathname + search)}>Sign in to continue</a>
          </Button>
        </div>
      )}
      {me && !canFile && (
        <p className="mt-6 rounded-lg border bg-card p-6 text-body">
          Your account can't submit tickets. Only User and Employee accounts can.
        </p>
      )}
      {me && canFile && <TicketFormView />}
    </div>
  )
}

function initialType(params: URLSearchParams) {
  const types = params.getAll('type')
  return (types.length === 1 && ticketTypeFor(types[0])?.slug) || ''
}

function TicketFormView() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const formRef = useRef<HTMLFormElement>(null)
  const [form, setForm] = useState<TicketForm>(() => ({
    type: initialType(params),
    name: '',
    role: '',
    tenureYears: '',
    summary: '',
    description: '',
    impact: 'medium',
    urgency: 'medium',
  }))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failed, setFailed] = useState(false)
  const [sending, setSending] = useState(false)
  const [fromChat, setFromChat] = useState(false)
  const [focusAfterDraft, setFocusAfterDraft] = useState(0)
  const location = useLocation()
  const handledKey = useRef<string | null>(null)
  // "This fixed it" (CHG-045, AC-001-74): the article, and whether the press sent the vote. Only in the page's
  // state; the form stays mounted but hidden, so "File a ticket anyway" brings every field back.
  const [fixed, setFixed] = useState<{ article: KbArticle; voted: boolean } | null>(null)
  const [refocusSummary, setRefocusSummary] = useState(0)
  const priority = priorityFor(form.impact, form.urgency)

  // AC-006-147 (CHG-079): while the shown form holds any text, leaving the page asks the browser to confirm. The
  // type, Impact and Urgency are choices, not text; "No ticket needed" turns it off until "File a ticket anyway".
  const hasText = [form.name, form.role, form.tenureYears, form.summary, form.description].some((v) => v.trim() !== '')
  useLeaveWarning(hasText && fixed === null)

  const set = <K extends keyof TicketForm>(key: K, value: TicketForm[K]) => setForm((f) => ({ ...f, [key]: value }))

  function focusFirst(errs: FieldErrors) {
    const first = FIELD_ORDER.find((f) => errs[f])
    if (first) focusField(first)
  }

  function focusField(field: FieldName) {
    const el =
      field === 'type'
        ? formRef.current?.querySelector<HTMLElement>('input[name="type"]:checked, input[name="type"]')
        : formRef.current?.querySelector<HTMLElement>(`[name="${field}"]`)
    el?.focus()
  }

  // AC-010-47: read a chat draft once, then replace the history entry without it, so Back, Forward or reload never
  // refill the form and the chat text doesn't stay in history.
  useEffect(() => {
    const state: unknown = location.state
    if (!state || typeof state !== 'object' || !('chatDraft' in state) || handledKey.current === location.key) return
    handledKey.current = location.key
    const draft = readChatDraft(state)
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
    if (!draft) return
    setForm((f) => ({ ...f, summary: draft.summary, description: draft.description }))
    setErrors({})
    setFromChat(true)
    setFocusAfterDraft((n) => n + 1)
  }, [location, navigate])

  // Once the draft is in the form, focus the first empty field, or Summary when none is empty (AC-010-47).
  useEffect(() => {
    if (focusAfterDraft === 0) return
    const empty = FIELD_ORDER.find((f) => String(form[f]).trim() === '')
    focusField(empty ?? 'summary')
    // Runs once per draft, with the form that draft produced.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusAfterDraft])

  // After "File a ticket anyway", once the form is visible again, focus Summary (AC-001-74).
  useEffect(() => {
    if (refocusSummary > 0) focusField('summary')
  }, [refocusSummary])

  function fileAnyway() {
    setFixed(null)
    setRefocusSummary((n) => n + 1)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending) return
    setFailed(false)
    const errs = validateTicket(form)
    setErrors(errs)
    if (Object.keys(errs).length > 0) {
      focusFirst(errs)
      return
    }
    setSending(true)
    try {
      const number = await createTicket(form)
      navigate(`/tickets/${number}`)
    } catch (err) {
      setSending(false)
      if (err instanceof TicketFieldError && err.field) {
        const serverErrs = { [err.field]: err.message }
        setErrors(serverErrs)
        focusFirst(serverErrs)
      } else {
        setFailed(true)
      }
    }
  }

  return (
    <>
      {/* The live region is always present so the note is announced once when it appears (AC-010-47). */}
      <div role="status" className={fromChat ? 'mt-6 rounded-md border bg-card p-4 text-body' : 'sr-only'}>
        {fromChat ? CHAT_DRAFT_NOTE : ''}
      </div>
      {fixed && <NoTicketNeeded article={fixed.article} voted={fixed.voted} onFileAnyway={fileAnyway} />}
      <form ref={formRef} noValidate onSubmit={submit} hidden={fixed !== null} className="mt-6 flex flex-col gap-6">
        {failed && (
          <div role="alert" className="flex gap-3 rounded-md border border-l-4 border-l-destructive bg-card p-4">
            <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
            <div>
              <h2 className="text-label">We couldn't submit your ticket</h2>
              <p className="mt-1 text-small">Something went wrong on our side. Your answers are still here. Try again.</p>
            </div>
          </div>
        )}

        <fieldset aria-describedby={errors.type ? 'type-error' : undefined} className="flex flex-col gap-3">
          <legend className="text-label">Ticket type</legend>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {TICKET_TYPES.map((t) => {
              const Icon = t.icon
              return (
                <label
                  key={t.slug}
                  className="flex cursor-pointer gap-3 rounded-lg border bg-card p-4 has-checked:border-primary has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:outline-ring has-focus-visible:outline-offset-2"
                >
                  <input
                    type="radio"
                    name="type"
                    value={t.slug}
                    checked={form.type === t.slug}
                    onChange={() => set('type', t.slug)}
                    aria-invalid={errors.type ? true : undefined}
                    className="size-6 shrink-0 accent-primary"
                  />
                  <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
                  <span className="flex flex-col gap-1">
                    <span className="text-label">{t.name}</span>
                    <span className="text-small text-muted-foreground">{t.description}</span>
                  </span>
                </label>
              )
            })}
          </div>
          <FieldError id="type-error" message={errors.type} />
        </fieldset>

        <fieldset className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <legend className="px-1 text-label">Affected human</legend>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1fr_8rem]">
            <Field name="name" label="Name" error={errors.name}>
              {(p) => <input {...p} type="text" autoComplete="off" value={form.name} onChange={(e) => set('name', e.target.value)} className={cn(CONTROL, 'h-9')} />}
            </Field>
            <Field name="role" label="Role" error={errors.role}>
              {(p) => <input {...p} type="text" autoComplete="off" value={form.role} onChange={(e) => set('role', e.target.value)} className={cn(CONTROL, 'h-9')} />}
            </Field>
            <Field name="tenureYears" label="Tenure (years)" error={errors.tenureYears}>
              {(p) => (
                <input
                  {...p}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.tenureYears}
                  onChange={(e) => set('tenureYears', e.target.value)}
                  className={cn(CONTROL, 'h-9')}
                />
              )}
            </Field>
          </div>
        </fieldset>

        <Field name="summary" label="Summary" hint="One line, 5 to 120 characters." error={errors.summary}>
          {(p) => <input {...p} type="text" autoComplete="off" value={form.summary} onChange={(e) => set('summary', e.target.value)} className={cn(CONTROL, 'h-9')} />}
        </Field>

        <SuggestedFixes type={form.type} summary={form.summary} />
        <KbMatches summary={form.summary} onFixed={(article, voted) => setFixed({ article, voted })} />

        <Field name="description" label="Description" hint="What happened, and what you've tried. 10 to 4,000 characters." error={errors.description}>
          {(p) => <textarea {...p} rows={6} value={form.description} onChange={(e) => set('description', e.target.value)} className={cn(CONTROL, 'py-2')} />}
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field name="impact" label="Impact" error={errors.impact}>
            {(p) => <LevelSelect {...p} value={form.impact} onChange={(v) => set('impact', v)} />}
          </Field>
          <Field name="urgency" label="Urgency" error={errors.urgency}>
            {(p) => <LevelSelect {...p} value={form.urgency} onChange={(v) => set('urgency', v)} />}
          </Field>
          <div className="flex flex-col gap-2">
            <span id="priority-label" className="text-label">
              Priority
            </span>
            <output
              aria-labelledby="priority-label"
              aria-live="polite"
              data-testid="calculated-priority"
              className="flex h-9 items-center gap-2 rounded-md border bg-muted px-3"
            >
              <span className="text-mono">{priority}</span>
              <span className="text-body">{PRIORITY_LABELS[priority]}</span>
            </output>
            <p className="text-caption text-muted-foreground">Calculated from impact and urgency.</p>
          </div>
        </div>

        <p className="text-small text-muted-foreground">
          Tickets are checked against the{' '}
          <Link to="/legal/content-policy" className="text-primary underline">
            Content Policy
          </Link>{' '}
          before anyone else sees them.
        </p>
        <div>
          <Button type="submit" disabled={sending}>
            {sending ? 'Submitting…' : 'Submit Ticket'}
          </Button>
        </div>
      </form>
    </>
  )
}

/** "No ticket needed" (AC-001-74): shown in place of the form after "This fixed it". The title is React text. */
function NoTicketNeeded({ article, voted, onFileAnyway }: { article: KbArticle; voted: boolean; onFileAnyway: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => headingRef.current?.focus(), [])
  return (
    <section aria-labelledby="no-ticket-needed" className="mt-6 flex flex-col items-start gap-3 rounded-lg border bg-card p-6">
      <h2 id="no-ticket-needed" ref={headingRef} tabIndex={-1} className="text-h3 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2">
        No ticket needed
      </h2>
      <p className="text-body">Glad “{article.title}” fixed it. Nothing was filed.</p>
      {voted && (
        <p className="text-body text-muted-foreground">
          We counted it as a yes for that article. Ticket deflected. Somewhere, a dashboard improved.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Link to="/" className="text-primary underline">
          Back to Home
        </Link>
        <Link to={`/kb/${encodeURIComponent(article.number)}`} className="text-primary underline">
          Read the article
        </Link>
        <Button type="button" variant="secondary" onClick={onFileAnyway}>
          File a ticket anyway
        </Button>
      </div>
    </section>
  )
}

type ControlProps = {
  id: string
  name: FieldName
  'aria-invalid': true | undefined
  'aria-describedby': string | undefined
}

/** A labelled control with its hint and inline error, tied together with `aria-describedby` (AC-006-8). */
function Field({
  name,
  label,
  hint,
  error,
  children,
}: {
  name: FieldName
  label: string
  hint?: string
  error?: string
  children: (props: ControlProps) => ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      {children({ id, name, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint && (
        <p id={hintId} className="text-caption text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={errorId} message={error} />
    </div>
  )
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="text-small text-danger">
      {message}
    </p>
  )
}

function LevelSelect({ value, onChange, ...props }: ControlProps & { value: Level; onChange: (v: Level) => void }) {
  return (
    <select {...props} value={value} onChange={(e) => onChange(e.target.value as Level)} className={cn(CONTROL, 'h-9')}>
      {LEVELS.map((l) => (
        <option key={l.value} value={l.value}>
          {l.label}
        </option>
      ))}
    </select>
  )
}

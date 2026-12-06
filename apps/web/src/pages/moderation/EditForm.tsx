import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import {
  AlreadyReviewedError,
  EDIT_MESSAGES,
  EDIT_REASONS,
  EditRefusedError,
  editItem,
  isRedaction,
  NOTE_MAX,
  trimLikeApi,
  type EditReason,
  type HeldItem,
  type ReplyContent,
  type TicketContent,
} from '@/lib/moderation-api'
import { SignedOutError } from '@/lib/tickets-api'

const CONTROL =
  'min-h-11 w-full rounded-md border border-input bg-card px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive'

type Field = 'summary' | 'description' | 'body' | 'reason' | 'note'
const count = (s: string) => [...trimLikeApi(s)].length

/** The edit form (AC-009-81): redaction only, checked here first and decided by the API. */
export function EditForm({
  item,
  note,
  setNote,
  onDone,
  onCancel,
}: {
  item: HeldItem
  note: string
  setNote: (note: string) => void
  onDone: (outcome: { kind: 'done'; decision: 'edit' } | { kind: 'already' }) => void
  onCancel: () => void
}) {
  const ids = { summary: useId(), description: useId(), body: useId(), note: useId(), reason: useId(), help: useId(), err: useId() }
  const { pathname, search } = useLocation()
  const ticket = item.kind === 'ticket' ? (item.content as TicketContent) : null
  const [summary, setSummary] = useState(ticket?.summary ?? '')
  const [description, setDescription] = useState(ticket?.description ?? '')
  const [body, setBody] = useState(ticket ? '' : (item.content as ReplyContent).body)
  const [reason, setReason] = useState<EditReason>()
  const [error, setError] = useState<{ field: Field; message: string }>()
  const [alert, setAlert] = useState<'signed-out' | 'error' | string>()
  const [busy, setBusy] = useState(false)
  const refs = {
    summary: useRef<HTMLInputElement>(null),
    description: useRef<HTMLTextAreaElement>(null),
    body: useRef<HTMLTextAreaElement>(null),
    reason: useRef<HTMLInputElement>(null),
    note: useRef<HTMLTextAreaElement>(null),
  }
  const first = ticket ? refs.summary : refs.body
  useEffect(() => first.current?.focus(), [first])

  function fail(field: Field, message: string) {
    setError({ field, message })
    refs[field].current?.focus()
  }

  function check(): boolean {
    const texts: [Field, string, string][] = ticket
      ? [
          ['summary', ticket.summary, summary],
          ['description', ticket.description, description],
        ]
      : [['body', (item.content as ReplyContent).body, body]]
    if (texts.every(([, o, e]) => trimLikeApi(o) === trimLikeApi(e))) {
      fail(texts[0][0], EDIT_MESSAGES.unchanged)
      return false
    }
    for (const [field, o, e] of texts) {
      if (!isRedaction(o, e)) {
        fail(field, EDIT_MESSAGES.notRedaction)
        return false
      }
    }
    if (ticket && (count(summary) < 5 || count(summary) > 120)) return (fail('summary', 'Enter a summary of 5 to 120 characters.'), false)
    if (ticket && (count(description) < 10 || count(description) > 4000))
      return (fail('description', 'Enter a description of 10 to 4,000 characters.'), false)
    if (!ticket && count(body) === 0) return (fail('body', 'Required. Replies cannot be left blank.'), false)
    if (!ticket && count(body) > 2000) return (fail('body', 'Keep replies to 2,000 characters or fewer.'), false)
    if (!reason) return (fail('reason', EDIT_MESSAGES.noReason), false)
    if (count(note) > NOTE_MAX) return (fail('note', 'Keep notes to 280 characters or fewer.'), false)
    return true
  }

  async function publish() {
    setAlert(undefined)
    setError(undefined)
    if (!check() || !reason) return
    const extra = note.trim() ? { note } : {}
    setBusy(true)
    try {
      await editItem(item, ticket ? { summary, description, reason, ...extra } : { body, reason, ...extra })
      onDone({ kind: 'done', decision: 'edit' })
    } catch (e) {
      if (e instanceof AlreadyReviewedError) onDone({ kind: 'already' })
      else if (e instanceof EditRefusedError && e.field && e.field in refs) fail(e.field as Field, e.message)
      else if (e instanceof EditRefusedError) setAlert(e.message)
      else setAlert(e instanceof SignedOutError ? 'signed-out' : 'error')
    } finally {
      setBusy(false)
    }
  }

  const describedBy = (f: Field, help?: string) =>
    [help, error?.field === f ? ids.err : undefined].filter(Boolean).join(' ') || undefined
  const errorLine = (f: Field) =>
    error?.field === f && (
      <p id={ids.err} className="flex items-center gap-1 text-small text-destructive">
        <CircleAlert aria-hidden className="size-4" />
        {error.message}
      </p>
    )
  const textField = (f: 'summary' | 'description' | 'body', label: string, value: string, set: (v: string) => void) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={ids[f]} className="text-label">
        {label}
      </label>
      {f === 'summary' ? (
        <input
          id={ids[f]}
          ref={refs.summary}
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-invalid={error?.field === f ? true : undefined}
          aria-describedby={describedBy(f)}
          className={CONTROL}
        />
      ) : (
        <textarea
          id={ids[f]}
          ref={f === 'body' ? refs.body : refs.description}
          rows={4}
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-invalid={error?.field === f ? true : undefined}
          aria-describedby={describedBy(f)}
          className={CONTROL}
        />
      )}
      <p className="text-small text-muted-foreground">{count(value)} characters</p>
      {errorLine(f)}
    </div>
  )

  return (
    <div className="mt-4 flex flex-col gap-3">
      <p className="text-small">
        You can only remove text. Replace each part you remove with [removed]. Readers see that a moderator edited it.
      </p>
      {ticket ? (
        <>
          {textField('summary', 'Summary', summary, setSummary)}
          {textField('description', 'Description', description, setDescription)}
        </>
      ) : (
        textField('body', item.internal ? 'Internal note' : 'Reply', body, setBody)
      )}
      <fieldset
        className="flex flex-col gap-2"
        aria-invalid={error?.field === 'reason' ? true : undefined}
        aria-describedby={describedBy('reason')}
      >
        <legend className="text-label">Why are you editing it?</legend>
        {EDIT_REASONS.map((r, i) => (
          <label key={r.code} className="flex min-h-11 items-center gap-2 text-body">
            <input
              type="radio"
              name={ids.reason}
              value={r.code}
              ref={i === 0 ? refs.reason : undefined}
              checked={reason === r.code}
              onChange={() => setReason(r.code)}
            />
            {r.label}
          </label>
        ))}
        {errorLine('reason')}
      </fieldset>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.note} className="text-label">
          Note (optional)
        </label>
        <p id={ids.help} className="text-small text-muted-foreground">
          Only moderators see notes.
        </p>
        <textarea
          id={ids.note}
          ref={refs.note}
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-invalid={error?.field === 'note' ? true : undefined}
          aria-describedby={describedBy('note', ids.help)}
          className={CONTROL}
        />
        {errorLine('note')}
      </div>
      {alert && (
        <div role="alert" className="rounded-md border border-destructive p-3 text-small">
          {alert === 'signed-out' ? (
            <>
              You're signed out. Sign in to continue.{' '}
              <a className="text-primary underline" href={loginUrl(`${pathname}${search}`)}>
                Sign in
              </a>
            </>
          ) : alert === 'error' ? (
            EDIT_MESSAGES.failed
          ) : (
            alert
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={publish}>
          {busy ? 'Publishing…' : 'Publish Edit'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

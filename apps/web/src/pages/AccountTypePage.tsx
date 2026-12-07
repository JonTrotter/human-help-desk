import { useId, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ME_CHANGED_EVENT, safeReturnTo, setAccountType, type AccountType, type Me } from '@/lib/auth-api'
import { useMe } from '@/lib/use-me'
import { LoadingLine } from '@/components/app/LoadingLine'

const LOCKED_MESSAGE = "An administrator made you an Agent, so you can't change your account type here."
/** AC-003-61: an Admin turned Agent off for the account (AC-003-56). */
const REVOKED_MESSAGE = "An administrator turned off Agent for your account, so you're a User."
const FALLBACK_ERROR = "We couldn't save your account type. Try again."

const OPTIONS: { value: AccountType; label: string; description: string }[] = [
  { value: 'user', label: 'User', description: 'File tickets about your human, follow them, and reply on your own tickets.' },
  {
    value: 'employee',
    label: 'Agent',
    description:
      'Everything a User can do, and also reply to any ticket as help desk staff, read every published ticket, and suggest Knowledge Base changes. Agents stay in character. A moderator still checks what you write.',
  },
]

/**
 * `/account-type` (AC-003-35 to AC-003-37): choose User or Agent at first sign-in, or change it later. Auth copy is
 * plain language, no jokes (style guide §3). `returnTo` is read with `safeReturnTo`, so it's always a same-site path.
 */
export function AccountTypePage() {
  const me = useMe()
  const [params] = useSearchParams()
  const returnTo = safeReturnTo(params.get('returnTo'))

  if (me === undefined) {
    return (
      <>
        <p role="status" className="text-body text-muted-foreground">
          Checking your sign-in…
        </p>
        <LoadingLine />
      </>
    )
  }
  if (me === null) return <Navigate to="/sign-in?returnTo=%2Faccount-type" replace />
  return <AccountTypeForm me={me} returnTo={returnTo} />
}

function AccountTypeForm({ me, returnTo }: { me: Me; returnTo: string }) {
  const navigate = useNavigate()
  const id = useId()
  // Whether this visit is a first choice is decided once, on load.
  const [firstChoice] = useState(me.accountType === null && !me.accountTypeLocked)
  const [selected, setSelected] = useState<AccountType | null>(me.accountType)
  const [locked, setLocked] = useState(me.accountTypeLocked)
  // The turned-off state (AC-003-61): the page's message, or the API's from a `409` on save.
  const [revoked, setRevoked] = useState<string | null>(!me.accountTypeLocked && me.agentRevoked ? REVOKED_MESSAGE : null)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const firstRadio = useRef<HTMLInputElement>(null)
  const errorId = `${id}-error`

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSaved(null)
    setError(null)
    if (!selected) {
      setMissing(true)
      firstRadio.current?.focus()
      return
    }
    setMissing(false)
    setSaving(true)
    const result = await setAccountType(selected)
    setSaving(false)
    if (result.ok) {
      if (firstChoice) {
        window.dispatchEvent(new Event(ME_CHANGED_EVENT))
        navigate(returnTo)
        return
      }
      window.dispatchEvent(new Event(ME_CHANGED_EVENT))
      setSaved(`Account type changed to ${selected === 'employee' ? 'Agent' : 'User'}.`)
      return
    }
    if (result.status === 409) {
      if (result.message && result.message !== LOCKED_MESSAGE) setRevoked(result.message)
      else setLocked(true)
      return
    }
    setError(result.message ?? FALLBACK_ERROR)
  }

  return (
    <div className="max-w-xl">
      <h1 className="text-h1">
        {revoked ? 'Your account type' : firstChoice ? 'Choose your account type' : 'Change your account type'}
      </h1>
      {firstChoice && !revoked && (
        <p className="mt-2 text-body text-muted-foreground">You can change this later from the account menu in the top bar.</p>
      )}
      {locked || revoked ? (
        <p className="mt-6 rounded-lg border bg-card p-6 text-body">{revoked ?? LOCKED_MESSAGE}</p>
      ) : (
        <form noValidate onSubmit={onSubmit} className="mt-6 flex flex-col gap-6">
          <fieldset
            aria-describedby={missing ? errorId : undefined}
            aria-invalid={missing ? true : undefined}
            className="flex flex-col gap-3"
          >
            <legend className="text-label">Account type</legend>
            {missing && (
              <p id={errorId} className="mt-2 flex items-center gap-2 text-small text-destructive">
                <CircleAlert aria-hidden className="size-4 shrink-0" />
                Choose an account type.
              </p>
            )}
            <div className="mt-3 flex flex-col gap-3">
              {OPTIONS.map((o, i) => {
                const descId = `${id}-${o.value}-desc`
                return (
                  <label
                    key={o.value}
                    className="flex cursor-pointer gap-3 rounded-lg border bg-card p-4 has-checked:border-primary has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:outline-ring has-focus-visible:outline-offset-2"
                  >
                    <input
                      ref={i === 0 ? firstRadio : undefined}
                      type="radio"
                      name="accountType"
                      value={o.value}
                      checked={selected === o.value}
                      onChange={() => {
                        setSelected(o.value)
                        setMissing(false)
                      }}
                      aria-describedby={descId}
                      className="size-6 shrink-0 accent-primary"
                    />
                    <span className="flex flex-col gap-1">
                      <span className="text-label">{o.label}</span>
                      <span id={descId} className="text-small text-muted-foreground">
                        {o.description}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
          {error && (
            <div role="alert" className="flex gap-3 rounded-md border border-l-4 border-l-destructive bg-card p-4">
              <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
              <p className="text-small">{error}</p>
            </div>
          )}
          <p role="status" className="text-body empty:hidden">
            {saved}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : firstChoice ? 'Continue' : 'Save account type'}
            </Button>
            {firstChoice && !revoked && (
              <Link to={returnTo} className="text-body text-primary underline">
                Decide later
              </Link>
            )}
          </div>
        </form>
      )}
    </div>
  )
}

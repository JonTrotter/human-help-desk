import { useId, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { deleteAccount, exportData, roleLabel, safeEndSessionUrl, type Me } from '@/lib/auth-api'
import { useMe } from '@/lib/use-me'
import { LoadingLine } from '@/components/app/LoadingLine'

/** Auth copy is plain language, no jokes (style guide §3). */
const STAFF_MESSAGE = 'Moderator and Admin accounts are removed by an administrator.'
const EXPORT_FALLBACK = "We couldn't prepare your data. Try again."
const DELETE_FALLBACK = "We couldn't delete your account. Try again."
const CONFIRM_ERROR = 'Type delete my account to confirm.'
const PHRASE = 'delete my account'
const REAUTH_URL = '/api/auth/login?reauth=1&returnTo=%2Faccount%2Fdelete'

const isStaff = (me: Me) => me.roles.includes('moderator') || me.roles.includes('admin')

function Alert({ children }: { children: string }) {
  return (
    <div role="alert" className="mt-4 flex gap-3 rounded-md border border-l-4 border-l-destructive bg-card p-4">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <p className="text-small">{children}</p>
    </div>
  )
}

/** Waits for `GET /api/me` and sends a signed-out visitor to sign in (AC-003-50, AC-003-51). */
export function SignedIn({ returnTo, children }: { returnTo: string; children: (me: Me) => React.ReactNode }) {
  const me = useMe()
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
  if (me === null) return <Navigate to={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`} replace />
  return <>{children(me)}</>
}

/** `/account` (AC-003-50). */
export function AccountPage() {
  return <SignedIn returnTo="/account">{(me) => <Account me={me} />}</SignedIn>
}

function Account({ me }: { me: Me }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function download() {
    setBusy(true)
    setDone(false)
    setError(null)
    const result = await exportData()
    setBusy(false)
    if (!result.ok) {
      setError(result.message ?? EXPORT_FALLBACK)
      return
    }
    const url = URL.createObjectURL(result.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = result.filename
    a.click()
    URL.revokeObjectURL(url)
    setDone(true)
  }

  return (
    <div className="max-w-xl">
      <h1 className="text-h1">Your account</h1>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body">
        <dt className="text-label">Name</dt>
        <dd>{me.name}</dd>
        <dt className="text-label">Email</dt>
        <dd>{me.email}</dd>
        <dt className="text-label">Account type</dt>
        <dd>
          <Link to="/account-type" className="text-primary underline">
            {roleLabel(me.roles)}
          </Link>
        </dd>
      </dl>
      <section aria-labelledby="download-heading" className="mt-8">
        <h2 id="download-heading" className="text-h2">
          Download your data
        </h2>
        <p className="mt-2 text-body">Get a copy of everything Human Help Desk stores about you, as a JSON file.</p>
        <Button className="mt-4" onClick={download} disabled={busy}>
          {busy ? 'Preparing…' : 'Download your data'}
        </Button>
        <div role="status" className="mt-2 text-small">
          {done ? 'Your data is downloading.' : ''}
        </div>
        {error && <Alert>{error}</Alert>}
      </section>
      <section aria-labelledby="delete-heading" className="mt-8">
        <h2 id="delete-heading" className="text-h2">
          Delete your account
        </h2>
        {isStaff(me) ? (
          <p className="mt-2 text-body">{STAFF_MESSAGE}</p>
        ) : (
          <>
            <p className="mt-2 text-body">Delete your account and everything that hasn't been published.</p>
            <Link to="/account/delete" className="mt-2 inline-flex min-h-6 items-center text-primary underline">
              Delete your account
            </Link>
          </>
        )}
      </section>
    </div>
  )
}

/** `/account/delete` (AC-003-51). */
export function AccountDeletePage() {
  return (
    <SignedIn returnTo="/account/delete">
      {(me) => (
        <div className="max-w-xl">
          <h1 className="text-h1">Delete your account</h1>
          <ul className="mt-4 list-disc space-y-2 pl-6 text-body">
            <li>Your chat, your account type, your drafts, and anything you wrote that hasn’t been published are deleted now.</li>
            <li>Rejected content has its text deleted now. Open appeals are withdrawn.</li>
            <li>Published tickets, replies, and Knowledge Base edits stay on the site, without your name.</li>
            <li>
              You’re signed out everywhere, and you can’t sign in to this account again. Your sign-in details are
              removed within 30 days.
            </li>
            <li>
              This can’t be undone.{' '}
              <Link to="/account" className="text-primary underline">
                Download your data
              </Link>{' '}
              first if you want a copy.
            </li>
          </ul>
          {isStaff(me) ? <p className="mt-6 text-body">{STAFF_MESSAGE}</p> : <DeleteForm recent={me.signedInRecently} />}
        </div>
      )}
    </SignedIn>
  )
}

function DeleteForm({ recent }: { recent: boolean }) {
  const navigate = useNavigate()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [reauth, setReauth] = useState(!recent)
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)

  if (reauth) {
    return (
      <div className="mt-6">
        <p className="text-body">For your security, sign in again before you delete your account.</p>
        <Button asChild className="mt-4">
          <a href={REAUTH_URL}>Sign in again</a>
        </Button>
      </div>
    )
  }
  if (refused) return <p className="mt-6 text-body">{refused}</p>

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (value !== PHRASE) {
      setInvalid(true)
      input.current?.focus()
      return
    }
    setInvalid(false)
    setBusy(true)
    const result = await deleteAccount(value)
    setBusy(false)
    if (result.ok) {
      navigate('/account/deleted', { state: { endSessionUrl: result.endSessionUrl } })
    } else if (result.status === 403 && result.code === 'reauth_required') {
      setReauth(true)
    } else if (result.status === 409) {
      setRefused(result.message ?? STAFF_MESSAGE)
    } else {
      setError(result.message ?? DELETE_FALLBACK)
    }
  }

  return (
    <form className="mt-6" onSubmit={onSubmit} noValidate>
      <label htmlFor={`${id}-confirm`} className="text-label">
        To confirm, type delete my account
      </label>
      <input
        id={`${id}-confirm`}
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoComplete="off"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        className="mt-2 block h-9 w-full rounded-md border border-input bg-background px-3 text-body"
      />
      {invalid && (
        <p id={`${id}-error`} className="mt-1 text-small text-destructive">
          {CONFIRM_ERROR}
        </p>
      )}
      <Button type="submit" variant="destructive" className="mt-4" disabled={busy}>
        {busy ? 'Deleting…' : 'Delete account'}
      </Button>
      {error && <Alert>{error}</Alert>}
    </form>
  )
}

/** `/account/deleted` (AC-003-52). */
export function AccountDeletedPage() {
  const location = useLocation()
  const endSessionUrl = safeEndSessionUrl((location.state as { endSessionUrl?: unknown } | null)?.endSessionUrl)
  return (
    <div className="max-w-xl">
      <h1 className="text-h1">Your account is deleted</h1>
      <p className="mt-2 text-body">
        We’ve deleted your data. Published tickets, replies, and Knowledge Base edits stay on the site without your
        name. Your sign-in details are removed within 30 days.
      </p>
      {endSessionUrl ? (
        <Button asChild className="mt-6">
          <a href={endSessionUrl}>Finish signing out</a>
        </Button>
      ) : (
        <Link to="/" className="mt-6 inline-block text-primary underline">
          Go to Home
        </Link>
      )}
    </div>
  )
}

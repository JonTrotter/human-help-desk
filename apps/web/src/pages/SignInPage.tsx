import { Link, useSearchParams } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loginUrl, safeReturnTo } from '@/lib/auth-api'

/**
 * `/sign-in` (AC-003-9, AC-003-11). Auth copy is plain language, no jokes (style guide §3).
 * "Continue to sign in" is a full page load: the API starts the sign-in with Keycloak.
 */
export function SignInPage() {
  const [params] = useSearchParams()
  const deleted = params.get('error') === 'deleted'
  const failed = params.get('error') !== null && !deleted
  const returnTo = safeReturnTo(params.get('returnTo'))

  return (
    <div className="max-w-xl">
      <h1 className="text-h1">Sign in to Human Help Desk</h1>
      <p className="mt-2 text-body text-muted-foreground">
        Sign in to submit tickets and follow your cases. You'll continue to our secure sign-in page, then come back
        here.
      </p>
      {failed && (
        <div role="alert" className="mt-6 flex gap-3 rounded-md border border-l-4 border-l-destructive bg-card p-4">
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <div>
            <h2 className="text-label">We couldn't sign you in</h2>
            <p className="mt-1 text-small">Something went wrong while signing you in. Try again.</p>
          </div>
        </div>
      )}
      {deleted ? (
        // AC-003-11 as modified by CHG-033: a deleted account is told why, with no way to try again.
        <div role="alert" className="mt-6 flex gap-3 rounded-md border border-l-4 border-l-destructive bg-card p-4">
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <div>
            <h2 className="text-label">This account is being deleted</h2>
            <p className="mt-1 text-small">
              You deleted this account. Its sign-in details are removed within 30 days. After that, you can sign in
              again to start a new account.
            </p>
            <Link to="/" className="mt-2 inline-block text-small text-primary underline">
              Go to Home
            </Link>
          </div>
        </div>
      ) : (
        <Button asChild className="mt-6">
          <a href={loginUrl(returnTo)}>Continue to sign in</a>
        </Button>
      )}
      <p className="mt-4 text-small text-muted-foreground">
        Signing in means you accept the{' '}
        <Link to="/legal/terms" className="text-primary underline">
          Terms of Use
        </Link>
        . The{' '}
        <Link to="/legal/privacy" className="text-primary underline">
          Privacy Policy
        </Link>{' '}
        explains what we store.
      </p>
    </div>
  )
}

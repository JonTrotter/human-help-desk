import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type FocusEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { LogOut, Settings, User } from 'lucide-react'
import { roleLabel, signOut, type Me } from '@/lib/auth-api'
import { cn } from '@/lib/utils'

/**
 * The avatar's initials (AC-003-65): the first letter of the display name's first word, and of its last word when
 * there's more than one, upper-cased. Words with no letter are skipped; `""` means there's no letter at all.
 */
// Kept beside the avatar it draws (CHG-057); a pure helper, so fast refresh losing state here is harmless.
// eslint-disable-next-line react-refresh/only-export-components
export function initials(name: string): string {
  const letters = name
    .split(/\s+/u)
    .map((word) => word.match(/\p{L}/u)?.[0])
    .filter((letter): letter is string => Boolean(letter))
  if (letters.length === 0) return ''
  const picked = letters.length > 1 ? [letters[0], letters[letters.length - 1]] : [letters[0]]
  return picked.join('').toLocaleUpperCase()
}

const ITEM =
  'flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-body text-popover-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50'

/**
 * The top bar's account area while signed in (AC-003-65, AC-003-66): a round avatar button that discloses a panel
 * with the name, the role link, "Your account", "Settings" and "Sign out". A disclosure, not an ARIA menu: the items
 * are reached with Tab. Opening it sends no request; the name and role come from the session the shell already has.
 */
export function AccountMenu({ me }: { me: Me }) {
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const panelId = useId()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const avatarRef = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()
  const label = roleLabel(me.roles)
  const letters = initials(me.name)

  // Following a link (the route changes) closes it.
  useEffect(() => setOpen(false), [pathname])

  // A pointer going down outside the avatar and the panel closes it.
  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  function onKeyDown(event: ReactKeyboardEvent) {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault()
    setOpen(false)
    avatarRef.current?.focus()
  }

  function onBlur(event: FocusEvent) {
    const next = event.relatedTarget as Node | null
    if (next && !wrapperRef.current?.contains(next)) setOpen(false)
  }

  async function onSignOut() {
    setSigningOut(true)
    // The API deletes the session, then Keycloak ends its own and sends the visitor Home (AC-003-8).
    window.location.assign(await signOut().catch(() => '/'))
  }

  const current = (href: string) => (pathname === href ? 'page' : undefined)
  const close = () => setOpen(false)

  return (
    <div ref={wrapperRef} className="relative" onKeyDown={onKeyDown} onBlur={onBlur}>
      {/*
        The initials are drawn over the button, outside it, so its name stays "Account menu: <name>" and axe's
        label-in-name rule has no visible text inside it to compare (as the search trigger does, AC-002-25).
      */}
      <span className="relative block">
        <button
          ref={avatarRef}
          type="button"
          data-account-avatar
          aria-label={`Account menu: ${me.name}`}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring xl:size-10"
        >
          {!letters && <User aria-hidden className="size-5" />}
        </button>
        {letters && (
          <span
            aria-hidden
            data-account-initials
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-label text-secondary-foreground"
          >
            {letters}
          </span>
        )}
      </span>
      <div
        id={panelId}
        data-account-panel
        hidden={!open}
        className="absolute right-0 top-full z-40 mt-2 w-[min(18rem,calc(100vw-1rem))] rounded-lg border bg-popover p-2 text-popover-foreground shadow-[var(--shadow-popover)]"
      >
        <div className="px-3 py-2">
          <p className="break-words text-label">{me.name}</p>
          <Link
            to="/account-type"
            onClick={close}
            aria-current={current('/account-type')}
            aria-label={`Account type: ${label}. Change it.`}
            className="inline-flex min-h-11 items-center text-caption text-muted-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {label}
          </Link>
        </div>
        <ul className="flex flex-col gap-1 border-t pt-2">
          <li>
            <Link to="/account" onClick={close} aria-current={current('/account')} className={ITEM}>
              <User aria-hidden className="size-5" />
              Your account
            </Link>
          </li>
          <li>
            <Link to="/settings" onClick={close} aria-current={current('/settings')} className={ITEM}>
              <Settings aria-hidden className="size-5" />
              Settings
            </Link>
          </li>
          <li>
            <button type="button" onClick={onSignOut} disabled={signingOut} className={cn(ITEM, 'text-left')}>
              <LogOut aria-hidden className="size-5" />
              Sign out
            </button>
          </li>
        </ul>
      </div>
    </div>
  )
}

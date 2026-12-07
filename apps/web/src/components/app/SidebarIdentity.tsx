import { Link, useLocation } from 'react-router'
import { User } from 'lucide-react'
import { initials } from '@/components/app/AccountMenu'
import { roleLabel, type Me } from '@/lib/auth-api'
import { cn } from '@/lib/utils'

/**
 * Who's signed in, at the foot of the desktop sidebar (AC-003-70): one link to `/account` with the avatar's
 * initials, the display name and the highest role's label. The initials and the label use the account menu's rules
 * (AC-003-65), so the two can't disagree. The name is React text and the email is never shown.
 */
export function SidebarIdentity({ me }: { me: Me }) {
  const { pathname } = useLocation()
  const current = pathname === '/account'
  const letters = initials(me.name)
  const label = roleLabel(me.roles)
  return (
    <Link
      to="/account"
      aria-current={current ? 'page' : undefined}
      className={cn(
        'flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2 focus-visible:outline-2 focus-visible:outline-ring',
        current ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'hover:bg-muted',
      )}
    >
      <span
        aria-hidden
        data-identity-avatar
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-caption text-secondary-foreground"
      >
        {letters || <User className="size-4" />}
      </span>
      <span className="flex min-w-0 flex-col">
        {/*
          The name comes from the content, "Your account: <name>, <role>", so the visible words are in it in order
          (WCAG 2.2 SC 2.5.3). The comma is inline and transparent, not `sr-only`: a positioned span is a block to the
          accessible-name algorithm, so browsers would put a space before it.
        */}
        <span data-identity-name className="break-words text-label">
          <span className="sr-only">Your account:</span> {me.name}
          <span className="select-none opacity-0">,</span>
        </span>
        {/* Not `cn`: tailwind-merge reads `text-caption` and a text color as one group and would drop the size. */}
        <span
          data-identity-role
          className={`text-caption ${current ? 'text-sidebar-accent-foreground' : 'text-muted-foreground'}`}
        >
          {label}
        </span>
      </span>
    </Link>
  )
}

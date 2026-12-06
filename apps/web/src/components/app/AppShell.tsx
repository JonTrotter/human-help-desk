import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { Activity, BookOpen, Bot, House, ListChecks, Menu, PlusSquare, Search, ShieldCheck, UserCog, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { roleLabel, signOut } from '@/lib/auth-api'
import { useMe } from '@/lib/use-me'
import { cn } from '@/lib/utils'
import { ChatPanel } from '@/components/app/ChatPanel'
import { ChatPanelContext, type ChatPanelApi } from '@/components/app/chat-panel-context'
import { OfflineBanner } from '@/components/app/OfflineBanner'
import { SiteFooter } from '@/components/app/SiteFooter'

/**
 * The nav lists only pages that have a route, in design-spec §4 order (AC-002-9). §4 keeps the full target list:
 * Built by Bots comes back after Bot Directory when its page ships (CHG-011).
 */
const NAV = [
  { label: 'Home', href: '/', icon: House },
  { label: 'Knowledge Base', href: '/kb', icon: BookOpen },
  { label: 'Submit a Ticket', href: '/tickets/new', icon: PlusSquare },
  { label: 'Ticket Queue', href: '/tickets', icon: ListChecks },
  { label: 'Status', href: '/status', icon: Activity },
  { label: 'Bot Directory', href: '/bots', icon: Bot },
]

/** Moderators and Admins also see Moderation right after Ticket Queue (AC-009-14). The API still decides (AC-009-11). */
const MODERATION_ITEM = { label: 'Moderation', href: '/moderation', icon: ShieldCheck }

/** Admins also see Agent access right after Moderation (AC-003-60). The API still decides (AC-003-57). */
const AGENT_ACCESS_ITEM = { label: 'Agent access', href: '/admin/agents', icon: UserCog }

function navFor(roles: readonly string[] | undefined) {
  // Moderators and Admins: Admins decide appeals (AC-009-51).
  if (!roles?.some((r) => r === 'moderator' || r === 'admin')) return NAV
  const at = NAV.findIndex((item) => item.href === '/tickets') + 1
  const staff = roles.includes('admin') ? [MODERATION_ITEM, AGENT_ACCESS_ITEM] : [MODERATION_ITEM]
  return [...NAV.slice(0, at), ...staff, ...NAV.slice(at)]
}

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-3">
      <span aria-hidden className="size-8 rounded-full border-2 border-primary bg-accent" />
      <span className="text-label text-[15px]">Human Help Desk</span>
    </Link>
  )
}

function NavList({ active, onNavigate }: { active?: string; onNavigate?: () => void }) {
  const me = useMe()
  return (
    <ul className="flex flex-col gap-1">
      {navFor(me?.roles).map(({ label, href, icon: Icon }) => {
        const current = href === active
        return (
          <li key={href}>
            <Link
              to={href}
              onClick={onNavigate}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'flex h-10 items-center gap-3 rounded-md px-3',
                current ? 'bg-sidebar-accent text-sidebar-accent-foreground text-label' : 'text-body hover:bg-muted',
              )}
            >
              <Icon aria-hidden className="size-5" />
              {label}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * The mobile nav drawer (design spec §4): focus moves in when it opens and is trapped while it's open.
 * Escape, the ✕ button, the scrim or following a link closes it, and focus returns to the menu button.
 */
function NavDrawer({ active, onClose }: { active?: string; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  // Listen on the document, not the dialog: a click on the panel background moves focus to <body>,
  // and Escape and the Tab trap must keep working from there.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      const panel = panelRef.current
      if (event.key !== 'Tab' || !panel) return
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const current = document.activeElement
      if (event.shiftKey && (current === first || !panel.contains(current))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (current === last || !panel.contains(current))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-40 xl:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div aria-hidden data-testid="nav-drawer-scrim" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div ref={panelRef} data-testid="nav-drawer-panel" className="relative flex h-full w-80 flex-col bg-sidebar px-3 py-4">
        <div className="flex items-center justify-between px-3 pb-4">
          <Brand />
          <Button
            ref={closeRef}
            data-drawer-close
            variant="ghost"
            size="icon"
            className="text-foreground"
            aria-label="Close menu"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <nav aria-label="Main">
          <NavList active={active} onNavigate={onClose} />
        </nav>
      </div>
    </div>
  )
}

/** The top bar's account area: "Sign in" while signed out, name, role and "Sign out" while signed in. */
function Account() {
  const me = useMe()
  const { pathname, search } = useLocation()
  const [signingOut, setSigningOut] = useState(false)

  if (me === undefined) return null
  if (me === null) {
    const here = pathname === '/sign-in' ? '/' : `${pathname}${search}`
    return (
      <Button variant="secondary" asChild>
        <Link to={`/sign-in?returnTo=${encodeURIComponent(here)}`}>Sign in</Link>
      </Button>
    )
  }
  async function onSignOut() {
    setSigningOut(true)
    // The API deletes the session, then Keycloak ends its own and sends the visitor Home (AC-003-8).
    window.location.assign(await signOut().catch(() => '/'))
  }
  return (
    <div className="flex items-center gap-2">
      <div className="flex min-w-0 flex-col items-end">
        <Link
          to="/account"
          aria-label={`Your account: ${me.name}`}
          className="inline-flex min-h-6 max-w-32 items-center truncate text-label hover:underline focus-visible:outline-2 focus-visible:outline-ring xl:max-w-60"
        >
          {me.name}
        </Link>
        <Link
          to="/account-type"
          aria-label={`Account type: ${roleLabel(me.roles)}. Change it.`}
          className="inline-flex min-h-6 items-center text-caption text-muted-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {roleLabel(me.roles)}
        </Link>
      </div>
      <Button variant="ghost" onClick={onSignOut} disabled={signingOut}>
        Sign out
      </Button>
    </div>
  )
}

/**
 * App shell from the design spec §4: fixed sidebar at >= 1280px, top bar plus drawer below that. `active` is the
 * current nav item's `href`; without one, no item is current.
 */
export function AppShell({ active, children }: { active?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  // The chat panel opens on every page (AC-010-18); focus returns to whichever button opened it.
  const [chatOpen, setChatOpen] = useState(false)
  const chatOpener = useRef<HTMLElement | null>(null)
  const [chatApi] = useState<ChatPanelApi>(() => ({
    open: (opener) => {
      chatOpener.current = opener ?? null
      setChatOpen(true)
    },
  }))
  function closeChat() {
    setChatOpen(false)
    chatOpener.current?.focus()
  }

  function closeDrawer() {
    setOpen(false)
    menuButtonRef.current?.focus()
  }
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 hidden w-[var(--layout-sidebar-width)] flex-col border-r border-sidebar-border bg-sidebar px-3 py-5 xl:flex">
        <div className="px-3 pb-6">
          <Brand />
        </div>
        <nav aria-label="Main">
          <NavList active={active} />
        </nav>
      </aside>

      {open && <NavDrawer active={active} onClose={closeDrawer} />}

      <div className="xl:pl-[var(--layout-sidebar-width)]">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-card px-2 xl:h-[var(--layout-topbar-height)] xl:px-10">
          <Button
            ref={menuButtonRef}
            variant="ghost"
            size="icon"
            className="text-foreground xl:hidden"
            aria-label="Open menu"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <Menu />
          </Button>
          <div className="xl:hidden">
            <Brand />
          </div>
          <label className="hidden h-9 w-[460px] items-center gap-2 rounded-md border bg-background px-4 text-body xl:flex">
            <Search aria-hidden className="size-4 text-placeholder" />
            <span className="sr-only">Search</span>
            <input
              className="flex-1 bg-transparent outline-none placeholder:text-placeholder"
              placeholder="Search tickets, articles, humans…"
            />
            <kbd className="text-mono text-muted-foreground">Ctrl K</kbd>
          </label>
          <div className="ml-auto flex items-center gap-2">
            <Button className="hidden xl:inline-flex" aria-haspopup="dialog" onClick={(e) => chatApi.open(e.currentTarget)}>
              Ask an Agent
            </Button>
            <Account />
          </div>
        </header>
        <OfflineBanner />
        <main id="main" className="mx-auto max-w-[var(--layout-content-max-width)] px-4 py-6 md:px-6 xl:px-0 xl:py-8">
          <ChatPanelContext.Provider value={chatApi}>{children}</ChatPanelContext.Provider>
        </main>
        <SiteFooter />
        {chatOpen && <ChatPanel open onClose={closeChat} />}
      </div>
    </div>
  )
}

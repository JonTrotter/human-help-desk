import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router'
import { Menu, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMe } from '@/lib/use-me'
import type { Me } from '@/lib/auth-api'
import { cn } from '@/lib/utils'
import { AccountMenu } from '@/components/app/AccountMenu'
import { ChatPanel } from '@/components/app/ChatPanel'
import { ChatPanelContext, type ChatPanelApi } from '@/components/app/chat-panel-context'
import { ErrorPageShownContext } from '@/components/app/error-page-context'
import { OfflineBanner } from '@/components/app/OfflineBanner'
import { SidebarIdentity } from '@/components/app/SidebarIdentity'
import { SiteFooter } from '@/components/app/SiteFooter'
import { navFor } from '@/components/app/nav-items'
import { SearchPalette } from '@/components/app/SearchPalette'
import { NotificationBell } from '@/components/app/NotificationBell'
import { ThemeToggle } from '@/components/app/ThemeToggle'
import { isDesktopWidth } from '@/lib/site-search'
import { isTypingTarget, useSlashShortcut } from '@/lib/slash-shortcut'
import { documentTitle, ERROR_PAGE_NAME } from '@/lib/page-title'

/** The live region's text, and the history entry it was set for (AC-002-35). */
type Announcement = { text: string; key: string }

/** macOS, iOS and iPadOS show ⌘ K; everything else Ctrl K (AC-002-22). */
function isApplePlatform() {
  if (typeof navigator === 'undefined') return false
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || ''
  return /mac|iphone|ipad|ipod/i.test(platform)
}

function Brand() {
  return (
    <Link to="/" className="flex min-w-0 items-center gap-3">
      <span aria-hidden className="size-8 shrink-0 rounded-full border-2 border-primary bg-accent" />
      <span className="truncate text-label text-[15px]">Human Help Desk</span>
    </Link>
  )
}

/** The nav items for the account's roles (AC-002-9). The caller reads the account, so the nav sends no request. */
function NavList({ me, active, onNavigate }: { me: Me | null | undefined; active?: string; onNavigate?: () => void }) {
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
  // The drawer mounts only while open, so it reads the account itself, as before CHG-074.
  const me = useMe()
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
          <NavList me={me} active={active} onNavigate={onClose} />
        </nav>
        {/* Below 1280px the theme toggle lives here, at the foot of the panel and inside the focus trap (AC-002-31). */}
        <div className="mt-auto pt-4">
          <ThemeToggle variant="drawer" />
        </div>
      </div>
    </div>
  )
}

/**
 * The desktop sidebar (design spec §4): the Brand, the `Main` nav and, while signed in, who's signed in at its foot
 * (AC-003-70). It reads the account once for both, so a page sends no more `GET /api/me` than before (AC-003-71).
 * It scrolls when it's taller than the window, so the identity never covers a nav item.
 */
function Sidebar({ active }: { active?: string }) {
  const me = useMe()
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-[var(--layout-sidebar-width)] flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar px-3 py-5 xl:flex">
      <div className="px-3 pb-6">
        <Brand />
      </div>
      <nav aria-label="Main">
        <NavList me={me} active={active} />
      </nav>
      {me && (
        <div className="mt-auto border-t border-sidebar-border pt-4">
          <SidebarIdentity me={me} />
        </div>
      )}
    </aside>
  )
}

/** The top bar's account area: "Sign in" while signed out, the avatar and its menu while signed in (AC-003-65). */
function Account() {
  const me = useMe()
  const { pathname, search } = useLocation()

  if (me === undefined) return null
  if (me === null) {
    const here = pathname === '/sign-in' ? '/' : `${pathname}${search}`
    return (
      <Button variant="secondary" asChild>
        <Link to={`/sign-in?returnTo=${encodeURIComponent(here)}`}>Sign in</Link>
      </Button>
    )
  }
  return <AccountMenu me={me} />
}

/**
 * Holds the reader's roles for the palette's Pages group, read with the nav's, so opening it sends no request
 * (AC-002-23). It sits before `main` so the shell's requests keep their order.
 */
function SearchHost({ open, onClose, onAskAgent }: { open: boolean; onClose: () => void; onAskAgent: () => void }) {
  const me = useMe()
  return open ? <SearchPalette roles={me?.roles} onClose={onClose} onAskAgent={onAskAgent} /> : null
}

/**
 * What the shell does when the page changes (AC-002-33, AC-002-35). The title follows the page name. When the path
 * changes (not on the first load, and not for a query or hash change): a new entry without a hash scrolls to the
 * top, the page's name is announced, and focus that was lost with the old page moves to `main`. `errorShown` is set
 * by the "Something went wrong" page while it shows, so its name is announced instead. `unread` is the bell's count,
 * which leads the title (AC-002-57) and is never announced.
 */
function usePageChange(
  pageName: string,
  unread: number,
  mainRef: RefObject<HTMLElement | null>,
  errorShown: RefObject<boolean>,
) {
  const { pathname, hash, key } = useLocation()
  const navigationType = useNavigationType()
  const [announcement, setAnnouncement] = useState<Announcement>({ text: '', key: '' })
  const lastPath = useRef(pathname)

  // A layout effect, so a "Something went wrong" page's own title (a passive effect) wins in the same commit.
  // The unread count leads the title (AC-002-57). While the "Something went wrong" page shows, a count change leaves
  // its title alone; a path change sets the new path's title (the error page's flag is cleared only after this runs).
  const titledPath = useRef<string | null>(null)
  useLayoutEffect(() => {
    const samePath = titledPath.current === pathname
    titledPath.current = pathname
    document.title = samePath && errorShown.current ? documentTitle(ERROR_PAGE_NAME) : documentTitle(pageName, unread)
  }, [pageName, pathname, unread, errorShown])

  // The shell's effects run after the page's, so a page that focused something on mount has already moved focus,
  // and the "Something went wrong" page has already set `errorShown`.
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    if (navigationType !== 'POP' && !hash) window.scrollTo(0, 0)
    // Keyed by the history entry, so two pages in a row with the same name each get a new text node (AC-002-35).
    setAnnouncement({ text: errorShown.current ? ERROR_PAGE_NAME : pageName, key })
    const focused = document.activeElement
    if (!focused || focused === document.body) mainRef.current?.focus({ preventScroll: true })
    // Only a path change runs this; the page name it announces is the one rendered with that path.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  return announcement
}

/**
 * App shell from the design spec §4: fixed sidebar at >= 1280px, top bar plus drawer below that. `active` is the
 * current nav item's `href`; without one, no item is current. `pageName` names the page for the title and the
 * page-change announcement (AC-002-33, AC-002-35).
 */
export function AppShell({
  active,
  pageName = 'Home',
  children,
}: {
  active?: string
  pageName?: string
  children: ReactNode
}) {
  const mainRef = useRef<HTMLElement>(null)
  const errorShown = useRef(false)
  // The bell's count, for the title (AC-002-57). The bell is its one source.
  const [unread, setUnread] = useState(0)
  const announcement = usePageChange(pageName, unread, mainRef, errorShown)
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

  // The search palette (AC-002-22): focus goes back to whatever opened it, or to the trigger for this width.
  const [searchOpen, setSearchOpen] = useState(false)
  const searchOpener = useRef<HTMLElement | null>(null)
  const searchTriggerRef = useRef<HTMLButtonElement>(null)
  const searchIconRef = useRef<HTMLButtonElement>(null)
  const [shortcutHint] = useState(() => (isApplePlatform() ? '⌘ K' : 'Ctrl K'))
  function openSearch(opener: Element | null) {
    searchOpener.current = opener instanceof HTMLElement && opener !== document.body ? opener : null
    setSearchOpen(true)
  }
  /** Closes the palette and returns the element focus goes back to: its opener if still in the page, else the trigger. */
  function dropSearch(): HTMLElement | null {
    setSearchOpen(false)
    const opener = searchOpener.current
    searchOpener.current = null
    return opener?.isConnected ? opener : isDesktopWidth() ? searchTriggerRef.current : searchIconRef.current
  }
  function closeSearch() {
    dropSearch()?.focus()
  }
  // The palette's "Ask an Agent" (AC-002-54): the chat panel takes focus, and gives it back to the palette's opener.
  function askAgentFromSearch() {
    chatApi.open(dropSearch())
  }
  const closeSearchRef = useRef(closeSearch)
  closeSearchRef.current = closeSearch
  // The "/" shortcut (AC-002-60, AC-002-61): on unless this browser turned it off.
  const slashOn = useSlashShortcut()
  const keyShortcuts = slashOn ? 'Control+K Meta+K /' : 'Control+K Meta+K'
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        if (event.defaultPrevented || event.isComposing || open || chatOpen) return
        event.preventDefault()
        if (searchOpen) closeSearchRef.current()
        else openSearch(document.activeElement)
        return
      }
      // "/" never closes the palette, and stays out of text fields and dialogs. Shift is allowed for layouts that need it.
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.defaultPrevented || event.isComposing || event.repeat || !slashOn) return
      if (open || chatOpen || searchOpen || isTypingTarget(event.target)) return
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return
      event.preventDefault()
      openSearch(document.activeElement)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, chatOpen, searchOpen, slashOn])
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2"
      >
        Skip to content
      </a>

      <Sidebar active={active} />

      {open && <NavDrawer active={active} onClose={closeDrawer} />}
      <SearchHost open={searchOpen} onClose={closeSearch} onAskAgent={askAgentFromSearch} />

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
          {/* The wordmark gives way at 390px when the top bar also holds search and a signed-in account (CHG-049). */}
          <div className="min-w-0 xl:hidden">
            <Brand />
          </div>
          {/*
            The field is drawn around a text-free button that covers it, so the button's name stays "Search the help
            desk" and axe's label-in-name rule has no visible text inside it to compare (AC-002-22, AC-002-25).
          */}
          <div
            data-search-field
            className="relative hidden h-9 w-[460px] items-center gap-2 rounded-md border bg-background px-4 text-body xl:flex"
          >
            <Search aria-hidden className="size-4 text-placeholder" />
            <span aria-hidden className="flex-1 text-muted-foreground">
              Search tickets, articles and bots…
            </span>
            <kbd aria-hidden className="text-mono text-muted-foreground">
              {shortcutHint}
            </kbd>
            <button
              ref={searchTriggerRef}
              type="button"
              data-search-trigger
              aria-label="Search the help desk"
              aria-haspopup="dialog"
              aria-keyshortcuts={keyShortcuts}
              onClick={(e) => openSearch(e.currentTarget)}
              className="absolute inset-0 cursor-text rounded-md focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button
              ref={searchIconRef}
              data-search-icon
              variant="ghost"
              size="icon"
              className="text-foreground xl:hidden"
              aria-label="Search the help desk"
              aria-haspopup="dialog"
              aria-keyshortcuts={keyShortcuts}
              onClick={(e) => openSearch(e.currentTarget)}
            >
              <Search />
            </Button>
            <Button className="hidden xl:inline-flex" aria-haspopup="dialog" onClick={(e) => chatApi.open(e.currentTarget)}>
              Ask an Agent
            </Button>
            <NotificationBell onUnreadChange={setUnread} />
            {/* From 1280px only; below that it's in the drawer (AC-002-31). */}
            <ThemeToggle variant="icon" className="hidden xl:inline-flex" />
            <Account />
          </div>
        </header>
        <OfflineBanner />
        <main
          ref={mainRef}
          id="main"
          tabIndex={-1}
          className="mx-auto focus:outline-none max-w-[var(--layout-content-max-width)] px-4 py-6 md:px-6 xl:px-0 xl:py-8"
        >
          <ErrorPageShownContext.Provider value={errorShown}>
            <ChatPanelContext.Provider value={chatApi}>{children}</ChatPanelContext.Provider>
          </ErrorPageShownContext.Provider>
        </main>
        <SiteFooter />
        {/* Not role="status": the offline banner and the palette are the status regions (AC-002-35). */}
        {/*
          A new text node for each history entry, even when the name repeats (two "Ticket Not Found" pages in a row): a
          screen reader announces an added node, but React leaves a text node alone when its text is the same (AC-002-35).
        */}
        <div aria-live="polite" aria-atomic="true" data-testid="page-announcement" className="sr-only">
          <Fragment key={announcement.key}>{announcement.text}</Fragment>
        </div>
        {chatOpen && <ChatPanel open onClose={closeChat} />}
      </div>
    </div>
  )
}

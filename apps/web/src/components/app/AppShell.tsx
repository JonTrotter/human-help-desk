import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Activity, BookOpen, Bot, Cpu, House, ListChecks, Menu, PlusSquare, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const NAV = [
  { label: 'Home', href: '/', icon: House },
  { label: 'Knowledge Base', href: '/kb', icon: BookOpen },
  { label: 'Submit a Ticket', href: '/tickets/new', icon: PlusSquare },
  { label: 'Ticket Queue', href: '/tickets', icon: ListChecks },
  { label: 'Status', href: '/status', icon: Activity },
  { label: 'Bot Directory', href: '/bots', icon: Bot },
  { label: 'Built by Bots', href: '/built-by-bots', icon: Cpu },
] as const

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-3">
      <span aria-hidden className="size-8 rounded-full border-2 border-primary bg-accent" />
      <span className="text-label text-[15px]">Human Help Desk</span>
    </Link>
  )
}

function NavList({ active, onNavigate }: { active: string; onNavigate?: () => void }) {
  return (
    <ul className="flex flex-col gap-1">
      {NAV.map(({ label, href, icon: Icon }) => {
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

/** App shell from the design spec §4: fixed sidebar at >= 1280px, top bar plus drawer below that. */
export function AppShell({ active = '/', children }: { active?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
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

      {open && (
        <div className="fixed inset-0 z-40 xl:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-black/50" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="relative flex h-full w-80 flex-col bg-sidebar px-3 py-4">
            <div className="flex items-center justify-between px-3 pb-4">
              <Brand />
              <Button variant="ghost" size="icon" className="text-foreground" aria-label="Close menu" onClick={() => setOpen(false)}>
                <X />
              </Button>
            </div>
            <nav aria-label="Main">
              <NavList active={active} onNavigate={() => setOpen(false)} />
            </nav>
          </div>
        </div>
      )}

      <div className="xl:pl-[var(--layout-sidebar-width)]">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-card px-2 xl:h-[var(--layout-topbar-height)] xl:px-10">
          <Button variant="ghost" size="icon" className="text-foreground xl:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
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
            <kbd className="text-mono text-placeholder">Ctrl K</kbd>
          </label>
          <div className="ml-auto flex items-center gap-2">
            <Button className="hidden xl:inline-flex">Ask an Agent</Button>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-[var(--layout-content-max-width)] px-4 py-6 md:px-6 xl:px-0 xl:py-8">
          {children}
        </main>
      </div>
    </div>
  )
}

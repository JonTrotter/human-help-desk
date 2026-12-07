import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import { ArrowRight, BookOpen, Bot, Search, Ticket, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BOT_PERSONAS, filterPersonas, ROLE_LABEL } from '@/lib/bot-personas'
import type { KbArticle } from '@/lib/kb-api'
import {
  isDesktopWidth,
  matchActions,
  matchPages,
  PALETTE_DESKTOP,
  SEARCH_DEBOUNCE_MS,
  SEARCH_GROUP_LIMIT,
  searchArticles,
  searchesRecords,
  searchPaths,
  searchQuery,
  searchTickets,
  type PaletteAction,
} from '@/lib/site-search'
import { setSlashShortcut, useSlashShortcut } from '@/lib/slash-shortcut'
import { setTheme, useTheme } from '@/lib/theme'
import { DELETED_TEXT, PRIORITY_BADGE, PRIORITY_LABELS, type Priority, type QueueItem } from '@/lib/tickets-api'
import { cn } from '@/lib/utils'
import { StateWithBadge } from '@/pages/ticket/TicketBadge'

function useIsDesktop() {
  const [desktop, setDesktop] = useState(isDesktopWidth)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(PALETTE_DESKTOP)
    const onChange = () => setDesktop(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return desktop
}

type Remote<T> = { status: 'idle' | 'loading' | 'done' | 'error'; items: T[] }
const IDLE: Remote<never> = { status: 'idle', items: [] }

/** An option goes to `path`, or, for an action, runs it instead (AC-002-54). */
type Option = {
  key: string
  label: string
  detail?: string
  ticket?: QueueItem
  path?: string
  action?: PaletteAction
  icon: LucideIcon
  seeAll?: boolean
}

const isPriority = (value: unknown): value is Priority =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(PRIORITY_LABELS, value)

/**
 * The queue's priority chip (AC-006-15), copied here until CHG-063 merges and both can share one (AC-002-48). A value
 * that isn't P1 to P4 shows no chip (AC-002-47).
 */
function PriorityChip({ priority }: { priority: unknown }) {
  if (!isPriority(priority)) return null
  return (
    // Joined, not `cn`: tailwind-merge reads `text-caption` and `text-priority-*` as one group and would drop the size.
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption ${PRIORITY_BADGE[priority]}`}>
      <span className="text-mono">{priority}</span> {PRIORITY_LABELS[priority]}
    </span>
  )
}

/** A ticket option's second line (AC-002-47, AC-002-48): number, chip, state and, signed in, its one badge. */
function TicketDetail({ item, signedIn }: { item: QueueItem; signedIn: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground">
      <span>{item.number}</span>
      <PriorityChip priority={item.priority} />
      <StateWithBadge item={item} badge={signedIn} />
    </span>
  )
}
type Group = { name: string; options: Option[] }

/**
 * The top bar's search palette (AC-002-22 to AC-002-26): a modal dialog with a combobox and a grouped listbox. It
 * searches the nav's pages and the static bots in the browser, and tickets and articles through the routes the
 * Ticket Queue and the Knowledge Base already use. Everything it holds lives in this component's state. Its "Actions"
 * group (AC-002-53, AC-002-54) opens the chat through `onAskAgent`, which closes the palette itself, switches the
 * theme as the toggle does, or turns the "/" shortcut off or on as Settings does (AC-002-62).
 */
export function SearchPalette({
  roles,
  onClose,
  onAskAgent,
}: {
  roles: readonly string[] | undefined
  onClose: () => void
  onAskAgent: () => void
}) {
  const navigate = useNavigate()
  const theme = useTheme()
  const slashOn = useSlashShortcut()
  const desktop = useIsDesktop()
  const ids = useId()
  const listId = `${ids}-list`
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [raw, setRaw] = useState('')
  const query = searchQuery(raw)
  const records = searchesRecords(query)
  const [tickets, setTickets] = useState<Remote<QueueItem>>(IDLE)
  const [articles, setArticles] = useState<Remote<KbArticle>>(IDLE)
  const [active, setActive] = useState(0)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Debounce, abort and drop stale answers (AC-002-23): only the latest query's controller is ever live.
  useEffect(() => {
    if (!records) {
      setTickets(IDLE)
      setArticles(IDLE)
      return
    }
    setTickets({ status: 'loading', items: [] })
    setArticles({ status: 'loading', items: [] })
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const { signal } = controller
      searchTickets(query, signal).then(
        (items) => !signal.aborted && setTickets({ status: 'done', items }),
        () => !signal.aborted && setTickets({ status: 'error', items: [] }),
      )
      searchArticles(query, signal).then(
        (items) => !signal.aborted && setArticles({ status: 'done', items }),
        () => !signal.aborted && setArticles({ status: 'error', items: [] }),
      )
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, records])

  const groups = useMemo<Group[]>(() => {
    const pages: Option[] = matchPages(roles, query).map((p) => ({ key: `page:${p.href}`, label: p.label, path: p.href, icon: p.icon }))
    const actions: Option[] = matchActions(theme, query, slashOn).map((a) => ({ key: `action:${a.id}`, label: a.label, action: a, icon: a.icon }))
    const local = [
      { name: 'Pages', options: pages },
      { name: 'Actions', options: actions },
    ]
    if (!records) return local.filter((g) => g.options.length > 0)
    const ticketOptions: Option[] = tickets.items.map((t) => ({
      key: `ticket:${t.number}`,
      label: t.contentDeleted ? DELETED_TEXT.ticketTitle : t.summary,
      ticket: t,
      path: searchPaths.ticket(t.number),
      icon: Ticket,
    }))
    if (ticketOptions.length > 0) {
      ticketOptions.push({ key: 'ticket:all', label: 'See all matching tickets', path: searchPaths.allTickets(query), icon: ArrowRight, seeAll: true })
    }
    const articleOptions: Option[] = articles.items.map((a) => ({
      key: `kb:${a.number}`,
      label: a.title,
      detail: a.number,
      path: searchPaths.article(a.number),
      icon: BookOpen,
    }))
    if (articleOptions.length > 0) {
      articleOptions.push({ key: 'kb:all', label: 'See all matching articles', path: searchPaths.allArticles(query), icon: ArrowRight, seeAll: true })
    }
    const botOptions: Option[] = filterPersonas(BOT_PERSONAS, 'all', query)
      .slice(0, SEARCH_GROUP_LIMIT)
      .map((b) => ({ key: `bot:${b.handle}`, label: b.name, detail: ROLE_LABEL[b.role], path: searchPaths.bot(b.handle), icon: Bot }))
    return [
      ...local,
      { name: 'Tickets', options: ticketOptions },
      { name: 'Knowledge Base', options: articleOptions },
      { name: 'Bots', options: botOptions },
    ].filter((g) => g.options.length > 0)
  }, [roles, theme, slashOn, query, records, tickets.items, articles.items])

  const flat = groups.flatMap((g) => g.options)
  const listKey = flat.map((o) => o.key).join('\n')
  // The first option is active whenever the list changes (AC-002-24).
  useEffect(() => setActive(0), [listKey])
  const activeIndex = flat.length === 0 ? -1 : Math.min(active, flat.length - 1)
  const optionId = (i: number) => `${ids}-opt-${i}`

  useEffect(() => {
    if (activeIndex < 0) return
    document.getElementById(optionId(activeIndex))?.scrollIntoView?.({ block: 'nearest' })
  })

  const errors = [
    tickets.status === 'error' ? "Couldn't search tickets." : null,
    articles.status === 'error' ? "Couldn't search the Knowledge Base." : null,
  ].filter((e): e is string => e !== null)

  let status = ''
  if (records) {
    if (tickets.status === 'loading' || articles.status === 'loading') status = 'Searching…'
    else {
      const n = flat.filter((o) => !o.seeAll).length
      const count = n === 0 ? 'No matches. Try fewer words.' : n === 1 ? '1 result' : `${n} results`
      status = [count, ...errors].join(' ')
    }
  }

  function choose(option: Option) {
    const action = option.action
    if (action?.id === 'ask-agent') {
      // The shell closes the palette and opens the chat with the palette's focus-return target (AC-002-54).
      onAskAgent()
      return
    }
    onClose()
    if (action?.id === 'theme') setTheme(action.target)
    else if (action?.id === 'slash-shortcut') setSlashShortcut(action.target)
    else if (option.path) navigate(option.path)
  }

  function onFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (flat.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((activeIndex + step + flat.length) % flat.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (activeIndex >= 0) choose(flat[activeIndex])
    }
  }

  // Escape and the Tab trap work from anywhere in the dialog, as in the nav drawer.
  function onDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    const panel = panelRef.current
    if (event.key !== 'Tab' || !panel) return
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>('input, button:not([disabled])'))
    if (focusable.length === 0) return
    const at = focusable.indexOf(document.activeElement as HTMLElement)
    event.preventDefault()
    const next = at < 0 ? 0 : (at + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length
    focusable[next].focus()
  }

  let index = -1
  const field = (
    <div className={cn('flex flex-1 items-center gap-2', desktop ? 'h-14 border-b px-4' : 'h-10 rounded-md border bg-background px-3')}>
      <Search aria-hidden className="size-4 shrink-0 text-placeholder" />
      <input
        ref={inputRef}
        role="combobox"
        aria-label="Search tickets, articles and bots"
        aria-expanded={flat.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
        autoComplete="off"
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-placeholder"
        placeholder="Search tickets, articles and bots…"
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        onKeyDown={onFieldKeyDown}
      />
    </div>
  )

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onDialogKeyDown}>
      <div aria-hidden data-testid="search-scrim" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        ref={panelRef}
        data-testid="search-panel"
        data-layout={desktop ? 'panel' : 'full'}
        className={cn(
          'relative flex flex-col bg-card text-card-foreground',
          desktop ? 'mx-auto mt-24 w-[640px] rounded-lg border shadow-lg' : 'h-full w-full',
        )}
      >
        {desktop ? (
          field
        ) : (
          <div className="flex h-14 items-center gap-2 border-b px-2">
            {field}
            <Button variant="ghost" size="icon" className="text-foreground" aria-label="Close search" onClick={onClose}>
              <X />
            </Button>
          </div>
        )}
        <div
          id={listId}
          role="listbox"
          aria-label="Results"
          className={cn('overflow-y-auto py-2', desktop ? 'max-h-[60vh]' : 'flex-1')}
        >
          {groups.map((group, g) => (
            <div key={group.name} role="group" aria-labelledby={`${ids}-group-${g}`} className="py-1">
              <div id={`${ids}-group-${g}`} role="presentation" className="px-4 py-1 text-caption text-muted-foreground">
                {group.name}
              </div>
              {group.options.map((option) => {
                index += 1
                const i = index
                const isActive = i === activeIndex
                const Icon = option.icon
                return (
                  <div
                    key={option.key}
                    id={optionId(i)}
                    role="option"
                    aria-selected={isActive}
                    data-path={option.path}
                    data-action={option.action?.id}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-3 border-s-2 px-4 py-1',
                      isActive ? 'border-primary bg-muted' : 'border-transparent',
                    )}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => i !== activeIndex && setActive(i)}
                    onClick={() => choose(option)}
                  >
                    <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-body">{option.label}</span>
                      {option.ticket ? (
                        <TicketDetail item={option.ticket} signedIn={roles !== undefined} />
                      ) : (
                        option.detail && <span className="text-small text-muted-foreground">{option.detail}</span>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        {errors.length > 0 && (
          <div className="border-t px-4 py-2 text-small text-destructive">
            {errors.map((e) => (
              <p key={e}>{e}</p>
            ))}
          </div>
        )}
        <div role="status" className="sr-only">
          {status}
        </div>
      </div>
    </div>
  )
}

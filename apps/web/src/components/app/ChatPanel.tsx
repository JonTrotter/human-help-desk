import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth-api'
import { personaByHandle } from '@/lib/bot-personas'
import {
  CHAT_MESSAGES as M,
  ChatHttpError,
  MAX_CHARS,
  chatCountText,
  chatLength,
  clearChat,
  fetchChat,
  readChatStream,
  sendChatMessage,
  type ChatMessage,
  type Refusal,
} from '@/lib/chat-api'
import { chatDraft } from '@/lib/chat-to-ticket'
import type { KbArticle } from '@/lib/kb-api'
import { KB_CATEGORIES } from '@/lib/kb-editor-api'
import { recordFixedIt } from '@/lib/kb-feedback'
import { useMe } from '@/lib/use-me'
import { cn } from '@/lib/utils'

type Load = { status: 'loading' } | { status: 'error' } | { status: 'forbidden' } | { status: 'ok'; available: boolean }

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, [tabindex]:not([tabindex="-1"])'

function hhmm(iso: string) {
  const d = new Date(iso)
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`
}

function personaName(handle: string | null) {
  return (handle && personaByHandle(handle)?.name) || 'Agent'
}

/** The caption that replaces "AI-generated" for a refusal (AC-010-20, AC-010-38), or null. */
function refusalCaption(r: Refusal): string | null {
  if (r === 'user_daily') return M.userDaily
  if (r === 'paused') return M.paused
  if (r === 'screened') return M.screened
  if (r === 'withheld') return M.withheld
  return null
}

const categoryName = (slug: string) => KB_CATEGORIES.find((c) => c.slug === slug)?.name ?? slug

/** The polite announcement's count of articles (AC-010-51), or nothing. */
function articleCount(n: number) {
  if (n <= 0) return ''
  return n === 1 ? ' 1 matching Knowledge Base article.' : ` ${n} matching Knowledge Base articles.`
}

/**
 * "From the Knowledge Base" under the latest reply (AC-010-51). Titles and names are React text only. Choosing an
 * article closes the panel first, as "Turn into a ticket" does, then opens it in the same tab.
 *
 * Each article has "This fixed it" (CHG-073, AC-010-57 to AC-010-59): a press counts as a yes on the article's
 * anonymous "Was this helpful?" count, once per device, and sends nothing from the chat. The confirmation lives in
 * this card's state, so it goes with the card (start, Clear chat, unmount).
 */
function KbCard({ articles, onChoose }: { articles: KbArticle[]; onChoose: () => void }) {
  const headingId = useId()
  const [recording, setRecording] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [fixed, setFixed] = useState<{ title: string; voted: boolean } | null>(null)
  const pressing = useRef(false)
  const confirmRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (fixed) confirmRef.current?.focus()
  }, [fixed])

  async function fixedIt(article: KbArticle) {
    if (pressing.current) return
    pressing.current = true
    setFailed(null)
    setRecording(article.number)
    try {
      // Only the article number and `{"helpful":true}`, without credentials (AC-010-58).
      const voted = await recordFixedIt(article.number)
      setFixed({ title: article.title, voted })
    } catch {
      setFailed(article.number)
    } finally {
      pressing.current = false
      setRecording(null)
    }
  }

  return (
    <section aria-labelledby={headingId} className="mt-1 w-full max-w-[85%] rounded-md border p-3">
      <h3 id={headingId} className="text-label">
        {M.kbHeading}
      </h3>
      <p className="text-caption text-muted-foreground">{M.kbCaption}</p>
      <ul className="mt-2 space-y-2">
        {articles.map((a) => (
          <li key={a.number}>
            <Link
              to={`/kb/${encodeURIComponent(a.number)}`}
              onClick={onChoose}
              className="inline-flex min-h-6 min-w-6 items-center break-words text-label text-primary underline"
            >
              {a.title}
            </Link>
            <p className="text-caption text-muted-foreground">
              <span className="text-mono">{a.number}</span> · {categoryName(a.category)}
            </p>
            {!fixed && (
              <div className="mt-1 space-y-1">
                <Button type="button" variant="secondary" disabled={recording !== null} onClick={() => void fixedIt(a)}>
                  {recording === a.number ? M.recording : M.fixedIt}
                  <span className="sr-only">: {a.title}</span>
                </Button>
                {failed === a.number && (
                  <p role="alert" className="text-small text-danger">
                    {M.fixedFailed}
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {fixed && (
        <p ref={confirmRef} tabIndex={-1} className="mt-2 text-small focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2">
          Glad “{fixed.title}” fixed it.{fixed.voted && <> {M.counted}</>}
        </p>
      )}
    </section>
  )
}

/** One message (AC-010-20). Bodies are React text only: never HTML, Markdown or auto-links. */
function MessageItem({
  m,
  persona,
  typing,
  onRetry,
  card,
}: {
  m: ChatMessage
  persona: string | null
  typing: boolean
  onRetry?: () => void
  card?: ReactNode
}) {
  const mine = m.role === 'user'
  const caption = refusalCaption(m.refusal) ?? (mine ? null : M.aiGenerated)
  const policy = m.refusal === 'screened' || m.refusal === 'withheld'
  return (
    <li className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
      <span className="text-caption text-muted-foreground">
        <span className="text-label">{mine ? 'You' : personaName(persona)}</span>{' '}
        <time dateTime={m.createdAt} className="text-mono">
          {hhmm(m.createdAt)}
        </time>
      </span>
      <div className={cn('max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-body', mine ? 'bg-secondary' : 'border bg-card')}>
        {typing && !m.body ? <span className="text-muted-foreground">{M.typing}</span> : m.body}
      </div>
      {caption && (
        <span className="text-caption text-muted-foreground">
          {caption}
          {policy && (
            <>
              {' '}
              <a href="/legal/content-policy" className="underline underline-offset-2">
                Content Policy
              </a>
            </>
          )}
        </span>
      )}
      {m.status === 'stopped' && <span className="text-caption text-muted-foreground">{M.stopped}</span>}
      {m.status === 'failed' && (
        <span className="flex items-center gap-2 text-caption text-muted-foreground">
          {M.interrupted}
          {onRetry && (
            <Button variant="ghost" size="default" onClick={onRetry}>
              Retry
            </Button>
          )}
        </span>
      )}
      {card}
    </li>
  )
}

export function ChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe()
  const location = useLocation()
  const navigate = useNavigate()
  const here = location.pathname + location.search
  const titleId = useId()
  const fieldId = useId()
  const errorId = useId()
  const helperId = useId()
  const countId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const clearRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const atBottom = useRef(true)
  const abortRef = useRef<AbortController | null>(null)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [persona, setPersona] = useState<string | null>(null)
  // The latest reply's Knowledge Base matches (AC-010-51): from GET on load and from each `end`.
  const [articles, setArticles] = useState<KbArticle[]>([])
  const [text, setText] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [alert, setAlert] = useState<{ text: string; signIn?: boolean } | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [announce, setAnnounce] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [clearError, setClearError] = useState(false)
  const [reload, setReload] = useState(0)

  const canChat = !!me && (me.roles.includes('user') || me.roles.includes('employee'))

  useEffect(() => {
    if (!open || !canChat) return
    const ctrl = new AbortController()
    setLoad({ status: 'loading' })
    fetchChat(ctrl.signal)
      .then((c) => {
        setMessages(c.conversation?.messages ?? [])
        setPersona(c.conversation?.persona ?? null)
        setArticles(c.conversation?.articles ?? [])
        setLoad({ status: 'ok', available: c.available })
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setLoad(e instanceof ChatHttpError && e.status === 403 ? { status: 'forbidden' } : { status: 'error' })
      })
    return () => ctrl.abort()
  }, [open, canChat, reload])

  // Focus moves in on open: the message field when shown, otherwise the first control (AC-010-18).
  const ready = me !== undefined && (!canChat || load.status !== 'loading')
  useEffect(() => {
    if (!open || !ready) return
    const first = fieldRef.current ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
  }, [open, ready])

  // Crossing the limit is announced once through the panel's one live region (AC-010-61). Coming back under says
  // nothing, but empties the region if it still holds that line, so a second crossing is heard again.
  const over = chatLength(text) > MAX_CHARS
  const wasOver = useRef(false)
  useEffect(() => {
    if (over && !wasOver.current) setAnnounce(M.overLimit)
    else if (!over && wasOver.current) setAnnounce((a) => (a === M.overLimit ? '' : a))
    wasOver.current = over
  }, [over])

  useEffect(() => {
    if (atBottom.current && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages])

  const send = useCallback(
    async (body: string) => {
      const trimmed = body.trim()
      if (!trimmed || chatLength(trimmed) > MAX_CHARS) {
        setFieldError(trimmed ? M.tooLong : M.typeFirst)
        fieldRef.current?.focus()
        return
      }
      setFieldError(null)
      setAlert(null)
      const ctrl = new AbortController()
      abortRef.current = ctrl
      setStreaming(true)
      let agentId = ''
      let name = personaName(persona)
      let ended = false
      try {
        const stream = await sendChatMessage(trimmed, ctrl.signal)
        ended = await readChatStream(stream, (e) => {
          if (e.type === 'start') {
            agentId = e.agentMessage.id
            name = personaName(e.persona)
            setPersona(e.persona)
            setText('')
            setArticles([])
            setMessages((ms) => [...ms, e.userMessage, e.agentMessage])
          } else if (e.type === 'delta') {
            setMessages((ms) => ms.map((m) => (m.id === agentId ? { ...m, body: m.body + e.text } : m)))
          } else {
            setMessages((ms) => ms.map((m) => (m.id === agentId ? { ...m, body: e.body, status: e.status, refusal: e.refusal } : m)))
            const said = refusalCaption(e.refusal) ?? e.body
            const found = e.articles ?? []
            setArticles(found)
            setAnnounce(`${name} replied: ${said}${articleCount(found.length)}`)
          }
        })
      } catch (e: unknown) {
        if (!agentId) {
          if (e instanceof ChatHttpError && (e.status === 429 || e.status === 409)) setAlert({ text: e.message || M.sendError })
          else if (e instanceof ChatHttpError && e.status === 401) setAlert({ text: M.signedOutSend, signIn: true })
          else if (!ctrl.signal.aborted) setAlert({ text: M.sendError })
        }
      } finally {
        if (agentId && !ended) {
          const status = ctrl.signal.aborted ? 'stopped' : 'failed'
          setMessages((ms) => ms.map((m) => (m.id === agentId ? { ...m, status } : m)))
        }
        abortRef.current = null
        setStreaming(false)
      }
    },
    [persona],
  )

  async function confirmClear() {
    try {
      await clearChat()
      setMessages([])
      setPersona(null)
      setArticles([])
      setConfirming(false)
      setClearError(false)
      setAnnounce(M.cleared)
      setTimeout(() => fieldRef.current?.focus(), 0)
    } catch {
      setClearError(true)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !dialogRef.current) return
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    if (items.length === 0) return
    const [first, last] = [items[0], items[items.length - 1]]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  if (!open) return null

  const lastFailed = [...messages].reverse().find((m) => m.role === 'agent')
  const retryText = (id: string) => {
    const i = messages.findIndex((m) => m.id === id)
    return i > 0 ? messages[i - 1].body : ''
  }

  let body: ReactNode
  if (me === undefined || (canChat && load.status === 'loading')) {
    body = (
      <div data-testid="chat-loading" className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        ))}
      </div>
    )
  } else if (me === null) {
    body = (
      <p className="text-body">
        {M.signedOut}{' '}
        <a href={loginUrl(here)} className="text-primary underline">
          Sign In
        </a>
      </p>
    )
  } else if (!canChat || load.status === 'forbidden') {
    body = (
      <div>
        <p className="text-label">{M.noAccess}</p>
        <p className="mt-1 text-small text-muted-foreground">{M.needsRole}</p>
      </div>
    )
  } else if (load.status === 'error') {
    body = (
      <div>
        <p role="alert" className="text-body">
          {M.loadError}
        </p>
        <Button variant="secondary" className="mt-3" onClick={() => setReload((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  } else if (load.status === 'ok') {
    const invalid = !!fieldError
    const draft = streaming || confirming ? null : chatDraft(messages)
    const last = messages[messages.length - 1]
    const cardFor = last?.role === 'agent' && articles.length > 0 ? last.id : null
    body = (
      <>
        {messages.length === 0 ? (
          <div>
            <p className="text-label">{M.empty}</p>
            <p className="mt-1 text-small text-muted-foreground">{M.emptyHelp}</p>
          </div>
        ) : (
          <ol
            ref={listRef}
            aria-label="Messages"
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto"
            onScroll={(e) => {
              const el = e.currentTarget
              atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
            }}
          >
            {messages.map((m) => (
              <MessageItem
                key={m.id}
                m={m}
                persona={persona}
                typing={streaming && m.status === 'streaming'}
                onRetry={m.status === 'failed' && m.id === lastFailed?.id && !streaming ? () => void send(retryText(m.id)) : undefined}
                card={m.id === cardFor ? <KbCard articles={articles} onChoose={onClose} /> : undefined}
              />
            ))}
          </ol>
        )}
        {draft && (
          // AC-010-46: no request; the draft travels only in navigation state, and the chat stays as it was.
          <div className="mt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onClose()
                navigate('/tickets/new', { state: { chatDraft: draft } })
              }}
            >
              {M.turnIntoTicket}
            </Button>
          </div>
        )}
        {!load.available ? (
          <div className="mt-4">
            <p className="text-label">{M.unavailable}</p>
            <p className="mt-1 text-small text-muted-foreground">
              {M.unavailableHelp}{' '}
              <Link to="/tickets/new" className="text-primary underline">
                Submit a Ticket
              </Link>
            </p>
          </div>
        ) : (
          <form
            className="mt-4 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!streaming) void send(text)
            }}
          >
            {alert && (
              <p role="alert" className="rounded-md border border-destructive px-3 py-2 text-small">
                {alert.text}{' '}
                {alert.signIn && (
                  <a href={loginUrl(here)} className="text-primary underline">
                    Sign In
                  </a>
                )}
              </p>
            )}
            <label htmlFor={fieldId} className="text-label">
              Message
            </label>
            <textarea
              id={fieldId}
              ref={fieldRef}
              value={text}
              rows={3}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? `${errorId} ${countId} ${helperId}` : `${countId} ${helperId}`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  if (!streaming) void send(text)
                }
              }}
              className={cn('w-full rounded-md border bg-card px-3 py-2 text-body', invalid ? 'border-destructive' : 'border-input')}
            />
            {invalid && (
              <p id={errorId} className="text-small text-destructive">
                {fieldError}
              </p>
            )}
            <p id={countId} className={`text-caption ${over ? 'text-destructive' : 'text-muted-foreground'}`}>
              {chatCountText(chatLength(text))}
            </p>
            <p id={helperId} className="text-caption text-muted-foreground">
              {M.helper}
            </p>
            <div className="flex justify-end">
              {streaming ? (
                <Button type="button" variant="secondary" onClick={() => abortRef.current?.abort()}>
                  Stop
                </Button>
              ) : (
                <Button type="submit">Send</Button>
              )}
            </div>
          </form>
        )}
      </>
    )
  }

  return (
    <div className="fixed inset-0 z-50">
      <div data-testid="chat-scrim" aria-hidden className="absolute inset-0 bg-foreground/40" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="absolute inset-0 flex flex-col bg-background p-4 shadow-[var(--shadow-sm)] md:left-auto md:w-[var(--layout-sheet-width)] motion-safe:animate-in motion-safe:slide-in-from-right motion-safe:duration-200"
      >
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <h2 id={titleId} className="text-h3">
              {M.title}
            </h2>
            <p className="text-caption text-muted-foreground">{M.queue}</p>
            {persona && personaByHandle(persona) && (
              <p className="text-caption text-muted-foreground">
                Your agent:{' '}
                <Link to={`/bots/${persona}`} className="text-primary underline">
                  {personaName(persona)}
                </Link>
              </p>
            )}
          </div>
          {canChat && load.status === 'ok' && messages.length > 0 && !confirming && (
            <Button ref={clearRef} variant="ghost" onClick={() => setConfirming(true)}>
              Clear chat
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Close chat" onClick={onClose}>
            <X aria-hidden className="size-4" />
          </Button>
        </div>
        {confirming && (
          <div className="mt-3 rounded-md border p-3">
            <p className="text-small">{M.clearConfirm}</p>
            {clearError && (
              <p role="alert" className="mt-1 text-small text-destructive">
                {M.clearError}
              </p>
            )}
            <div className="mt-2 flex gap-2">
              <Button variant="destructive" onClick={() => void confirmClear()}>
                Clear chat
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setConfirming(false)
                  setClearError(false)
                  setTimeout(() => clearRef.current?.focus(), 0)
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
        <div className="mt-4 flex min-h-0 flex-1 flex-col">{body}</div>
        <p aria-live="polite" className="sr-only">
          {announce}
        </p>
      </div>
    </div>
  )
}

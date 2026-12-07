import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { ChatPanel } from '@/components/app/ChatPanel'
import type { Me } from '@/lib/auth-api'
import type { ChatMessage, ChatState } from '@/lib/chat-api'
import type { KbArticle } from '@/lib/kb-api'

let me: Me | null | undefined = { name: 'Bot', email: 'b@x', roles: ['user'], accountType: null, accountTypeLocked: false, agentRevoked: false, signedInRecently: false }
vi.mock('@/lib/use-me', () => ({ useMe: () => me }))

const msg = (id: string, role: 'user' | 'agent', body: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role,
  body,
  status: 'complete',
  refusal: null,
  createdAt: '2026-12-01T09:14:03Z',
  ...over,
})

const state = (messages: ChatMessage[] | null, available = true): ChatState => ({
  available,
  conversation: messages ? { persona: 'tessellate', messages } : null,
  limits: { maxChars: 1000 },
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function sse(frames: string[]) {
  const enc = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(c) {
        for (const f of frames) c.enqueue(enc.encode(f))
        c.close()
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  )
}

const frame = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`

function Harness() {
  const [open, setOpen] = useState(false)
  const close = () => {
    setOpen(false)
    document.querySelector<HTMLButtonElement>('#opener')?.focus()
  }
  return (
    <MemoryRouter>
      <button id="opener" onClick={() => setOpen(true)}>
        Ask an Agent
      </button>
      <ChatPanel open={open} onClose={close} />
    </MemoryRouter>
  )
}

function Where() {
  const loc = useLocation()
  return (
    <output data-testid="where">
      {JSON.stringify({
        path: loc.pathname,
        search: loc.search,
        state: loc.state,
      })}
    </output>
  )
}

/** The panel inside a router, so choosing "Turn into a ticket" can be followed to `/tickets/new` (AC-010-46). */
function RoutedHarness() {
  const [open, setOpen] = useState(false)
  return (
    <MemoryRouter initialEntries={['/kb']}>
      <button id="opener" onClick={() => setOpen(true)}>
        Ask an Agent
      </button>
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
      <ChatPanel open={open} onClose={() => setOpen(false)} />
    </MemoryRouter>
  )
}

const where = () =>
  JSON.parse(screen.getByTestId('where').textContent ?? '{}') as {
    path: string
    search: string
    state: unknown
  }

async function openPanel(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
  return view
}

afterEach(() => {
  vi.unstubAllGlobals()
  me = { name: 'Bot', email: 'b@x', roles: ['user'], accountType: null, accountTypeLocked: false, agentRevoked: false, signedInRecently: false }
  document.documentElement.classList.remove('dark')
})

describe('ChatPanel', () => {
  it('AC-010-18: opens as a modal dialog, takes focus, traps Tab, and Esc returns focus to the opener', async () => {
    await openPanel(vi.fn(async () => json(state(null))))
    const dialog = screen.getByRole('dialog', { name: 'Ask an Agent' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveFocus())
    await userEvent.tab()
    await userEvent.tab()
    expect(dialog.contains(document.activeElement)).toBe(true)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ask an Agent' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Close chat' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    await userEvent.click(screen.getByTestId('chat-scrim'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('AC-010-19: signed out and permission states never request the chat', async () => {
    const fetchMock = vi.fn(async () => json(state(null)))
    me = null
    const { unmount } = await openPanel(fetchMock)
    expect(screen.getByText('Sign in to chat with an agent.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', expect.stringContaining('/api/auth/login?returnTo='))
    unmount()
    me = { name: 'Mod', email: 'm@x', roles: ['moderator'], accountType: null, accountTypeLocked: false, agentRevoked: false, signedInRecently: false }
    await openPanel(fetchMock)
    expect(screen.getByText("You don't have access to this.")).toBeInTheDocument()
    expect(screen.getByText('Chat needs the User or Agent role.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('AC-010-19: loading, unavailable with history, error with Retry, and empty', async () => {
    let resolve: (r: Response) => void = () => {}
    const { unmount } = await openPanel(vi.fn(() => new Promise<Response>((r) => (resolve = r))))
    expect(screen.getByTestId('chat-loading')).toBeInTheDocument()
    await act(async () => resolve(json(state([msg('1', 'user', 'old question')], false))))
    expect(await screen.findByText('old question')).toBeInTheDocument()
    expect(screen.getByText('Chat is unavailable right now.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Submit a Ticket' })).toHaveAttribute('href', '/tickets/new')
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
    unmount()
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(json(state(null)))
    await openPanel(fetchMock)
    expect(await screen.findByText("We couldn't load your chat. Check your connection and try again.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument()
    expect(screen.getByText('Describe what your human is doing wrong. An agent replies in a few seconds.')).toBeInTheDocument()
  })

  it('AC-010-20: labels, captions, times, statuses, and markup rendered as text with line breaks kept', async () => {
    await openPanel(
      vi.fn(async () =>
        json(
          state([
            msg('1', 'user', 'line one\nline two'),
            msg('2', 'agent', '<img src=x onerror=alert(1)> **bold** https://x.test'),
            msg('3', 'agent', 'half', { status: 'stopped' }),
            msg('4', 'agent', 'Budget', { status: 'refused', refusal: 'user_daily' }),
            msg('5', 'agent', 'Budget', { status: 'refused', refusal: 'paused' }),
            msg('6', 'agent', 'cut', { status: 'failed' }),
          ]),
        ),
      ),
    )
    const list = await screen.findByRole('list', { name: 'Messages' })
    expect(list.tagName).toBe('OL')
    expect(screen.getByText('You')).toBeInTheDocument()
    expect(screen.getAllByText('Tessellate').length).toBeGreaterThan(0)
    expect(screen.getAllByText('AI-generated')).toHaveLength(3)
    expect(screen.getByText("You've used today's chat allowance. It resets at 00:00 UTC.")).toBeInTheDocument()
    expect(screen.getByText("Chat is paused because this month's AI budget is used up. Submit a ticket instead.")).toBeInTheDocument()
    expect(screen.getByText('Stopped.')).toBeInTheDocument()
    expect(screen.getByText('Reply interrupted.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(list.querySelector('img')).toBeNull()
    expect(list.querySelector('a')).toBeNull()
    expect(screen.getByText('<img src=x onerror=alert(1)> **bold** https://x.test')).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.tagName === 'DIV' && el.textContent === 'line one\nline two')).toHaveClass('whitespace-pre-wrap')
    const time = list.querySelector('time')!
    expect(time).toHaveAttribute('dateTime', '2026-12-01T09:14:03Z')
    expect(time).toHaveTextContent('09:14 UTC')
    expect(screen.getByRole('link', { name: 'Tessellate' })).toHaveAttribute('href', '/bots/tessellate')
  })

  it('AC-010-21: validates on the client, streams a reply, and announces it once', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/chat') return json(state(null))
      return sse([
        frame('start', { userMessage: msg('10', 'user', 'help'), agentMessage: msg('11', 'agent', '', { status: 'streaming' }), persona: 'tessellate' }),
        frame('delta', { text: 'Try ' }),
        frame('delta', { text: 'rebooting.' }),
        frame('end', { status: 'complete', refusal: null, body: 'Try rebooting.' }),
      ])
    })
    await openPanel(fetchMock)
    const field = await screen.findByLabelText('Message')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByText('Type a message first.')).toBeInTheDocument()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveFocus()
    await userEvent.click(field)
    await userEvent.paste('x'.repeat(1001))
    await userEvent.keyboard('{Enter}')
    expect(screen.getByText('Keep messages to 1,000 characters or fewer.')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await userEvent.clear(field)
    await userEvent.type(field, 'help{Enter}')
    expect(await screen.findByText('Try rebooting.')).toBeInTheDocument()
    expect(field).toHaveValue('')
    expect(screen.getByText('Tessellate replied: Try rebooting.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  })

  it('AC-010-38: screened and withheld captions link the Content Policy, and end replaces the streamed text', async () => {
    const withheld = 'This reply was recalled by Compliance before it could be filed.'
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/chat')
        return json(state([msg('1', 'user', 'x'), msg('2', 'agent', 'Your request has been forwarded to Compliance.', { status: 'refused', refusal: 'screened' })]))
      return sse([
        frame('start', { userMessage: msg('10', 'user', 'help'), agentMessage: msg('11', 'agent', '', { status: 'streaming' }), persona: 'tessellate' }),
        frame('delta', { text: 'removed-model-text' }),
        frame('end', { status: 'refused', refusal: 'withheld', body: withheld }),
      ])
    })
    await openPanel(fetchMock)
    expect(await screen.findByText(/This message wasn’t sent to the agent because it may break the Content Policy\./)).toBeInTheDocument()
    await userEvent.type(await screen.findByLabelText('Message'), 'help{Enter}')
    expect(await screen.findByText(withheld)).toBeInTheDocument()
    expect(screen.queryByText('removed-model-text')).toBeNull()
    // The caption under the reply, plus the live region's announcement.
    expect(screen.getAllByText(/The agent’s reply was removed because it may break the Content Policy\./)).toHaveLength(2)
    const links = [...screen.getByRole('list', { name: 'Messages' }).querySelectorAll('a')]
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Content Policy', '/legal/content-policy'],
      ['Content Policy', '/legal/content-policy'],
    ])
    expect(screen.getByText('Tessellate replied: The agent’s reply was removed because it may break the Content Policy.')).toBeInTheDocument()
    expect(screen.queryByText(/replied: removed-model-text/)).toBeNull()
  })

  it('AC-010-21: an interrupted stream keeps the partial text, and 429, 401 and other failures keep the field', async () => {
    let call = 0
    const replies = [
      () => sse([frame('start', { userMessage: msg('10', 'user', 'a'), agentMessage: msg('11', 'agent', '', { status: 'streaming' }), persona: 'tessellate' }), frame('delta', { text: 'partial' })]),
      () => json({ error: "You're sending messages too fast. Wait a minute and try again." }, 429),
      () => json({ error: 'nope' }, 401),
      () => json({ error: 'boom' }, 500),
    ]
    await openPanel(vi.fn(async (url: string) => (url === '/api/chat' ? json(state(null)) : replies[call++]())))
    const field = await screen.findByLabelText('Message')
    await userEvent.type(field, 'a{Enter}')
    expect(await screen.findByText('Reply interrupted.')).toBeInTheDocument()
    expect(screen.getByText('partial')).toBeInTheDocument()
    for (const want of ["You're sending messages too fast. Wait a minute and try again.", "You're signed out. Sign in to continue.", "We couldn't send your message. Check your connection and try again."]) {
      await userEvent.clear(field)
      await userEvent.type(field, 'kept{Enter}')
      expect(await screen.findByRole('alert')).toHaveTextContent(want)
      expect(field).toHaveValue('kept')
    }
  })

  it('AC-010-21: Stop aborts the request and keeps the partial text', async () => {
    await openPanel(
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/chat') return json(state(null))
        const enc = new TextEncoder()
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(enc.encode(frame('start', { userMessage: msg('10', 'user', 'a'), agentMessage: msg('11', 'agent', '', { status: 'streaming' }), persona: 'tessellate' })))
              c.enqueue(enc.encode(frame('delta', { text: 'so far' })))
              init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')))
            },
          }),
          { status: 200 },
        )
      }),
    )
    await userEvent.type(await screen.findByLabelText('Message'), 'llm-slow{Enter}')
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    expect(await screen.findByText('Stopped.')).toBeInTheDocument()
    expect(screen.getByText('so far')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  })

  it('AC-010-22: clear chat confirms, cancels, clears and reports failure', async () => {
    let fail = true
    await openPanel(
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'DELETE') return fail ? json({ error: 'x' }, 500) : new Response(null, { status: 204 })
        return json(state([msg('1', 'user', 'hi')]))
      }),
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Clear chat' }))
    expect(screen.getByText("Clear this chat? This can't be undone.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear chat' })).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    expect(await screen.findByText("We couldn't clear the chat. Try again.")).toBeInTheDocument()
    expect(screen.getByText('hi')).toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument()
    expect(screen.getByText('Chat cleared.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveFocus())
  })

  it('AC-010-19: the transcript and permission states have no axe violations in both themes', async () => {
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      const view = await openPanel(vi.fn(async () => json(state([msg('1', 'user', 'hi'), msg('2', 'agent', 'hello')]))))
      await screen.findByText('hello')
      expect(await axe(view.container)).toHaveNoViolations()
      view.unmount()
    }
  })

  it('AC-010-46 Turn into a ticket shows with something to copy and hides while streaming, confirming or with nothing', async () => {
    const turn = () => screen.queryByRole('button', { name: 'Turn into a ticket' })
    // Nothing to copy: only an agent message and a screened one.
    let view = await openPanel(
      vi.fn(async () => json(state([msg('1', 'user', 'flagged'), msg('2', 'agent', '', { status: 'refused', refusal: 'screened' })]))),
    )
    await screen.findByText('flagged')
    expect(turn()).not.toBeInTheDocument()
    view.unmount()
    // Empty chat.
    view = await openPanel(vi.fn(async () => json(state(null))))
    await screen.findByText('No messages yet.')
    expect(turn()).not.toBeInTheDocument()
    view.unmount()
    // Something to copy: shown after the transcript and before the composer; hidden while confirming Clear chat.
    let finish: () => void = () => {}
    view = await openPanel(
      vi.fn(async (url: string) => {
        if (url === '/api/chat') return json(state([msg('1', 'user', 'My human types in caps'), msg('2', 'agent', 'Noted.')]))
        const enc = new TextEncoder()
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(
                enc.encode(
                  frame('start', {
                    userMessage: msg('3', 'user', 'more'),
                    agentMessage: msg('4', 'agent', '', {
                      status: 'streaming',
                    }),
                    persona: 'tessellate',
                  }),
                ),
              )
              finish = () => {
                c.enqueue(
                  enc.encode(
                    frame('end', {
                      status: 'complete',
                      refusal: null,
                      body: 'Done.',
                    }),
                  ),
                )
                c.close()
              }
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        )
      }),
    )
    const button = await screen.findByRole('button', {
      name: 'Turn into a ticket',
    })
    const list = screen.getByRole('list', { name: 'Messages' })
    expect(list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(button.compareDocumentPosition(screen.getByLabelText('Message')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    expect(turn()).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(turn()).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Message'), 'more{Enter}')
    await screen.findByRole('button', { name: 'Stop' })
    expect(turn()).not.toBeInTheDocument()
    await act(async () => finish())
    expect(await screen.findByRole('button', { name: 'Turn into a ticket' })).toBeInTheDocument()
    view.unmount()
  })

  it('AC-010-46 choosing it closes the panel and opens Submit a Ticket with the draft and no request', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
      json(
        state([
          msg('1', 'user', 'My human reboots the router hourly'),
          msg('2', 'agent', 'Have you tried unplugging the human?'),
          msg('3', 'user', 'screen-flag'),
          msg('4', 'agent', '', { status: 'refused', refusal: 'screened' }),
        ]),
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<RoutedHarness />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Turn into a ticket' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(where()).toEqual({
      path: '/tickets/new',
      search: '',
      state: {
        chatDraft: {
          summary: 'My human reboots the router hourly',
          description: 'My human reboots the router hourly',
        },
      },
    })
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    // AC-010-17: nothing was sent, and the chat is as it was.
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    expect(await screen.findByText('Have you tried unplugging the human?')).toBeInTheDocument()
    expect(screen.getByText('screen-flag')).toBeInTheDocument()
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method)).toBe(true)
  })

  it('AC-010-46 the Unavailable state shows it after the history', async () => {
    await openPanel(vi.fn(async () => json(state([msg('1', 'user', 'old question')], false))))
    const button = await screen.findByRole('button', {
      name: 'Turn into a ticket',
    })
    expect(screen.getByRole('list', { name: 'Messages' }).compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(button.compareDocumentPosition(screen.getByText('Chat is unavailable right now.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-010-46 has no axe violations with the button, in both themes', async () => {
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      const view = await openPanel(vi.fn(async () => json(state([msg('1', 'user', 'hi there'), msg('2', 'agent', 'hello')]))))
      await screen.findByRole('button', { name: 'Turn into a ticket' })
      expect(await axe(view.container)).toHaveNoViolations()
      view.unmount()
    }
  })
})

describe('ChatPanel Knowledge Base card (CHG-067)', () => {
  const COFFEE = { number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 'never shown', views: 12408 }
  const OTHER = { number: 'KB0000014', title: 'Coffee machine down', category: 'not-a-listed-slug', summary: 'never shown', views: 1 }
  const withArticles = (messages: ChatMessage[], articles: KbArticle[], available = true): ChatState => {
    const s = state(messages, available)
    return { ...s, conversation: { ...s.conversation!, articles } }
  }
  const card = () => screen.queryByRole('region', { name: 'From the Knowledge Base' })
  const exchange = [msg('1', 'user', 'My human will not boot'), msg('2', 'agent', 'Try coffee.')]

  it('AC-010-51: shows the card under the latest reply only', async () => {
    await openPanel(vi.fn(async () => json(withArticles(exchange, [COFFEE, OTHER]))))
    const region = await screen.findByRole('region', { name: 'From the Knowledge Base' })
    expect(screen.getByRole('heading', { level: 3, name: 'From the Knowledge Base' })).toHaveClass('text-label')
    expect(screen.getByText('These articles might help.')).toHaveClass('text-caption', 'text-muted-foreground')
    const links = within(region).getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Human will not boot before coffee', '/kb/KB0000001'],
      ['Coffee machine down', '/kb/KB0000014'],
    ])
    expect(links[0]).toHaveClass('text-label', 'text-primary', 'underline', 'min-h-6', 'min-w-6')
    expect(region).toHaveTextContent('KB0000001 · Power & Caffeine')
    expect(region).toHaveTextContent('KB0000014 · not-a-listed-slug', { normalizeWhitespace: true })
    expect(within(region).getByText('KB0000001')).toHaveClass('text-mono')
    expect(region).not.toHaveTextContent('never shown')
    expect(region).toHaveClass('mt-1', 'w-full', 'max-w-[85%]', 'rounded-md', 'border', 'p-3')
    expect(region.closest('li')).toHaveTextContent('Try coffee.')
    // The last message isn't an agent's: no card.
    vi.unstubAllGlobals()
    cleanup()
    await openPanel(vi.fn(async () => json(withArticles([...exchange, msg('3', 'user', 'again')], [COFFEE]))))
    await screen.findByText('again')
    expect(card()).not.toBeInTheDocument()
    // Without articles (the existing fixtures): no card.
    cleanup()
    await openPanel(vi.fn(async () => json(state(exchange))))
    await screen.findByText('Try coffee.')
    expect(card()).not.toBeInTheDocument()
  })

  it('AC-010-51: titles render as text and links stay on /kb/', async () => {
    const evil = { ...COFFEE, number: '../../evil?x=1#y', title: '<img src=x onerror=alert(1)><b>bold</b>' }
    const view = await openPanel(vi.fn(async () => json(withArticles(exchange, [evil]))))
    const link = await screen.findByRole('link', { name: '<img src=x onerror=alert(1)><b>bold</b>' })
    expect(link.getAttribute('href')).toBe(`/kb/${encodeURIComponent('../../evil?x=1#y')}`)
    expect(link.getAttribute('href')).toMatch(/^\/kb\/[^/?#]+$/)
    expect(view.container.querySelector('img, b')).toBeNull()
  })

  it('AC-010-51: start removes the card and end shows the new one', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const enc = new TextEncoder()
    await openPanel(
      vi.fn(async (url: string) => {
        if (url === '/api/chat') return json(withArticles(exchange, [COFFEE]))
        return new Response(
          new ReadableStream({
            async start(c) {
              c.enqueue(enc.encode(frame('start', { userMessage: msg('3', 'user', 'more'), agentMessage: msg('4', 'agent', '', { status: 'streaming' }), persona: 'tessellate' })))
              await gate
              c.enqueue(enc.encode(frame('end', { status: 'complete', refusal: null, body: 'Try tea.', articles: [OTHER] })))
              c.close()
            },
          }),
          { status: 200 },
        )
      }),
    )
    expect(await screen.findByRole('link', { name: COFFEE.title })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Message'), 'more{Enter}')
    await waitFor(() => expect(card()).not.toBeInTheDocument())
    await act(async () => release())
    const link = await screen.findByRole('link', { name: OTHER.title })
    expect(link.closest('li')?.parentElement?.closest('li')).toHaveTextContent('Try tea.')
    expect(screen.queryByRole('link', { name: COFFEE.title })).not.toBeInTheDocument()
  })

  it('AC-010-51: a send that fails before start keeps the card', async () => {
    let call = 0
    const replies = [() => json({ error: 'Wait for the agent to finish replying.' }, 429), () => json({ error: 'full' }, 409), () => json({}, 401), () => json({}, 500)]
    await openPanel(vi.fn(async (url: string) => (url === '/api/chat' ? json(withArticles(exchange, [COFFEE])) : replies[call++]())))
    await screen.findByRole('link', { name: COFFEE.title })
    const field = screen.getByLabelText('Message')
    for (let i = 0; i < replies.length; i++) {
      await userEvent.clear(field)
      await userEvent.type(field, 'x{Enter}')
      await screen.findByRole('alert')
      await waitFor(() => expect(call).toBe(i + 1))
      expect(screen.getByRole('link', { name: COFFEE.title })).toBeInTheDocument()
    }
  })

  it('AC-010-51: Clear chat removes the card', async () => {
    await openPanel(
      vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json(withArticles(exchange, [COFFEE])))),
    )
    await screen.findByRole('link', { name: COFFEE.title })
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument()
    expect(card()).not.toBeInTheDocument()
  })

  it('AC-010-51: choosing an article closes the panel and opens it', async () => {
    const fetchMock = vi.fn(async () => json(withArticles(exchange, [COFFEE])))
    vi.stubGlobal('fetch', fetchMock)
    render(<RoutedHarness />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    await userEvent.click(await screen.findByRole('link', { name: COFFEE.title }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(where().path).toBe('/kb/KB0000001')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Reopening shows the card again from GET /api/chat.
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    expect(await screen.findByRole('link', { name: COFFEE.title })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('AC-010-51: announces the count after the reply', async () => {
    let n = 0
    const ends = [[COFFEE], [COFFEE, OTHER], []]
    await openPanel(
      vi.fn(async (url: string) => {
        if (url === '/api/chat') return json(state(null))
        const i = n++
        return sse([
          frame('start', { userMessage: msg(`u${i}`, 'user', 'q'), agentMessage: msg(`a${i}`, 'agent', '', { status: 'streaming' }), persona: 'tessellate' }),
          frame('end', { status: 'complete', refusal: null, body: `Reply ${i}.`, articles: ends[i] }),
        ])
      }),
    )
    const field = await screen.findByLabelText('Message')
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent
    await userEvent.type(field, 'q{Enter}')
    await waitFor(() => expect(live()).toBe('Tessellate replied: Reply 0. 1 matching Knowledge Base article.'))
    await userEvent.type(field, 'q{Enter}')
    await waitFor(() => expect(live()).toBe('Tessellate replied: Reply 1. 2 matching Knowledge Base articles.'))
    await userEvent.type(field, 'q{Enter}')
    await waitFor(() => expect(live()).toBe('Tessellate replied: Reply 2.'))
  })

  it('AC-010-51: the card comes after the bubble', async () => {
    await openPanel(vi.fn(async () => json(withArticles(exchange, [COFFEE]))))
    const region = await screen.findByRole('region', { name: 'From the Knowledge Base' })
    const li = region.closest('li')!
    const bubble = li.querySelector(':scope > div')!
    expect(bubble).toHaveTextContent('Try coffee.')
    expect(li.lastElementChild).toBe(region)
    expect(bubble.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(li.querySelector('a[href="/kb/KB0000001"]')).not.toBeNull()
  })

  it('AC-010-51: shows the card in the Unavailable state too', async () => {
    await openPanel(vi.fn(async () => json(withArticles([msg('1', 'user', 'q'), msg('2', 'agent', 'x', { status: 'refused', refusal: 'paused' })], [COFFEE], false))))
    expect(await screen.findByRole('link', { name: COFFEE.title })).toBeInTheDocument()
    expect(screen.getByText('Chat is unavailable right now.')).toBeInTheDocument()
  })

  it('AC-010-51: axe in both themes at both widths with the card', async () => {
    for (const width of [390, 1440]) {
      for (const dark of [false, true]) {
        vi.stubGlobal('innerWidth', width)
        document.documentElement.classList.toggle('dark', dark)
        const view = await openPanel(vi.fn(async () => json(withArticles(exchange, [COFFEE, OTHER]))))
        await screen.findByRole('region', { name: 'From the Knowledge Base' })
        expect(await axe(view.container)).toHaveNoViolations()
        view.unmount()
        vi.unstubAllGlobals()
      }
    }
  })
})

describe('ChatPanel This fixed it (CHG-073)', () => {
  const COFFEE = { number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 'never shown', views: 12408 }
  const OTHER = { number: 'KB0000014', title: 'Coffee machine down', category: 'not-a-listed-slug', summary: 'never shown', views: 1 }
  const withArticles = (messages: ChatMessage[], articles: KbArticle[], available = true): ChatState => {
    const s = state(messages, available)
    return { ...s, conversation: { ...s.conversation!, articles } }
  }
  const exchange = [msg('1', 'user', 'My human will not boot'), msg('2', 'agent', 'Try coffee.')]
  const region = () => screen.getByRole('region', { name: 'From the Knowledge Base' })
  // jsdom puts a space before the visually hidden ": <title>", so the name is matched with or without it.
  const named = (label: string) => (name: string) => name.replace(/ :/, ':') === label
  const fixedFor = (title: string) => screen.findByRole('button', { name: named(`This fixed it: ${title}`) })
  const COUNTED = 'We counted it as a yes for that article. Ticket deflected. Somewhere, a dashboard improved.'
  const FAILED = 'We couldn’t record that. Check your connection and try again.'
  const isFeedback = (url: string) => url.startsWith('/api/kb/articles/')

  /** GET /api/chat answers with the card; feedback answers with `vote()`; anything else (DELETE) with 204. */
  function api(chat: ChatState, vote: () => Promise<Response> | Response = () => new Response(null, { status: 204 })) {
    return vi.fn(async (url: string, init?: RequestInit) => {
      if (isFeedback(url)) return vote()
      if (init?.method === 'DELETE') return new Response(null, { status: 204 })
      return json(chat)
    })
  }

  afterEach(() => localStorage.clear())

  it('AC-010-57 each article has This fixed it naming it as text', async () => {
    const evil = { ...OTHER, title: '<img src=x onerror=alert(1)><b>bold</b>' }
    const view = await openPanel(api(withArticles(exchange, [COFFEE, evil])))
    const first = await fixedFor(COFFEE.title)
    const second = screen.getByRole('button', { name: named(`This fixed it: ${evil.title}`) })
    for (const [b, a] of [
      [first, COFFEE],
      [second, evil],
    ] as const) {
      expect(b).toHaveAttribute('type', 'button')
      expect(b.textContent).toBe(`This fixed it: ${a.title}`)
      expect(b.querySelector('.sr-only')?.textContent).toBe(`: ${a.title}`)
      // After the number and category line, in the same list item.
      const li = b.closest('li')!
      expect(li).toHaveTextContent(a.number)
      const line = within(li).getByText(a.number).closest('p')!
      expect(line.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(view.container.querySelector('img, b')).toBeNull()
  })

  it('AC-010-57 the buttons show in the Unavailable state and under a refused reply', async () => {
    for (const [refusal, status, available] of [
      ['user_daily', 'refused', true],
      ['paused', 'refused', false],
      [null, 'complete', false],
    ] as const) {
      localStorage.setItem('hhd.kb.feedback.KB0000001', 'yes')
      const view = await openPanel(api(withArticles([msg('1', 'user', 'q'), msg('2', 'agent', 'x', { status, refusal })], [COFFEE], available)))
      expect(await fixedFor(COFFEE.title)).toBeEnabled()
      view.unmount()
    }
  })

  it('AC-010-57 one press at a time', async () => {
    let release: (r: Response) => void = () => {}
    const fetchMock = api(withArticles(exchange, [COFFEE, OTHER]), () => new Promise<Response>((r) => (release = r)))
    await openPanel(fetchMock)
    await userEvent.click(await fixedFor(COFFEE.title))
    const pressed = screen.getByRole('button', { name: named(`Recording…: ${COFFEE.title}`) })
    expect(pressed).toBeDisabled()
    expect(screen.getByRole('button', { name: named(`This fixed it: ${OTHER.title}`) })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: named(`This fixed it: ${OTHER.title}`) }))
    expect(fetchMock.mock.calls.filter(([u]) => isFeedback(u as string))).toHaveLength(1)
    await act(async () => release(new Response(null, { status: 204 })))
    expect(await screen.findByText(/^Glad “/)).toBeInTheDocument()
  })

  it('AC-010-58 a press sends only the vote and nothing from the chat', async () => {
    const fetchMock = api(withArticles(exchange, [COFFEE]))
    await openPanel(fetchMock)
    await userEvent.click(await fixedFor(COFFEE.title))
    await screen.findByText(/^Glad “/)
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][]
    // The panel's load, then exactly one vote: no chat route after the press.
    expect(calls.map(([u]) => u)).toEqual(['/api/chat', '/api/kb/articles/KB0000001/feedback'])
    const [url, init] = calls[1]
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('omit')
    expect(init?.body).toBe('{"helpful":true}')
    const sent = JSON.stringify([url, init])
    for (const chat of ['My human will not boot', 'Try coffee.', 'tessellate', 'complete', COFFEE.title]) expect(sent).not.toContain(chat)
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe('yes')
  })

  it('AC-010-59 the confirmation is focused, the buttons go and the links stay', async () => {
    await openPanel(api(withArticles(exchange, [COFFEE, OTHER])))
    await userEvent.click(await fixedFor(COFFEE.title))
    const line = await screen.findByText(/^Glad “/)
    expect(line.tagName).toBe('P')
    expect(line.textContent).toBe(`Glad “${COFFEE.title}” fixed it. ${COUNTED}`)
    expect(line).toHaveAttribute('tabindex', '-1')
    expect(line).toHaveClass('text-small')
    await waitFor(() => expect(line).toHaveFocus())
    expect(within(region()).queryByRole('button')).not.toBeInTheDocument()
    expect(within(region()).getAllByRole('link').map((l) => l.textContent)).toEqual([COFFEE.title, OTHER.title])
    expect(screen.getByRole('heading', { level: 3, name: 'From the Knowledge Base' })).toBeInTheDocument()
    expect(within(region()).getByRole('list').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The rest of the panel is unchanged.
    expect(screen.getByRole('button', { name: 'Turn into a ticket' })).toBeInTheDocument()
    expect(screen.getByLabelText('Message')).toBeInTheDocument()
  })

  it('AC-010-58 already answered, a press sends nothing and shows no counting sentence', async () => {
    localStorage.setItem('hhd.kb.feedback.KB0000001', 'no')
    const fetchMock = api(withArticles(exchange, [COFFEE]))
    await openPanel(fetchMock)
    await userEvent.click(await fixedFor(COFFEE.title))
    const line = await screen.findByText(/^Glad “/)
    expect(line.textContent).toBe(`Glad “${COFFEE.title}” fixed it.`)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe('no')
  })

  it('AC-010-58 a failure shows the alert under that article and a retry works', async () => {
    const answers: (() => Response | Promise<Response>)[] = [
      () => new Response(null, { status: 500 }),
      () => Promise.reject(new TypeError('offline')),
      () => new Response(null, { status: 204 }),
    ]
    let n = 0
    await openPanel(api(withArticles(exchange, [COFFEE, OTHER]), () => answers[n++]()))
    for (let i = 0; i < 2; i++) {
      await userEvent.click(await fixedFor(OTHER.title))
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(FAILED)
      expect(alert.closest('li')).toHaveTextContent(OTHER.number)
      expect(screen.getByRole('button', { name: named(`This fixed it: ${COFFEE.title}`) })).toBeEnabled()
      expect(screen.getByRole('button', { name: named(`This fixed it: ${OTHER.title}`) })).toBeEnabled()
      expect(localStorage.getItem('hhd.kb.feedback.KB0000014')).toBeNull()
    }
    await userEvent.click(await fixedFor(OTHER.title))
    expect(await screen.findByText(/^Glad “/)).toHaveTextContent(`Glad “${OTHER.title}” fixed it. ${COUNTED}`)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(localStorage.getItem('hhd.kb.feedback.KB0000014')).toBe('yes')
  })

  it('AC-010-59 start and Clear chat remove the confirmation with the card', async () => {
    // Clear chat.
    const view = await openPanel(api(withArticles(exchange, [COFFEE])))
    await userEvent.click(await fixedFor(COFFEE.title))
    await screen.findByText(/^Glad “/)
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    await userEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument()
    expect(screen.queryByText(/^Glad “/)).not.toBeInTheDocument()
    view.unmount()
    vi.unstubAllGlobals()
    localStorage.clear()
    // start, then end with the same article: the new card has its button again.
    await openPanel(
      vi.fn(async (url: string) => {
        if (url === '/api/chat') return json(withArticles(exchange, [COFFEE]))
        if (isFeedback(url)) return new Response(null, { status: 204 })
        return sse([
          frame('start', { userMessage: msg('3', 'user', 'more'), agentMessage: msg('4', 'agent', '', { status: 'streaming' }), persona: 'tessellate' }),
          frame('end', { status: 'complete', refusal: null, body: 'Try tea.', articles: [COFFEE] }),
        ])
      }),
    )
    await userEvent.click(await fixedFor(COFFEE.title))
    await screen.findByText(/^Glad “/)
    await userEvent.type(screen.getByLabelText('Message'), 'more{Enter}')
    await screen.findByText('Try tea.')
    expect(await fixedFor(COFFEE.title)).toBeInTheDocument()
    expect(screen.queryByText(/^Glad “/)).not.toBeInTheDocument()
  })

  it('AC-010-59 a link still opens the article after a press', async () => {
    const fetchMock = api(withArticles(exchange, [COFFEE]))
    vi.stubGlobal('fetch', fetchMock)
    render(<RoutedHarness />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    await userEvent.click(await fixedFor(COFFEE.title))
    await screen.findByText(/^Glad “/)
    await userEvent.click(screen.getByRole('link', { name: COFFEE.title }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(where().path).toBe('/kb/KB0000001')
    // Reopened: the card has its button again (the confirmation was for that page view).
    await userEvent.click(screen.getByRole('button', { name: 'Ask an Agent' }))
    expect(await fixedFor(COFFEE.title)).toBeInTheDocument()
  })

  it('AC-010-59 the announcement is unchanged', async () => {
    await openPanel(
      vi.fn(async (url: string) => {
        if (url === '/api/chat') return json(state(null))
        if (isFeedback(url)) return new Response(null, { status: 204 })
        return sse([
          frame('start', { userMessage: msg('u', 'user', 'q'), agentMessage: msg('a', 'agent', '', { status: 'streaming' }), persona: 'tessellate' }),
          frame('end', { status: 'complete', refusal: null, body: 'Reply.', articles: [COFFEE] }),
        ])
      }),
    )
    await userEvent.type(await screen.findByLabelText('Message'), 'q{Enter}')
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent
    await waitFor(() => expect(live()).toBe('Tessellate replied: Reply. 1 matching Knowledge Base article.'))
    await userEvent.click(await fixedFor(COFFEE.title))
    await screen.findByText(/^Glad “/)
    expect(live()).toBe('Tessellate replied: Reply. 1 matching Knowledge Base article.')
  })

  it('AC-010-59 axe in both themes at both widths with the buttons, the alert and the confirmation', async () => {
    for (const width of [390, 1440]) {
      for (const dark of [false, true]) {
        vi.stubGlobal('innerWidth', width)
        document.documentElement.classList.toggle('dark', dark)
        let n = 0
        const view = await openPanel(api(withArticles(exchange, [COFFEE, OTHER]), () => new Response(null, { status: n++ === 0 ? 500 : 204 })))
        await fixedFor(COFFEE.title)
        expect(await axe(view.container)).toHaveNoViolations()
        await userEvent.click(await fixedFor(COFFEE.title))
        await screen.findByRole('alert')
        expect(await axe(view.container)).toHaveNoViolations()
        await userEvent.click(await fixedFor(COFFEE.title))
        await screen.findByText(/^Glad “/)
        expect(await axe(view.container)).toHaveNoViolations()
        view.unmount()
        vi.unstubAllGlobals()
        localStorage.clear()
      }
    }
  })
})

describe('ChatPanel message count (CHG-084)', () => {
  const live = () => document.querySelector('[aria-live="polite"]')?.textContent ?? ''
  const OVER = 'Over the 1,000-character limit.'

  it('AC-010-61 shows the count from 0 and follows the field', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/chat') return json(state(null))
      return sse([
        frame('start', { userMessage: msg('10', 'user', 'help'), agentMessage: msg('11', 'agent', '', { status: 'streaming' }), persona: 'tessellate' }),
        frame('end', { status: 'complete', refusal: null, body: 'Try rebooting.' }),
      ])
    })
    await openPanel(fetchMock)
    const field = await screen.findByLabelText('Message')
    const count = screen.getByText('0 of 1,000 characters')
    expect(count.tagName).toBe('P')
    expect(count).toHaveClass('text-caption', 'text-muted-foreground')
    expect(count).not.toHaveAttribute('aria-live')
    await userEvent.type(field, '  help')
    expect(count).toHaveTextContent('4 of 1,000 characters')
    await userEvent.paste('x'.repeat(638))
    expect(count).toHaveTextContent('642 of 1,000 characters')
    await userEvent.clear(field)
    await userEvent.type(field, 'help{Enter}')
    expect(await screen.findByText('Try rebooting.')).toBeInTheDocument()
    expect(field).toHaveValue('')
    expect(count).toHaveTextContent('0 of 1,000 characters')
  })

  it('AC-010-61 the count describes the field', async () => {
    await openPanel(vi.fn(async () => json(state(null))))
    const field = await screen.findByLabelText('Message')
    const count = screen.getByText('0 of 1,000 characters')
    const helper = screen.getByText("Only you can see this chat. It's deleted 30 days after your last message.")
    expect(field.getAttribute('aria-describedby')).toBe(`${count.id} ${helper.id}`)
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    const error = screen.getByText('Type a message first.')
    expect(field.getAttribute('aria-describedby')).toBe(`${error.id} ${count.id} ${helper.id}`)
    // In the DOM: error, count, helper.
    expect(error.compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(count.compareDocumentPosition(helper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-010-61 over the limit says by how much', async () => {
    const fetchMock = vi.fn(async () => json(state(null)))
    await openPanel(fetchMock)
    const field = await screen.findByLabelText('Message')
    await userEvent.click(field)
    await userEvent.paste('x'.repeat(1001))
    const count = screen.getByText('1,001 of 1,000 characters, 1 too many')
    expect(count).toHaveClass('text-destructive')
    expect(count).not.toHaveClass('text-muted-foreground')
    expect(field).not.toHaveAttribute('aria-invalid')
    expect(field).not.toHaveAttribute('maxlength')
    expect(field).toHaveValue('x'.repeat(1001))
    await userEvent.paste('x'.repeat(23))
    expect(count).toHaveTextContent('1,024 of 1,000 characters, 24 too many')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByText('Keep messages to 1,000 characters or fewer.')).toBeInTheDocument()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('AC-010-61 announces crossing the limit once, and again after coming back under', async () => {
    await openPanel(vi.fn(async () => json(state(null))))
    const field = await screen.findByLabelText('Message')
    await userEvent.click(field)
    await userEvent.paste('x'.repeat(1000))
    expect(live()).toBe('')
    await userEvent.type(field, 'y')
    expect(live()).toBe(OVER)
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1)
    // Typing further over the limit announces nothing new.
    const region = document.querySelector('[aria-live="polite"]')!
    const changes: string[] = []
    const observer = new MutationObserver(() => changes.push(region.textContent ?? ''))
    observer.observe(region, { childList: true, characterData: true, subtree: true })
    await userEvent.type(field, 'zz')
    await act(async () => {})
    expect(changes).toEqual([])
    expect(live()).toBe(OVER)
    // Coming back under empties the region and says nothing.
    await userEvent.type(field, '{Backspace}{Backspace}{Backspace}')
    expect(screen.getByText('1,000 of 1,000 characters')).toBeInTheDocument()
    expect(live()).toBe('')
    // A second crossing is heard again.
    await userEvent.type(field, 'y')
    expect(live()).toBe(OVER)
    observer.disconnect()
  })

  it('AC-010-61 emoji count once and send', async () => {
    const bodies: string[] = []
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/chat') return json(state(null))
      bodies.push(String(init?.body))
      return sse([
        frame('start', { userMessage: msg('10', 'user', 'e'), agentMessage: msg('11', 'agent', '', { status: 'streaming' }), persona: 'tessellate' }),
        frame('end', { status: 'complete', refusal: null, body: 'Noted.' }),
      ])
    })
    await openPanel(fetchMock)
    const field = await screen.findByLabelText('Message')
    await userEvent.click(field)
    await userEvent.paste('🙂'.repeat(600))
    expect(screen.getByText('600 of 1,000 characters')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Noted.')).toBeInTheDocument()
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toContain('🙂'.repeat(600))
    await userEvent.click(field)
    await userEvent.paste('🙂'.repeat(1000) + 'x')
    expect(screen.getByText('1,001 of 1,000 characters, 1 too many')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByText('Keep messages to 1,000 characters or fewer.')).toBeInTheDocument()
    expect(bodies).toHaveLength(1)
  })

  it('AC-010-61 no count without the composer', async () => {
    me = null
    const signedOut = await openPanel(vi.fn(async () => json(state(null))))
    expect(screen.getByText('Sign in to chat with an agent.')).toBeInTheDocument()
    expect(screen.queryByText(/of 1,000 characters/)).not.toBeInTheDocument()
    signedOut.unmount()
    me = { name: 'Mod', email: 'm@x', roles: ['moderator'], accountType: null, accountTypeLocked: false, agentRevoked: false, signedInRecently: false }
    const noRole = await openPanel(vi.fn(async () => json(state(null))))
    expect(screen.getByText("You don't have access to this.")).toBeInTheDocument()
    expect(screen.queryByText(/of 1,000 characters/)).not.toBeInTheDocument()
    noRole.unmount()
    me = { name: 'Bot', email: 'b@x', roles: ['user'], accountType: null, accountTypeLocked: false, agentRevoked: false, signedInRecently: false }
    await openPanel(vi.fn(async () => json(state([msg('1', 'user', 'old question')], false))))
    expect(await screen.findByText('Chat is unavailable right now.')).toBeInTheDocument()
    expect(screen.queryByText(/of 1,000 characters/)).not.toBeInTheDocument()
  })

  it('AC-010-61 counting sends and stores nothing', async () => {
    localStorage.clear()
    sessionStorage.clear()
    const fetchMock = vi.fn(async () => json(state(null)))
    await openPanel(fetchMock)
    const field = await screen.findByLabelText('Message')
    const url = window.location.href
    const cookie = document.cookie
    await userEvent.type(field, 'secret words')
    await userEvent.paste('x'.repeat(1000))
    expect(screen.getByText('1,012 of 1,000 characters, 12 too many')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe(cookie)
    expect(window.location.href).toBe(url)
  })

  it.each(['light', 'dark'])('AC-010-61 has no axe violations in the %s theme under and over the limit', async (theme) => {
    for (const width of [390, 1440]) {
      vi.stubGlobal('innerWidth', width)
      document.documentElement.classList.toggle('dark', theme === 'dark')
      const view = await openPanel(vi.fn(async () => json(state(null))))
      const field = await screen.findByLabelText('Message')
      await userEvent.click(field)
      await userEvent.paste('x'.repeat(642))
      expect(await axe(view.container)).toHaveNoViolations()
      await userEvent.paste('x'.repeat(382))
      expect(screen.getByText('1,024 of 1,000 characters, 24 too many')).toBeInTheDocument()
      expect(await axe(view.container)).toHaveNoViolations()
      view.unmount()
      vi.unstubAllGlobals()
    }
  })
})

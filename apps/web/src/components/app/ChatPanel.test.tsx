import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axe } from 'vitest-axe'
import { ChatPanel } from '@/components/app/ChatPanel'
import type { Me } from '@/lib/auth-api'
import type { ChatMessage, ChatState } from '@/lib/chat-api'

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

/** Chat API client (SPEC-010, AC-010-7 to AC-010-12, AC-010-21, AC-010-50). */

import type { KbArticle } from '@/lib/kb-api'

export type ChatStatus = 'complete' | 'streaming' | 'stopped' | 'failed' | 'refused'
export type Refusal = 'user_daily' | 'paused' | 'screened' | 'withheld' | null

export type ChatMessage = {
  id: string
  role: 'user' | 'agent'
  body: string
  status: ChatStatus
  refusal: Refusal
  createdAt: string
}

export type ChatState = {
  available: boolean
  /** `articles`: the latest reply's Knowledge Base matches, 0 to 3 (AC-010-50). The API always sends it. */
  conversation: { persona: string; messages: ChatMessage[]; articles?: KbArticle[] } | null
  limits: { maxChars: number }
}

export type ChatEvent =
  | { type: 'start'; userMessage: ChatMessage; agentMessage: ChatMessage; persona: string }
  | { type: 'delta'; text: string }
  | { type: 'end'; status: ChatStatus; refusal: Refusal; body: string; articles?: KbArticle[] }

export const MAX_CHARS = 1000

/**
 * A message's length as the API counts it (AC-010-8, AC-010-61): Unicode code points of the trimmed text, so an emoji
 * counts as 1 and leading and trailing whitespace counts as 0. The panel's count and its Send check both use it.
 */
export function chatLength(text: string): number {
  return Array.from(text.trim()).length
}

/** The count under the field (AC-010-61): "642 of 1,000 characters", and over the limit by how much. */
export function chatCountText(n: number): string {
  const base = `${n.toLocaleString('en-US')} of ${MAX_CHARS.toLocaleString('en-US')} characters`
  return n > MAX_CHARS ? `${base}, ${(n - MAX_CHARS).toLocaleString('en-US')} too many` : base
}

/** The panel's copy (AC-010-18 to AC-010-22, AC-010-46). */
export const CHAT_MESSAGES = {
  title: 'Ask an Agent',
  queue: 'You are #4,812 in queue.',
  signedOut: 'Sign in to chat with an agent.',
  noAccess: "You don't have access to this.",
  needsRole: 'Chat needs the User or Agent role.',
  unavailable: 'Chat is unavailable right now.',
  unavailableHelp: 'Submit a ticket instead, or try again later.',
  loadError: "We couldn't load your chat. Check your connection and try again.",
  empty: 'No messages yet.',
  emptyHelp: 'Describe what your human is doing wrong. An agent replies in a few seconds.',
  helper: "Only you can see this chat. It's deleted 30 days after your last message.",
  typeFirst: 'Type a message first.',
  tooLong: 'Keep messages to 1,000 characters or fewer.',
  overLimit: 'Over the 1,000-character limit.',
  typing: 'Agent is typing…',
  stopped: 'Stopped.',
  interrupted: 'Reply interrupted.',
  aiGenerated: 'AI-generated',
  userDaily: "You've used today's chat allowance. It resets at 00:00 UTC.",
  paused: "Chat is paused because this month's AI budget is used up. Submit a ticket instead.",
  screened: 'This message wasn’t sent to the agent because it may break the Content Policy.',
  withheld: 'The agent’s reply was removed because it may break the Content Policy.',
  signedOutSend: "You're signed out. Sign in to continue.",
  sendError: "We couldn't send your message. Check your connection and try again.",
  clearConfirm: "Clear this chat? This can't be undone.",
  cleared: 'Chat cleared.',
  clearError: "We couldn't clear the chat. Try again.",
  turnIntoTicket: 'Turn into a ticket',
  kbHeading: 'From the Knowledge Base',
  kbCaption: 'These articles might help.',
  // "This fixed it" in the card (CHG-073, AC-010-57 to AC-010-59): CHG-045's copy, word for word.
  fixedIt: 'This fixed it',
  recording: 'Recording…',
  fixedFailed: 'We couldn’t record that. Check your connection and try again.',
  counted: 'We counted it as a yes for that article. Ticket deflected. Somewhere, a dashboard improved.',
} as const

export class ChatHttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function failure(res: Response): Promise<ChatHttpError> {
  let message = ''
  try {
    const body = (await res.json()) as { error?: unknown }
    if (typeof body.error === 'string') message = body.error
  } catch {
    // Not JSON: the caller shows its own copy.
  }
  return new ChatHttpError(res.status, message)
}

/** `GET /api/chat` (AC-010-7). */
export async function fetchChat(signal?: AbortSignal): Promise<ChatState> {
  const res = await fetch('/api/chat', { signal, headers: { Accept: 'application/json' } })
  if (!res.ok) throw await failure(res)
  return (await res.json()) as ChatState
}

/** `POST /api/chat/messages` (AC-010-8). Resolves to the event stream's body once the API accepts it. */
export async function sendChatMessage(body: string, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const res = await fetch('/api/chat/messages', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  })
  if (!res.ok || !res.body) throw await failure(res)
  return res.body
}

/** `DELETE /api/chat` (AC-010-12). */
export async function clearChat(): Promise<void> {
  const res = await fetch('/api/chat', { method: 'DELETE' })
  if (!res.ok) throw await failure(res)
}

/** Parses one SSE frame into an event, or `null` if it isn't one of ours. */
function parseFrame(frame: string): ChatEvent | null {
  let name = ''
  const data: string[] = []
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) name = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
  }
  if (name !== 'start' && name !== 'delta' && name !== 'end') return null
  try {
    return { type: name, ...(JSON.parse(data.join('\n')) as object) } as ChatEvent
  } catch {
    return null
  }
}

/**
 * Reads the Server-Sent Events from a `POST` stream (`EventSource` can't `POST`). Frames may be split across or
 * joined within chunks. Resolves `true` if an `end` event arrived, `false` if the stream closed before it.
 */
export async function readChatStream(stream: ReadableStream<Uint8Array>, onEvent: (e: ChatEvent) => void): Promise<boolean> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let ended = false
  for (;;) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done }).replace(/\r\n?/g, '\n')
    let at: number
    while ((at = buffer.indexOf('\n\n')) >= 0) {
      const event = parseFrame(buffer.slice(0, at))
      buffer = buffer.slice(at + 2)
      if (event) {
        onEvent(event)
        if (event.type === 'end') ended = true
      }
    }
    if (done) return ended
  }
}

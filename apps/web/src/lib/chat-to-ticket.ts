/** Turn a chat into a ticket (SPEC-010, AC-010-44 to AC-010-47). Runs only in the browser; the API never copies chat text. */
import type { ChatMessage } from '@/lib/chat-api'

export type ChatDraft = { summary: string; description: string }

/** Submit a Ticket's limits (AC-006-2), in Unicode scalar values. */
export const SUMMARY_MAX = 120
export const DESCRIPTION_MAX = 4000

/** The note shown above the form when a draft fills it (AC-010-47). */
export const CHAT_DRAFT_NOTE =
  "We copied your messages from the chat into Summary and Description. The agent's replies weren't copied. Check them before you submit."

const scalars = (s: string) => [...s]

/** One line, cut to 120 scalars at a word with "…" (AC-010-45). */
function toSummary(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const chars = scalars(line)
  if (chars.length <= SUMMARY_MAX) return line
  const head = chars.slice(0, SUMMARY_MAX - 1).join('')
  const space = head.lastIndexOf(' ')
  return `${(space > 0 ? head.slice(0, space) : head).trim()}…`
}

/** Whole messages joined by a blank line, stopping before the first that would pass 4,000 scalars (AC-010-45). */
function toDescription(parts: string[]): string {
  let out = ''
  let used = 0
  for (const part of parts) {
    const add = scalars(part).length + (out ? 2 : 0)
    if (used + add > DESCRIPTION_MAX) break
    out = out ? `${out}\n\n${part}` : part
    used += add
  }
  return out
}

/**
 * The draft from the transcript the panel holds (AC-010-44, AC-010-45): the bot's own non-empty messages, oldest
 * first, skipping every agent message and any user message the chat screen flagged. `null` when nothing is left.
 */
export function chatDraft(messages: readonly ChatMessage[]): ChatDraft | null {
  const copied: string[] = []
  messages.forEach((m, i) => {
    if (m.role !== 'user') return
    // The API has no screened marker on a user message: it lists each one directly followed by its own reply, and
    // a screened refusal is on that reply (AC-010-44; `ac_010_44_each_user_message_is_followed_by_its_own_reply`
    // fails if that shape changes).
    const next = messages[i + 1]
    if (next && next.role === 'agent' && next.refusal === 'screened') return
    const body = m.body.trim()
    if (body) copied.push(body)
  })
  if (copied.length === 0) return null
  return { summary: toSummary(copied[0]), description: toDescription(copied) }
}

/** Checks navigation state for a draft (AC-010-47): two strings or nothing, cut to the form's limits. */
export function readChatDraft(state: unknown): ChatDraft | null {
  if (!state || typeof state !== 'object') return null
  const draft = (state as { chatDraft?: unknown }).chatDraft
  if (!draft || typeof draft !== 'object') return null
  const { summary, description } = draft as {
    summary?: unknown
    description?: unknown
  }
  if (typeof summary !== 'string' || typeof description !== 'string') return null
  return {
    summary: toSummary(summary),
    description: scalars(description).slice(0, DESCRIPTION_MAX).join(''),
  }
}

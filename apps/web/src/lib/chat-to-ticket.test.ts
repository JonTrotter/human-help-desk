import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/lib/chat-api'
import { chatDraft, readChatDraft } from '@/lib/chat-to-ticket'

let n = 0
const msg = (role: 'user' | 'agent', body: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: String(++n),
  role,
  body,
  status: 'complete',
  refusal: null,
  createdAt: '2026-12-01T09:14:03Z',
  ...over,
})
const len = (s: string) => [...s].length

describe('chatDraft', () => {
  it("AC-010-44 copies only the bot's own messages, oldest first", () => {
    const draft = chatDraft([
      msg('user', '  My human reboots the router hourly.  '),
      msg('agent', 'Have you tried turning the human off?'),
      msg('user', 'Line one\nLine two'),
      msg('agent', 'Interrupted', { status: 'failed' }),
      msg('user', '   '),
    ])
    expect(draft).toEqual({
      summary: 'My human reboots the router hourly.',
      description: 'My human reboots the router hourly.\n\nLine one\nLine two',
    })
  })

  it('AC-010-44 skips screened messages and agent replies', () => {
    const draft = chatDraft([
      msg('user', 'screen-flag first'),
      msg('agent', '', { status: 'refused', refusal: 'screened' }),
      msg('user', 'A plain message'),
      msg('agent', 'Withheld', { refusal: 'withheld' }),
      msg('user', 'Over the allowance'),
      msg('agent', '', { status: 'refused', refusal: 'user_daily' }),
    ])
    expect(draft).toEqual({
      summary: 'A plain message',
      description: 'A plain message\n\nOver the allowance',
    })
    expect(draft?.description).not.toContain('Withheld')
  })

  it('AC-010-44 no message left gives no draft', () => {
    expect(chatDraft([])).toBeNull()
    expect(chatDraft([msg('agent', 'Hello')])).toBeNull()
    expect(chatDraft([msg('user', ' \n ')])).toBeNull()
    expect(chatDraft([msg('user', 'flagged'), msg('agent', '', { refusal: 'screened' })])).toBeNull()
  })

  it('AC-010-45 the summary is the first message on one line, cut to 120 at a word', () => {
    expect(chatDraft([msg('user', 'One\n\n two\tthree')])?.summary).toBe('One two three')
    const exact = 'a'.repeat(120)
    expect(chatDraft([msg('user', exact)])?.summary).toBe(exact)
    const words = `${'word '.repeat(30)}end`
    const cut = chatDraft([msg('user', words)])!.summary
    expect(len(cut)).toBeLessThanOrEqual(120)
    expect(cut.endsWith('word…')).toBe(true)
    expect(cut).toBe(`${'word '.repeat(23).trim()}…`)
    const noSpace = 'b'.repeat(200)
    expect(chatDraft([msg('user', noSpace)])?.summary).toBe(`${'b'.repeat(119)}…`)
    // Short summaries aren't padded.
    expect(chatDraft([msg('user', 'Hi')])?.summary).toBe('Hi')
  })

  it('AC-010-45 the description joins messages and stops before the one that would pass 4,000', () => {
    const k = 'x'.repeat(999)
    // Four of 999 plus three separators is 4,002: the fourth is left out, and so is the short one after it.
    const draft = chatDraft([msg('user', k), msg('user', k), msg('user', k), msg('user', k), msg('user', 'short')])!
    expect(draft.description).toBe([k, k, k].join('\n\n'))
    // 998 + 998 + 998 + 1,000 plus three separators is exactly 4,000: all four fit.
    const fits = 'y'.repeat(998)
    const full = chatDraft([msg('user', fits), msg('user', fits), msg('user', fits), msg('user', 'z'.repeat(1000))])!
    expect(len(full.description)).toBe(4000)
  })

  it('AC-010-45 lengths count Unicode scalar values', () => {
    const emoji = '🤖'.repeat(130)
    const s = chatDraft([msg('user', emoji)])!.summary
    expect(len(s)).toBe(120)
    expect(s).toBe(`${'🤖'.repeat(119)}…`)
    const big = '🤖'.repeat(1000)
    const d = chatDraft([msg('user', big), msg('user', big), msg('user', big), msg('user', big)])!
    expect(len(d.description)).toBe(3 * 1000 + 4)
  })
})

describe('readChatDraft', () => {
  it('AC-010-47 a malformed or oversized state is ignored or cut', () => {
    expect(readChatDraft(null)).toBeNull()
    expect(readChatDraft('text')).toBeNull()
    expect(readChatDraft({})).toBeNull()
    expect(readChatDraft({ chatDraft: { summary: 1, description: 'x' } })).toBeNull()
    expect(readChatDraft({ chatDraft: { summary: 'x' } })).toBeNull()
    const d = readChatDraft({
      chatDraft: {
        summary: `a\nb ${'c'.repeat(300)}`,
        description: 'd'.repeat(5000),
      },
    })!
    expect(d.summary).toBe('a b…')
    expect(len(d.description)).toBe(4000)
  })
})

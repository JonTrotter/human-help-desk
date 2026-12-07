import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatLength, fetchChat, readChatStream, type ChatEvent } from '@/lib/chat-api'

const ARTICLE = { number: 'KB0000001', title: 'Human will not boot before coffee', category: 'power-and-caffeine', summary: 's', views: 3 }

afterEach(() => vi.unstubAllGlobals())

function streamOf(chunks: string[]) {
  const enc = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch))
      c.close()
    },
  })
}

describe('readChatStream', () => {
  it('AC-010-21: parses split and joined frames, and reports whether end arrived', async () => {
    const events: ChatEvent[] = []
    const ended = await readChatStream(
      streamOf(['event: delta\ndata: {"te', 'xt":"Hi "}\n\nevent: delta\r\ndata: {"text":"there"}\r\n\r\nevent: end\ndata: {"status":"complete","refusal":null,"body":"Hi there"}\n\n']),
      (e) => events.push(e),
    )
    expect(ended).toBe(true)
    expect(events).toEqual([
      { type: 'delta', text: 'Hi ' },
      { type: 'delta', text: 'there' },
      { type: 'end', status: 'complete', refusal: null, body: 'Hi there' },
    ])
    expect(await readChatStream(streamOf(['event: delta\ndata: {"text":"a"}\n\nevent: delta\ndata: {"te']), () => {})).toBe(false)
  })

  it('AC-010-38: parses both new refusals', async () => {
    const events: ChatEvent[] = []
    await readChatStream(
      streamOf([
        'event: end\ndata: {"status":"refused","refusal":"screened","body":"a"}\n\nevent: end\ndata: {"status":"refused","refusal":"withheld","body":"b"}\n\n',
      ]),
      (e) => events.push(e),
    )
    expect(events.map((e) => (e.type === 'end' ? e.refusal : null))).toEqual(['screened', 'withheld'])
  })

  it('AC-010-50: readChatStream passes end.articles through', async () => {
    const events: ChatEvent[] = []
    await readChatStream(
      streamOf([`event: end\ndata: ${JSON.stringify({ status: 'complete', refusal: null, body: 'b', articles: [ARTICLE] })}\n\n`]),
      (e) => events.push(e),
    )
    expect(events).toEqual([{ type: 'end', status: 'complete', refusal: null, body: 'b', articles: [ARTICLE] }])
  })
})

describe('fetchChat', () => {
  it('AC-010-50: fetchChat keeps conversation.articles', async () => {
    const body = { available: true, conversation: { persona: 'tessellate', messages: [], articles: [ARTICLE] }, limits: { maxChars: 1000 } }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })))
    const got = await fetchChat()
    expect(got.conversation?.articles).toEqual([ARTICLE])
  })
})

describe('chatLength', () => {
  it('AC-010-61 chatLength counts code points of the trimmed text', () => {
    expect(chatLength('')).toBe(0)
    expect(chatLength('   \n\t  ')).toBe(0)
    expect(chatLength(' \t\nhi there\r\n ')).toBe(8)
    expect(chatLength('🙂')).toBe(1)
    expect(chatLength('𝒜')).toBe(1)
    // "e" plus a combining acute accent: two code points.
    expect(chatLength('e\u0301')).toBe(2)
    expect(chatLength('🙂'.repeat(1000))).toBe(1000)
    expect(chatLength('x'.repeat(995) + '🙂'.repeat(5))).toBe(1000)
  })
})

import { describe, expect, it } from 'vitest'
import { readChatStream, type ChatEvent } from '@/lib/chat-api'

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
})

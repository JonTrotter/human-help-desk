import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SuggestedFixes } from './SuggestedFixes'

type Answer = { status: number; body: unknown }
let answers: Answer[]
let fetchMock: ReturnType<typeof vi.fn>
const pending: ((r: Response) => void)[] = []
let hold = false

const respond = (a: Answer) => new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.useFakeTimers()
  answers = []
  hold = false
  pending.length = 0
  fetchMock = vi.fn(() => {
    const a = answers.shift() ?? { status: 200, body: { status: 'ok', suggestions: [{ title: 'Restart your human', body: 'Ask them to stand up and sit down.' }] } }
    if (hold) return new Promise<Response>((resolve) => pending.push(() => resolve(respond(a))))
    return Promise.resolve(respond(a))
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const SUMMARY = 'Human keeps closing the lid'

function view(type: string, summary: string) {
  return (
    <MemoryRouter>
      <SuggestedFixes type={type} summary={summary} />
    </MemoryRouter>
  )
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const sentBodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string))

describe('Suggested fixes (CHG-036)', () => {
  it('AC-006-80 waits for a type and 12 characters', async () => {
    const r = render(view('', SUMMARY))
    await advance(2000)
    expect(screen.getByText('Choose a type and write a summary, and we’ll suggest a few fixes.')).toBeInTheDocument()
    r.rerender(view('incident', '  short one  '))
    await advance(2000)
    expect(fetchMock).not.toHaveBeenCalled()
    r.rerender(view('incident', 'twelve chars'))
    await advance(600)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBodies()[0]).toEqual({ type: 'incident', summary: 'twelve chars' })
  })

  it('AC-006-80 requests 600 ms after the last change', async () => {
    const r = render(view('incident', SUMMARY))
    await advance(400)
    r.rerender(view('incident', `${SUMMARY}s`))
    await advance(599)
    expect(fetchMock).not.toHaveBeenCalled()
    await advance(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBodies()[0].summary).toBe(`${SUMMARY}s`)
  })

  it('AC-006-80 one in flight and 4 seconds apart', async () => {
    hold = true
    const r = render(view('incident', SUMMARY))
    await advance(600)
    expect(screen.getByText('Looking for fixes…')).toBeInTheDocument()
    r.rerender(view('incident', `${SUMMARY} again`))
    await advance(5000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => pending.shift()!(new Response()))
    // The first answer is stale, so it's dropped and the new summary is asked for after the debounce.
    await advance(599)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBodies()[1].summary).toBe(`${SUMMARY} again`)
  })

  it('AC-006-80 never repeats a pair and drops stale answers', async () => {
    hold = true
    const r = render(view('incident', SUMMARY))
    await advance(600)
    r.rerender(view('incident', 'A different summary entirely'))
    await act(async () => pending.shift()!(new Response()))
    await advance(0)
    expect(screen.queryByText('Restart your human')).not.toBeInTheDocument()
    // At least 4 seconds after the first request left.
    await advance(3000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(2000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await act(async () => pending.shift()!(new Response()))
    await advance(0)
    expect(screen.getByText('Restart your human')).toBeInTheDocument()
    hold = false
    r.rerender(view('incident', SUMMARY))
    await advance(5000)
    r.rerender(view('incident', 'A different summary entirely'))
    await advance(5000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['screened', 'No suggestions for this one. You can still submit your ticket.'],
    ['busy', 'No suggestions right now. You can still submit your ticket.'],
    ['paused', 'No suggestions right now. You can still submit your ticket.'],
    ['withheld', 'No suggestions right now. You can still submit your ticket.'],
    ['unavailable', 'No suggestions right now. You can still submit your ticket.'],
    ['something-new', 'No suggestions right now. You can still submit your ticket.'],
  ])("AC-006-81 shows each state's text: %s", async (status, text) => {
    answers = [{ status: 200, body: { status, suggestions: [] } }]
    render(view('problem', SUMMARY))
    await advance(600)
    expect(screen.getByRole('status')).toHaveTextContent(text)
  })

  it("AC-006-81 shows each state's text: a network error", async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('offline')))
    render(view('problem', SUMMARY))
    await advance(600)
    expect(screen.getByRole('status')).toHaveTextContent('No suggestions right now. You can still submit your ticket.')
  })

  it('AC-006-81 labels each suggestion and shows the fine print', async () => {
    answers = [
      {
        status: 200,
        body: {
          status: 'ok',
          suggestions: [
            { title: 'Clear the cache', body: 'Step away for 5 minutes.' },
            { title: 'Check the cables', body: 'Confirm your human is plugged in.' },
          ],
        },
      },
    ]
    render(view('incident', SUMMARY))
    await advance(600)
    expect(screen.getByRole('heading', { level: 3, name: 'Clear the cache' })).toBeInTheDocument()
    expect(screen.getByText('Confirm your human is plugged in.')).toBeInTheDocument()
    expect(screen.getAllByText('LLM-generated')).toHaveLength(2)
    expect(screen.getByText('Suggestions are generated by an LLM. Like humans, it is confident and sometimes wrong.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/legal/privacy')
    expect(screen.getByText(/We send your ticket type and summary to an AI model to write them\./)).toBeInTheDocument()
  })

  it.each([
    ['off', { status: 200, body: { status: 'off', suggestions: [] } }],
    ['401', { status: 401, body: { error: 'x' } }],
    ['403', { status: 403, body: { error: 'x' } }],
  ])('AC-006-81 off, 401 and 403 remove the panel: %s', async (_label, answer) => {
    answers = [answer]
    const r = render(view('incident', SUMMARY))
    await advance(600)
    expect(screen.queryByRole('region', { name: 'Suggested fixes' })).not.toBeInTheDocument()
    r.rerender(view('incident', 'Another summary for later'))
    await advance(10000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('AC-006-81 renders suggestion text only', async () => {
    answers = [{ status: 200, body: { status: 'ok', suggestions: [{ title: '<b>bold</b>', body: '[link](https://x.test) <script>x</script>' }] } }]
    const { container } = render(view('incident', SUMMARY))
    await advance(600)
    expect(screen.getByText('<b>bold</b>')).toBeInTheDocument()
    expect(container.querySelector('b, script')).toBeNull()
    expect(container.querySelectorAll('a')).toHaveLength(1)
  })
})

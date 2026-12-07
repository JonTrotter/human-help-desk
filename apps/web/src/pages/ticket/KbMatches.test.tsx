import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { axe } from 'vitest-axe'
import { KbMatches, MATCH_CACHE_MAX } from './KbMatches'

type Answer = { status: number; body: unknown } | 'network-error'
let answers: Answer[]
let fetchMock: Mock<typeof fetch>
const pending: (() => void)[] = []
let hold = false

const COFFEE = {
  number: 'KB0000001',
  title: 'Human will not boot before coffee',
  category: 'power-and-caffeine',
  summary: 'Symptoms: no response to greetings before 09:30.',
  views: 12408,
}
const MUTE = {
  number: 'KB0000005',
  title: 'Human is on mute and does not know it',
  category: 'meetings-and-connectivity',
  summary: 'Symptoms: lips moving, no audio.',
  views: 11032,
}

const respond = (a: Answer) => {
  if (a === 'network-error') return Promise.reject(new TypeError('offline'))
  return Promise.resolve(new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } }))
}

beforeEach(() => {
  vi.useFakeTimers()
  answers = []
  hold = false
  pending.length = 0
  fetchMock = vi.fn<typeof fetch>(() => {
    const a = answers.shift() ?? { status: 200, body: { articles: [COFFEE] } }
    if (hold) return new Promise<Response>((resolve, reject) => pending.push(() => void respond(a).then(resolve, reject)))
    return respond(a)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const SUMMARY = 'My human will not boot before coffee'

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const sentTexts = () => fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string).text)
const section = () => screen.queryByRole('region', { name: 'From the Knowledge Base' })
const status = () => screen.getByRole('status')

describe('From the Knowledge Base (CHG-039)', () => {
  it('AC-001-61 asks 600 ms after the summary stops changing, from 12 characters', async () => {
    const r = render(<KbMatches summary="  eleven chr  " />)
    await advance(2000)
    expect(fetchMock).not.toHaveBeenCalled()
    r.rerender(<KbMatches summary="twelve chars" />)
    await advance(300)
    r.rerender(<KbMatches summary="twelve charsx" />)
    await advance(599)
    expect(fetchMock).not.toHaveBeenCalled()
    await advance(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentTexts()).toEqual(['twelve charsx'])
  })

  it('AC-001-61 one request in flight and never the same summary twice', async () => {
    hold = true
    const r = render(<KbMatches summary={SUMMARY} />)
    await advance(600)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    r.rerender(<KbMatches summary="Human is on mute again" />)
    await advance(2000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    hold = false
    await act(async () => pending.shift()!())
    await advance(600)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentTexts()).toEqual([SUMMARY, 'Human is on mute again'])
    // Back to the first summary: its earlier answer is reused, not asked again.
    r.rerender(<KbMatches summary={`  ${SUMMARY} `} />)
    await advance(2000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(section()).toBeInTheDocument()
  })

  it('AC-001-61 keeps answers for the last 20 summaries only', async () => {
    expect(MATCH_CACHE_MAX).toBe(20)
    const summaryN = (i: number) => `Human problem number ${i}`
    const r = render(<KbMatches summary={summaryN(0)} />)
    await advance(600)
    for (let i = 1; i <= MATCH_CACHE_MAX; i++) {
      r.rerender(<KbMatches summary={summaryN(i)} />)
      await advance(600)
    }
    expect(fetchMock).toHaveBeenCalledTimes(MATCH_CACHE_MAX + 1)
    // The newest 20 (1 to 20) are still reused, not asked again.
    for (let i = MATCH_CACHE_MAX; i >= 1; i--) {
      r.rerender(<KbMatches summary={summaryN(i)} />)
      await advance(2000)
    }
    expect(fetchMock).toHaveBeenCalledTimes(MATCH_CACHE_MAX + 1)
    expect(section()).toBeInTheDocument()
    // The oldest was dropped, so it's asked again.
    r.rerender(<KbMatches summary={summaryN(0)} />)
    await advance(600)
    expect(fetchMock).toHaveBeenCalledTimes(MATCH_CACHE_MAX + 2)
    expect(sentTexts().at(-1)).toBe(summaryN(0))
  })

  it('AC-001-61 sends only the trimmed summary, without credentials', async () => {
    render(<KbMatches summary={`   ${SUMMARY}   `} />)
    await advance(600)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/kb/matches')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('omit')
    expect(new Headers(init.headers).get('content-type')).toBe('application/json')
    expect(JSON.parse(init.body as string)).toEqual({ text: SUMMARY })
  })

  it('AC-001-61 shows the heading, caption and each article with a new-tab link and its category', async () => {
    answers = [{ status: 200, body: { articles: [COFFEE, MUTE] } }]
    render(<KbMatches summary={SUMMARY} />)
    await advance(600)
    const region = section()!
    expect(screen.getByRole('heading', { level: 2, name: 'From the Knowledge Base' })).toBeInTheDocument()
    expect(region).toHaveTextContent('These might fix it without a ticket.')
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(2)
    expect(links[0]).toHaveAccessibleName('Human will not boot before coffee (opens in a new tab)')
    expect(links[0]).toHaveAttribute('href', '/kb/KB0000001')
    expect(links[0]).toHaveAttribute('target', '_blank')
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer')
    expect(links[0].querySelector('svg')).toHaveAttribute('aria-hidden')
    expect(links[1]).toHaveAttribute('href', '/kb/KB0000005')
    expect(region).toHaveTextContent('Power & Caffeine')
    expect(region).toHaveTextContent('Meetings & Connectivity')
    expect(screen.getByText(MUTE.summary).tagName).toBe('P')
  })

  it('AC-001-61 hides on no matches, an error or a short summary', async () => {
    answers = [{ status: 200, body: { articles: [] } }, { status: 500, body: { error: 'x' } }, 'network-error', { status: 400, body: { error: 'x' } }]
    const r = render(<KbMatches summary="Zzqx flurble wibblewob" />)
    await advance(600)
    expect(section()).not.toBeInTheDocument()
    for (const text of ['Server is having a moment', 'Network is having a moment', 'Bad request summary here']) {
      r.rerender(<KbMatches summary={text} />)
      await advance(600)
      expect(section()).not.toBeInTheDocument()
    }
    expect(fetchMock).toHaveBeenCalledTimes(4)
    r.rerender(<KbMatches summary={SUMMARY} />)
    await advance(600)
    expect(section()).toBeInTheDocument()
    r.rerender(<KbMatches summary="too short" />)
    expect(section()).not.toBeInTheDocument()
    expect(status()).toHaveTextContent('')
  })

  it('AC-001-61 drops an answer for an old summary', async () => {
    hold = true
    answers = [{ status: 200, body: { articles: [COFFEE] } }, { status: 200, body: { articles: [] } }]
    const r = render(<KbMatches summary={SUMMARY} />)
    await advance(600)
    r.rerender(<KbMatches summary="Zzqx flurble wibblewob" />)
    await act(async () => pending.shift()!())
    expect(section()).not.toBeInTheDocument()
    hold = false
    await advance(600)
    expect(sentTexts()).toEqual([SUMMARY, 'Zzqx flurble wibblewob'])
    expect(section()).not.toBeInTheDocument()
  })

  it('AC-001-61 the status region counts the matches', async () => {
    answers = [{ status: 200, body: { articles: [COFFEE] } }, { status: 200, body: { articles: [COFFEE, MUTE] } }]
    const r = render(<KbMatches summary="Short words" />)
    expect(status()).toHaveTextContent(/^$/)
    expect(status()).toHaveClass('sr-only')
    r.rerender(<KbMatches summary={SUMMARY} />)
    await advance(600)
    expect(status()).toHaveTextContent(/^1 matching Knowledge Base article$/)
    r.rerender(<KbMatches summary="Human is on mute again" />)
    await advance(600)
    expect(status()).toHaveTextContent(/^2 matching Knowledge Base articles$/)
  })

  it('AC-001-61 renders titles and summaries as text', async () => {
    const evil = { ...COFFEE, title: '<img src=x onerror=alert(1)>Evil', summary: '<b>bold</b> & <script>x()</script>' }
    answers = [{ status: 200, body: { articles: [evil] } }]
    const { container } = render(<KbMatches summary={SUMMARY} />)
    await advance(600)
    expect(container.querySelector('img, b, script')).toBeNull()
    expect(screen.getByRole('link')).toHaveTextContent('<img src=x onerror=alert(1)>Evil')
    expect(screen.getByText('<b>bold</b> & <script>x()</script>')).toBeInTheDocument()
  })

  it('AC-001-61 has no axe violations with matches showing', async () => {
    vi.useRealTimers()
    answers = [{ status: 200, body: { articles: [COFFEE, MUTE] } }]
    const { container } = render(
      <main>
        <KbMatches summary={SUMMARY} />
      </main>,
    )
    await screen.findByRole('region', { name: 'From the Knowledge Base' }, { timeout: 2000 })
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.add('dark')
    expect((await axe(container)).violations).toEqual([])
    document.documentElement.classList.remove('dark')
  })
})

describe('This fixed it (CHG-045)', () => {
  type FeedbackAnswer = number | 'network-error' | 'hold'
  let feedback: FeedbackAnswer[]
  let release: (() => void) | null

  beforeEach(() => {
    localStorage.clear()
    feedback = []
    release = null
    const matches = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith('/feedback')) return matches(input, init)
      const a = feedback.shift() ?? 204
      if (a === 'network-error') return Promise.reject(new TypeError('offline'))
      if (a === 'hold') return new Promise<Response>((resolve) => (release = () => resolve(new Response(null, { status: 204 }))))
      return Promise.resolve(new Response(a === 204 ? null : '{}', { status: a }))
    })
    answers = [{ status: 200, body: { articles: [COFFEE, MUTE] } }]
  })

  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  const feedbackCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/feedback'))
  // jsdom puts a space before the visually hidden span when it computes the name; browsers don't.
  const named = (label: string, title: string) => new RegExp(`^${label} ?: ${title}$`)
  const fixedIt = (title: string) => screen.getByRole('button', { name: named('This fixed it', title) })

  async function shown(onFixed = vi.fn()) {
    const r = render(<KbMatches summary={SUMMARY} onFixed={onFixed} />)
    await advance(600)
    expect(section()).toBeInTheDocument()
    return { ...r, onFixed }
  }

  async function press(title: string) {
    await act(async () => {
      fixedIt(title).click()
      await vi.advanceTimersByTimeAsync(0)
    })
  }

  it('AC-001-72 each match has This fixed it naming the article', async () => {
    await shown()
    for (const a of [COFFEE, MUTE]) {
      const button = fixedIt(a.title)
      expect(button.textContent).toBe(`This fixed it: ${a.title}`)
      expect(button.querySelector('.sr-only')?.textContent).toBe(`: ${a.title}`)
      // After the summary, inside the same item.
      const summary = screen.getByText(a.summary)
      expect(summary.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(summary.closest('li')).toBe(button.closest('li'))
    }
    // The same whether or not this device already answered.
    localStorage.setItem('hhd.kb.feedback.KB0000001', 'no')
    expect(fixedIt(COFFEE.title)).toBeEnabled()
  })

  it("AC-001-72 the button doesn't submit the form", async () => {
    const onSubmit = vi.fn((e: Event) => e.preventDefault())
    const form = document.createElement('form')
    form.addEventListener('submit', onSubmit)
    document.body.appendChild(form)
    render(<KbMatches summary={SUMMARY} onFixed={vi.fn()} />, { container: form })
    await advance(600)
    expect(fixedIt(COFFEE.title)).toHaveAttribute('type', 'button')
    await press(COFFEE.title)
    expect(onSubmit).not.toHaveBeenCalled()
    form.remove()
  })

  it('AC-001-72 one press at a time', async () => {
    feedback = ['hold']
    const { onFixed } = await shown()
    await press(COFFEE.title)
    expect(screen.getByRole('button', { name: named('Recording…', COFFEE.title) })).toBeDisabled()
    expect(fixedIt(MUTE.title)).toBeDisabled()
    await press(MUTE.title)
    expect(feedbackCalls()).toHaveLength(1)
    await act(async () => {
      release!()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(onFixed).toHaveBeenCalledTimes(1)
    expect(onFixed).toHaveBeenCalledWith(COFFEE, true)
  })

  it('AC-001-73 sends only helpful true for the article, nothing from the form', async () => {
    await shown()
    await press(COFFEE.title)
    expect(feedbackCalls()).toHaveLength(1)
    const [url, init] = feedbackCalls()[0] as [string, RequestInit]
    expect(url).toBe('/api/kb/articles/KB0000001/feedback')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"helpful":true}')
    expect(init.headers).toEqual({ 'content-type': 'application/json' })
    expect(`${url} ${String(init.body)}`).not.toContain('coffee')
  })

  it('AC-001-73 stores yes on 204', async () => {
    const { onFixed } = await shown()
    await press(COFFEE.title)
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe('yes')
    expect(onFixed).toHaveBeenCalledWith(COFFEE, true)
  })

  it.each(['yes', 'no'])('AC-001-73 sends nothing when this device already answered (%s)', async (stored) => {
    localStorage.setItem('hhd.kb.feedback.KB0000001', stored)
    const { onFixed } = await shown()
    await press(COFFEE.title)
    expect(feedbackCalls()).toHaveLength(0)
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe(stored)
    expect(onFixed).toHaveBeenCalledWith(COFFEE, false)
  })

  it.each([500, 415, 'network-error'] as const)('AC-001-73 a failure shows the alert and keeps the form (%s)', async (failure) => {
    feedback = [failure]
    const { onFixed } = await shown()
    await press(COFFEE.title)
    expect(onFixed).not.toHaveBeenCalled()
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t record that. Check your connection and try again.')
    expect(alert.closest('li')).toBe(fixedIt(COFFEE.title).closest('li'))
    expect(fixedIt(COFFEE.title)).toBeEnabled()
    expect(fixedIt(MUTE.title)).toBeEnabled()
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBeNull()
    // Trying again works and clears the alert.
    await press(COFFEE.title)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(onFixed).toHaveBeenCalledWith(COFFEE, true)
  })

  it('AC-001-73 unavailable storage counts as no answer', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const { onFixed } = await shown()
    await press(COFFEE.title)
    expect(feedbackCalls()).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(onFixed).toHaveBeenCalledWith(COFFEE, true)
  })

  it.each([true, false])('AC-001-72 has no axe violations with the buttons and the alert, in both themes (desktop %s)', async (desktop) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: desktop && query.includes('min-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    feedback = [500]
    const { container } = await shown()
    await press(COFFEE.title)
    vi.useRealTimers()
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark)
      expect((await axe(container)).violations).toEqual([])
    }
    document.documentElement.classList.remove('dark')
  })
})

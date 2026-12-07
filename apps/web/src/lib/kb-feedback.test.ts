import { afterEach, describe, expect, it, vi } from 'vitest'
import { feedbackKey, readAnswer, recordFixedIt, rememberAnswer } from './kb-feedback'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('kb-feedback (CHG-045)', () => {
  it('AC-001-73 readAnswer and rememberAnswer use hhd.kb.feedback.<number>', () => {
    expect(feedbackKey('KB0000001')).toBe('hhd.kb.feedback.KB0000001')
    expect(readAnswer('KB0000001')).toBeNull()
    rememberAnswer('KB0000001', true)
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe('yes')
    expect(readAnswer('KB0000001')).toBe('yes')
    rememberAnswer('KB0000002', false)
    expect(readAnswer('KB0000002')).toBe('no')
    localStorage.setItem('hhd.kb.feedback.KB0000003', 'maybe')
    expect(readAnswer('KB0000003')).toBeNull()
  })

  it('AC-001-73 storage that throws counts as no answer and is skipped silently', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(readAnswer('KB0000001')).toBeNull()
    expect(() => rememberAnswer('KB0000001', true)).not.toThrow()
  })
})

describe('recordFixedIt (CHG-073)', () => {
  const ok = () => vi.fn(async () => new Response(null, { status: 204 }))

  it('AC-010-58 recordFixedIt sends exactly helpful true without credentials and stores yes', async () => {
    const fetchMock = ok()
    vi.stubGlobal('fetch', fetchMock)
    await expect(recordFixedIt('KB0000001')).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/kb/articles/KB0000001/feedback')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('omit')
    expect(init.headers).toEqual({ 'content-type': 'application/json' })
    expect(init.body).toBe('{"helpful":true}')
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe('yes')
  })

  it('AC-010-58 recordFixedIt encodes the article number', async () => {
    const fetchMock = ok()
    vi.stubGlobal('fetch', fetchMock)
    await recordFixedIt('../x?y#z')
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(`/api/kb/articles/${encodeURIComponent('../x?y#z')}/feedback`)
  })

  it('AC-010-58 recordFixedIt sends nothing when this device already answered', async () => {
    const fetchMock = ok()
    vi.stubGlobal('fetch', fetchMock)
    for (const answer of ['yes', 'no']) {
      localStorage.setItem('hhd.kb.feedback.KB0000001', answer)
      await expect(recordFixedIt('KB0000001')).resolves.toBe(false)
      expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBe(answer)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('AC-010-58 recordFixedIt throws and stores nothing on failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 500 })))
    await expect(recordFixedIt('KB0000001')).rejects.toThrow()
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBeNull()
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    await expect(recordFixedIt('KB0000001')).rejects.toThrow()
    expect(localStorage.getItem('hhd.kb.feedback.KB0000001')).toBeNull()
  })

  it('AC-010-58 recordFixedIt treats unusable storage as no answer', async () => {
    const fetchMock = ok()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    await expect(recordFixedIt('KB0000001')).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { feedbackKey, readAnswer, rememberAnswer } from './kb-feedback'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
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

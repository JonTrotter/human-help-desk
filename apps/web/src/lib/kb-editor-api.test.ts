import { describe, expect, it } from 'vitest'
import { BLANK, REVISION_LABEL, validateFields, type KbFields } from '@/lib/kb-editor-api'

const full: KbFields = {
  title: 'T',
  category: 'peripherals',
  summary: 'S',
  appliesTo: 'A',
  symptoms: 'Sy',
  cause: 'C',
  resolution: 'R',
  note: null,
}

describe('AC-001-44: client validation matches', () => {
  it('AC-001-44 requires every field to submit, in table order', () => {
    expect(validateFields(BLANK, true).map((e) => e.message)).toEqual([
      'Add a title.',
      'Choose a category.',
      'Add a summary.',
      'Add who this applies to.',
      'Add the symptoms.',
      'Add the cause.',
      'Add the resolution.',
    ])
    expect(validateFields(BLANK, false)).toEqual([])
    expect(validateFields(full, true)).toEqual([])
  })

  it('AC-001-44 checks lengths in Unicode scalars and hidden characters', () => {
    expect(validateFields({ ...full, title: 'x'.repeat(121) }, false)[0].message).toBe(
      'Keep the title to 120 characters or fewer.',
    )
    expect(validateFields({ ...full, cause: '😀'.repeat(4000) }, true)).toEqual([])
    expect(validateFields({ ...full, cause: '😀'.repeat(4001) }, true)[0].message).toBe(
      'Keep each section to 4,000 characters or fewer.',
    )
    expect(validateFields({ ...full, note: 'x'.repeat(1001) }, true)[0].field).toBe('note')
    expect(validateFields({ ...full, title: 'a‮b' }, true)[0].message).toBe('Remove hidden formatting characters.')
    expect(validateFields({ ...full, cause: 'a\n\nb' }, true)).toEqual([])
  })

  it('AC-001-53 status labels reuse Q231 words', () => {
    expect(REVISION_LABEL).toEqual({
      draft: 'Draft',
      pending: 'Checking',
      held: 'Pending review',
      rejected: 'Not approved',
      published: 'Published',
    })
  })
})

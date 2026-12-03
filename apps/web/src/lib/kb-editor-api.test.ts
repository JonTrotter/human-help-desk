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

  it('AC-001-44 rejects invisible and format characters, keeping emoji sequences', () => {
    const hidden = 'Remove hidden formatting characters.'
    const chars = [0xad, 0x61c, 0x180e, 0x200b, 0x200c, 0x200e, 0x200f, 0x2028, 0x2029, 0x2060, 0x2064, 0xfeff, 0xfff9, 0xe0001, 0xe0041, 0xe007f, 0xfe00, 0xe0100, 0xe01ef]
    for (const c of chars) {
      expect(validateFields({ ...full, resolution: `a${String.fromCodePoint(c)}b` }, true)[0]?.message, c.toString(16)).toBe(hidden)
    }
    expect(validateFields({ ...full, title: 'a\uFE0Fb' }, true)[0]?.message).toBe(hidden)
    expect(validateFields({ ...full, title: '\uFE0Fb' }, true)[0]?.message).toBe(hidden)
    expect(validateFields({ ...full, title: '\u2615\uFE0F\uFE0F' }, true)[0]?.message).toBe(hidden)
    expect(validateFields({ ...full, title: 'a\u200Db' }, true)[0]?.message).toBe(hidden)
    expect(validateFields({ ...full, title: '\u{1F469}\u200D' }, true)[0]?.message).toBe(hidden)
    expect(validateFields({ ...full, title: 'Coffee \u2615\uFE0F' }, true)).toEqual([])
    expect(validateFields({ ...full, title: '\u{1F469}\u200D\u{1F4BB} on call' }, true)).toEqual([])
    expect(validateFields({ ...full, title: 'Caf\u00E9 😀' }, true)).toEqual([])
  })

  it('AC-001-44 rejects every Default_Ignorable_Code_Point and format character', () => {
    const hidden = 'Remove hidden formatting characters.'
    const missed: string[] = []
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue
      const c = String.fromCodePoint(cp)
      if (!/[\p{Default_Ignorable_Code_Point}\p{Cf}]/u.test(c)) continue
      if (validateFields({ ...full, resolution: `a${c}b` }, true)[0]?.message !== hidden) missed.push(cp.toString(16))
    }
    expect(missed).toEqual([])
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

import { describe, expect, it } from 'vitest'
import { isRedaction } from './moderation-api'

describe('isRedaction', () => {
  it('AC-009-72 isRedaction matches the API\'s table', () => {
    const o = 'Call me on 555-0100 after 5'
    const cases: [string, string, boolean][] = [
      [o, '[removed] on 555-0100 after 5', true],
      [o, 'Call me on [removed] after 5', true],
      [o, 'Call me on 555-0100 [removed]', true],
      [o, 'Call [removed][removed] after 5', true],
      [o, '[removed]', true],
      [o, 'Call me on after 5', false],
      [o, 'Call me on [removed] after 5 please', false],
      [o, 'after 5 [removed] Call me', false],
      [o, 'Call me on 555-0100 after 5[removed]', false],
      [o, o, true],
      ['Café ☕ naïve', 'Café [removed] naïve', true],
      ['a [removed] b c', 'a [removed] b [removed]', true],
      ['aéb', 'a[removed]b', true],
      ['ab', 'a[removed]b', false],
    ]
    for (const [orig, edited, want] of cases) expect([orig, edited, isRedaction(orig, edited)]).toEqual([orig, edited, want])
  })
})

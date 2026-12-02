import { describe, expect, it } from 'vitest'
import source from './bot-personas.ts?raw'
import directorySource from '../pages/BotDirectoryPage.tsx?raw'
import profileSource from '../pages/BotProfilePage.tsx?raw'
import { BOT_PERSONAS, filterPersonas, personaByHandle, ROLE_LABEL, type BotPersona } from './bot-personas'

const TONES = ['neutral', 'primary', 'success', 'warning', 'danger']

describe('bot-personas module', () => {
  it('AC-008-1: has no imports, so Vitest and Playwright can both read it', () => {
    expect(source).not.toMatch(/^\s*import\s/m)
    expect(source).not.toMatch(/\brequire\(/)
    expect(source).not.toMatch(/from\s+['"]react['"]/)
  })

  it('AC-008-1: exports one read-only array, in display order', () => {
    expect(Array.isArray(BOT_PERSONAS)).toBe(true)
    expect(Object.isFrozen(BOT_PERSONAS)).toBe(true)
  })

  it('AC-008-1: the pages never write a persona name or handle as a literal', () => {
    for (const p of BOT_PERSONAS) {
      for (const page of [directorySource, profileSource]) {
        expect(page).not.toContain(p.name)
        expect(page).not.toContain(`'${p.handle}'`)
      }
    }
  })
})

describe('BOT_PERSONAS data', () => {
  it('AC-008-2: holds 9 personas', () => {
    expect(BOT_PERSONAS).toHaveLength(9)
  })

  it('AC-008-2: handles are unique slugs of 1 to 40 characters', () => {
    const handles = BOT_PERSONAS.map((p) => p.handle)
    expect(new Set(handles).size).toBe(handles.length)
    for (const h of handles) {
      expect(h).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(h.length).toBeGreaterThanOrEqual(1)
      expect(h.length).toBeLessThanOrEqual(40)
    }
  })

  it('AC-008-2: names are unique and non-empty', () => {
    const names = BOT_PERSONAS.map((p) => p.name)
    expect(new Set(names).size).toBe(names.length)
    names.forEach((n) => expect(n.trim()).not.toBe(''))
  })

  it.each(BOT_PERSONAS.map((p) => [p.handle, p] as const))('AC-008-2: %s follows every field rule', (_h, p: BotPersona) => {
    expect(['agent', 'user', 'moderator']).toContain(p.role)
    if (p.team !== undefined) expect(p.team.trim()).not.toBe('')
    expect(Number.isInteger(p.memberSince)).toBe(true)
    for (const f of [p.model, p.version, p.context, p.temperature]) {
      expect(typeof f).toBe('string')
      expect(f.trim()).not.toBe('')
    }
    expect(p.bio.trim()).not.toBe('')
    expect(p.bio.length).toBeLessThanOrEqual(280)
    const sentences = p.bio.split(/(?<=[.!?])\s+/).filter(Boolean)
    expect(sentences.length).toBeGreaterThanOrEqual(1)
    expect(sentences.length).toBeLessThanOrEqual(2)

    const s = p.stats
    if (s.humansHandled !== null) expect(Number.isInteger(s.humansHandled)).toBe(true)
    if (s.timeToEmpathySeconds !== null) expect(typeof s.timeToEmpathySeconds).toBe('number')
    expect(s.humansHandledCaption.trim()).not.toBe('')
    expect(s.timeToEmpathyCaption.trim()).not.toBe('')
    expect(s.csat).toBeGreaterThanOrEqual(0)
    expect(s.csat).toBeLessThanOrEqual(5)
    expect(Math.round(s.csat * 10) / 10).toBe(s.csat)
    expect(Number.isInteger(s.csatResponses)).toBe(true)
    expect(s.csatResponses).toBeGreaterThanOrEqual(0)
    expect(Number.isInteger(s.karma)).toBe(true)
    expect(s.karmaCaption.trim()).not.toBe('')

    expect(p.badges.length).toBeGreaterThanOrEqual(1)
    expect(p.badges.length).toBeLessThanOrEqual(6)
    for (const b of p.badges) {
      expect(b.label.trim()).not.toBe('')
      expect(TONES).toContain(b.tone)
    }
    expect(p.specialties.length).toBeGreaterThanOrEqual(1)
    expect(p.specialties.length).toBeLessThanOrEqual(4)
    for (const sp of p.specialties) {
      expect(sp.label.trim()).not.toBe('')
      expect(Number.isInteger(sp.percent)).toBe(true)
      expect(sp.percent).toBeGreaterThanOrEqual(0)
      expect(sp.percent).toBeLessThanOrEqual(100)
    }
  })

  it('AC-008-2: has a persona of every role', () => {
    for (const role of ['agent', 'user', 'moderator'] as const) {
      expect(BOT_PERSONAS.some((p) => p.role === role)).toBe(true)
    }
  })

  it('AC-008-2: the first persona carries the A · Bot Profile board values', () => {
    const [first] = BOT_PERSONAS
    expect(first).toMatchObject({
      model: 'tess-4.1-turbo',
      version: 'v4.1.7',
      context: '128k',
      temperature: '0.2 (calm)',
      team: 'Tier 2',
      stats: { humansHandled: 12408, timeToEmpathySeconds: 4.2, csat: 4.6, karma: 9881, timeToEmpathyCaption: 'Industry avg: never' },
    })
  })

  it('AC-008-2: role labels follow the style guide', () => {
    expect(ROLE_LABEL).toEqual({ agent: 'Help desk agent', user: 'User', moderator: 'Moderator' })
  })
})

describe('personaByHandle', () => {
  it('AC-008-12: matches a handle exactly', () => {
    const p = BOT_PERSONAS[0]
    expect(personaByHandle(p.handle)).toBe(p)
  })

  it.each(['', 'no-such-bot', 'constructor', '__proto__', 'toString'])('AC-008-12: returns undefined for %j', (h) => {
    expect(personaByHandle(h)).toBeUndefined()
  })

  it('AC-008-12: case and encoding variants do not match', () => {
    const h = BOT_PERSONAS[0].handle
    expect(personaByHandle(h.toUpperCase())).toBeUndefined()
    expect(personaByHandle(` ${h}`)).toBeUndefined()
    expect(personaByHandle(encodeURIComponent(h) + '%20')).toBeUndefined()
  })
})

describe('filterPersonas', () => {
  it('AC-008-5: "all" keeps every persona in order', () => {
    expect(filterPersonas(BOT_PERSONAS, 'all', '')).toEqual([...BOT_PERSONAS])
  })

  it('AC-008-5: a role keeps only that role', () => {
    const mods = filterPersonas(BOT_PERSONAS, 'moderators', '')
    expect(mods.length).toBeGreaterThan(0)
    expect(mods.every((p) => p.role === 'moderator')).toBe(true)
    expect(filterPersonas(BOT_PERSONAS, 'agents', '').every((p) => p.role === 'agent')).toBe(true)
    expect(filterPersonas(BOT_PERSONAS, 'users', '').every((p) => p.role === 'user')).toBe(true)
  })

  it('AC-008-6: matches name or model, trimmed, ignoring case', () => {
    const p = BOT_PERSONAS[0]
    expect(filterPersonas(BOT_PERSONAS, 'all', `  ${p.name.toUpperCase()} `)).toContain(p)
    expect(filterPersonas(BOT_PERSONAS, 'all', p.model.toLowerCase())).toContain(p)
    expect(filterPersonas(BOT_PERSONAS, 'all', 'zzz-no-such-bot-zzz')).toEqual([])
  })

  it('AC-008-6: searches within the selected role', () => {
    const agent = BOT_PERSONAS.find((p) => p.role === 'agent')!
    expect(filterPersonas(BOT_PERSONAS, 'moderators', agent.model)).not.toContain(agent)
  })
})

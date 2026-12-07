import { afterEach, describe, expect, it, vi } from 'vitest'
import { Keyboard, KeyboardOff } from 'lucide-react'
import {
  matchActions,
  matchPages,
  paletteActions,
  searchArticles,
  searchesRecords,
  searchPaths,
  searchQuery,
  searchTickets,
} from '@/lib/site-search'

afterEach(() => vi.unstubAllGlobals())

describe('site search helpers', () => {
  it('AC-002-23 the query uses cleanQuery\'s text and needs 2 characters', () => {
    expect(searchQuery('  co‮ffee​ ')).toBe('coffee')
    expect(searchQuery('x'.repeat(150))).toBe('x'.repeat(100))
    expect(searchesRecords(searchQuery(' a '))).toBe(false)
    expect(searchesRecords(searchQuery('ab'))).toBe(true)
    expect(searchesRecords('😀')).toBe(false)
    expect(searchesRecords('')).toBe(false)
  })

  it('AC-002-23 pages match the nav for each role', () => {
    const labels = (roles: string[] | undefined, q: string) => matchPages(roles, q).map((p) => p.label)
    expect(labels(undefined, '')).toEqual(['Home', 'Knowledge Base', 'Submit a Ticket', 'Ticket Queue', 'Status', 'Bot Directory'])
    expect(labels(['user'], 'TICKET')).toEqual(['Submit a Ticket', 'Ticket Queue'])
    expect(labels(['user'], 'mod')).toEqual([])
    expect(labels(['moderator'], 'mod')).toEqual(['Moderation'])
    expect(labels(['employee'], 'agent')).toEqual([])
    expect(labels(['admin'], 'agent')).toEqual(['Agent access'])
    expect(labels(['admin'], '')).toContain('Agent access')
  })

  it('AC-002-23 tickets come only from fetchTicketQueue and articles only from fetchArticles', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      const body = url.startsWith('/api/tickets')
        ? { tickets: Array.from({ length: 20 }, (_, i) => ({ number: `INC${i}` })), total: 20, page: 1, pageSize: 20, counts: {} }
        : Array.from({ length: 9 }, (_, i) => ({ number: `KB${i}` }))
      return new Response(JSON.stringify(body), { status: 200 })
    })
    const tickets = await searchTickets('coffee mug')
    const articles = await searchArticles('coffee mug')
    expect(tickets.map((t) => t.number)).toEqual(['INC0', 'INC1', 'INC2', 'INC3', 'INC4'])
    expect(articles.map((a) => a.number)).toEqual(['KB0', 'KB1', 'KB2', 'KB3', 'KB4'])
    expect(urls).toEqual(['/api/tickets?tab=all&page=1&q=coffee+mug', '/api/kb/articles?q=coffee+mug'])
  })

  it('AC-002-26 every path is on this site and encodes its parts', () => {
    expect(searchPaths.ticket('INC0000001')).toBe('/tickets/INC0000001')
    expect(searchPaths.ticket('//evil.example/x?y')).toBe('/tickets/%2F%2Fevil.example%2Fx%3Fy')
    expect(searchPaths.article('../admin')).toBe('/kb/..%2Fadmin')
    expect(searchPaths.bot('https://evil.example')).toBe('/bots/https%3A%2F%2Fevil.example')
    expect(searchPaths.allTickets('a&b=c #d')).toBe('/tickets?tab=all&q=a%26b%3Dc+%23d')
    expect(searchPaths.allArticles('a&b')).toBe('/kb?q=a%26b')
    for (const p of [searchPaths.ticket('x'), searchPaths.article('y'), searchPaths.bot('z')]) {
      expect(p.startsWith('/') && !p.startsWith('//')).toBe(true)
    }
  })

  it('AC-002-53 the actions are a fixed list of three', () => {
    expect(paletteActions('light').map((a) => [a.id, a.label, a.keywords])).toEqual([
      ['ask-agent', 'Ask an Agent', ['chat']],
      ['theme', 'Switch to dark theme', ['dark theme', 'light theme']],
      ['slash-shortcut', 'Turn off the / shortcut', ['slash', 'keyboard', 'shortcut']],
    ])
    expect(paletteActions('dark').map((a) => a.id)).toEqual(['ask-agent', 'theme', 'slash-shortcut'])
    expect(paletteActions('dark', false).map((a) => a.id)).toEqual(['ask-agent', 'theme', 'slash-shortcut'])
  })

  it('AC-002-62 the shortcut action names the state it switches to', () => {
    const action = (on: boolean) => paletteActions('light', on).find((a) => a.id === 'slash-shortcut')!
    expect(action(true).label).toBe('Turn off the / shortcut')
    expect(action(false).label).toBe('Turn on the / shortcut')
    expect(action(true).icon).toBe(KeyboardOff)
    expect(action(false).icon).toBe(Keyboard)
    expect(action(true)).toMatchObject({ target: false })
    expect(action(false)).toMatchObject({ target: true })
  })

  it('AC-002-62 the shortcut action matches slash, keyboard and shortcut', () => {
    for (const on of [true, false]) {
      for (const q of ['slash', 'SLASH', 'keyboard', 'Shortcut', '/', 'turn', 'the / sh']) {
        expect(matchActions('light', q, on).map((a) => a.id), q).toEqual(['slash-shortcut'])
      }
    }
    expect(matchActions('light', 'turn off', true).map((a) => a.id)).toEqual(['slash-shortcut'])
    expect(matchActions('light', 'turn off', false)).toEqual([])
    expect(matchActions('light', 'turn on', false).map((a) => a.id)).toEqual(['slash-shortcut'])
  })

  it('AC-002-53 the theme action names the other theme', () => {
    const theme = (t: 'light' | 'dark') => paletteActions(t).find((a) => a.id === 'theme')!
    expect(theme('light').label).toBe('Switch to dark theme')
    expect(theme('light').target).toBe('dark')
    expect(theme('dark').label).toBe('Switch to light theme')
    expect(theme('dark').target).toBe('light')
    expect(theme('light').icon).not.toBe(theme('dark').icon)
  })

  it('AC-002-53 actions match their label or keywords, ignoring case', () => {
    const ids = (t: 'light' | 'dark', q: string) => matchActions(t, q).map((a) => a.id)
    expect(ids('light', 'chat')).toEqual(['ask-agent'])
    expect(ids('light', 'AGENT')).toEqual(['ask-agent'])
    expect(ids('light', 'dark')).toEqual(['theme'])
    expect(ids('light', 'light')).toEqual(['theme'])
    expect(ids('dark', 'Dark')).toEqual(['theme'])
    expect(ids('dark', 'dark theme')).toEqual(['theme'])
    expect(ids('dark', 'theme')).toEqual(['theme'])
    expect(ids('light', 'switch to')).toEqual(['theme'])
  })

  it('AC-002-53 an empty query gives all three and other queries none', () => {
    expect(matchActions('light', '').map((a) => a.id)).toEqual(['ask-agent', 'theme', 'slash-shortcut'])
    expect(matchActions('dark', '', false).map((a) => a.id)).toEqual(['ask-agent', 'theme', 'slash-shortcut'])
    for (const q of ['coffee', 'offee', 'cof', 'coffees', 'lint', 'zzqx', 'ticket', '<img']) {
      for (const t of ['light', 'dark'] as const) expect(matchActions(t, q), q).toEqual([])
    }
  })
})

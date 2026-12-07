import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchMe, roleLabel, safeEndSessionUrl, setAccountType } from '@/lib/auth-api'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => vi.unstubAllGlobals())

describe('auth-api', () => {
  it('AC-003-52: safeEndSessionUrl keeps http(s) URLs and app paths only (issue #77)', () => {
    for (const ok of ['http://kc/logout', 'https://id.example/end?x=1', '/', '/account']) expect(safeEndSessionUrl(ok)).toBe(ok)
    for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', '//evil.example', '/\\evil.example', 'kc/logout', '', 42, null, undefined])
      expect(safeEndSessionUrl(bad)).toBeNull()
  })

  it('AC-003-7: fetchMe reads signedInRecently (CHG-033)', async () => {
    vi.stubGlobal('fetch', async () => json(200, { name: 'A', email: 'a@x', roles: ['user'], accountType: null, accountTypeLocked: false, signedInRecently: true }))
    expect(await fetchMe()).toMatchObject({ signedInRecently: true })
  })

  it('AC-003-61 parses agentRevoked', async () => {
    vi.stubGlobal('fetch', async () => json(200, { name: 'A', email: 'a@x', roles: ['user'], accountType: 'user', accountTypeLocked: false, agentRevoked: true }))
    expect(await fetchMe()).toMatchObject({ agentRevoked: true })
    vi.stubGlobal('fetch', async () => json(200, { name: 'A', email: 'a@x', roles: ['user'], accountType: 'user', agentRevoked: 'yes' }))
    expect(await fetchMe()).toMatchObject({ agentRevoked: false })
  })

  it('AC-003-7: fetchMe reads accountType and accountTypeLocked', async () => {
    vi.stubGlobal('fetch', async () =>
      json(200, { name: 'Ada', email: 'a@hhd.local', roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false }),
    )
    expect(await fetchMe()).toEqual({ name: 'Ada', email: 'a@hhd.local', roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false, agentRevoked: false, signedInRecently: false })
    vi.stubGlobal('fetch', async () => json(200, { name: 'Ada', email: 'a@hhd.local', roles: ['employee'], accountType: 'admin', accountTypeLocked: true }))
    expect(await fetchMe()).toMatchObject({ accountType: null, accountTypeLocked: true })
    vi.stubGlobal('fetch', async () => json(200, { name: 'Ada', email: 'a@hhd.local', roles: ['user'] }))
    expect(await fetchMe()).toMatchObject({ accountType: null, accountTypeLocked: false })
  })

  it('AC-003-10: employee is labelled Agent, highest role first', () => {
    expect(roleLabel(['user', 'employee'])).toBe('Agent')
    expect(roleLabel(['employee', 'moderator'])).toBe('Moderator')
    expect(roleLabel(['admin', 'moderator'])).toBe('Admin')
    expect(roleLabel(['user'])).toBe('User')
  })

  it('AC-003-32: setAccountType posts JSON and returns the new account', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return json(200, { name: 'Ada', email: 'a@hhd.local', roles: ['user', 'employee'], accountType: 'employee', accountTypeLocked: false })
    })
    const result = await setAccountType('employee')
    expect(result).toMatchObject({ ok: true, me: { accountType: 'employee' } })
    expect(calls[0].url).toBe('/api/me/account-type')
    expect(calls[0].init?.method).toBe('POST')
    expect(new Headers(calls[0].init?.headers).get('content-type')).toBe('application/json')
    expect(calls[0].init?.body).toBe('{"accountType":"employee"}')
  })

  it('AC-003-33: setAccountType returns the status and the API message on failure', async () => {
    vi.stubGlobal('fetch', async () => json(429, { error: 'Too many.' }))
    expect(await setAccountType('user')).toEqual({ ok: false, status: 429, message: 'Too many.' })
    vi.stubGlobal('fetch', async () => new Response('oops', { status: 502 }))
    expect(await setAccountType('user')).toEqual({ ok: false, status: 502, message: null })
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    expect(await setAccountType('user')).toEqual({ ok: false, status: 0, message: null })
  })
})

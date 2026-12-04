// SPEC-003 (CHG-006): the committed Keycloak realm and Compose setup. The e2e suite proves they work together
// (AC-003-12); these tests pin the security-relevant settings so a change to them fails fast.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../../..')
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8')

type Client = {
  clientId: string
  publicClient: boolean
  secret: string
  standardFlowEnabled: boolean
  implicitFlowEnabled: boolean
  directAccessGrantsEnabled: boolean
  serviceAccountsEnabled: boolean
  redirectUris: string[]
  attributes: Record<string, string>
  protocolMappers: { protocolMapper: string; config: Record<string, string> }[]
}
type Realm = {
  realm: string
  roles: { realm: { name: string }[] }
  clients: Client[]
  users: { username: string; realmRoles: string[]; credentials: { value: string }[] }[]
}

const realm = JSON.parse(read('deploy/keycloak/hhd-realm.json')) as Realm
const compose = read('compose.yaml')

/** The block of `compose.yaml` for one service, up to the next top-level service key. */
function service(name: string) {
  const start = compose.indexOf(`\n  ${name}:\n`)
  expect(start).toBeGreaterThan(-1)
  const rest = compose.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n|\nvolumes:\n/)
  return next === -1 ? rest : rest.slice(0, next + 1)
}

describe('Keycloak in Compose', () => {
  it('AC-003-1: runs the pinned Keycloak 26.8.2 and imports the committed hhd realm', () => {
    const kc = service('keycloak')
    expect(kc).toContain('image: quay.io/keycloak/keycloak:26.8.2')
    expect(kc).toMatch(/start-dev.*--import-realm/)
    expect(kc).toContain('./deploy/keycloak/hhd-realm.json:/opt/keycloak/data/import/hhd-realm.json:ro')
    expect(kc).toContain('"8081:8080"')
    expect(realm.realm).toBe('hhd')
  })

  it('AC-003-1: keeps its data in its own keycloak database on the app Postgres', () => {
    const kc = service('keycloak')
    expect(kc).toContain('KC_DB: postgres')
    expect(kc).toContain('KC_DB_URL: jdbc:postgresql://db:5432/keycloak')
    expect(service('db')).toContain('./deploy/postgres/init:/docker-entrypoint-initdb.d:ro')
    expect(read('deploy/postgres/init/10-keycloak.sql')).toMatch(/CREATE DATABASE keycloak OWNER keycloak;/)
  })

  it('AC-003-1: the app starts only after Keycloak is healthy', () => {
    expect(service('keycloak')).toMatch(/healthcheck:[\s\S]*\/health\/ready/)
    expect(service('keycloak')).toContain('KC_HEALTH_ENABLED: "true"')
    expect(service('app')).toMatch(/keycloak:\n\s+condition: service_healthy/)
  })

  it('AC-003-1: the app gets the public issuer and the internal URL', () => {
    const app = service('app')
    expect(app).toContain('PUBLIC_URL: http://localhost:8080')
    expect(app).toContain('OIDC_ISSUER: http://localhost:8081/realms/hhd')
    expect(app).toContain('OIDC_INTERNAL_URL: http://keycloak:8080/realms/hhd')
    expect(service('keycloak')).toContain('KC_HOSTNAME: http://localhost:8081')
  })
})

describe('hhd realm', () => {
  it('AC-003-2: defines the user, employee, moderator and admin roles, mapped into a top-level roles claim', () => {
    expect(realm.roles.realm.map((r) => r.name).sort()).toEqual(['admin', 'employee', 'moderator', 'user'])
    const [client] = realm.clients
    const mapper = client.protocolMappers.find((m) => m.protocolMapper === 'oidc-usermodel-realm-role-mapper')
    expect(mapper?.config).toMatchObject({ 'claim.name': 'roles', multivalued: 'true', 'id.token.claim': 'true' })
  })

  it('AC-003-2: has one confidential client, hhd-web, with Authorization Code and PKCE S256 only', () => {
    expect(realm.clients).toHaveLength(1)
    const [client] = realm.clients
    expect(client).toMatchObject({
      clientId: 'hhd-web',
      publicClient: false,
      standardFlowEnabled: true,
      implicitFlowEnabled: false,
      directAccessGrantsEnabled: false,
      serviceAccountsEnabled: false,
    })
    expect(client.attributes['pkce.code.challenge.method']).toBe('S256')
  })

  it("AC-003-2: limits redirects to the app's callback and post-logout to exactly Home", () => {
    const [client] = realm.clients
    expect(client.redirectUris).toEqual(['http://localhost:8080/api/auth/callback'])
    expect(client.attributes['post.logout.redirect.uris']).toBe('http://localhost:8080/')
  })

  it('AC-003-2: seeds one account per role plus a second Moderator, and every committed secret is named *-local-only', () => {
    expect(realm.users.map((u) => [u.username, u.realmRoles])).toEqual([
      ['user', ['user']],
      ['employee', ['employee']],
      ['moderator', ['moderator']],
      ['moderator2', ['moderator']],
      ['admin', ['admin']],
    ])
    const secrets = [realm.clients[0].secret, ...realm.users.flatMap((u) => u.credentials.map((c) => c.value))]
    for (const secret of secrets) expect(secret).toMatch(/-local-only$/)
    expect(service('app')).toContain(`OIDC_CLIENT_SECRET: ${realm.clients[0].secret}`)
  })
})

describe('SPEC-009 moderation backend', () => {
  it('AC-009-4: compose defaults MODERATION_BACKEND to fake and passes both keys through empty', () => {
    const app = service('app')
    expect(app).toContain('MODERATION_BACKEND: ${MODERATION_BACKEND:-fake}')
    expect(app).toContain('TYPESAFE_API_KEY: ${TYPESAFE_API_KEY:-}')
    expect(app).toContain('OPENAI_MODERATION_API_KEY: ${OPENAI_MODERATION_API_KEY:-}')
  })
})

describe('SPEC-010 chat backend', () => {
  it('AC-010-3: compose defaults LLM_BACKEND to fake and passes OPENROUTER_API_KEY through empty', () => {
    expect(read('compose.yaml')).toMatch(/\n {6}LLM_BACKEND: \$\{LLM_BACKEND:-fake\}\n/)
    expect(read('compose.yaml')).toMatch(/\n {6}OPENROUTER_API_KEY: \$\{OPENROUTER_API_KEY:-\}\n/)
  })
})

describe('SPEC-010 personas', () => {
  it('AC-010-6: personas.rs matches BOT_PERSONAS, in assignment order', async () => {
    const { BOT_PERSONAS } = await import('@/lib/bot-personas')
    const rust = read('apps/api/src/chat/personas.rs')
    const found = [...rust.matchAll(/handle: "([^"]+)",\s*name: "([^"]+)"/g)].map((m) => [m[1], m[2]])
    expect(found.map((f) => f[0])).toEqual(['tessellate', 'gpt-ish-7', 'pagerette', 'backlog-bram'])
    const agents = BOT_PERSONAS.filter((p) => p.role === 'agent').map((p) => [p.handle, p.name])
    expect([...found].sort()).toEqual([...agents].sort())
  })
})

describe('SPEC-006 demo tickets', () => {
  it('AC-006-50: demo requester handles and names match user personas', async () => {
    const { BOT_PERSONAS } = await import('@/lib/bot-personas')
    const rust = read('apps/api/src/tickets/demo.rs')
    const requesters = [...rust.matchAll(/DemoRequester \{ handle: "([^"]+)", name: "([^"]+)" \}/g)].map((m) => [m[1], m[2]])
    expect(requesters.map((r) => r[0])).toEqual(['lint-lad', 'cachet', 'retry-rex'])
    const users = BOT_PERSONAS.filter((p) => p.role === 'user').map((p) => [p.handle, p.name])
    for (const r of requesters) expect(users).toContainEqual(r)
    const authors = [...rust.matchAll(/^ {8}author: "([^"]+)",$/gm)].map((m) => m[1])
    expect(authors).toHaveLength(12)
    for (const a of authors) expect(requesters.map((r) => r[0])).toContain(a)
    const replyRequesters = [...rust.matchAll(/reply\(Requester, "([^"]+)"/g)].map((m) => m[1])
    expect(replyRequesters.length).toBeGreaterThan(0)
    for (const a of replyRequesters) expect(requesters.map((r) => r[0])).toContain(a)
  })
})

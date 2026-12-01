/** Client for sign-in (SPEC-003). The browser only holds the session cookie; tokens never reach it (ADR 0002). */

export type Me = {
  name: string
  email: string
  roles: string[]
}

/** Highest role first. The top bar shows the account's highest role (AC-003-10). */
const ROLE_ORDER = ['admin', 'moderator', 'employee', 'user'] as const
const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  moderator: 'Moderator',
  employee: 'Employee',
  user: 'User',
}

export function roleLabel(roles: string[]) {
  const top = ROLE_ORDER.find((r) => roles.includes(r))
  return top ? ROLE_LABELS[top] : 'User'
}

/** `GET /api/me` (AC-003-7). Resolves to `null` when nobody is signed in. */
export async function fetchMe(signal?: AbortSignal): Promise<Me | null> {
  const res = await fetch('/api/me', { signal, headers: { accept: 'application/json' }, credentials: 'same-origin' })
  if (res.status === 401) return null
  if (!res.ok) throw new Error(`GET /api/me failed with ${res.status}`)
  const body: unknown = await res.json()
  if (!isMe(body)) throw new Error('GET /api/me returned an unexpected body')
  return body
}

function isMe(body: unknown): body is Me {
  if (typeof body !== 'object' || body === null) return false
  const { name, email, roles } = body as Record<string, unknown>
  return typeof name === 'string' && typeof email === 'string' && Array.isArray(roles) && roles.every((r) => typeof r === 'string')
}

/**
 * A `returnTo` value is kept only if it's a same-site path: one leading `/`, not `//` or `/\` (AC-003-3).
 * The API checks it again.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/'
  return value
}

/** Where "Continue to sign in" goes: the API starts the sign-in and comes back to `returnTo` (AC-003-9). */
export function loginUrl(returnTo: string) {
  return `/api/auth/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`
}

/** `POST /api/auth/logout` (AC-003-8). Resolves to the URL to visit next: Keycloak's end-session URL, or Home. */
export async function signOut(): Promise<string> {
  const res = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
  if (!res.ok) return '/'
  const body = (await res.json()) as { logoutUrl?: string }
  return body.logoutUrl ?? '/'
}

/** Client for sign-in (SPEC-003). The browser only holds the session cookie; tokens never reach it (ADR 0002). */

export type AccountType = 'user' | 'employee'

export type Me = {
  name: string
  email: string
  /** The effective roles: the ID token's plus the chosen account type's (AC-003-30). */
  roles: string[]
  /** `null` when none is chosen (AC-003-7). */
  accountType: AccountType | null
  /** True when an administrator made the account an Agent in Keycloak, so the choice can't be changed here. */
  accountTypeLocked: boolean
  /** True while an Admin has turned Agent off for the account (AC-003-56, AC-003-61). */
  agentRevoked: boolean
  /** The person authenticated in the last 10 minutes, so they can delete the account (AC-003-7, AC-003-43). */
  signedInRecently: boolean
}

/** Highest role first. The top bar shows the account's highest role (AC-003-10). */
const ROLE_ORDER = ['admin', 'moderator', 'employee', 'user'] as const
const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  moderator: 'Moderator',
  // Employees are "Agent" in the UI (style guide §6, AC-003-10).
  employee: 'Agent',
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
  const me = toMe(body)
  if (!me) throw new Error('GET /api/me returned an unexpected body')
  return me
}

/** Reads a `GET /api/me` body (AC-003-7). An unknown `accountType` reads as `null`. */
export function toMe(body: unknown): Me | null {
  if (typeof body !== 'object' || body === null) return null
  const { name, email, roles, accountType, accountTypeLocked, agentRevoked, signedInRecently } = body as Record<string, unknown>
  if (typeof name !== 'string' || typeof email !== 'string' || !Array.isArray(roles) || !roles.every((r) => typeof r === 'string')) {
    return null
  }
  return {
    name,
    email,
    roles,
    accountType: accountType === 'user' || accountType === 'employee' ? accountType : null,
    accountTypeLocked: accountTypeLocked === true,
    agentRevoked: agentRevoked === true,
    signedInRecently: signedInRecently === true,
  }
}

/** Tells every `useMe` to read the signed-in account again, for example after a change of account type. */
export const ME_CHANGED_EVENT = 'hhd:me-changed'

export type SetAccountTypeResult = { ok: true; me: Me } | { ok: false; status: number; message: string | null }

/** `POST /api/me/account-type` (AC-003-32, AC-003-33). Never throws: a network failure is status `0`. */
export async function setAccountType(accountType: AccountType): Promise<SetAccountTypeResult> {
  let res: Response
  try {
    res = await fetch('/api/me/account-type', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ accountType }),
    })
  } catch {
    return { ok: false, status: 0, message: null }
  }
  const body: unknown = await res.json().catch(() => null)
  if (res.ok) {
    const me = toMe(body)
    return me ? { ok: true, me } : { ok: false, status: res.status, message: null }
  }
  const error = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined
  return { ok: false, status: res.status, message: typeof error === 'string' && error ? error : null }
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

/** The API's error message, if the body has one. */
async function errorMessage(res: Response): Promise<string | null> {
  const body: unknown = await res.json().catch(() => null)
  const error = (body as { error?: unknown } | null)?.error
  return typeof error === 'string' ? error : null
}

export type ExportResult = { ok: true; blob: Blob; filename: string } | { ok: false; status: number; message: string | null }

/** `POST /api/me/export` (AC-003-40). Never throws: a network failure is status `0`. */
export async function exportData(): Promise<ExportResult> {
  let res: Response
  try {
    res = await fetch('/api/me/export', { method: 'POST', credentials: 'same-origin', headers: { accept: 'application/json' } })
  } catch {
    return { ok: false, status: 0, message: null }
  }
  if (!res.ok) return { ok: false, status: res.status, message: await errorMessage(res) }
  const disposition = res.headers.get('content-disposition') ?? ''
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'human-help-desk-data.json'
  return { ok: true, blob: await res.blob(), filename }
}

/**
 * The end-session link on `/account/deleted` (AC-003-52) comes from history state, so it's checked before it
 * reaches an `href`: only an absolute `http:` or `https:` URL, or an app path starting with one `/`. Anything else
 * is `null`, and the page links Home instead. Defense in depth: only the app sets that state (issue #77).
 */
export function safeEndSessionUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null
  if (value.startsWith('/')) return safeReturnTo(value) === value ? value : null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

export type DeletionResult =
  | { ok: true; endSessionUrl: string }
  | { ok: false; status: number; code: string | null; message: string | null }

/** `POST /api/me/deletion` (AC-003-44). Never throws: a network failure is status `0`. */
export async function deleteAccount(confirm: string): Promise<DeletionResult> {
  let res: Response
  try {
    res = await fetch('/api/me/deletion', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ confirm }),
    })
  } catch {
    return { ok: false, status: 0, code: null, message: null }
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (res.ok && typeof body?.endSessionUrl === 'string') return { ok: true, endSessionUrl: body.endSessionUrl }
  return {
    ok: false,
    status: res.status,
    code: typeof body?.code === 'string' ? body.code : null,
    message: typeof body?.error === 'string' ? body.error : null,
  }
}

import { personaByHandle } from '@/lib/bot-personas'
import { canonicalRev } from '@/lib/kb-editor-api'
import { badgeText } from '@/lib/notifications-api'

/** The site's name: the whole title on Home, and the suffix everywhere else (AC-002-33). */
export const SITE_NAME = 'Human Help Desk'

/** The page name while the "Something went wrong" page shows (AC-002-34). */
export const ERROR_PAGE_NAME = 'Something Went Wrong'

/** The page name for any path no route matches (AC-002-8, AC-002-33). */
export const NOT_FOUND_PAGE_NAME = 'Page Not Found'

/** The same patterns the article and ticket pages check (AC-001-36); `page-title.test.ts` checks they agree. */
export const KB_NUMBER = /^KB\d{7}$/
export const TICKET_NUMBER = /^(INC|REQ|PRB|CHG)\d{7}$/

/**
 * The unread count in front of the title, written as the bell's badge writes it: "(3) ", "(99+) " (AC-002-57).
 * Empty unless the count is a whole number of 1 or more.
 */
export function unreadPrefix(unread: number): string {
  return Number.isInteger(unread) && unread >= 1 ? `(${badgeText(unread)}) ` : ''
}

/**
 * The browser tab's title for a page name: "<page> · Human Help Desk", or the site name alone on Home (AC-002-33),
 * with the signed-in reader's unread count in front when there is one (AC-002-57).
 */
export function documentTitle(pageName: string, unread = 0): string {
  return unreadPrefix(unread) + (pageName === 'Home' ? SITE_NAME : `${pageName} · ${SITE_NAME}`)
}

type Params = Readonly<Record<string, string | undefined>>

/** Fixed text only: a route whose page name doesn't depend on the URL. */
export const fixedTitle = (name: string) => () => name

/** `/kb/:number`, or a sub-page of it: the number only when well-formed (AC-002-34). */
export function articleTitle(build: (number: string) => string) {
  return ({ number = '' }: Params) => (KB_NUMBER.test(number) ? build(number) : 'Article Not Found')
}

/** `/kb/:number/revisions/:rev`: the number is checked first, then the revision (AC-002-34). */
export function revisionTitle({ number = '', rev = '' }: Params): string {
  if (!KB_NUMBER.test(number)) return 'Article Not Found'
  const canonical = canonicalRev(rev)
  return canonical === null ? 'Revision Not Found' : `Revision ${canonical} of ${number}`
}

/** `/tickets/:number` (AC-002-34). */
export function ticketTitle({ number = '' }: Params): string {
  return TICKET_NUMBER.test(number) ? `Ticket ${number}` : 'Ticket Not Found'
}

/** `/bots/:handle`: the persona's name from the static list, never the handle itself (AC-002-34). */
export function botTitle({ handle = '' }: Params): string {
  return personaByHandle(handle)?.name ?? 'Bot Not Found'
}
